import { readFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Container } from "@/lib/container";
import { FLOORS, retrievalDrops } from "@/lib/eval/floors";
import { evaluateRetrieval, type EvalReport, type GoldenItem } from "@/lib/eval/retrieval-eval";
import { testContainer, withSamples } from "../support/container";

// Measured with the deterministic hashing embedder, so these tests need no model download.
// `npm run eval` checks the local model against a floor of its own.
let container: Container;
let golden: GoldenItem[];
let report: EvalReport;

beforeAll(async () => {
  container = testContainer();
  await withSamples(container);
  golden = JSON.parse(await readFile(path.resolve(import.meta.dirname, "..", "..", "eval", "golden.json"), "utf8"));
  report = await evaluateRetrieval(container.retriever, container.repo, golden);
}, 120_000);

afterAll(() => container.repo.close());

describe("golden set", () => {
  it("has at least 20 answerable questions and some unanswerable ones", () => {
    expect(golden.filter((g) => g.expectedSource).length).toBeGreaterThanOrEqual(20);
    expect(golden.filter((g) => !g.expectedSource).length).toBeGreaterThanOrEqual(3);
  });

  it("only points at documents that exist in the sample help centre", async () => {
    const files = new Set((await container.repo.listDocuments()).map((d) => d.filename));
    for (const g of golden) if (g.expectedSource) expect(files.has(g.expectedSource), g.expectedSource).toBe(true);
  });

  it("indexed every sample document", async () => {
    const docs = await container.repo.listDocuments();
    expect(docs.length).toBeGreaterThanOrEqual(15);
    expect(docs.filter((d) => d.status !== "ready").map((d) => `${d.filename}: ${d.error}`)).toEqual([]);
  });
});

describe("retrieval quality floor", () => {
  it("search and both gates score at least what they do today", () => {
    expect(retrievalDrops(report, FLOORS.hash)).toEqual([]);
  });

  it("notices a drop", () => {
    const worse = structuredClone(report);
    for (const m of worse.modes) m.hitAt3 -= 1 / 26;
    worse.answerability.correct--;
    expect(retrievalDrops(worse, FLOORS.hash)).toHaveLength(2);
  });

  it("hybrid is at least as good as the better retriever alone on MRR", () => {
    const by = Object.fromEntries(report.modes.map((m) => [m.mode, m.mrr]));
    expect(by.hybrid).toBeGreaterThanOrEqual(Math.max(by.bm25 ?? 0, by.vector ?? 0));
  });
});

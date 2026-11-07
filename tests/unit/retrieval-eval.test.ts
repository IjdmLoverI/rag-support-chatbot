import { readFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Container } from "@/lib/container";
import { evaluateRetrieval, type EvalReport, type GoldenItem } from "@/lib/eval/retrieval-eval";
import { testContainer, withSamples } from "../support/container";

/**
 * Quality floor for retrieval on the sample help centre, measured with the deterministic hashing
 * embedder so CI needs no model download. `npm run eval` prints the same numbers (and the local
 * model's) in full.
 */
const FLOOR = {
  hybridHitAt3: 0.92,
  hybridHitAt5: 0.96,
  hybridMrr: 0.85,
  answerability: 0.84,
  // The LLM gate is loose on purpose (the model can still decline), but it must keep every
  // covered question and keep handing off at least the uncovered ones it does today.
  llmGateRecall: 0.96,
  llmGateRejection: 0.16,
};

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
  it("hybrid retrieval finds the expected source", () => {
    const hybrid = report.modes.find((m) => m.mode === "hybrid");
    expect(hybrid?.hitAt3).toBeGreaterThanOrEqual(FLOOR.hybridHitAt3);
    expect(hybrid?.hitAt5).toBeGreaterThanOrEqual(FLOOR.hybridHitAt5);
    expect(hybrid?.mrr).toBeGreaterThanOrEqual(FLOOR.hybridMrr);
  });

  it("hybrid is at least as good as the better retriever alone on MRR", () => {
    const by = Object.fromEntries(report.modes.map((m) => [m.mode, m.mrr]));
    expect(by.hybrid).toBeGreaterThanOrEqual(Math.max(by.bm25 ?? 0, by.vector ?? 0));
  });

  it("tells answerable questions from ones the docs do not cover (demo gate)", () => {
    expect(report.answerability.accuracy).toBeGreaterThanOrEqual(FLOOR.answerability);
  });

  it("sends covered questions to the model and hands off some uncovered ones without a call (LLM gate)", () => {
    expect(report.relevance.recall).toBeGreaterThanOrEqual(FLOOR.llmGateRecall);
    expect(report.relevance.rejection).toBeGreaterThanOrEqual(FLOOR.llmGateRejection);
  });
});

import { readFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Container } from "@/lib/container";
import { containsFact, evaluateAnswers, formatAnswerReport, hasFacts, percentile } from "@/lib/eval/answer-eval";
import { answerDrops, FLOORS } from "@/lib/eval/floors";
import type { GoldenItem } from "@/lib/eval/retrieval-eval";
import type { AnswerProvider } from "@/lib/llm/types";
import { testContainer, withSamples } from "../support/container";

const golden = JSON.parse(await readFile(path.resolve(import.meta.dirname, "..", "..", "eval", "golden.json"), "utf8")) as GoldenItem[];

describe("containsFact", () => {
  it("ignores typesetting", () => {
    expect(containsFact("Set a gap of **1\u20133\u00a0mm** [2].", "1-3 mm")).toBe(true);
    expect(containsFact("It costs $15 [1].", "$15")).toBe(true);
    expect(containsFact("Airlines don\u2019t allow it.", "don't allow")).toBe(true);
  });

  it("does not find a number inside another number", () => {
    expect(containsFact("Stored for 17 days.", "7 days")).toBe(false);
    expect(containsFact("It costs $150.", "$15")).toBe(false);
    expect(containsFact("It costs $15.50.", "$15")).toBe(false);
    expect(containsFact("About 14.5 hours.", "4.5 hours")).toBe(false);
    expect(containsFact("Up to 1.5 years.", "5 years")).toBe(false);
  });

  it("wants every group, in any wording", () => {
    const facts = [["5 years", "five years"], ["receipt"]];
    expect(hasFacts("Five years, with a receipt.", facts)).toBe(true);
    expect(hasFacts("Five years.", facts)).toBe(false);
  });
});

describe("percentile", () => {
  it("uses the nearest rank", () => {
    expect(percentile([30, 10, 20, 40], 50)).toBe(20);
    expect(percentile([30, 10, 20, 40], 95)).toBe(40);
    expect(percentile([], 50)).toBe(0);
  });
});

describe("on the sample help centre", () => {
  let container: Container;

  beforeAll(async () => {
    container = testContainer();
    await withSamples(container);
  }, 120_000);

  afterAll(() => container.repo.close());

  it("every fact of the golden set stands in one passage of an accepted document", async () => {
    const docs = new Map((await container.repo.listDocuments()).map((d) => [d.filename, d.id]));
    for (const item of golden.filter((g) => g.expectedSource)) {
      expect(item.facts.length, item.id).toBeGreaterThan(0);
      const files = [item.expectedSource, ...(item.acceptableSources ?? [])];
      const chunks = (await Promise.all(files.map((f) => container.repo.listChunks(docs.get(f) ?? "")))).flat();
      expect(chunks.some((c) => hasFacts(c.text, item.facts)), item.id).toBe(true);
    }
  });

  it("demo mode stays at its floor", async () => {
    const report = await evaluateAnswers(container.chat, container.repo, container.config.BOT_ID, golden);
    expect(report.errors).toBe(0);
    expect(answerDrops(report, FLOORS.hash)).toEqual([]);
  }, 60_000);

  it("tells right answers, wrong answers, invented answers and errors apart", async () => {
    const replies: Record<string, string> = {
      q01: "A full charge takes 4.5 hours [1].",
      q17: "The link works for a day.",
      n01: "Yes, from $499 [1].",
    };
    const provider: AnswerProvider = {
      id: "anthropic",
      label: "Claude (test)",
      model: "test",
      async *stream({ question }) {
        const id = golden.find((g) => g.question === question)?.id ?? "";
        if (!replies[id]) throw new Error("overloaded");
        yield { type: "text", text: replies[id] };
      },
    };
    const scripted = testContainer({ provider, repo: container.repo });
    const set = ["q01", "q17", "q18", "n01"].map((id) => golden.find((g) => g.id === id) as GoldenItem);
    const report = await evaluateAnswers(scripted.chat, scripted.repo, scripted.config.BOT_ID, set);
    expect(report.results.map((r) => [r.id, r.outcome, r.factInAnswer, r.sourceCited])).toEqual([
      ["q01", "answered", true, true],
      ["q17", "answered", false, false],
      ["q18", "error", false, false],
      ["n01", "answered", null, null],
    ]);
    expect(report).toMatchObject({ covered: { total: 3, answered: 2, factInAnswer: 1 }, uncovered: { total: 1, declined: 0 }, errors: 1 });
    const text = formatAnswerReport(report, "test");
    expect(text).toContain("The link works for a day.");
    expect(text).toContain("the documents do not cover it");
  });
});

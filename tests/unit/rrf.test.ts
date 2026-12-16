import { describe, expect, it } from "vitest";
import { reciprocalRankFusion } from "@/lib/search/rrf";

describe("reciprocalRankFusion", () => {
  it("scores each id as the sum of 1 / (k + rank)", () => {
    const fused = reciprocalRankFusion(
      [
        { name: "bm25", ids: ["a", "b", "c"] },
        { name: "vector", ids: ["b", "a", "d"] },
      ],
      60,
    );
    const score = (id: string) => fused.find((h) => h.id === id)?.score ?? 0;
    expect(score("a")).toBeCloseTo(1 / 61 + 1 / 62);
    expect(score("b")).toBeCloseTo(1 / 62 + 1 / 61);
    expect(score("c")).toBeCloseTo(1 / 63);
    expect(score("d")).toBeCloseTo(1 / 63);
  });

  it("puts items found by both retrievers above items found by one", () => {
    const fused = reciprocalRankFusion([
      { name: "bm25", ids: ["only-bm25", "both"] },
      { name: "vector", ids: ["only-vector", "both"] },
    ]);
    expect(fused[0]?.id).toBe("both");
  });

  it("records the rank from each list", () => {
    const [top] = reciprocalRankFusion([
      { name: "bm25", ids: ["x"] },
      { name: "vector", ids: ["y", "x"] },
    ]);
    expect(top).toMatchObject({ id: "x", ranks: { bm25: 1, vector: 2 } });
  });

  it("ignores duplicate ids inside one list", () => {
    const [hit] = reciprocalRankFusion([{ name: "bm25", ids: ["a", "a"] }], 60);
    expect(hit?.score).toBeCloseTo(1 / 61);
  });

  it("applies list weights", () => {
    const fused = reciprocalRankFusion([
      { name: "bm25", ids: ["a"], weight: 1 },
      { name: "vector", ids: ["b"], weight: 2 },
    ]);
    expect(fused.map((h) => h.id)).toEqual(["b", "a"]);
  });

  it("breaks score ties by best rank, then by list order, never by id", () => {
    const fused = reciprocalRankFusion([
      { name: "vector", ids: ["zz", "aa"] },
      { name: "bm25", ids: ["aa", "zz"] },
    ]);
    // Both score 1/61 + 1/62 and share best rank 1; the first list decides.
    expect(fused.map((h) => h.id)).toEqual(["zz", "aa"]);
    const single = reciprocalRankFusion([
      { name: "vector", ids: ["b-only-vector"] },
      { name: "bm25", ids: ["a-only-bm25"] },
    ]);
    expect(single.map((h) => h.id)).toEqual(["b-only-vector", "a-only-bm25"]);
  });

  it("handles empty input", () => {
    expect(reciprocalRankFusion([{ name: "bm25", ids: [] }])).toEqual([]);
  });
});

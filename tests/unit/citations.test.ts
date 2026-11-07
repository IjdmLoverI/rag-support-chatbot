import { describe, expect, it } from "vitest";
import { parseCitations, splitCitationMarkers } from "@/lib/llm/citations";

describe("parseCitations", () => {
  it("collects valid markers in order of first use", () => {
    const r = parseCitations("Charge for 4.5 hours [2]. Store at 50% [1][2].", 3);
    expect(r.used).toEqual([2, 1]);
    expect(r.text).toBe("Charge for 4.5 hours [2]. Store at 50% [1][2].");
  });

  it("expands lists and ranges into single markers", () => {
    expect(parseCitations("See [1, 3] and [2-4].", 5)).toEqual({ used: [1, 3, 2, 4], text: "See [1][3] and [2][3][4]." });
  });

  it("drops markers that point at passages the model was never given", () => {
    const r = parseCitations("Free lifetime batteries [7]. Real answer [1].", 2);
    expect(r.used).toEqual([1]);
    expect(r.text).toBe("Free lifetime batteries. Real answer [1].");
  });

  it("leaves text without markers untouched", () => {
    expect(parseCitations("No sources here.", 3)).toEqual({ used: [], text: "No sources here." });
  });

  it("does not treat prices or years in brackets as citations when out of range", () => {
    expect(parseCitations("It costs [129] dollars.", 5).used).toEqual([]);
  });
});

describe("splitCitationMarkers", () => {
  it("splits text into runs and numbers", () => {
    expect(splitCitationMarkers("A [1] b [2].")).toEqual(["A ", 1, " b ", 2, "."]);
  });
});

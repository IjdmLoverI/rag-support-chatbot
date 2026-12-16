import { describe, expect, it } from "vitest";
import { Bm25Index } from "@/lib/search/bm25";
import { stem, tokenize } from "@/lib/search/tokenize";

const docs = [
  { id: "charge", text: "Charging the battery takes 4.5 hours with the 4 A charger." },
  { id: "store", text: "Store the battery at 40 to 60 percent charge in a cool, dry place." },
  { id: "tyres", text: "Tyre pressure for the Trail is 22 to 30 psi." },
  { id: "codes", text: "Error E04 means the speed sensor cannot see the magnet." },
];

const index = new Bm25Index(docs.map((d) => ({ id: d.id, tokens: tokenize(d.text) })));

describe("tokenize", () => {
  it("lowercases, drops stopwords and folds simple suffixes", () => {
    expect(tokenize("How long does charging the batteries take?")).toEqual(["long", "charg", "battery", "take"]);
  });

  it("keeps numbers and alphanumeric codes", () => {
    expect(tokenize("Error E04 after 30 days")).toEqual(["error", "e04", "30", "day"]);
  });

  it("maps word forms to the same stem", () => {
    expect(new Set(["charge", "charged", "charging", "charges"].map(stem)).size).toBe(1);
    expect(stem("batteries")).toBe(stem("battery"));
  });

  it("strips accents", () => {
    expect(tokenize("Café déjà")).toEqual(["cafe", "deja"]);
  });
});

describe("Bm25Index", () => {
  it("ranks the document that matches the rare query terms first", () => {
    expect(index.search(tokenize("how long to charge the battery"), 4)[0]?.id).toBe("charge");
    expect(index.search(tokenize("what does E04 mean"), 4)[0]?.id).toBe("codes");
    expect(index.search(tokenize("tyre pressure"), 4)[0]?.id).toBe("tyres");
  });

  it("gives rare terms a higher idf than common ones", () => {
    expect(index.idf(stem("magnet"))).toBeGreaterThan(index.idf(stem("battery")));
    expect(index.idf("never-seen")).toBeGreaterThan(index.idf(stem("magnet")));
  });

  it("returns nothing for unknown terms or an empty query", () => {
    expect(index.search(tokenize("skateboard"), 4)).toEqual([]);
    expect(index.search([], 4)).toEqual([]);
  });

  it("normalises for document length", () => {
    const short = { id: "short", tokens: tokenize("battery warranty") };
    const long = { id: "long", tokens: tokenize(`battery warranty ${"filler words here ".repeat(30)}`) };
    const idx = new Bm25Index([long, short, { id: "x", tokens: tokenize("unrelated text") }]);
    expect(idx.search(tokenize("battery warranty"), 2).map((h) => h.id)).toEqual(["short", "long"]);
  });

  it("respects the limit and is deterministic for ties", () => {
    const idx = new Bm25Index([
      { id: "b", tokens: ["same"] },
      { id: "a", tokens: ["same"] },
    ]);
    expect(idx.search(["same"], 1).map((h) => h.id)).toEqual(["b"]);
  });
});

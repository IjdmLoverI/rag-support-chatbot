import { describe, expect, it } from "vitest";
import { chunkMarkdown, parseSections, splitSentences } from "@/lib/ingest/chunker";

const words = (n: number, prefix = "word") => Array.from({ length: n }, (_, i) => `${prefix}${i}`).join(" ");

describe("parseSections", () => {
  it("tracks the full heading path and pops levels correctly", () => {
    const md = ["# Battery", "Intro text here.", "## Charging", "Charge it.", "### Winter", "Keep it warm.", "## Storage", "Store at 50%."].join("\n");
    const paths = parseSections(md).map((s) => s.path.join(" > "));
    expect(paths).toEqual(["Battery", "Battery > Charging", "Battery > Charging > Winter", "Battery > Storage"]);
  });

  it("keeps tables, list items and code fences as their own blocks", () => {
    const md = ["# T", "| A | B |", "| --- | --- |", "| 1 | 2 |", "", "- first", "- second", "", "```", "code line", "```"].join("\n");
    const [section] = parseSections(md);
    expect(section?.blocks.map((b) => b.kind)).toEqual(["table", "item", "item", "code"]);
  });

  it("strips link and code markup from inline text", () => {
    const [section] = parseSections("# T\nSee [the guide](https://x.example/guide) and `E04`.");
    expect(section?.blocks[0]?.text).toBe("See the guide and E04.");
  });
});

describe("chunkMarkdown", () => {
  it("never mixes two sections in one chunk", () => {
    const md = `# Doc\n\n## A\n\n${words(40, "a")}.\n\n## B\n\n${words(40, "b")}.`;
    const chunks = chunkMarkdown(md);
    expect(chunks).toHaveLength(2);
    expect(chunks[0]?.headingPath).toEqual(["Doc", "A"]);
    expect(chunks[0]?.text).not.toContain("b0");
    expect(chunks[1]?.headingPath).toEqual(["Doc", "B"]);
  });

  it("folds a short intro into the first subsection", () => {
    const md = `# Returns\n\nShort intro.\n\n## Window\n\n${words(30)}.`;
    const chunks = chunkMarkdown(md);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.headingPath).toEqual(["Returns", "Window"]);
    expect(chunks[0]?.text.startsWith("Short intro.")).toBe(true);
  });

  it("splits long sections into windows under the limit with overlap", () => {
    const paragraphs = Array.from({ length: 12 }, (_, i) => `Paragraph ${i} ${words(25, `p${i}w`)}.`);
    const md = `# Long\n\n${paragraphs.join("\n\n")}`;
    const chunks = chunkMarkdown(md, { maxTokens: 100, overlapTokens: 30, minTokens: 5 });
    expect(chunks.length).toBeGreaterThan(3);
    for (const c of chunks) expect(c.tokenCount).toBeLessThanOrEqual(100);
    // Each window starts with the paragraph the previous one ended with.
    for (let i = 1; i < chunks.length; i++) {
      const prev = chunks[i - 1]?.text.split("\n\n").at(-1) as string;
      expect(chunks[i]?.text.startsWith(prev)).toBe(true);
    }
    // Every paragraph survives somewhere.
    for (let i = 0; i < 12; i++) expect(chunks.some((c) => c.text.includes(`Paragraph ${i} `))).toBe(true);
  });

  it("splits an oversized paragraph on sentence boundaries", () => {
    const sentences = Array.from({ length: 20 }, (_, i) => `Sentence number ${i} has exactly eight words.`);
    const chunks = chunkMarkdown(`# S\n\n${sentences.join(" ")}`, { maxTokens: 50, overlapTokens: 10, minTokens: 5 });
    expect(chunks.length).toBeGreaterThan(2);
    for (const c of chunks) {
      expect(c.tokenCount).toBeLessThanOrEqual(50);
      expect(c.text.trim().endsWith(".")).toBe(true);
    }
  });

  it("repeats the header row when a table is split", () => {
    const rows = Array.from({ length: 30 }, (_, i) => `| E${i} | meaning number ${i} | fix it now |`);
    const md = ["# Codes", "| Code | Meaning | Fix |", "| --- | --- | --- |", ...rows].join("\n");
    const chunks = chunkMarkdown(md, { maxTokens: 80, overlapTokens: 0, minTokens: 5 });
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.text.startsWith("| Code | Meaning | Fix |")).toBe(true);
  });

  it("numbers chunks in document order", () => {
    const md = `# A\n\n${words(30)}.\n\n# B\n\n${words(30)}.\n\n# C\n\n${words(30)}.`;
    expect(chunkMarkdown(md).map((c) => c.ordinal)).toEqual([0, 1, 2]);
  });
});

describe("splitSentences", () => {
  it("does not split after common abbreviations", () => {
    expect(splitSentences("Use a pump, e.g. a floor pump. Then ride.")).toEqual(["Use a pump, e.g. a floor pump.", "Then ride."]);
  });
});

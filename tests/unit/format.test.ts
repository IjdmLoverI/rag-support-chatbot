import { describe, expect, it } from "vitest";
import { plainText } from "@/lib/format";

describe("plainText", () => {
  it("drops bold markers, headings, code ticks and link targets but keeps citations", () => {
    expect(plainText("## Folding\n**Stop folding the bike** if it clicks. Use `E07` [2]. See [Returns](https://x.example/r).")).toBe(
      "Folding\nStop folding the bike if it clicks. Use E07 [2]. See Returns.",
    );
  });

  it("turns a table into one line per row", () => {
    const table = "| Accessory | Glide | Trail |\n| --- | --- | --- |\n| Rack | Yes | No |";
    expect(plainText(table)).toBe("Accessory · Glide · Trail\nRack · Yes · No");
  });

  it("keeps list items on their own lines", () => {
    expect(plainText("Intro:\n\n- one\n- two")).toBe("Intro:\n\n- one\n- two");
  });
});

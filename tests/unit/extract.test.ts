import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { detectKind, extractDocument, UnsupportedDocumentError } from "@/lib/ingest/extract";
import { htmlToMarkdown } from "@/lib/ingest/extract/html";
import { pdfLinesToMarkdown } from "@/lib/ingest/extract/pdf";
import { textToMarkdown } from "@/lib/ingest/extract/text";
import { SAMPLES } from "../support/container";

const enc = (s: string) => new TextEncoder().encode(s);
const sample = async (name: string) => new Uint8Array(await readFile(path.join(SAMPLES, name)));

describe("detectKind", () => {
  it("trusts magic bytes over the file name", () => {
    expect(detectKind(enc("%PDF-1.7 ..."), "notes.txt", null)).toBe("pdf");
    expect(() => detectKind(enc("plain text"), "fake.pdf", null)).toThrow(UnsupportedDocumentError);
    expect(() => detectKind(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0]), "archive.zip", null)).toThrow(UnsupportedDocumentError);
  });

  it("uses the extension, then the MIME type, then sniffing", () => {
    expect(detectKind(enc("# Hi"), "a.md", null)).toBe("markdown");
    expect(detectKind(enc("hello"), "a.txt", null)).toBe("text");
    expect(detectKind(enc("hello"), null, "text/markdown; charset=utf-8")).toBe("markdown");
    expect(detectKind(enc("<!DOCTYPE html><p>x"), "page", null)).toBe("html");
  });

  it("rejects unknown binary data", () => {
    expect(() => detectKind(new Uint8Array([1, 0, 2, 3]), "blob.bin", null)).toThrow(UnsupportedDocumentError);
  });
});

describe("htmlToMarkdown", () => {
  it("keeps headings, lists and tables from the main content and drops chrome", () => {
    const html = `<html><head><title>Shipping | Help</title><style>p{}</style></head><body>
      <header><nav><a href="/">Home</a></nav></header>
      <main><h1>Shipping &amp; delivery</h1><p>We ship <strong>free</strong> in 5&ndash;8 days.</p>
      <h2>Regions</h2><ul><li>US</li><li>Canada<ul><li>Not Yukon</li></ul></li></ul>
      <table><tr><th>Option</th><th>Price</th></tr><tr><td>Express</td><td>$99</td></tr></table></main>
      <footer>Copyright</footer><script>alert(1)</script></body></html>`;
    const { title, markdown } = htmlToMarkdown(html);
    expect(title).toBe("Shipping & delivery");
    expect(markdown).toContain("# Shipping & delivery");
    expect(markdown).toContain("We ship **free** in 5–8 days.");
    expect(markdown).toContain("## Regions");
    expect(markdown).toMatch(/^- US$/m);
    expect(markdown).toMatch(/^\s+- Not Yukon$/m);
    expect(markdown).toContain("| Option | Price |");
    expect(markdown).toContain("| Express | $99 |");
    expect(markdown).not.toContain("Home");
    expect(markdown).not.toContain("Copyright");
    expect(markdown).not.toContain("alert");
  });
});

describe("textToMarkdown", () => {
  it("turns setext underlines and bullet stars into Markdown", () => {
    const md = textToMarkdown("Account help\n============\n\nResetting\n---------\n* Step one\nBody text.");
    expect(md).toBe("# Account help\n\n## Resetting\n- Step one\nBody text.");
  });
});

describe("pdfLinesToMarkdown", () => {
  it("recovers headings from font sizes, tables from column gaps and joins wrapped lines", () => {
    const lines = [
      { y: 800, size: 20, text: "Warranty Terms", page: 1 },
      { y: 770, size: 10.5, text: "This warranty covers defects in materials and work-", page: 1 },
      { y: 755, size: 10.5, text: "manship for the original owner.", page: 1 },
      { y: 720, size: 14.5, text: "Coverage periods", page: 1 },
      { y: 700, size: 9.5, text: "Part | Period", page: 1 },
      { y: 686, size: 9.5, text: "Frame | 5 years", page: 1 },
      { y: 650, size: 10.5, text: "• Keep your receipt.", page: 1 },
      { y: 30, size: 8, text: "Page 1 of 1", page: 1 },
    ];
    const md = pdfLinesToMarkdown(lines);
    expect(md).toContain("# Warranty Terms");
    expect(md).toContain("## Coverage periods");
    expect(md).toContain("workmanship for the original owner.");
    expect(md).toContain("| Part | Period |\n| --- | --- |\n| Frame | 5 years |");
    expect(md).toContain("- Keep your receipt.");
    expect(md).not.toContain("Page 1 of 1");
  });
});

describe("extractDocument on the bundled samples", () => {
  it("extracts the warranty PDF with its title and section headings", async () => {
    const result = await extractDocument({ bytes: await sample("warranty-terms.pdf"), filename: "warranty-terms.pdf", mime: null });
    expect(result.kind).toBe("pdf");
    expect(result.title).toBe("Kitebird Limited Warranty Terms");
    expect(result.markdown).toMatch(/^#{1,3} /m);
    expect(result.markdown).toContain("5 years");
  });

  it("extracts the DOCX with headings and list items", async () => {
    const result = await extractDocument({
      bytes: await sample("business-fleet-programme.docx"),
      filename: "business-fleet-programme.docx",
      mime: null,
    });
    expect(result.kind).toBe("docx");
    expect(result.markdown).toMatch(/^# /m);
    expect(result.markdown).toMatch(/^## /m);
    expect(result.markdown).toContain("15 percent");
  });

  it("extracts HTML and TXT samples", async () => {
    const html = await extractDocument({ bytes: await sample("shipping-and-delivery.html"), filename: "shipping-and-delivery.html", mime: null });
    expect(html.kind).toBe("html");
    expect(html.markdown).toMatch(/^# /m);
    const txt = await extractDocument({ bytes: await sample("account-and-sign-in.txt"), filename: "account-and-sign-in.txt", mime: null });
    expect(txt.kind).toBe("text");
    expect(txt.markdown).toMatch(/^# /m);
    expect(txt.markdown).toContain("30 minutes");
  });

  it("refuses empty documents", async () => {
    await expect(extractDocument({ bytes: enc("   \n "), filename: "empty.md", mime: null })).rejects.toThrow(UnsupportedDocumentError);
  });
});

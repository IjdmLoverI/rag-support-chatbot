/**
 * Builds the binary sample documents (two PDFs and one DOCX) for the fictional Kitebird help
 * centre from the Markdown sources in samples/src. Run with `npm run samples`; the outputs are
 * committed so a fresh clone works without running this.
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  AlignmentType,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";

type Block =
  | { kind: "heading"; level: number; text: string }
  | { kind: "para"; text: string }
  | { kind: "item"; text: string }
  | { kind: "step"; text: string }
  | { kind: "table"; rows: string[][] };

const ROOT = path.resolve(import.meta.dirname, "..");
const SRC = path.join(ROOT, "samples", "src");
const OUT = path.join(ROOT, "samples", "help-centre");

function parse(markdown: string): Block[] {
  const blocks: Block[] = [];
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ kind: "para", text: para.join(" ") });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = (lines[i] as string).trim();
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      blocks.push({ kind: "heading", level: (heading[1] as string).length, text: heading[2] as string });
    } else if (line.startsWith("|")) {
      flush();
      const rows: string[][] = [];
      while (i < lines.length && (lines[i] as string).trim().startsWith("|")) {
        const row = (lines[i] as string).trim();
        if (!/^\|\s*:?-{3,}/.test(row)) {
          rows.push(row.replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim()));
        }
        i++;
      }
      i--;
      blocks.push({ kind: "table", rows });
    } else if (/^[-*]\s+/.test(line)) {
      flush();
      blocks.push({ kind: "item", text: line.replace(/^[-*]\s+/, "") });
    } else if (/^\d{1,2}\.\s+/.test(line)) {
      flush();
      blocks.push({ kind: "step", text: line });
    } else if (!line) {
      flush();
    } else {
      para.push(line);
    }
  }
  flush();
  return blocks;
}

const plain = (s: string) => s.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1");

// ---------- PDF ----------

const PAGE = { width: 595.28, height: 841.89, margin: 56 };
const SIZES: Record<number, number> = { 1: 20, 2: 14.5, 3: 12 };
const BODY = 10.5;

class PdfWriter {
  private page!: PDFPage;
  private y = 0;
  readonly pages: PDFPage[] = [];

  constructor(
    private readonly doc: PDFDocument,
    private readonly regular: PDFFont,
    private readonly bold: PDFFont,
  ) {
    this.newPage();
  }

  private newPage() {
    this.page = this.doc.addPage([PAGE.width, PAGE.height]);
    this.pages.push(this.page);
    this.y = PAGE.height - PAGE.margin;
  }

  private ensure(space: number) {
    if (this.y - space < PAGE.margin + 20) this.newPage();
  }

  safe(text: string, font: PDFFont): string {
    let out = "";
    for (const ch of plain(text)) {
      try {
        font.encodeText(ch);
        out += ch;
      } catch {
        out += ch === "≥" ? ">=" : ch === "≤" ? "<=" : ch === "→" ? "->" : "-";
      }
    }
    return out;
  }

  private wrap(text: string, font: PDFFont, size: number, width: number): string[] {
    const words = this.safe(text, font).split(/\s+/).filter(Boolean);
    const lines: string[] = [];
    let line = "";
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) > width && line) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    if (line) lines.push(line);
    return lines;
  }

  text(text: string, { font = this.regular, size = BODY, indent = 0, gapAfter = 6, color = rgb(0.1, 0.12, 0.14) } = {}) {
    const width = PAGE.width - PAGE.margin * 2 - indent;
    for (const line of this.wrap(text, font, size, width)) {
      this.ensure(size * 1.45);
      this.y -= size * 1.45;
      this.page.drawText(line, { x: PAGE.margin + indent, y: this.y, size, font, color });
    }
    this.y -= gapAfter;
  }

  heading(level: number, text: string) {
    const size = SIZES[level] ?? 12;
    this.ensure(size * 3);
    this.y -= level === 1 ? 4 : 10;
    this.text(text, { font: this.bold, size, gapAfter: level === 1 ? 10 : 4, color: rgb(0.03, 0.33, 0.31) });
  }

  bullet(text: string) {
    const width = PAGE.width - PAGE.margin * 2 - 16;
    const lines = this.wrap(text, this.regular, BODY, width);
    lines.forEach((line, i) => {
      this.ensure(BODY * 1.45);
      this.y -= BODY * 1.45;
      if (i === 0) this.page.drawText("•", { x: PAGE.margin + 2, y: this.y, size: BODY, font: this.regular });
      this.page.drawText(line, { x: PAGE.margin + 16, y: this.y, size: BODY, font: this.regular });
    });
    this.y -= 3;
  }

  table(rows: string[][]) {
    const columns = Math.max(...rows.map((r) => r.length));
    const width = PAGE.width - PAGE.margin * 2;
    // Columns are sized by their longest cell so most rows fit on one line.
    const weights = Array.from({ length: columns }, (_, c) => Math.max(10, ...rows.map((r) => (r[c] ?? "").length)));
    const total = weights.reduce((a, b) => a + b, 0);
    const widths = weights.map((w) => (w / total) * width);
    const lefts = widths.map((_, c) => widths.slice(0, c).reduce((a, b) => a + b, 0));
    rows.forEach((row, r) => {
      const font = r === 0 ? this.bold : this.regular;
      const cells = row.map((c, i) => this.wrap(c, font, 9.5, (widths[i] ?? 100) - 14));
      const height = Math.max(...cells.map((c) => c.length)) * 9.5 * 1.4 + 6;
      this.ensure(height);
      const top = this.y;
      cells.forEach((lines, c) => {
        lines.forEach((line, l) => {
          this.page.drawText(line, {
            x: PAGE.margin + (lefts[c] ?? 0) + 4,
            y: top - 9.5 * 1.4 * (l + 1),
            size: 9.5,
            font,
          });
        });
      });
      this.y = top - height;
      this.page.drawLine({
        start: { x: PAGE.margin, y: this.y + 2 },
        end: { x: PAGE.margin + width, y: this.y + 2 },
        thickness: 0.5,
        color: rgb(0.78, 0.8, 0.82),
      });
    });
    this.y -= 8;
  }
}

async function buildPdf(source: string, output: string, title: string) {
  const blocks = parse(await readFile(path.join(SRC, source), "utf8"));
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setAuthor("Kitebird (fictional demo company)");
  doc.setSubject("Sample help-centre document for the RAG support chatbot demo");
  doc.setCreationDate(new Date("2026-10-01T00:00:00Z"));
  doc.setModificationDate(new Date("2026-10-01T00:00:00Z"));
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const w = new PdfWriter(doc, regular, bold);
  for (const b of blocks) {
    if (b.kind === "heading") w.heading(b.level, b.text);
    else if (b.kind === "para") w.text(b.text);
    else if (b.kind === "item") w.bullet(b.text);
    else if (b.kind === "step") w.text(b.text, { indent: 4, gapAfter: 2 });
    else w.table(b.rows);
  }
  w.pages.forEach((page, i) => {
    page.drawText(`Page ${i + 1} of ${w.pages.length}`, {
      x: PAGE.width - PAGE.margin - 60,
      y: 30,
      size: 8,
      font: regular,
      color: rgb(0.45, 0.47, 0.5),
    });
  });
  await writeFile(path.join(OUT, output), await doc.save({ useObjectStreams: false }));
  console.log(`wrote ${output} (${w.pages.length} pages)`);
}

// ---------- DOCX ----------

const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3];

async function buildDocx(source: string, output: string, title: string) {
  const blocks = parse(await readFile(path.join(SRC, source), "utf8"));
  const children: (Paragraph | Table)[] = blocks.map((b) => {
    if (b.kind === "heading") return new Paragraph({ text: plain(b.text), heading: HEADINGS[b.level - 1] });
    if (b.kind === "item") return new Paragraph({ text: plain(b.text), bullet: { level: 0 } });
    if (b.kind === "para") return new Paragraph({ children: [new TextRun(plain(b.text))], spacing: { after: 120 } });
    if (b.kind === "step") return new Paragraph({ children: [new TextRun(plain(b.text))], indent: { left: 360 } });
    return new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: b.rows.map(
        (row, r) =>
          new TableRow({
            tableHeader: r === 0,
            children: row.map(
              (cell) =>
                new TableCell({
                  children: [new Paragraph({ children: [new TextRun({ text: plain(cell), bold: r === 0 })], alignment: AlignmentType.LEFT })],
                }),
            ),
          }),
      ),
    });
  });
  const doc = new Document({
    title,
    creator: "Kitebird (fictional demo company)",
    description: "Sample help-centre document for the RAG support chatbot demo",
    sections: [{ children }],
  });
  await writeFile(path.join(OUT, output), await Packer.toBuffer(doc));
  console.log(`wrote ${output}`);
}

await buildPdf("warranty-terms.md", "warranty-terms.pdf", "Kitebird Warranty Terms");
await buildPdf("glide-quick-start-guide.md", "glide-quick-start-guide.pdf", "Kitebird Glide Quick Start Guide");
await buildDocx("business-fleet-programme.md", "business-fleet-programme.docx", "Kitebird for Business: Fleet Programme");

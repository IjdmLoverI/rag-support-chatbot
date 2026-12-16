import { getDocumentProxy } from "unpdf";

interface Piece {
  str: string;
  x: number;
  y: number;
  width: number;
  size: number;
}

interface Line {
  y: number;
  size: number;
  text: string;
  page: number;
}

const FOOTER = /^(page\s+\d+(\s+of\s+\d+)?|\d{1,3})$/i;

function isTextItem(item: unknown): item is { str: string; transform: number[]; width: number; height: number } {
  return typeof item === "object" && item !== null && "str" in item && "transform" in item;
}

function buildLines(pieces: Piece[], page: number): Line[] {
  const sorted = [...pieces].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: Piece[][] = [];
  for (const p of sorted) {
    const row = rows[rows.length - 1];
    const anchor = row?.[0];
    if (row && anchor && Math.abs(anchor.y - p.y) <= Math.max(anchor.size, p.size) * 0.4) row.push(p);
    else rows.push([p]);
  }
  return rows.map((row) => {
    row.sort((a, b) => a.x - b.x);
    let text = "";
    let end = Number.NEGATIVE_INFINITY;
    const size = Math.max(...row.map((p) => p.size));
    for (const p of row) {
      if (!text) text = p.str;
      // A wide horizontal gap means a new table column.
      else if (p.x - end > size * 1.5) text += ` | ${p.str}`;
      else text += /^\s/.test(p.str) || /\s$/.test(text) ? p.str : ` ${p.str}`;
      end = p.x + p.width;
    }
    return { y: row[0]?.y ?? 0, size, text: text.replace(/\s+/g, " ").trim(), page };
  });
}

function dominantSize(lines: Line[]): number {
  const weight = new Map<number, number>();
  for (const l of lines) {
    const key = Math.round(l.size * 2) / 2;
    weight.set(key, (weight.get(key) ?? 0) + l.text.length);
  }
  let best = 10;
  let bestWeight = -1;
  for (const [size, w] of weight) {
    if (w > bestWeight) {
      best = size;
      bestWeight = w;
    }
  }
  return best;
}

/**
 * Rebuilds document structure from positioned PDF text: larger fonts become headings (ranked by
 * size), wide gaps inside a line become table columns, and vertical gaps split paragraphs.
 */
export function pdfLinesToMarkdown(lines: Line[]): string {
  const content = lines.filter((l) => l.text && !FOOTER.test(l.text));
  if (!content.length) return "";
  const body = dominantSize(content);
  const headingSizes = [...new Set(content.map((l) => Math.round(l.size * 2) / 2))]
    .filter((s) => s > body * 1.12)
    .sort((a, b) => b - a);
  const levelOf = (size: number) => {
    const idx = headingSizes.indexOf(Math.round(size * 2) / 2);
    return idx === -1 ? 0 : Math.min(idx + 1, 4);
  };

  const out: string[] = [];
  let prev: Line | null = null;
  let prevKind: "heading" | "para" | "item" | "table" | null = null;
  let tableOpen = false;

  for (const line of content) {
    const level = levelOf(line.size);
    const gap = prev && prev.page === line.page ? prev.y - line.y : Number.POSITIVE_INFINITY;

    if (level > 0) {
      if (prevKind === "heading" && prev && levelOf(prev.size) === level && gap < line.size * 1.6) {
        out[out.length - 1] += ` ${line.text}`;
      } else {
        out.push("", `${"#".repeat(level)} ${line.text}`, "");
      }
      tableOpen = false;
      prevKind = "heading";
    } else if (line.text.includes(" | ")) {
      const row = `| ${line.text} |`;
      if (!tableOpen) {
        const columns = line.text.split(" | ").length;
        out.push("", row, `| ${Array(columns).fill("---").join(" | ")} |`);
        tableOpen = true;
      } else {
        out.push(row);
      }
      prevKind = "table";
    } else if (/^[•▪●*-]\s+/.test(line.text) || /^\d{1,2}[.)]\s+/.test(line.text)) {
      if (tableOpen) out.push("");
      tableOpen = false;
      // Bullets lose their glyph; numbered steps keep their number.
      out.push(`- ${line.text.replace(/^[•▪●*-]\s+/, "")}`);
      prevKind = "item";
    } else {
      if (tableOpen) out.push("");
      tableOpen = false;
      const continues =
        (prevKind === "para" || prevKind === "item") && gap < line.size * 1.75 && prev !== null;
      if (continues) {
        const last = out[out.length - 1] ?? "";
        out[out.length - 1] = /[a-z]-$/.test(last) && /^[a-z]/.test(line.text)
          ? `${last.slice(0, -1)}${line.text}`
          : `${last} ${line.text}`;
        // Keep the item/para kind of the line being continued.
      } else {
        if (prevKind && prevKind !== "heading") out.push("");
        out.push(line.text);
        prevKind = "para";
      }
    }
    prev = line;
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export interface PdfExtraction {
  title: string | null;
  markdown: string;
  pages: number;
}

export async function extractPdf(bytes: Uint8Array): Promise<PdfExtraction> {
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  try {
    const lines: Line[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const content = await page.getTextContent();
      const pieces: Piece[] = [];
      for (const item of content.items) {
        if (!isTextItem(item) || !item.str.trim()) continue;
        const [a = 0, b = 0, c = 0, d = 0, x = 0, y = 0] = item.transform;
        pieces.push({
          str: item.str,
          x,
          y,
          width: item.width,
          size: Math.hypot(c, d) || Math.hypot(a, b) || item.height,
        });
      }
      lines.push(...buildLines(pieces, n));
    }
    let title: string | null = null;
    try {
      const meta = await pdf.getMetadata();
      const info = meta.info as { Title?: unknown } | undefined;
      if (typeof info?.Title === "string" && info.Title.trim()) title = info.Title.trim();
    } catch {
      // Metadata is optional.
    }
    const markdown = pdfLinesToMarkdown(lines);
    // The visible H1 beats metadata, which is often stale or set by a template.
    return { title: /^# (.+)$/m.exec(markdown)?.[1] ?? title, markdown, pages: pdf.numPages };
  } finally {
    await pdf.cleanup().catch(() => undefined);
  }
}

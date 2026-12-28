import { HTMLElement, NodeType, parse, type Node } from "node-html-parser";

const DROP = new Set([
  "script",
  "style",
  "noscript",
  "template",
  "svg",
  "canvas",
  "iframe",
  "nav",
  "header",
  "footer",
  "aside",
  "form",
  "button",
  "select",
]);

const BLOCK = new Set([
  "p",
  "div",
  "section",
  "article",
  "main",
  "blockquote",
  "figure",
  "figcaption",
  "dl",
  "dt",
  "dd",
  "address",
  "details",
  "summary",
  "body",
  "html",
]);

// Every row is padded to the width of the widest one, so a small page can describe a huge table.
const MAX_TABLE_COLUMNS = 50;
const MAX_TABLE_CELLS = 200_000;

export class TableTooLargeError extends Error {}

const squash = (text: string) => text.replace(/\s+/g, " ").trim();

function tag(node: Node): string {
  return node instanceof HTMLElement ? (node.rawTagName ?? "").toLowerCase() : "";
}

function inlineText(node: Node): string {
  if (node.nodeType === NodeType.TEXT_NODE) return node.text;
  if (!(node instanceof HTMLElement)) return "";
  const name = tag(node);
  if (DROP.has(name)) return "";
  if (name === "br") return " ";
  const inner = node.childNodes.map(inlineText).join("");
  if (name === "strong" || name === "b") return squash(inner) ? `**${squash(inner)}**` : "";
  return inner;
}

function tableToMarkdown(table: HTMLElement): string {
  const rows = table.querySelectorAll("tr").map((tr) =>
    tr.childNodes
      .filter((c): c is HTMLElement => c instanceof HTMLElement && ["td", "th"].includes(tag(c)))
      .map((cell) => squash(inlineText(cell)).replace(/\|/g, "/")),
  );
  const nonEmpty = rows.filter((r) => r.length);
  if (!nonEmpty.length) return "";
  const width = Math.min(MAX_TABLE_COLUMNS, nonEmpty.reduce((max, r) => Math.max(max, r.length), 0));
  if (width * nonEmpty.length > MAX_TABLE_CELLS) throw new TableTooLargeError("A table in this document is too large.");
  const line = (cells: string[]) =>
    `| ${Array.from({ length: width }, (_, i) => cells[i] ?? "").join(" | ")} |`;
  const [head, ...body] = nonEmpty as [string[], ...string[][]];
  return [line(head), `| ${Array(width).fill("---").join(" | ")} |`, ...body.map(line)].join("\n");
}

function walk(node: Node, out: string[], listDepth = 0): void {
  if (node.nodeType === NodeType.TEXT_NODE) {
    const text = squash(node.text);
    if (text) out.push(text);
    return;
  }
  if (!(node instanceof HTMLElement)) return;
  const name = tag(node);
  if (DROP.has(name)) return;

  const heading = /^h([1-6])$/.exec(name);
  if (heading) {
    const text = squash(inlineText(node));
    if (text) out.push(`\n${"#".repeat(Number(heading[1]))} ${text}\n`);
    return;
  }
  if (name === "table") {
    const md = tableToMarkdown(node);
    if (md) out.push(`\n${md}\n`);
    return;
  }
  if (name === "pre") {
    out.push(`\n\`\`\`\n${node.text.trim()}\n\`\`\`\n`);
    return;
  }
  if (name === "ul" || name === "ol") {
    out.push("\n");
    for (const child of node.childNodes) walk(child, out, listDepth + 1);
    out.push("\n");
    return;
  }
  if (name === "li") {
    const own = node.childNodes.filter((c) => !["ul", "ol"].includes(tag(c)));
    const text = squash(own.map(inlineText).join(""));
    if (text) out.push(`${"  ".repeat(Math.max(0, listDepth - 1))}- ${text}\n`);
    for (const child of node.childNodes) if (["ul", "ol"].includes(tag(child))) walk(child, out, listDepth);
    return;
  }
  if (BLOCK.has(name)) {
    const hasBlockChildren = node.childNodes.some((c) => {
      const t = tag(c);
      return BLOCK.has(t) || /^h[1-6]$/.test(t) || ["ul", "ol", "table", "pre"].includes(t);
    });
    if (!hasBlockChildren) {
      const text = squash(inlineText(node));
      if (text) out.push(`\n${text}\n`);
      return;
    }
    out.push("\n");
    for (const child of node.childNodes) walk(child, out, listDepth);
    out.push("\n");
    return;
  }
  const text = squash(inlineText(node));
  if (text) out.push(text);
}

export interface HtmlExtraction {
  title: string | null;
  markdown: string;
}

/** Converts an HTML page into heading-structured Markdown, keeping only the main content. */
export function htmlToMarkdown(html: string): HtmlExtraction {
  const root = parse(html, { comment: false, blockTextElements: { script: false, style: false, pre: true } });
  const title = squash(root.querySelector("title")?.text ?? "") || null;
  const main = root.querySelector("main") ?? root.querySelector("article") ?? root.querySelector("body") ?? root;
  const out: string[] = [];
  walk(main, out);
  const markdown = out
    .join(" ")
    .split("\n")
    // join(" ") leaves one stray space at the start of most lines; list items keep their nesting.
    .map((l) => (/^\s*- /.test(l) ? l.replace(/^ /, "").trimEnd() : l.trim()))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const h1 = /^# (.+)$/m.exec(markdown)?.[1] ?? null;
  return { title: h1 ?? title, markdown };
}

import { countWords } from "@/lib/search/tokenize";

export interface ChunkOptions {
  /** Upper bound per chunk, in whitespace words (an English word is roughly 1.3 model tokens). */
  maxWords: number;
  /** Words repeated from the end of one window at the start of the next. */
  overlapWords: number;
  /** Sections shorter than this are folded into the subsection that follows them. */
  minWords: number;
}

export const DEFAULT_CHUNK_OPTIONS: ChunkOptions = {
  maxWords: 180,
  overlapWords: 36,
  minWords: 24,
};

export interface Chunk {
  ordinal: number;
  headingPath: string[];
  text: string;
  /** Words, not model tokens; the name follows the database column. */
  tokenCount: number;
}

type BlockKind = "para" | "item" | "table" | "code";

interface Block {
  kind: BlockKind;
  text: string;
  words: number;
  overlap?: boolean;
}

export interface Section {
  path: string[];
  blocks: Block[];
}

const HEADING = /^(#{1,6})\s+(\S.*)$/;
const FENCE = /^\s*(```|~~~)/;
const TABLE_LINE = /^\s*\|/;
const LIST_ITEM = /^\s*([-*+]|\d+[.)])\s+(.*)$/;

function block(kind: BlockKind, text: string): Block {
  return { kind, text, words: countWords(text) };
}

/** "Title ##" -> "Title". By hand, because a pattern for this gets very slow on long lines. */
function trimClosingHashes(title: string): string {
  let end = title.trimEnd().length;
  while (end > 0 && title[end - 1] === "#") end--;
  return title.slice(0, end).trimEnd();
}

/** Removes inline Markdown that only adds noise to retrieval: links, images, code ticks. */
export function cleanInline(text: string): string {
  return text
    .replace(/!\[[^\]]{0,500}\]\([^)]{0,2000}\)/g, "")
    .replace(/\[([^\]]{1,500})\]\([^)]{0,2000}\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/[ \t]+/g, " ")
    .trim();
}

/** Splits Markdown into sections keyed by their full heading path. */
export function parseSections(markdown: string): Section[] {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const sections: Section[] = [];
  const stack: { level: number; title: string }[] = [];
  let current: Section = { path: [], blocks: [] };
  let paragraph: string[] = [];

  const flushParagraph = () => {
    if (paragraph.length) {
      const text = cleanInline(paragraph.join(" "));
      if (text) current.blocks.push(block("para", text));
      paragraph = [];
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] as string;

    if (FENCE.test(line)) {
      flushParagraph();
      const body: string[] = [];
      i++;
      while (i < lines.length && !FENCE.test(lines[i] as string)) body.push(lines[i++] as string);
      if (body.length) current.blocks.push(block("code", body.join("\n")));
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      flushParagraph();
      if (current.blocks.length) sections.push(current);
      const level = (heading[1] as string).length;
      while (stack.length && (stack[stack.length - 1] as { level: number }).level >= level) stack.pop();
      stack.push({ level, title: cleanInline(trimClosingHashes(heading[2] as string)) });
      current = { path: stack.map((s) => s.title), blocks: [] };
      continue;
    }

    if (!line.trim()) {
      flushParagraph();
      continue;
    }

    if (TABLE_LINE.test(line)) {
      flushParagraph();
      const rows: string[] = [];
      while (i < lines.length && TABLE_LINE.test(lines[i] as string)) rows.push((lines[i++] as string).trim());
      i--;
      current.blocks.push(block("table", rows.map(cleanInline).join("\n")));
      continue;
    }

    const item = LIST_ITEM.exec(line);
    if (item) {
      flushParagraph();
      const parts = [item[2] as string];
      while (
        i + 1 < lines.length &&
        (lines[i + 1] as string).trim() &&
        /^\s{2,}\S/.test(lines[i + 1] as string) &&
        !LIST_ITEM.test(lines[i + 1] as string)
      ) {
        parts.push((lines[++i] as string).trim());
      }
      const text = cleanInline(parts.join(" "));
      if (text) current.blocks.push(block("item", `- ${text}`));
      continue;
    }

    paragraph.push(line.trim());
  }
  flushParagraph();
  if (current.blocks.length) sections.push(current);
  return sections;
}

const ABBREVIATION = /\b(e\.g|i\.e|approx|etc|vs|no|min|max)\.$/i;

export function splitSentences(text: string): string[] {
  const rough = text.split(/(?<=[.!?])\s+(?=["'(\[]?[A-Z0-9$])/);
  const out: string[] = [];
  for (const piece of rough) {
    const prev = out[out.length - 1];
    if (prev !== undefined && ABBREVIATION.test(prev)) out[out.length - 1] = `${prev} ${piece}`;
    else out.push(piece);
  }
  return out.map((s) => s.trim()).filter(Boolean);
}

function splitOversized(b: Block, max: number): Block[] {
  if (b.words <= max) return [b];
  if (b.kind === "table" || b.kind === "code") {
    const rows = b.text.split("\n");
    const header = b.kind === "table" ? rows.slice(0, 2) : [];
    const body = b.kind === "table" ? rows.slice(2) : rows;
    return groupPieces(body, max - countWords(header.join(" "))).map((group) =>
      block(b.kind, [...header, ...group].join("\n")),
    );
  }
  const prefix = b.kind === "item" ? "- " : "";
  const sentences = splitSentences(b.text.replace(/^- /, ""));
  return groupPieces(sentences, max).map((group) => block(b.kind, prefix + group.join(" ")));
}

/** Greedily packs pieces into groups under `max` words; a single huge piece is hard-split by words. */
function groupPieces(pieces: string[], max: number): string[][] {
  const limit = Math.max(8, max);
  const groups: string[][] = [];
  let group: string[] = [];
  let size = 0;
  for (const piece of pieces) {
    const words = countWords(piece);
    if (words > limit) {
      if (group.length) groups.push(group);
      const all = piece.split(/\s+/);
      for (let i = 0; i < all.length; i += limit) groups.push([all.slice(i, i + limit).join(" ")]);
      group = [];
      size = 0;
      continue;
    }
    if (group.length && size + words > limit) {
      groups.push(group);
      group = [];
      size = 0;
    }
    group.push(piece);
    size += words;
  }
  if (group.length) groups.push(group);
  return groups;
}

function joinBlocks(blocks: Block[]): string {
  let out = "";
  blocks.forEach((b, i) => {
    if (i > 0) {
      const prev = blocks[i - 1] as Block;
      out += prev.kind === "item" && b.kind === "item" ? "\n" : "\n\n";
    }
    out += b.text;
  });
  return out;
}

function overlapTail(blocks: Block[], overlap: number): Block[] {
  if (overlap <= 0) return [];
  const tail: Block[] = [];
  let size = 0;
  for (let i = blocks.length - 1; i >= 0; i--) {
    const b = blocks[i] as Block;
    if (size + b.words > overlap) break;
    tail.unshift({ ...b, overlap: true });
    size += b.words;
  }
  if (tail.length) return tail;

  // The last block alone is bigger than the overlap: carry its closing sentences instead.
  const last = blocks[blocks.length - 1];
  if (!last || last.kind === "table" || last.kind === "code") return [];
  const sentences = splitSentences(last.text.replace(/^- /, ""));
  const picked: string[] = [];
  for (let i = sentences.length - 1; i >= 0; i--) {
    const s = sentences[i] as string;
    if (size + countWords(s) > overlap) break;
    picked.unshift(s);
    size += countWords(s);
  }
  return picked.length ? [{ ...block("para", picked.join(" ")), overlap: true }] : [];
}

function mergeShortSections(sections: Section[], minWords: number): Section[] {
  const out: Section[] = [];
  for (let i = 0; i < sections.length; i++) {
    const section = sections[i] as Section;
    const next = sections[i + 1];
    const size = section.blocks.reduce((n, b) => n + b.words, 0);
    const nextIsChild =
      next !== undefined &&
      next.path.length > section.path.length &&
      section.path.every((title, idx) => next.path[idx] === title);
    if (size < minWords && nextIsChild) {
      sections[i + 1] = { path: next.path, blocks: [...section.blocks, ...next.blocks] };
      continue;
    }
    out.push(section);
  }
  return out;
}

/**
 * Heading-aware chunking: every chunk stays inside one section and carries that section's
 * heading path; long sections are packed into windows that overlap by a few sentences.
 */
export function chunkMarkdown(markdown: string, options: Partial<ChunkOptions> = {}): Chunk[] {
  const opts = { ...DEFAULT_CHUNK_OPTIONS, ...options };
  const sections = mergeShortSections(parseSections(markdown), opts.minWords);
  const chunks: Chunk[] = [];

  for (const section of sections) {
    const units = section.blocks.flatMap((b) => splitOversized(b, opts.maxWords));
    let window: Block[] = [];
    let size = 0;

    const emit = () => {
      if (!window.some((b) => !b.overlap)) return;
      const text = joinBlocks(window);
      chunks.push({
        ordinal: chunks.length,
        headingPath: section.path,
        text,
        tokenCount: countWords(text),
      });
    };

    for (const unit of units) {
      if (window.length && size + unit.words > opts.maxWords) {
        emit();
        window = overlapTail(window, opts.overlapWords);
        size = window.reduce((n, b) => n + b.words, 0);
        if (size + unit.words > opts.maxWords) {
          window = [];
          size = 0;
        }
      }
      window.push(unit);
      size += unit.words;
    }
    emit();
  }
  return chunks;
}

import path from "node:path";
import type { DocumentKind } from "@/lib/db/types";
import { htmlToMarkdown } from "@/lib/ingest/extract/html";
import { extractPdf } from "@/lib/ingest/extract/pdf";
import { assertUnpackedSize, ZipTooLargeError } from "@/lib/ingest/extract/zip";
import { decodeText, stripFrontMatter, textToMarkdown } from "@/lib/ingest/extract/text";

export class UnsupportedDocumentError extends Error {}

/** A 100 KB .docx can unpack to a gigabyte, and its XML takes far more memory once parsed. */
const DOCX_LIMITS = { total: 50_000_000, xml: 10_000_000 };

export interface Extraction {
  kind: DocumentKind;
  title: string;
  markdown: string;
}

export const ACCEPTED_EXTENSIONS = [".pdf", ".md", ".markdown", ".html", ".htm", ".txt", ".docx"] as const;

const MIME_KIND: Record<string, DocumentKind> = {
  "application/pdf": "pdf",
  "text/markdown": "markdown",
  "text/x-markdown": "markdown",
  "text/html": "html",
  "application/xhtml+xml": "html",
  "text/plain": "text",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
};

const startsWith = (bytes: Uint8Array, signature: number[]) => signature.every((b, i) => bytes[i] === b);

/**
 * Decides the document type from magic bytes first, then the extension, then the MIME type, so a
 * renamed file cannot smuggle one format in as another.
 */
export function detectKind(bytes: Uint8Array, filename: string | null, mime: string | null): DocumentKind {
  const ext = path.extname(filename ?? "").toLowerCase();
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "pdf";
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) {
    if (ext === ".docx" || mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
      return "docx";
    }
    throw new UnsupportedDocumentError("Zip archives other than .docx are not supported.");
  }
  if (ext === ".pdf" || ext === ".docx") {
    throw new UnsupportedDocumentError(`The file is named ${ext} but its contents do not match.`);
  }
  if (bytes.includes(0)) throw new UnsupportedDocumentError("Binary files are not supported.");
  if (ext === ".md" || ext === ".markdown") return "markdown";
  if (ext === ".html" || ext === ".htm") return "html";
  if (ext === ".txt") return "text";
  const base = (mime ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  const fromMime = MIME_KIND[base];
  if (fromMime && fromMime !== "pdf" && fromMime !== "docx") return fromMime;
  const head = decodeText(bytes.slice(0, 512)).trimStart().toLowerCase();
  if (head.startsWith("<!doctype html") || head.startsWith("<html")) return "html";
  throw new UnsupportedDocumentError("Supported formats: PDF, Markdown, HTML, TXT and DOCX.");
}

function titleFromFilename(filename: string | null): string {
  const base = path.basename(filename ?? "Untitled", path.extname(filename ?? ""));
  const words = base.replace(/[-_]+/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "Untitled";
}

async function docxToHtml(bytes: Uint8Array): Promise<string> {
  try {
    assertUnpackedSize(bytes, DOCX_LIMITS);
  } catch (error) {
    throw new UnsupportedDocumentError(
      error instanceof ZipTooLargeError ? "The document is too large when unpacked. Split it into smaller ones." : "The .docx file is damaged.",
    );
  }
  const mammoth = await import("mammoth");
  const result = await mammoth.convertToHtml({ buffer: Buffer.from(bytes) });
  return result.value;
}

export async function extractDocument(input: {
  bytes: Uint8Array;
  filename: string | null;
  mime: string | null;
}): Promise<Extraction> {
  const kind = detectKind(input.bytes, input.filename, input.mime);
  const fallbackTitle = titleFromFilename(input.filename);
  let title: string | null = null;
  let markdown: string;

  switch (kind) {
    case "pdf": {
      const pdf = await extractPdf(input.bytes);
      ({ title, markdown } = pdf);
      break;
    }
    case "docx": {
      const html = await docxToHtml(input.bytes);
      ({ title, markdown } = htmlToMarkdown(`<html><body>${html}</body></html>`));
      break;
    }
    case "html":
      ({ title, markdown } = htmlToMarkdown(decodeText(input.bytes)));
      break;
    case "markdown": {
      const fm = stripFrontMatter(decodeText(input.bytes));
      markdown = fm.body;
      title = fm.title ?? /^# (.+)$/m.exec(markdown)?.[1]?.trim() ?? null;
      break;
    }
    case "text":
      markdown = textToMarkdown(decodeText(input.bytes));
      title = /^# (.+)$/m.exec(markdown)?.[1]?.trim() ?? null;
      break;
  }

  if (!markdown.trim()) throw new UnsupportedDocumentError("No readable text was found in the document.");
  return { kind, title: (title ?? fallbackTitle).slice(0, 200), markdown };
}

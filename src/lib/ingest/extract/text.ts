export function decodeText(bytes: Uint8Array): string {
  return new TextDecoder("utf-8").decode(bytes).replace(/^\ufeff/, "").replace(/\r\n?/g, "\n");
}

/** Markdown front matter is metadata, not content; its `title` is kept. */
export function stripFrontMatter(markdown: string): { title: string | null; body: string } {
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(markdown);
  if (!match) return { title: null, body: markdown };
  const title = /^title:(.*)$/m.exec(match[1] ?? "")?.[1]?.trim().replace(/^["']|["']$/g, "") || null;
  return { title, body: markdown.slice(match[0].length) };
}

const ALL_CAPS_HEADING = /^[A-Z0-9][A-Z0-9 &/,'()-]{2,60}$/;

/**
 * Plain text has no markup, so headings are inferred: setext underlines (=== / ---) and short
 * ALL-CAPS lines become Markdown headings; everything else passes through.
 */
export function textToMarkdown(text: string): string {
  const lines = text.split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = (lines[i] as string).trimEnd();
    const next = (lines[i + 1] ?? "").trim();
    if (line.trim() && /^={3,}$/.test(next)) {
      out.push(`# ${line.trim()}`);
      i++;
    } else if (line.trim() && /^-{3,}$/.test(next)) {
      out.push(`## ${line.trim()}`);
      i++;
    } else if (ALL_CAPS_HEADING.test(line.trim()) && /[A-Z]{3}/.test(line) && !/[.!?:]$/.test(line.trim())) {
      out.push(`## ${line.trim().charAt(0)}${line.trim().slice(1).toLowerCase()}`);
    } else {
      out.push(line.replace(/^(\s*)\*\s+/, "$1- "));
    }
  }
  return out.join("\n");
}

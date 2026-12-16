const dateTime = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

const dayOnly = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export function formatDateTime(iso: string): string {
  return `${dateTime.format(new Date(iso))} UTC`;
}

export function formatDay(isoDay: string): string {
  return dayOnly.format(new Date(`${isoDay}T00:00:00Z`));
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function percent(part: number, whole: number): string {
  if (!whole) return "–";
  return `${Math.round((part / whole) * 100)}%`;
}

export function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/**
 * Markdown as readable plain text, for places that do not render it (notifications, snippets):
 * no bold markers or heading hashes, table rows as "cell · cell" lines, list items kept on lines
 * of their own.
 */
export function plainText(markdown: string): string {
  return markdown
    .split("\n")
    .filter((line) => !/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(line))
    .map((line) => {
      let out = line;
      if (/^\s*\|.*\|\s*$/.test(out)) {
        out = out
          .replace(/^\s*\|\s*|\s*\|\s*$/g, "")
          .split(/\s*\|\s*/)
          .join(" · ");
      }
      return out
        .replace(/^\s{0,3}#{1,6}\s+/, "")
        .replace(/(\*\*|__)(\S(?:.*?\S)?)\1/g, "$2")
        .replace(/`([^`\n]+)`/g, "$1")
        .replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, "$1")
        .trimEnd();
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Link to a cited passage. The document id lets the source page fall back to the document when
 * the passage itself changed after the answer was written.
 */
export function sourceHref(chunkId: string, documentId?: string | null): string {
  const path = `/sources/${encodeURIComponent(chunkId)}`;
  return documentId ? `${path}?doc=${encodeURIComponent(documentId)}` : path;
}

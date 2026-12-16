export interface ParsedCitations {
  /** Passage numbers in order of first use, only those that exist. */
  used: number[];
  /** Answer text with out-of-range markers removed and whitespace tidied. */
  text: string;
}

// Matches [1], [1, 2], [1,2,3], [2-4] and [1][3] (each bracket on its own).
const MARKER = /\[(\d{1,2}(?:\s*[,–-]\s*\d{1,2})*)\]/g;

function expand(group: string): number[] {
  const out: number[] = [];
  for (const part of group.split(",")) {
    const range = part.split(/[–-]/).map((p) => Number.parseInt(p.trim(), 10));
    if (range.length === 2 && range.every(Number.isFinite)) {
      const [a, b] = range as [number, number];
      if (b >= a && b - a < 10) for (let n = a; n <= b; n++) out.push(n);
    } else if (Number.isFinite(range[0])) {
      out.push(range[0] as number);
    }
  }
  return out;
}

/** Validates numbered citation markers against the number of passages the model was given. */
export function parseCitations(answer: string, passageCount: number): ParsedCitations {
  const used: number[] = [];
  const text = answer
    .replace(MARKER, (_match, group: string) => {
      const valid = expand(group).filter((n) => n >= 1 && n <= passageCount);
      for (const n of valid) if (!used.includes(n)) used.push(n);
      return valid.length ? valid.map((n) => `[${n}]`).join("") : "";
    })
    .replace(/[ \t]+([.,;:!?])/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
  return { used, text };
}

/** Splits text into plain runs and citation numbers, for renderers. */
export function splitCitationMarkers(text: string): (string | number)[] {
  const parts: (string | number)[] = [];
  let last = 0;
  for (const match of text.matchAll(/\[(\d{1,2})\]/g)) {
    const index = match.index ?? 0;
    if (index > last) parts.push(text.slice(last, index));
    parts.push(Number(match[1]));
    last = index + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

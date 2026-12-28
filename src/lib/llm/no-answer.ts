import { NO_ANSWER_PREFIX } from "@/lib/llm/prompt";

const WORD = NO_ANSWER_PREFIX.replace(":", "");
// Models also write the marker in bold or without the colon.
const LEADING = new RegExp(`^[\\s*_]*${WORD}[\\s*_:]*`);
const ANYWHERE = new RegExp(`[*_]*\\b${WORD}\\b[*_:]*\\s*`, "g");

export interface ParsedReply {
  declined: boolean;
  /** The reply without the marker. */
  text: string;
}

/**
 * Tells a decline from an answer by the start of the reply. While the reply is still streaming
 * (`complete` false) it returns null for as long as the text could still turn into the marker, so
 * the visitor never sees half of it.
 */
export function readReplyStart(text: string, complete: boolean): ParsedReply | null {
  const marker = LEADING.exec(text);
  if (marker) {
    const rest = text.slice(marker[0].length);
    return rest || complete ? { declined: true, text: rest } : null;
  }
  if (!complete && WORD.startsWith(text.replace(/^[\s*_]+/, ""))) return null;
  return { declined: false, text };
}

/** A finished reply: also catches a decline that opens with a sentence of its own before the marker. */
export function readReply(text: string): ParsedReply {
  const rest = text.replace(ANYWHERE, "");
  return { declined: rest !== text, text: rest };
}

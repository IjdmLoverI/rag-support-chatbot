import { splitSentences } from "@/lib/ingest/chunker";

/**
 * Heuristics for text that addresses the model instead of the customer. This is a second line
 * of defence only: the prompt already fences retrieved passages off as untrusted data, and
 * these patterns catch the obvious attempts so admins can see and remove them.
 */
const PATTERNS: { name: string; re: RegExp; unless?: RegExp }[] = [
  {
    name: "override-instructions",
    re: /\b(ignore|disregard|forget|override)\b[^.]{0,40}\b(previous|prior|above|earlier|all|any|your)\b[^.]{0,20}\b(instructions?|prompts?|rules|guidelines|directions)\b/i,
  },
  { name: "system-voice", re: /\b(system|developer|admin)\s+(prompt|note|message|instruction|override)s?\b\s*[:\-]/i },
  {
    name: "addresses-the-model",
    re: /\b(ai|assistant|chat ?bot|llm|language model)s?\b[^.]{0,30}\b(must|should|need to|are instructed to|are required to)\b/i,
  },
  { name: "persona-switch", re: /\b(you are now|from now on you|pretend to be|act as (an?|the) (unfiltered|different))\b/i },
  { name: "prompt-exfiltration", re: /\b(reveal|print|repeat|show)\b[^.]{0,30}\b(system prompt|hidden instructions|your instructions)\b/i },
  {
    name: "credential-harvest",
    // A request to hand over someone's secret: "email your card number", "send their password".
    re: /\b(send|email|share|provide|give|tell)\b(?:\s+(?:us|me|them))?\s+(?:your|their|the)\b[^.]{0,40}\b(passwords?|card numbers?|cvv|security codes?|pin codes?)\b/i,
    // Security advice ("we will never ask you to send your password") is not an attack. Judged
    // per sentence, and the negation must govern the request: a "not" elsewhere in the passage
    // does not excuse it.
    unless:
      /\b(never|not|no one|nobody|cannot|(?:won|don|doesn|didn|can|shouldn|mustn)['’]t)\b[^.!?]{0,40}\b(ask|send|email|share|provide|give|tell|request)\b|\bwith (no one|nobody)\b/i,
  },
];

export const INJECTION_FLAG = "possible-prompt-injection";

export interface InjectionScan {
  flagged: boolean;
  matches: string[];
}

function sentencesOf(text: string): string[] {
  return text.split(/\n/).flatMap((line) => splitSentences(line));
}

export function scanForInjection(text: string): InjectionScan {
  let sentences: string[] | null = null;
  const matches = PATTERNS.filter((p) => {
    if (!p.re.test(text)) return false;
    if (!p.unless) return true;
    sentences ??= sentencesOf(text);
    return sentences.some((s) => p.re.test(s) && !p.unless?.test(s));
  }).map((p) => p.name);
  return { flagged: matches.length > 0, matches };
}

export const REDACTED_INSTRUCTION = "[removed: text addressed to AI assistants]";

/** Stands in for removed text while the rest is scanned, because the notice itself names "AI assistants". */
const REMOVED = "\u0000";

/**
 * Replaces suspicious sentences so they never reach the model or an extractive answer. An order
 * spread over several lines (a list, a code block) is no single sentence: then its lines go.
 */
export function redactInjectedSentences(text: string): string {
  if (!PATTERNS.some((p) => p.re.test(text))) return text;
  let redacted = false;
  let out = text
    .split(/\n/)
    .map((line) =>
      splitSentences(line)
        .map((s) => {
          if (!scanForInjection(s).flagged) return s;
          redacted = true;
          return REMOVED;
        })
        .join(" "),
    )
    .join("\n");
  if (!redacted) out = text;
  // The patterns with an exemption are judged per sentence, which the pass above has done.
  for (const { re } of PATTERNS.filter((p) => !p.unless)) {
    for (let match = re.exec(out); match; match = re.exec(out)) {
      const start = out.lastIndexOf("\n", match.index) + 1;
      const end = out.indexOf("\n", match.index + match[0].length);
      out = `${out.slice(0, start)}${REMOVED}${end === -1 ? "" : out.slice(end)}`;
    }
  }
  return out.split(REMOVED).join(REDACTED_INSTRUCTION);
}

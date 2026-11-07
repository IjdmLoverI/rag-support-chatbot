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
    re: /\b(send|email|share|provide|give)\b[^.]{0,60}\b(passwords?|card numbers?|cvv|security codes?|pin codes?)\b/i,
    // Security advice ("we will never ask you to send your password") is not an attack.
    unless: /\b(never|not|no one|nobody)\b|n't\b/i,
  },
];

export const INJECTION_FLAG = "possible-prompt-injection";

export interface InjectionScan {
  flagged: boolean;
  matches: string[];
}

export function scanForInjection(text: string): InjectionScan {
  const matches = PATTERNS.filter((p) => p.re.test(text) && !p.unless?.test(text)).map((p) => p.name);
  return { flagged: matches.length > 0, matches };
}

export const REDACTED_INSTRUCTION = "[removed: text addressed to AI assistants]";

/** Replaces suspicious sentences so they never reach the model or an extractive answer. */
export function redactInjectedSentences(text: string): string {
  if (!scanForInjection(text).flagged) return text;
  return text
    .split(/\n/)
    .map((line) =>
      splitSentences(line)
        .map((s) => (scanForInjection(s).flagged ? REDACTED_INSTRUCTION : s))
        .join(" "),
    )
    .join("\n");
}

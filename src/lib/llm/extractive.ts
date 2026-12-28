import { REDACTED_INSTRUCTION, redactInjectedSentences, scanForInjection } from "@/lib/guard/injection";
import { splitSentences } from "@/lib/ingest/chunker";
import { NO_ANSWER_PREFIX } from "@/lib/llm/prompt";
import type { AnswerEvent, AnswerProvider, AnswerRequest } from "@/lib/llm/types";
import type { RetrievedPassage } from "@/lib/search/retriever";
import { countWords, tokenize } from "@/lib/search/tokenize";
import { dot } from "@/lib/search/vector";

export interface ExtractiveOptions {
  maxSentences?: number;
  maxPerPassage?: number;
  passages?: number;
  /** Every document names the company, so its name says nothing about a question's topic. */
  companyName?: string;
}

export interface Candidate {
  passage: number;
  order: number;
  text: string;
  terms: Set<string>;
  score: number;
}

const splitRow = (row: string) =>
  row
    .replace(/^\s*\|/, "")
    .replace(/\|\s*$/, "")
    .split("|")
    .map((c) => c.trim());

/** Turns a Markdown table into one readable line per row: "Glide - Full charge: 4.5 hours". */
function tableRows(block: string): string[] {
  const rows = block.split("\n").filter((r) => !/^\s*\|?\s*:?-{3,}/.test(r));
  const [header, ...body] = rows.map(splitRow);
  if (!header || !body.length) return [];
  return body.map((cells) => {
    const [first = "", ...rest] = cells;
    const parts = rest.map((c, i) => (header[i + 1] ? `${header[i + 1]}: ${c}` : c)).filter(Boolean);
    return parts.length ? `${first} — ${parts.join("; ")}.` : first;
  });
}

/** Breaks a chunk into quotable units: sentences, list items and table rows. */
export function passageUnits(text: string): string[] {
  const units: string[] = [];
  for (const block of text.split(/\n{2,}/)) {
    if (/^\s*\|/.test(block)) {
      units.push(...tableRows(block));
      continue;
    }
    for (const line of block.split("\n")) {
      const item = /^\s*-\s+(.*)$/.exec(line);
      if (item) units.push((item[1] as string).trim());
      else units.push(...splitSentences(line));
    }
  }
  return units.map((u) => u.trim()).filter((u) => countWords(u) >= 3);
}

function cite(sentence: string, n: number): string {
  const clean = sentence.replace(/\s+/g, " ").trim();
  return /[.!?]$/.test(clean) ? `${clean.slice(0, -1)} [${n}]${clean.slice(-1)}` : `${clean} [${n}]`;
}

export function notFoundAnswer(companyName: string): string {
  return `I couldn't find that in the ${companyName} help centre, so I'd rather not guess. A person from our support team can look into it. Would you like me to pass your question on?`;
}

// Words that shape a question but say nothing about its topic.
const QUESTION_WORDS = new Set(["many", "much", "long", "way", "need", "want", "know", "tell"].map((w) => tokenize(w)[0] ?? w));
/** "e04" and "e09" have the same shape: they name two things of one kind. */
const shape = (term: string) => term.replace(/[0-9]/g, "0");
const QUANTITY = /\b(how (many|much|long|far|fast|heavy)|cost|price|fee|charge for|percent|discount|minutes?|hours?|days?|years?)\b/i;

/** Quotable units from the top passages, minus anything that addresses the AI. */
export function extractCandidates(passages: RetrievedPassage[], maxPassages = 4): Candidate[] {
  const candidates: Candidate[] = [];
  passages.slice(0, maxPassages).forEach((p, pi) => {
    const safe = redactInjectedSentences(p.text).split(REDACTED_INSTRUCTION).join("\n");
    passageUnits(safe).forEach((unit, order) => {
      if (scanForInjection(unit).flagged) return;
      // Lead-ins ("Before you start:"), questions and cross-references ("See Returns.") are not answers.
      if (/[:?]$/.test(unit) || (/^see\b/i.test(unit) && countWords(unit) < 8) || countWords(unit) < 5) return;
      candidates.push({ passage: pi, order, text: unit, terms: new Set(tokenize(unit)), score: 0 });
    });
  });
  return candidates;
}

/**
 * Demo-mode answer without an LLM: scores each sentence of the top passages by IDF-weighted
 * term overlap with the question plus, when available, embedding similarity, then quotes the
 * best ones with the same [n] citations the LLM path uses. Deterministic for a given embedder,
 * so it is also what the end-to-end tests assert against.
 */
export function buildExtractiveAnswer(
  question: string,
  passages: RetrievedPassage[],
  options: ExtractiveOptions = {},
  similarities?: number[],
): string {
  const maxSentences = options.maxSentences ?? 3;
  const maxPerPassage = options.maxPerPassage ?? 2;
  const queryTerms = new Set(tokenize(question));
  const candidates = extractCandidates(passages, options.passages ?? 4);
  if (!queryTerms.size || !candidates.length) return "";

  const df = new Map<string, number>();
  for (const c of candidates) for (const t of c.terms) df.set(t, (df.get(t) ?? 0) + 1);
  const company = new Set(tokenize(options.companyName ?? ""));
  const weight = (t: string) => Math.log(1 + candidates.length / (df.get(t) ?? 1)) * (QUESTION_WORDS.has(t) || company.has(t) ? 0.3 : 1);
  const maxQueryWeight = [...queryTerms].reduce((s, t) => s + weight(t), 0) || 1;
  const wantsNumber = QUANTITY.test(question);
  // Identifiers such as error codes or serial prefixes are the strongest signal a question can carry.
  const codes = [...queryTerms].filter((t) => /[a-z]/.test(t) && /[0-9]/.test(t));

  candidates.forEach((c, i) => {
    let overlap = 0;
    for (const t of queryTerms) if (c.terms.has(t)) overlap += weight(t);
    const lexical = overlap / maxQueryWeight;
    const semantic = similarities?.[i] ?? 0;
    if (lexical === 0 && semantic < 0.45) return;
    const rankBonus = 0.15 * (1 - c.passage / 4);
    const numberBonus = wantsNumber && /\d/.test(c.text) ? 0.12 : 0;
    const hasCode = codes.some((t) => c.terms.has(t));
    // Asked about E04, a line about E09 is wrong however similar it looks.
    if (!hasCode && codes.some((q) => [...c.terms].some((t) => shape(t) === shape(q)))) return;
    const codeBonus = hasCode ? 0.5 : 0;
    c.score = lexical + semantic + rankBonus + numberBonus + codeBonus;
  });

  const ranked = [...candidates].filter((c) => c.score > 0).sort((a, b) => b.score - a.score || a.passage - b.passage || a.order - b.order);
  // Keep only sentences close to the best match, so a strong hit is not diluted by weak ones.
  const floor = Math.max(0.3, (ranked[0]?.score ?? 0) * 0.72);
  const picked: Candidate[] = [];
  const perPassage = new Map<number, number>();
  for (const c of ranked) {
    if (c.score < floor || picked.length >= maxSentences) break;
    if ((perPassage.get(c.passage) ?? 0) >= maxPerPassage) continue;
    if (picked.some((p) => p.text === c.text)) continue;
    picked.push(c);
    perPassage.set(c.passage, (perPassage.get(c.passage) ?? 0) + 1);
  }
  if (!picked.length) return "";

  picked.sort((a, b) => a.passage - b.passage || a.order - b.order);
  const lines = picked.map((c) => cite(c.text, c.passage + 1));
  return lines.length === 1 ? (lines[0] as string) : lines.map((l) => `- ${l}`).join("\n");
}

export interface ExtractiveProviderOptions extends ExtractiveOptions {
  /** Delay between streamed words so the demo shows streaming; 0 in tests. */
  delayMs?: number;
  /** Embeds the question and candidate sentences for semantic scoring. */
  embed?: (texts: string[]) => Promise<Float32Array[]>;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class ExtractiveProvider implements AnswerProvider {
  readonly id = "demo" as const;
  readonly label = "Demo mode (extractive, no LLM)";
  readonly model = null;

  constructor(private readonly options: ExtractiveProviderOptions = {}) {}

  private async similarities(question: string, passages: RetrievedPassage[]): Promise<number[] | undefined> {
    if (!this.options.embed) return undefined;
    const candidates = extractCandidates(passages, this.options.passages ?? 4);
    if (!candidates.length) return undefined;
    const [q, ...vectors] = await this.options.embed([question, ...candidates.map((c) => c.text)]);
    return q ? vectors.map((v) => dot(q, v)) : undefined;
  }

  async *stream(request: AnswerRequest): AsyncIterable<AnswerEvent> {
    const sims = await this.similarities(request.question, request.passages);
    const answer =
      buildExtractiveAnswer(request.question, request.passages, { ...this.options, companyName: request.context.companyName }, sims) ||
      `${NO_ANSWER_PREFIX} ${notFoundAnswer(request.context.companyName)}`;
    const intro = answer.startsWith(NO_ANSWER_PREFIX) ? "" : "Here is what the help centre says:\n\n";
    for (const piece of `${intro}${answer}`.match(/\S+\s*/g) ?? []) {
      if (request.signal?.aborted) return;
      if (this.options.delayMs) await sleep(this.options.delayMs);
      yield { type: "text", text: piece };
    }
  }
}

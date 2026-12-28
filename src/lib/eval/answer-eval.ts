import type { ChatEvent, ChatService } from "@/lib/chat/service";
import type { Repository } from "@/lib/db/repository";
import type { GoldenItem } from "@/lib/eval/retrieval-eval";

/**
 * Lower case, one kind of dash, quote and space, no Markdown and no [n] markers, so that a fact is
 * found however the answer is typeset.
 */
export function normalizeForFacts(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\[\d{1,2}\]/g, " ")
    .replace(/[*_`#|]/g, " ")
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, " ")
    .replace(/ ([.,;:!?])/g, "$1")
    .trim();
}

/** "7 days" is not in "17 days", "$15" is not in "$150" or "$15.50", but "$15." at a sentence end counts. */
export function containsFact(text: string, wording: string): boolean {
  const escaped = normalizeForFacts(wording).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}]|\\d[.,])${escaped}(?![\\p{L}\\p{N}]|[.,]\\d)`, "u").test(normalizeForFacts(text));
}

/** Every group must be there; inside a group any wording will do. */
export function hasFacts(text: string, facts: string[][]): boolean {
  return facts.every((group) => group.some((wording) => containsFact(text, wording)));
}

export interface AnswerResult {
  id: string;
  question: string;
  covered: boolean;
  outcome: "answered" | "declined" | "error";
  /** Null for questions the documents do not cover. */
  factRetrieved: boolean | null;
  factInAnswer: boolean | null;
  sourceCited: boolean | null;
  answer: string;
}

export interface AnswerReport {
  results: AnswerResult[];
  covered: { total: number; factRetrieved: number; answered: number; factInAnswer: number; sourceCited: number };
  uncovered: { total: number; declined: number };
  errors: number;
}

/**
 * Asks every golden question through the chat service, each in a conversation of its own, and
 * checks the final answer. No model judges another: a fact either is in the text or is not.
 */
export async function evaluateAnswers(chat: ChatService, repo: Repository, botId: string, golden: GoldenItem[]): Promise<AnswerReport> {
  const fileOf = new Map((await repo.listDocuments()).map((d) => [d.id, d.filename ?? d.title]));
  const results: AnswerResult[] = [];
  for (const item of golden) {
    let meta: Extract<ChatEvent, { type: "meta" }> | null = null;
    let end: Extract<ChatEvent, { type: "done" | "error" }> | null = null;
    for await (const event of chat.handle({ botId, message: item.question, origin: null, ipHash: null })) {
      if (event.type === "meta") meta = event;
      else if (event.type === "done" || event.type === "error") end = event;
    }
    const done = end?.type === "done" ? end : null;
    const answered = done?.answered === true;
    const covered = item.expectedSource !== null;
    const accepted = new Set([item.expectedSource, ...(item.acceptableSources ?? [])]);
    const chunks = await Promise.all((meta?.sources ?? []).map((s) => repo.getChunk(s.chunkId)));
    results.push({
      id: item.id,
      question: item.question,
      covered,
      outcome: !done ? "error" : answered ? "answered" : "declined",
      factRetrieved: covered ? hasFacts(chunks.map((c) => c?.text ?? "").join("\n"), item.facts) : null,
      factInAnswer: covered ? answered && hasFacts(done.text, item.facts) : null,
      sourceCited: covered ? answered && done.citations.some((c) => accepted.has(fileOf.get(c.documentId) ?? "")) : null,
      answer: done?.text ?? (end?.type === "error" ? end.message : ""),
    });
  }

  const covered = results.filter((r) => r.covered);
  const uncovered = results.filter((r) => !r.covered);
  const count = (list: AnswerResult[], test: (r: AnswerResult) => boolean | null) => list.filter(test).length;
  return {
    results,
    covered: {
      total: covered.length,
      factRetrieved: count(covered, (r) => r.factRetrieved),
      answered: count(covered, (r) => r.outcome === "answered"),
      factInAnswer: count(covered, (r) => r.factInAnswer),
      sourceCited: count(covered, (r) => r.sourceCited),
    },
    uncovered: { total: uncovered.length, declined: count(uncovered, (r) => r.outcome === "declined") },
    errors: count(results, (r) => r.outcome === "error"),
  };
}

/** The `llm` part of the chat service's log lines. */
export interface LoggedUsage {
  model: string;
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  firstTokenMs: number | null;
  ms: number;
}

/** Nearest rank: the smallest value that at least `p` percent of the values do not exceed. */
export function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)] ?? 0;
}

export function formatAnswerReport(report: AnswerReport, setup: string, usage: LoggedUsage[] = []): string {
  const { covered, uncovered } = report;
  const line = (label: string, part: number, total: number) => `${label.padEnd(52)}${String(part).padStart(3)} of ${total}`;
  const lines = [
    `Answer eval (${report.results.length} questions, ${setup})`,
    "",
    "questions the documents cover",
    line("  fact is in the 5 passages the answer is written from", covered.factRetrieved, covered.total),
    line("  answered", covered.answered, covered.total),
    line("  answer contains the fact", covered.factInAnswer, covered.total),
    line("  answer cites an accepted document", covered.sourceCited, covered.total),
    "questions they do not cover",
    line("  declined", uncovered.declined, uncovered.total),
  ];
  if (report.errors) lines.push(line("errors (no answer from the model)", report.errors, report.results.length));

  if (usage.length) {
    const sum = (pick: (u: LoggedUsage) => number) => usage.reduce((n, u) => n + pick(u), 0);
    const total = usage.map((u) => u.ms);
    const first = usage.flatMap((u) => u.firstTokenMs ?? []);
    lines.push(
      "",
      `${usage.length} model answers from ${[...new Set(usage.map((u) => u.model))].join(", ")}`,
      `  tokens: ${sum((u) => u.inputTokens)} in (${sum((u) => u.cacheReadTokens)} read from cache, ${sum((u) => u.cacheWriteTokens)} written to it), ${sum((u) => u.outputTokens)} out`,
      `  first token: p50 ${percentile(first, 50)} ms, p95 ${percentile(first, 95)} ms`,
      `  whole answer: p50 ${percentile(total, 50)} ms, p95 ${percentile(total, 95)} ms`,
    );
  }

  const failures = report.results.filter((r) => r.outcome === "error" || (r.covered ? !r.factInAnswer || !r.sourceCited : r.outcome === "answered"));
  if (failures.length) lines.push("", "failures");
  for (const r of failures) {
    const why =
      r.outcome === "error"
        ? "error"
        : !r.covered
          ? "answered, but the documents do not cover it"
          : r.outcome === "declined"
            ? "declined"
            : [!r.factInAnswer && (r.factRetrieved ? "fact missing" : "fact missing, not in the passages either"), !r.sourceCited && "no accepted source cited"]
                .filter(Boolean)
                .join("; ");
    lines.push(`  ${r.id} "${r.question}" -> ${why}`, `      ${r.answer.replace(/\s+/g, " ")}`);
  }
  return lines.join("\n");
}

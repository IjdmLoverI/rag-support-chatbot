import type { Repository } from "@/lib/db/repository";
import type { HybridRetriever, RetrievalMode } from "@/lib/search/retriever";

export interface GoldenItem {
  id: string;
  question: string;
  /** File name of the document that answers it, or null when the docs do not cover it. */
  expectedSource: string | null;
  /** Other documents that answer the question just as well. */
  acceptableSources?: string[];
  /**
   * What a right answer has to say. Every group must be there; inside a group any wording counts,
   * and the first one is the documents' own. Empty when the docs do not cover the question.
   */
  facts: string[][];
}

export interface ModeScores {
  mode: RetrievalMode;
  questions: number;
  hitAt1: number;
  hitAt3: number;
  hitAt5: number;
  mrr: number;
  misses: { id: string; question: string; expected: string; got: string[] }[];
}

export interface EvalReport {
  modes: ModeScores[];
  /** The strict gate the demo (extractive) answerer uses. */
  answerability: { correct: number; total: number; accuracy: number; wrong: { id: string; question: string; expected: boolean }[] };
  /**
   * The loose gate that decides whether an LLM is asked at all. Answerable questions should pass
   * it (recall); questions the docs do not cover should mostly be handed off without a model call.
   */
  relevance: {
    recall: number;
    rejection: number;
    missed: { id: string; question: string }[];
    passedUnanswerable: { id: string; question: string }[];
  };
}

const K = 10;

/**
 * Retrieval quality against a golden set: for each question, the rank of the first passage from
 * the expected document. hit@k = share of questions with that rank <= k; MRR = mean of 1/rank
 * (0 when it is not in the top 10).
 */
export async function evaluateRetrieval(
  retriever: HybridRetriever,
  repo: Repository,
  golden: GoldenItem[],
  modes: RetrievalMode[] = ["bm25", "vector", "hybrid"],
): Promise<EvalReport> {
  const docs = await repo.listDocuments();
  const fileOf = new Map(docs.map((d) => [d.id, d.filename ?? d.title]));
  const answerable = golden.filter((g) => g.expectedSource);

  const results: ModeScores[] = [];
  for (const mode of modes) {
    let h1 = 0;
    let h3 = 0;
    let h5 = 0;
    let rr = 0;
    const misses: ModeScores["misses"] = [];
    for (const item of answerable) {
      const { passages } = await retriever.search(item.question, { limit: K, mode });
      const files = passages.map((p) => fileOf.get(p.documentId) ?? "?");
      const accepted = new Set([item.expectedSource as string, ...(item.acceptableSources ?? [])]);
      const rank = files.findIndex((f) => accepted.has(f)) + 1;
      if (rank >= 1) rr += 1 / rank;
      if (rank === 1) h1++;
      if (rank >= 1 && rank <= 3) h3++;
      if (rank >= 1 && rank <= 5) h5++;
      if (rank === 0 || rank > 3) {
        misses.push({ id: item.id, question: item.question, expected: item.expectedSource as string, got: [...new Set(files)].slice(0, 3) });
      }
    }
    const n = answerable.length || 1;
    results.push({ mode, questions: answerable.length, hitAt1: h1 / n, hitAt3: h3 / n, hitAt5: h5 / n, mrr: rr / n, misses });
  }

  let correct = 0;
  const wrong: EvalReport["answerability"]["wrong"] = [];
  const missed: EvalReport["relevance"]["missed"] = [];
  const passedUnanswerable: EvalReport["relevance"]["passedUnanswerable"] = [];
  for (const item of golden) {
    const expected = item.expectedSource !== null;
    const { confidence } = await retriever.search(item.question, { limit: 5 });
    if (confidence.answerable === expected) correct++;
    else wrong.push({ id: item.id, question: item.question, expected });
    if (expected && !confidence.relevant) missed.push({ id: item.id, question: item.question });
    if (!expected && confidence.relevant) passedUnanswerable.push({ id: item.id, question: item.question });
  }
  const unanswerable = golden.length - answerable.length;

  return {
    modes: results,
    answerability: { correct, total: golden.length, accuracy: golden.length ? correct / golden.length : 0, wrong },
    relevance: {
      recall: answerable.length ? 1 - missed.length / answerable.length : 0,
      rejection: unanswerable ? 1 - passedUnanswerable.length / unanswerable : 0,
      missed,
      passedUnanswerable,
    },
  };
}

export function formatReport(report: EvalReport, embedderId: string): string {
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`.padStart(7);
  const lines = [
    `Retrieval eval (${report.modes[0]?.questions ?? 0} answerable questions, embedder ${embedderId})`,
    "",
    "mode      hit@1   hit@3   hit@5   MRR@10",
    ...report.modes.map((m) => `${m.mode.padEnd(8)}${pct(m.hitAt1)} ${pct(m.hitAt3)} ${pct(m.hitAt5)}   ${m.mrr.toFixed(3)}`),
    "",
    `answerability (hand off when the docs do not cover it): ${report.answerability.correct}/${report.answerability.total} = ${pct(report.answerability.accuracy).trim()}`,
    `LLM gate (relevant): answerable kept ${pct(report.relevance.recall).trim()}, uncovered handed off ${pct(report.relevance.rejection).trim()}`,
  ];
  const hybrid = report.modes.find((m) => m.mode === "hybrid");
  if (hybrid?.misses.length) {
    lines.push("", "hybrid: expected source not in the top 3");
    for (const m of hybrid.misses) lines.push(`  ${m.id} "${m.question}" -> expected ${m.expected}, got ${m.got.join(", ")}`);
  }
  if (report.relevance.missed.length || report.relevance.passedUnanswerable.length) {
    lines.push("", "LLM gate mistakes");
    for (const m of report.relevance.missed) lines.push(`  ${m.id} "${m.question}" -> expected the model to be asked`);
    for (const m of report.relevance.passedUnanswerable) lines.push(`  ${m.id} "${m.question}" -> reaches the model (it may still decline)`);
  }
  if (report.answerability.wrong.length) {
    lines.push("", "answerability mistakes");
    for (const w of report.answerability.wrong) {
      lines.push(`  ${w.id} "${w.question}" -> expected ${w.expected ? "answer" : "handoff"}`);
    }
  }
  return lines.join("\n");
}

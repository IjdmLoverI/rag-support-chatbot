import type { AnswerReport } from "@/lib/eval/answer-eval";
import type { EvalReport } from "@/lib/eval/retrieval-eval";

/**
 * What each embedder scores today on eval/golden.json, as counts. CI fails below any of them, and
 * a change that raises one should raise the floor with it.
 */
interface Floor {
  hybridHitAt1: number;
  hybridHitAt3: number;
  hybridHitAt5: number;
  hybridMrr: number;
  answerability: number;
  gateKept: number;
  gateHandedOff: number;
  /** Demo mode answers. */
  factRetrieved: number;
  factInAnswer: number;
  sourceCited: number;
  declined: number;
}

export const FLOORS: Record<"local" | "hash", Floor> = {
  local: { hybridHitAt1: 22, hybridHitAt3: 26, hybridHitAt5: 26, hybridMrr: 0.92, answerability: 29, gateKept: 26, gateHandedOff: 2, factRetrieved: 26, factInAnswer: 18, sourceCited: 22, declined: 6 },
  hash: { hybridHitAt1: 21, hybridHitAt3: 25, hybridHitAt5: 26, hybridMrr: 0.89, answerability: 28, gateKept: 26, gateHandedOff: 1, factRetrieved: 23, factInAnswer: 10, sourceCited: 20, declined: 5 },
};

const below = (scores: Partial<Floor>, floor: Floor): string[] =>
  Object.entries(scores)
    .filter(([key, value]) => value < floor[key as keyof Floor])
    .map(([key, value]) => `${key} is ${value}, the floor is ${floor[key as keyof Floor]}`);

export function retrievalDrops(report: EvalReport, floor: Floor): string[] {
  const hybrid = report.modes.find((m) => m.mode === "hybrid");
  if (!hybrid) return ["the hybrid retriever was not measured"];
  const count = (share: number) => Math.round(share * hybrid.questions);
  return below(
    {
      hybridHitAt1: count(hybrid.hitAt1),
      hybridHitAt3: count(hybrid.hitAt3),
      hybridHitAt5: count(hybrid.hitAt5),
      hybridMrr: hybrid.mrr,
      answerability: report.answerability.correct,
      gateKept: hybrid.questions - report.relevance.missed.length,
      gateHandedOff: report.answerability.total - hybrid.questions - report.relevance.passedUnanswerable.length,
    },
    floor,
  );
}

export function answerDrops({ covered, uncovered }: AnswerReport, floor: Floor): string[] {
  return below(
    { factRetrieved: covered.factRetrieved, factInAnswer: covered.factInAnswer, sourceCited: covered.sourceCited, declined: uncovered.declined },
    floor,
  );
}

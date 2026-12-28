import type { ChatTurn, PromptContext } from "@/lib/llm/prompt";
import type { RetrievedPassage } from "@/lib/search/retriever";

/** What one model answer used, as reported by the provider. */
export interface AnswerUsage {
  /** The model that wrote the answer, which is not the configured one after a fallback. */
  model: string;
  stopReason: string | null;
  /** All prompt tokens, including those read from or written to the provider's cache. */
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  /** Includes thinking or reasoning tokens. */
  outputTokens: number;
  /** Set when a fallback model ran: tokens per attempt, because each is billed at its own model's price. */
  attempts?: { model: string; inputTokens: number; outputTokens: number }[];
}

/** `usage` comes once, after the last text, and also before an incomplete or refused answer throws. */
export type AnswerEvent = { type: "text"; text: string } | { type: "usage"; usage: AnswerUsage };

export interface AnswerRequest {
  question: string;
  history: ChatTurn[];
  passages: RetrievedPassage[];
  context: PromptContext;
  signal?: AbortSignal;
}

export interface AnswerProvider {
  readonly id: "demo" | "anthropic" | "openai";
  /** Human-readable label shown in the widget and admin, e.g. "Demo mode (extractive)". */
  readonly label: string;
  readonly model: string | null;
  stream(request: AnswerRequest): AsyncIterable<AnswerEvent>;
}

/** The model declined to answer (a safety refusal), as opposed to a transport failure. */
export class ProviderRefusalError extends Error {}

/** The answer stopped before its end: token limit, full context window, or a stream that broke off. */
export class ProviderIncompleteError extends Error {}

/** No response headers after this long counts as a failed attempt, which the SDKs retry. */
export const CONNECT_TIMEOUT_MS = 30_000;

/**
 * Ends an answer that takes longer than `timeoutMs`, retries included. The SDKs only time the wait
 * for response headers, so a stream that stalls after them would otherwise hang.
 */
export async function* withDeadline(
  timeoutMs: number,
  visitor: AbortSignal | undefined,
  run: (signal: AbortSignal) => AsyncIterable<AnswerEvent>,
): AsyncIterable<AnswerEvent> {
  const limit = AbortSignal.timeout(timeoutMs);
  try {
    yield* run(visitor ? AbortSignal.any([visitor, limit]) : limit);
  } catch (error) {
    if (limit.aborted && !visitor?.aborted) throw new ProviderIncompleteError(`No complete answer within ${timeoutMs} ms.`);
    throw error;
  }
}

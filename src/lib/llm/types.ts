import type { ChatTurn, PromptContext } from "@/lib/llm/prompt";
import type { RetrievedPassage } from "@/lib/search/retriever";

export type AnswerEvent = { type: "text"; text: string } | { type: "reset" };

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

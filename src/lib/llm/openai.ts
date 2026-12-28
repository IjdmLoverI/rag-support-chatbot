import OpenAI from "openai";
import { buildMessages, buildSystemPrompt } from "@/lib/llm/prompt";
import {
  CONNECT_TIMEOUT_MS,
  ProviderIncompleteError,
  ProviderRefusalError,
  withDeadline,
  type AnswerEvent,
  type AnswerProvider,
  type AnswerRequest,
} from "@/lib/llm/types";

export interface OpenAIProviderOptions {
  apiKey: string;
  model: string;
  maxTokens: number;
  /** Limit for a whole answer, retries included. */
  timeoutMs: number;
  filterInjection: boolean;
  baseURL?: string;
  fetch?: typeof fetch;
  maxRetries?: number;
}

/** Second provider for clients already on OpenAI; same prompt, same citation contract. */
export class OpenAIProvider implements AnswerProvider {
  readonly id = "openai" as const;
  readonly label: string;
  readonly model: string;
  private readonly client: OpenAI;

  constructor(private readonly options: OpenAIProviderOptions) {
    this.model = options.model;
    this.label = `OpenAI (${options.model})`;
    this.client = new OpenAI({
      apiKey: options.apiKey,
      baseURL: options.baseURL,
      fetch: options.fetch,
      maxRetries: options.maxRetries ?? 2,
      timeout: CONNECT_TIMEOUT_MS,
    });
  }

  stream(request: AnswerRequest): AsyncIterable<AnswerEvent> {
    return withDeadline(this.options.timeoutMs, request.signal, (signal) => this.answer(request, signal));
  }

  private async *answer(request: AnswerRequest, signal: AbortSignal): AsyncIterable<AnswerEvent> {
    const stream = await this.client.chat.completions.create(
      {
        model: this.model,
        stream: true,
        stream_options: { include_usage: true },
        max_completion_tokens: this.options.maxTokens,
        messages: [
          { role: "system", content: buildSystemPrompt(request.context) },
          ...buildMessages(request.history, request.question, request.passages, this.options.filterInjection),
        ],
      },
      { signal },
    );
    let model = this.model;
    let finishReason: string | null = null;
    let refused = false;
    let usage: OpenAI.CompletionUsage | null = null;
    for await (const chunk of stream) {
      model = chunk.model || model;
      // Comes in a last chunk of its own, with no choices.
      usage = chunk.usage ?? usage;
      const choice = chunk.choices[0];
      finishReason = choice?.finish_reason ?? finishReason;
      refused ||= Boolean(choice?.delta?.refusal);
      const text = choice?.delta?.content;
      if (text) yield { type: "text", text };
    }

    if (usage) {
      yield {
        type: "usage",
        usage: {
          model,
          stopReason: finishReason,
          inputTokens: usage.prompt_tokens,
          cacheReadTokens: usage.prompt_tokens_details?.cached_tokens ?? 0,
          cacheWriteTokens: usage.prompt_tokens_details?.cache_write_tokens ?? 0,
          outputTokens: usage.completion_tokens,
        },
      };
    }
    if (refused || finishReason === "content_filter") throw new ProviderRefusalError("The model declined to answer.");
    // "length" is the token limit. No reason at all means the stream broke off: the SDK ends the
    // loop without an error when a request is aborted.
    if (finishReason !== "stop") throw new ProviderIncompleteError(`The answer is incomplete (finish reason: ${finishReason}).`);
  }
}

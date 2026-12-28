import Anthropic from "@anthropic-ai/sdk";
import { buildMessages, buildSystemPrompt } from "@/lib/llm/prompt";
import {
  CONNECT_TIMEOUT_MS,
  ProviderIncompleteError,
  ProviderRefusalError,
  withDeadline,
  type AnswerEvent,
  type AnswerProvider,
  type AnswerRequest,
  type AnswerUsage,
} from "@/lib/llm/types";

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface AnthropicProviderOptions {
  apiKey: string;
  model: string;
  effort: Effort;
  maxTokens: number;
  /** Limit for a whole answer, retries included. */
  timeoutMs: number;
  /** Server-side refusal fallback ("default" routing). Not offered for Haiku models. */
  fallbacks: boolean;
  filterInjection: boolean;
  baseURL?: string;
  fetch?: typeof fetch;
  maxRetries?: number;
}

const FALLBACK_BETA = "server-side-fallback-2026-07-01";

type Counts = Pick<Anthropic.Beta.BetaUsage, "input_tokens" | "output_tokens" | "cache_read_input_tokens" | "cache_creation_input_tokens">;

/** Claude reports cached tokens apart from `input_tokens`. */
const allInput = (u: Counts) => u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);

function usageOf(message: Anthropic.Beta.BetaMessage): AnswerUsage {
  const { usage } = message;
  const iterations = usage.iterations ?? [];
  // The top-level counts cover only the attempt that wrote the answer.
  const fellBack = iterations.some((i) => i.type === "fallback_message");
  return {
    model: message.model,
    stopReason: message.stop_reason,
    inputTokens: allInput(usage),
    cacheReadTokens: usage.cache_read_input_tokens ?? 0,
    cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
    outputTokens: usage.output_tokens,
    ...(fellBack
      ? {
          attempts: iterations.map((i) => ({
            model: ("model" in i && i.model) || "unknown",
            inputTokens: allInput(i),
            outputTokens: i.output_tokens,
          })),
        }
      : {}),
  };
}

export class AnthropicProvider implements AnswerProvider {
  readonly id = "anthropic" as const;
  readonly label: string;
  readonly model: string;
  private readonly client: Anthropic;

  constructor(private readonly options: AnthropicProviderOptions) {
    this.model = options.model;
    this.label = `Claude (${options.model})`;
    this.client = new Anthropic({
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
    const useFallbacks = this.options.fallbacks && !this.model.startsWith("claude-haiku");
    const stream = this.client.beta.messages.stream(
      {
        model: this.model,
        max_tokens: this.options.maxTokens,
        system: [
          {
            type: "text",
            text: buildSystemPrompt(request.context),
            cache_control: { type: "ephemeral" },
          },
        ],
        messages: buildMessages(request.history, request.question, request.passages, this.options.filterInjection),
        output_config: { effort: this.options.effort },
        ...(useFallbacks ? { betas: [FALLBACK_BETA], fallbacks: "default" as const } : {}),
      },
      { signal },
    );

    // With server-side fallbacks a `fallback` content block marks where the fallback model took
    // over. Text streamed before it stays valid: the fallback model continues from it, so the
    // block is skipped and the text is passed through as one answer.
    for await (const event of stream) {
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
        yield { type: "text", text: event.delta.text };
      }
    }

    const final = await stream.finalMessage();
    yield { type: "usage", usage: usageOf(final) };
    if (final.stop_reason === "refusal") {
      throw new ProviderRefusalError(`The model declined to answer (category: ${final.stop_details?.category ?? "none given"}).`);
    }
    // max_tokens (thinking counts towards it) and model_context_window_exceeded cut the answer short.
    if (final.stop_reason !== "end_turn") {
      throw new ProviderIncompleteError(`The answer is incomplete (stop reason: ${final.stop_reason}).`);
    }
  }
}

import Anthropic from "@anthropic-ai/sdk";
import { buildMessages, buildSystemPrompt } from "@/lib/llm/prompt";
import { ProviderRefusalError, type AnswerEvent, type AnswerProvider, type AnswerRequest } from "@/lib/llm/types";

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface AnthropicProviderOptions {
  apiKey: string;
  model: string;
  effort: Effort;
  maxTokens: number;
  /** Server-side refusal fallback ("default" routing). Not offered for Haiku models. */
  fallbacks: boolean;
  filterInjection: boolean;
  baseURL?: string;
  fetch?: typeof fetch;
  maxRetries?: number;
}

const FALLBACK_BETA = "server-side-fallback-2026-07-01";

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
    });
  }

  async *stream(request: AnswerRequest): AsyncIterable<AnswerEvent> {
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
      { signal: request.signal },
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
    if (final.stop_reason === "refusal") {
      throw new ProviderRefusalError("The model declined to answer this request.");
    }
  }
}

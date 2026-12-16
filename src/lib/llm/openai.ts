import OpenAI from "openai";
import { buildMessages, buildSystemPrompt } from "@/lib/llm/prompt";
import type { AnswerEvent, AnswerProvider, AnswerRequest } from "@/lib/llm/types";

export interface OpenAIProviderOptions {
  apiKey: string;
  model: string;
  maxTokens: number;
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
    });
  }

  async *stream(request: AnswerRequest): AsyncIterable<AnswerEvent> {
    const stream = await this.client.chat.completions.create(
      {
        model: this.model,
        stream: true,
        max_completion_tokens: this.options.maxTokens,
        messages: [
          { role: "system", content: buildSystemPrompt(request.context) },
          ...buildMessages(request.history, request.question, request.passages, this.options.filterInjection),
        ],
      },
      { signal: request.signal },
    );
    for await (const chunk of stream) {
      const text = chunk.choices[0]?.delta?.content;
      if (text) yield { type: "text", text };
    }
  }
}

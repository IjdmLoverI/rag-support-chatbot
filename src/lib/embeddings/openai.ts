import OpenAI from "openai";
import type { Embedder } from "@/lib/embeddings/types";
import { l2Normalize } from "@/lib/search/vector";

export interface OpenAIEmbedderOptions {
  apiKey: string;
  model: string;
  baseURL?: string;
  fetch?: typeof fetch;
}

/** Optional hosted embeddings, for teams that prefer an API over a local model. */
export class OpenAIEmbedder implements Embedder {
  readonly provider = "openai" as const;
  readonly id: string;
  // Not measured: tune it on your own questions before relying on it (see docs/evaluation.md).
  readonly relevanceThreshold = 0.35;
  private readonly client: OpenAI;

  constructor(private readonly options: OpenAIEmbedderOptions) {
    this.id = `openai:${options.model}`;
    this.client = new OpenAI({ apiKey: options.apiKey, baseURL: options.baseURL, fetch: options.fetch, timeout: 30_000 });
  }

  async embed(texts: string[]): Promise<Float32Array[]> {
    if (!texts.length) return [];
    const response = await this.client.embeddings.create({ model: this.options.model, input: texts });
    return response.data
      .sort((a, b) => a.index - b.index)
      .map((d) => l2Normalize(Float32Array.from(d.embedding)));
  }
}

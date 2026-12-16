export interface Embedder {
  /** Stable id stored next to every vector; vectors from different ids are never compared. */
  readonly id: string;
  readonly provider: "local" | "hash" | "openai";
  readonly dimensions: number;
  /**
   * Cosine similarity above which the best passage is treated as on-topic. Each model has its
   * own scale, so the threshold travels with the embedder.
   */
  readonly relevanceThreshold: number;
  embed(texts: string[]): Promise<Float32Array[]>;
}

export interface EmbedderStatus {
  id: string;
  provider: Embedder["provider"];
  requested: string;
  /** Set when the configured embedder could not load and the hashing embedder took over. */
  fallbackReason: string | null;
}

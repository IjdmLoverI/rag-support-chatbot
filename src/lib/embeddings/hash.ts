import type { Embedder } from "@/lib/embeddings/types";
import { l2Normalize } from "@/lib/search/vector";
import { normalizeText, tokenize } from "@/lib/search/tokenize";

function fnv1a(text: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * Deterministic feature-hashing embedder: stemmed words, word bigrams and character trigrams are
 * hashed into a fixed-size signed vector. It needs no download and no network, which makes it
 * the fallback when the local model is unavailable and the default for tests. It captures word
 * overlap and spelling variants, not meaning, so expect weaker recall than a neural model.
 */
export class HashEmbedder implements Embedder {
  readonly id: string;
  readonly provider = "hash" as const;
  readonly relevanceThreshold = 0.3;

  constructor(readonly dimensions = 512) {
    this.id = `hash-v1-${dimensions}`;
  }

  embedOne(text: string): Float32Array {
    const vector = new Float32Array(this.dimensions);
    const add = (feature: string, weight: number) => {
      const h = fnv1a(feature);
      const index = h % this.dimensions;
      const sign = (fnv1a(feature, 0x9747b28c) & 1) === 0 ? 1 : -1;
      vector[index] = (vector[index] as number) + sign * weight;
    };

    const terms = tokenize(text);
    const counts = new Map<string, number>();
    for (const t of terms) counts.set(t, (counts.get(t) ?? 0) + 1);
    for (const [term, tf] of counts) add(`w:${term}`, 1 + Math.log(tf));
    for (let i = 0; i + 1 < terms.length; i++) add(`b:${terms[i]}_${terms[i + 1]}`, 0.5);

    for (const word of normalizeText(text).split(/[^a-z0-9]+/)) {
      if (word.length < 4) continue;
      const padded = `#${word}#`;
      for (let i = 0; i + 3 <= padded.length; i++) add(`c:${padded.slice(i, i + 3)}`, 0.25);
    }
    return l2Normalize(vector);
  }

  async embed(texts: string[]): Promise<Float32Array[]> {
    return texts.map((t) => this.embedOne(t));
  }
}

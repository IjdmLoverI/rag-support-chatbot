import type { Repository } from "@/lib/db/repository";
import type { SearchableChunk } from "@/lib/db/types";
import type { Embedder } from "@/lib/embeddings/types";
import { INJECTION_FLAG, REDACTED_INSTRUCTION, redactInjectedSentences } from "@/lib/guard/injection";
import { Bm25Index } from "@/lib/search/bm25";
import { indexText, sectionLabel } from "@/lib/search/chunk-text";
import { reciprocalRankFusion } from "@/lib/search/rrf";
import { tokenize } from "@/lib/search/tokenize";
import { cosineTopK } from "@/lib/search/vector";

export type RetrievalMode = "hybrid" | "bm25" | "vector";

export interface RetrievedPassage {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  section: string;
  headingPath: string[];
  text: string;
  flags: string[];
  score: number;
  bm25Rank: number | null;
  vectorRank: number | null;
  cosine: number | null;
}

export interface RetrievalConfidence {
  /** Share of the query's IDF weight that appears in the top passages (0..1). */
  coverage: number;
  /** Best cosine similarity between the query and any passage, or null without vectors. */
  topCosine: number | null;
  /** Strict gate: confident enough to quote the docs without a model (demo mode). */
  answerable: boolean;
  /** Loose gate: on topic enough to ask the LLM, which can still decline with NO_ANSWER. */
  relevant: boolean;
}

export interface RetrievalResult {
  passages: RetrievedPassage[];
  confidence: RetrievalConfidence;
  embedderId: string;
}

export interface RetrieveOptions {
  limit?: number;
  candidates?: number;
  mode?: RetrievalMode;
}

interface IndexState {
  version: number;
  embedderId: string;
  chunks: Map<string, SearchableChunk>;
  terms: Map<string, Set<string>>;
  bm25: Bm25Index;
  vectors: { id: string; vector: Float32Array }[];
}

/**
 * The text keyword search and the coverage check see. Sentences flagged as addressed to an AI are
 * left out: they are never quoted or shown to the model, so they must not make a question look
 * covered ("is there a free lifetime battery?" matching only a planted forum post) or pull their
 * chunk up the ranking.
 */
export function searchableText(chunk: Pick<SearchableChunk, "text" | "flags">): string {
  if (!chunk.flags.includes(INJECTION_FLAG)) return chunk.text;
  return redactInjectedSentences(chunk.text).split(REDACTED_INSTRUCTION).join(" ");
}

/**
 * Two signals decide whether the docs cover a question: lexical coverage (share of the query's
 * IDF weight found in the top passages) and the best cosine similarity, whose scale depends on
 * the embedder (`threshold`). Calibrated on eval/golden.json, including its unanswerable set.
 */
export function judgeConfidence(
  coverage: number,
  topCosine: number | null,
  threshold: number,
  hasPassages: boolean,
): RetrievalConfidence {
  const cos = topCosine ?? 0;
  const answerable =
    hasPassages &&
    (coverage >= 0.6 ||
      cos >= threshold + 0.18 ||
      (cos >= threshold && coverage >= 0.3) ||
      (coverage >= 0.5 && cos >= threshold - 0.03));
  const relevant = hasPassages && (answerable || coverage >= 0.3 || cos >= threshold - 0.07);
  return { coverage, topCosine, answerable, relevant };
}

export class HybridRetriever {
  private state: IndexState | null = null;
  private building: Promise<IndexState> | null = null;

  constructor(
    private readonly repo: Repository,
    private readonly getEmbedder: () => Promise<Embedder>,
  ) {}

  private async index(embedder: Embedder): Promise<IndexState> {
    const version = await this.repo.getIndexVersion();
    if (this.state && this.state.version === version && this.state.embedderId === embedder.id) return this.state;
    this.building ??= (async () => {
      const all = await this.repo.listSearchableChunks();
      const chunks = new Map(all.map((c) => [c.id, c]));
      const terms = new Map<string, Set<string>>();
      const docs = all.map((c) => {
        const tokens = tokenize(indexText(c.documentTitle, c.headingPath, searchableText(c)));
        terms.set(c.id, new Set(tokens));
        return { id: c.id, tokens };
      });
      const state: IndexState = {
        version,
        embedderId: embedder.id,
        chunks,
        terms,
        bm25: new Bm25Index(docs),
        // Vectors from another embedder live on a different scale; they wait for a re-index.
        vectors: all
          .filter((c) => c.embedding && c.embeddingModel === embedder.id)
          .map((c) => ({ id: c.id, vector: c.embedding as Float32Array })),
      };
      this.state = state;
      return state;
    })().finally(() => {
      this.building = null;
    });
    return this.building;
  }

  async search(query: string, options: RetrieveOptions = {}): Promise<RetrievalResult> {
    const limit = options.limit ?? 5;
    const candidates = options.candidates ?? 20;
    const mode = options.mode ?? "hybrid";
    const embedder = await this.getEmbedder();
    const state = await this.index(embedder);
    const queryTokens = tokenize(query);

    const bm25Hits = mode === "vector" ? [] : state.bm25.search(queryTokens, candidates);
    let vectorHits: { id: string; score: number }[] = [];
    if (mode !== "bm25" && state.vectors.length) {
      const [queryVector] = await embedder.embed([query]);
      if (queryVector) vectorHits = cosineTopK(queryVector, state.vectors, candidates);
    }
    const cosineById = new Map(vectorHits.map((h) => [h.id, h.score]));

    // Vector first: on equal fused scores the semantic match wins the tie.
    const fused = reciprocalRankFusion([
      { name: "vector", ids: vectorHits.map((h) => h.id) },
      { name: "bm25", ids: bm25Hits.map((h) => h.id) },
    ]).slice(0, limit);

    const passages: RetrievedPassage[] = [];
    for (const hit of fused) {
      const c = state.chunks.get(hit.id);
      if (!c) continue;
      passages.push({
        chunkId: c.id,
        documentId: c.documentId,
        documentTitle: c.documentTitle,
        section: sectionLabel(c.documentTitle, c.headingPath),
        headingPath: c.headingPath,
        text: c.text,
        flags: c.flags,
        score: hit.score,
        bm25Rank: hit.ranks.bm25 ?? null,
        vectorRank: hit.ranks.vector ?? null,
        cosine: cosineById.get(c.id) ?? null,
      });
    }

    const coverage = this.coverage(state, queryTokens, passages.slice(0, 3));
    const topCosine = vectorHits[0]?.score ?? null;
    const confidence = judgeConfidence(coverage, topCosine, embedder.relevanceThreshold, passages.length > 0);
    return { passages, confidence, embedderId: embedder.id };
  }

  private coverage(state: IndexState, queryTokens: string[], top: RetrievedPassage[]): number {
    const unique = [...new Set(queryTokens)];
    if (!unique.length || !top.length) return 0;
    let total = 0;
    let covered = 0;
    for (const term of unique) {
      const weight = state.bm25.idf(term);
      total += weight;
      if (top.some((p) => state.terms.get(p.chunkId)?.has(term))) covered += weight;
    }
    return total ? covered / total : 0;
  }
}

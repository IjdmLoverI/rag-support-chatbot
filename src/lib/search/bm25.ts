export interface Bm25Options {
  k1?: number;
  b?: number;
}

export interface Bm25Hit {
  id: string;
  score: number;
}

interface Posting {
  doc: number;
  tf: number;
}

/** Okapi BM25 over pre-tokenized documents. Built once per index version, queried many times. */
export class Bm25Index {
  private readonly ids: string[] = [];
  private readonly lengths: number[] = [];
  private readonly postings = new Map<string, Posting[]>();
  private readonly avgLength: number;
  private readonly k1: number;
  private readonly b: number;

  constructor(docs: Iterable<{ id: string; tokens: string[] }>, options: Bm25Options = {}) {
    this.k1 = options.k1 ?? 1.2;
    this.b = options.b ?? 0.75;
    let total = 0;
    for (const { id, tokens } of docs) {
      const index = this.ids.length;
      this.ids.push(id);
      this.lengths.push(tokens.length);
      total += tokens.length;
      const counts = new Map<string, number>();
      for (const t of tokens) counts.set(t, (counts.get(t) ?? 0) + 1);
      for (const [term, tf] of counts) {
        let list = this.postings.get(term);
        if (!list) {
          list = [];
          this.postings.set(term, list);
        }
        list.push({ doc: index, tf });
      }
    }
    this.avgLength = this.ids.length ? total / this.ids.length : 0;
  }

  get size(): number {
    return this.ids.length;
  }

  documentFrequency(term: string): number {
    return this.postings.get(term)?.length ?? 0;
  }

  /** BM25+ style idf that never goes negative; unseen terms get the maximum value. */
  idf(term: string): number {
    const n = this.ids.length;
    const df = this.documentFrequency(term);
    return Math.log(1 + (n - df + 0.5) / (df + 0.5));
  }

  search(queryTokens: string[], limit = 10): Bm25Hit[] {
    if (!this.ids.length || !queryTokens.length) return [];
    const scores = new Map<number, number>();
    for (const term of new Set(queryTokens)) {
      const list = this.postings.get(term);
      if (!list) continue;
      const idf = this.idf(term);
      for (const { doc, tf } of list) {
        const len = this.lengths[doc] ?? 0;
        const norm = tf + this.k1 * (1 - this.b + (this.b * len) / (this.avgLength || 1));
        const add = idf * ((tf * (this.k1 + 1)) / norm);
        scores.set(doc, (scores.get(doc) ?? 0) + add);
      }
    }
    return [...scores.entries()]
      .sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .slice(0, limit)
      .map(([doc, score]) => ({ id: this.ids[doc] as string, score }));
  }
}

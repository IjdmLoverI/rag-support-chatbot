export interface RankedList {
  name: string;
  ids: string[];
  weight?: number;
}

export interface FusedHit {
  id: string;
  score: number;
  /** 1-based rank of the id in each input list, keyed by list name. */
  ranks: Record<string, number>;
}

/**
 * Reciprocal rank fusion (Cormack et al., 2009): score = sum of w / (k + rank).
 * It only looks at ranks, so BM25 scores and cosine similarities never need to share a scale.
 */
export function reciprocalRankFusion(lists: RankedList[], k = 60): FusedHit[] {
  const fused = new Map<string, FusedHit>();
  for (const list of lists) {
    const weight = list.weight ?? 1;
    list.ids.forEach((id, index) => {
      const rank = index + 1;
      let hit = fused.get(id);
      if (!hit) {
        hit = { id, score: 0, ranks: {} };
        fused.set(id, hit);
      }
      if (hit.ranks[list.name] === undefined) {
        hit.ranks[list.name] = rank;
        hit.score += weight / (k + rank);
      }
    });
  }
  // Ties are common (rank 2 + rank 3 scores the same as rank 3 + rank 2). Break them by the
  // best single rank, then by the lists in the order given, so results never depend on ids.
  const rankIn = (hit: FusedHit, name: string) => hit.ranks[name] ?? Number.POSITIVE_INFINITY;
  return [...fused.values()].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const best = bestRank(a) - bestRank(b);
    if (best !== 0) return best;
    for (const list of lists) {
      const ra = rankIn(a, list.name);
      const rb = rankIn(b, list.name);
      if (ra !== rb) return ra < rb ? -1 : 1;
    }
    return a.id.localeCompare(b.id);
  });
}

function bestRank(hit: FusedHit): number {
  return Math.min(...Object.values(hit.ranks));
}

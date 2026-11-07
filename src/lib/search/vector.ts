export interface VectorHit {
  id: string;
  score: number;
}

export function l2Normalize(vector: Float32Array): Float32Array {
  let sum = 0;
  for (const v of vector) sum += v * v;
  const norm = Math.sqrt(sum);
  if (norm === 0) return vector;
  const out = new Float32Array(vector.length);
  for (let i = 0; i < vector.length; i++) out[i] = (vector[i] as number) / norm;
  return out;
}

export function dot(a: Float32Array, b: Float32Array): number {
  const n = Math.min(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < n; i++) sum += (a[i] as number) * (b[i] as number);
  return sum;
}

/**
 * Exact nearest neighbours by cosine similarity. Vectors are stored normalised, so cosine is a
 * dot product. A linear scan is fine for help centres with a few thousand chunks; larger
 * corpora move to pgvector (see docs/postgres.md).
 */
export function cosineTopK(
  query: Float32Array,
  items: Iterable<{ id: string; vector: Float32Array }>,
  limit: number,
): VectorHit[] {
  const hits: VectorHit[] = [];
  for (const item of items) {
    if (item.vector.length !== query.length) continue;
    hits.push({ id: item.id, score: dot(query, item.vector) });
  }
  hits.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  return hits.slice(0, limit);
}

export function toBlob(vector: Float32Array): Buffer {
  return Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength);
}

export function fromBlob(blob: Uint8Array): Float32Array {
  // Copy so the Float32Array is aligned regardless of the source buffer offset.
  const copy = new Uint8Array(blob.byteLength);
  copy.set(blob);
  return new Float32Array(copy.buffer);
}

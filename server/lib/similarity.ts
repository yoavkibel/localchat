export function cosineSimilarity(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length) throw new Error('Vector length mismatch');
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

export function topK<T extends { embedding: Float32Array }>(
  query: ArrayLike<number>,
  items: T[],
  k: number,
): (T & { score: number })[] {
  return items
    .map((it) => ({ ...it, score: cosineSimilarity(query, it.embedding) }))
    .sort((x, y) => y.score - x.score)
    .slice(0, k);
}

export function vecToBuffer(v: number[] | Float32Array): Buffer {
  const f = v instanceof Float32Array ? v : new Float32Array(v);
  return Buffer.from(f.buffer, f.byteOffset, f.byteLength);
}

export function bufferToVec(b: Buffer): Float32Array {
  const copy = new Uint8Array(b); // copy so alignment is guaranteed
  return new Float32Array(copy.buffer, 0, copy.byteLength / 4);
}

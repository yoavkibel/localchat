import { describe, it, expect } from 'vitest';
import { cosineSimilarity, topK, vecToBuffer, bufferToVec } from '../server/lib/similarity';

describe('cosineSimilarity', () => {
  it('is 1 for identical, 0 for orthogonal, -1 for opposite', () => {
    expect(cosineSimilarity([1, 2, 3], [1, 2, 3])).toBeCloseTo(1);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0);
    expect(cosineSimilarity([1, 1], [-1, -1])).toBeCloseTo(-1);
  });
  it('ignores magnitude', () => {
    expect(cosineSimilarity([1, 2], [10, 20])).toBeCloseTo(1);
  });
  it('handles zero vectors and mismatched lengths', () => {
    expect(cosineSimilarity([0, 0], [1, 1])).toBe(0);
    expect(() => cosineSimilarity([1], [1, 2])).toThrow();
  });
});

describe('topK and serialization', () => {
  it('ranks by similarity', () => {
    const items = [
      { id: 'a', embedding: new Float32Array([1, 0]) },
      { id: 'b', embedding: new Float32Array([0.9, 0.1]) },
      { id: 'c', embedding: new Float32Array([0, 1]) },
    ];
    const r = topK([1, 0], items, 2);
    expect(r.map((x) => x.id)).toEqual(['a', 'b']);
  });
  it('round-trips Float32 through Buffer', () => {
    const v = [0.25, -1.5, 3.125];
    expect(Array.from(bufferToVec(vecToBuffer(v)))).toEqual(v);
  });
});

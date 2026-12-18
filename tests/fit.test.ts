import { describe, it, expect } from 'vitest';
import { estimateFit, kvCacheBytes } from '../server/lib/fit';

const GB = 1024 ** 3;
const RAM = 32 * GB;

describe('estimateFit', () => {
  it('labels small models as great', () => {
    expect(estimateFit({ modelBytes: 5 * GB, kvBytes: 1 * GB, totalRamBytes: RAM }).label).toBe('great');
  });
  it('labels 60-70% of RAM as tight', () => {
    expect(estimateFit({ modelBytes: 20 * GB, kvBytes: 1 * GB, totalRamBytes: RAM }).label).toBe('tight');
  });
  it('labels over 70% as too large', () => {
    expect(estimateFit({ modelBytes: 23 * GB, kvBytes: 1 * GB, totalRamBytes: RAM }).label).toBe('too_large');
    expect(estimateFit({ modelBytes: 65 * GB, kvBytes: 0, totalRamBytes: RAM }).label).toBe('too_large');
  });
  it('counts KV cache toward the limit', () => {
    expect(estimateFit({ modelBytes: 21 * GB, kvBytes: 0, totalRamBytes: RAM }).label).toBe('tight');
    expect(estimateFit({ modelBytes: 21 * GB, kvBytes: 2 * GB, totalRamBytes: RAM }).label).toBe('too_large');
  });
  it('reports a budget of 70% of RAM', () => {
    expect(estimateFit({ modelBytes: 1, kvBytes: 0, totalRamBytes: 1000 }).budgetBytes).toBe(700);
  });
});

describe('kvCacheBytes', () => {
  it('matches the hand calculation (qwen2.5 7B, 8k ctx)', () => {
    // 2 * 28 layers * 4 kv heads * (3584/28=128) * 2 bytes * 8192
    const expected = 2 * 28 * 4 * 128 * 2 * 8192;
    expect(kvCacheBytes({ blockCount: 28, headCountKv: 4, headCount: 28, embeddingLength: 3584 }, 8192)).toBe(expected);
  });
  it('scales linearly with context', () => {
    const p = { blockCount: 32, headCountKv: 8, headCount: 32, embeddingLength: 4096 };
    expect(kvCacheBytes(p, 16384)).toBe(2 * kvCacheBytes(p, 8192));
  });
});

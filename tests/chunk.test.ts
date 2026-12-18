import { describe, it, expect } from 'vitest';
import { chunkText } from '../server/lib/chunk';
import { estimateTokens } from '../shared/tokens';

describe('chunkText', () => {
  it('returns [] for empty and a single chunk for short text', () => {
    expect(chunkText('   ')).toEqual([]);
    expect(chunkText('hello world')).toEqual([{ index: 0, text: 'hello world' }]);
  });

  it('splits long text into ~800-token chunks with overlap and full coverage', () => {
    const para = 'The quick brown fox jumps over the lazy dog. ';
    const text = para.repeat(600);
    const chunks = chunkText(text, 800, 100);
    expect(chunks.length).toBeGreaterThan(5);
    for (const c of chunks) expect(estimateTokens(c.text)).toBeLessThanOrEqual(820);
    // indexes are sequential
    chunks.forEach((c, i) => expect(c.index).toBe(i));
    // overlap: the start of chunk n+1 appears inside the tail of chunk n
    const tail = chunks[0].text.slice(-150);
    const headNext = chunks[1].text.slice(0, 40);
    expect(tail.includes(headNext) || chunks[0].text.includes(headNext)).toBe(true);
  });

  it('never loops forever on text without break characters', () => {
    const chunks = chunkText('x'.repeat(20000), 100, 20);
    expect(chunks.length).toBeGreaterThan(10);
  });

  it('covers every word of the source', () => {
    const words = Array.from({ length: 3000 }, (_, i) => `w${i}`);
    const chunks = chunkText(words.join(' '), 200, 30);
    const seen = new Set(chunks.flatMap((c) => c.text.split(/\s+/)));
    for (const w of words) expect(seen.has(w)).toBe(true);
  });
});

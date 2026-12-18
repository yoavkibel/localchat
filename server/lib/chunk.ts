import { estimateTokens } from '../../shared/tokens.js';

export interface TextChunk {
  index: number;
  text: string;
}

/**
 * Split text into chunks of about `chunkTokens` tokens with `overlapTokens` overlap.
 * Works on a character budget derived from the token estimate. Prefers to cut at a
 * paragraph/line/sentence/space boundary found in the last 20% of the window.
 */
export function chunkText(text: string, chunkTokens = 800, overlapTokens = 100): TextChunk[] {
  const clean = text.replace(/\r\n/g, '\n').trim();
  if (!clean) return [];
  const charsPerToken = 3.6;
  const size = Math.max(50, Math.floor(chunkTokens * charsPerToken));
  const overlap = Math.min(Math.floor(overlapTokens * charsPerToken), Math.floor(size / 2));

  if (clean.length <= size) return [{ index: 0, text: clean }];

  const chunks: TextChunk[] = [];
  let start = 0;
  while (start < clean.length) {
    let end = Math.min(start + size, clean.length);
    if (end < clean.length) {
      const windowStart = start + Math.floor(size * 0.8);
      const slice = clean.slice(windowStart, end);
      const breaks = ['\n\n', '\n', '. ', ' '];
      for (const b of breaks) {
        const at = slice.lastIndexOf(b);
        if (at >= 0) {
          end = windowStart + at + b.length;
          break;
        }
      }
    }
    const piece = clean.slice(start, end).trim();
    if (piece) chunks.push({ index: chunks.length, text: piece });
    if (end >= clean.length) break;
    // step forward, keeping the overlap; always make progress
    start = Math.max(end - overlap, start + 1);
  }
  return chunks;
}

export function chunkTokenCount(c: TextChunk): number {
  return estimateTokens(c.text);
}

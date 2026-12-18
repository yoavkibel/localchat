import type { FitLabel } from '../../shared/types.js';

export const RAM_FRACTION_LIMIT = 0.7; // model + KV cache must stay under this share of RAM
export const RAM_FRACTION_GREAT = 0.6; // below this is comfortable

export interface KvParams {
  blockCount: number;
  headCountKv: number;
  headCount: number;
  embeddingLength: number;
}

/** KV cache bytes for fp16 K and V: 2 (K,V) * layers * kvHeads * headDim * 2 bytes * tokens */
export function kvCacheBytes(p: KvParams, ctxTokens: number): number {
  if (!p.headCount) return 0;
  const headDim = p.embeddingLength / p.headCount;
  return Math.round(2 * p.blockCount * p.headCountKv * headDim * 2 * ctxTokens);
}

export interface FitInput {
  modelBytes: number;
  kvBytes: number;
  totalRamBytes: number;
}

export function estimateFit({ modelBytes, kvBytes, totalRamBytes }: FitInput): {
  label: FitLabel;
  neededBytes: number;
  budgetBytes: number;
} {
  const needed = modelBytes + kvBytes;
  const budget = totalRamBytes * RAM_FRACTION_LIMIT;
  let label: FitLabel;
  if (needed > budget) label = 'too_large';
  else if (needed > totalRamBytes * RAM_FRACTION_GREAT) label = 'tight';
  else label = 'great';
  return { label, neededBytes: needed, budgetBytes: Math.round(budget) };
}

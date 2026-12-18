import os from 'node:os';
import type { DB } from '../db.js';
import type { InstalledModel, AppSettings } from '../../shared/types.js';
import { listTags, listRunning, showModel, modelInfoNum, type OllamaShow } from '../ollama.js';
import { estimateFit, kvCacheBytes } from './fit.js';
import { getSettings } from './settings.js';

export const FIT_CTX = 8192; // context length the fit estimate assumes

export function kvBytesFor(info: OllamaShow, ctx: number): number {
  const blockCount = modelInfoNum(info, 'block_count');
  const headCount = modelInfoNum(info, 'attention.head_count');
  const headCountKv = modelInfoNum(info, 'attention.head_count_kv') ?? headCount;
  const embeddingLength = modelInfoNum(info, 'embedding_length');
  if (!blockCount || !headCount || !headCountKv || !embeddingLength) {
    return Math.round(ctx * 150 * 1024); // conservative fallback ~150KB/token
  }
  return kvCacheBytes({ blockCount, headCount, headCountKv, embeddingLength }, ctx);
}

export async function listInstalled(db: DB): Promise<InstalledModel[]> {
  const [tags, running] = await Promise.all([listTags(), listRunning().catch(() => [])]);
  const settings = getSettings(db);
  const total = os.totalmem();
  const out: InstalledModel[] = [];
  for (const t of tags) {
    let info: OllamaShow = {};
    try {
      info = await showModel(t.name, t.digest);
    } catch {
      /* show failed; fall back to tag details */
    }
    const kv = kvBytesFor(info, FIT_CTX);
    const fit = estimateFit({ modelBytes: t.size, kvBytes: kv, totalRamBytes: total });
    const caps = info.capabilities ?? [];
    const run = running.find((r) => r.name === t.name);
    out.push({
      name: t.name,
      digest: t.digest,
      size: t.size,
      parameterSize: t.details?.parameter_size ?? info.details?.parameter_size ?? '',
      quantization: t.details?.quantization_level ?? info.details?.quantization_level ?? '',
      family: t.details?.family ?? '',
      modifiedAt: t.modified_at,
      capabilities: caps,
      contextLength: modelInfoNum(info, 'context_length'),
      fit: fit.label,
      fitDetail: { modelBytes: t.size, kvBytes: kv, budgetBytes: fit.budgetBytes },
      isDefault: settings.defaultModel === t.name,
      loaded: !!run,
      loadedSize: run?.size ?? null,
      isEmbedding: caps.includes('embedding') && !caps.includes('completion'),
    });
  }
  return out;
}

/** Resolve the model to use: explicit > project default > global default > first chat-capable installed model. */
export async function resolveModel(db: DB, ...candidates: (string | null | undefined)[]): Promise<string | null> {
  const tags = await listTags();
  const names = new Set(tags.map((t) => t.name));
  const settings: AppSettings = getSettings(db);
  for (const c of [...candidates, settings.defaultModel]) {
    if (c && names.has(c)) return c;
  }
  for (const t of tags) {
    if (!/embed/i.test(t.name)) return t.name;
  }
  return null;
}

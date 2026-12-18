import type { DB } from '../db.js';
import type { SourceRef } from '../../shared/types.js';
import { estimateTokens } from '../../shared/tokens.js';
import { EMBED_MODEL } from '../config.js';
import { ollamaFetch, ollamaJson, listTags, ndjson } from '../ollama.js';
import { chunkText } from './chunk.js';
import { topK, vecToBuffer, bufferToVec } from './similarity.js';

export const DIRECT_FRACTION = 0.4;

interface FileRow {
  id: string;
  name: string;
  text: string;
  tokens: number;
}

export interface RetrievalResult {
  /** text to append to the system prompt (empty when the project has no files) */
  context: string;
  sources: SourceRef[];
  mode: 'none' | 'direct' | 'embedding';
}

export async function ensureEmbedModel(onStatus?: (s: string) => void): Promise<void> {
  const tags = await listTags();
  if (tags.some((t) => t.name === EMBED_MODEL || t.name === EMBED_MODEL + ':latest')) return;
  onStatus?.(`Downloading embedding model ${EMBED_MODEL} (one time, needs internet)…`);
  const res = await ollamaFetch('/api/pull', { method: 'POST', json: { model: EMBED_MODEL, stream: true } });
  for await (const ev of ndjson<{ error?: string }>(res)) {
    if (ev.error) throw new Error(ev.error);
  }
}

export async function embed(texts: string[]): Promise<number[][]> {
  const out: number[][] = [];
  const batch = 16;
  for (let i = 0; i < texts.length; i += batch) {
    const r = await ollamaJson<{ embeddings: number[][] }>('/api/embed', { model: EMBED_MODEL, input: texts.slice(i, i + batch) });
    out.push(...r.embeddings);
  }
  return out;
}

/** Chunk + embed any project file that does not have chunks yet. */
export async function ensureProjectEmbeddings(db: DB, projectId: string, onStatus?: (s: string) => void): Promise<void> {
  const pending = db
    .prepare(
      `SELECT f.id, f.name, f.text FROM files f
       WHERE f.project_id = ? AND NOT EXISTS (SELECT 1 FROM chunks c WHERE c.file_id = f.id AND c.embedding IS NOT NULL)`,
    )
    .all(projectId) as { id: string; name: string; text: string }[];
  if (pending.length === 0) return;
  await ensureEmbedModel(onStatus);
  for (const f of pending) {
    onStatus?.(`Indexing ${f.name}…`);
    const chunks = chunkText(f.text, 800, 100);
    const vecs = await embed(chunks.map((c) => c.text));
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM chunks WHERE file_id = ?').run(f.id);
      const ins = db.prepare('INSERT INTO chunks (file_id, project_id, idx, text, embedding) VALUES (?, ?, ?, ?, ?)');
      chunks.forEach((c, i) => ins.run(f.id, projectId, c.index, c.text, vecToBuffer(vecs[i])));
    });
    tx();
  }
}

export async function retrieveForProject(
  db: DB,
  projectId: string,
  query: string,
  numCtx: number,
  onStatus?: (s: string) => void,
): Promise<RetrievalResult> {
  const files = db.prepare('SELECT id, name, text, tokens FROM files WHERE project_id = ? ORDER BY created_at').all(projectId) as FileRow[];
  if (files.length === 0) return { context: '', sources: [], mode: 'none' };

  const total = files.reduce((n, f) => n + f.tokens, 0);
  const budget = Math.floor(numCtx * DIRECT_FRACTION);

  if (total <= budget) {
    const context = files.map((f) => `<document name="${f.name}">\n${f.text}\n</document>`).join('\n\n');
    const sources: SourceRef[] = files.map((f) => ({ fileId: f.id, fileName: f.name, mode: 'full', chunks: [] }));
    return { context, sources, mode: 'direct' };
  }

  await ensureProjectEmbeddings(db, projectId, onStatus);
  onStatus?.('Searching project files…');
  const [qvec] = await embed([query.slice(0, 4000)]);
  const rows = db
    .prepare(
      `SELECT c.file_id AS fileId, f.name AS fileName, c.idx, c.text, c.embedding
       FROM chunks c JOIN files f ON f.id = c.file_id WHERE c.project_id = ? AND c.embedding IS NOT NULL`,
    )
    .all(projectId) as { fileId: string; fileName: string; idx: number; text: string; embedding: Buffer }[];
  const items = rows.map((r) => ({ ...r, embedding: bufferToVec(r.embedding) }));
  const ranked = topK(qvec, items, 12);

  // take best chunks while they fit the token budget (max 8)
  const picked: typeof ranked = [];
  let used = 0;
  for (const r of ranked) {
    const t = estimateTokens(r.text);
    if (picked.length >= 8 || used + t > budget) continue;
    picked.push(r);
    used += t;
  }
  const byFile = new Map<string, SourceRef>();
  for (const p of picked) {
    let s = byFile.get(p.fileId);
    if (!s) {
      s = { fileId: p.fileId, fileName: p.fileName, mode: 'chunk', chunks: [] };
      byFile.set(p.fileId, s);
    }
    s.chunks.push({ index: p.idx, score: Math.round(p.score * 1000) / 1000, text: p.text });
  }
  const context = picked.map((p) => `<excerpt file="${p.fileName}" part="${p.idx + 1}">\n${p.text}\n</excerpt>`).join('\n\n');
  return { context, sources: [...byFile.values()], mode: 'embedding' };
}

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import os from 'node:os';
import type { DB } from '../db.js';
import type { CatalogItem } from '../../shared/types.js';
import { listInstalled } from '../lib/models.js';
import { getSettings, patchSettings } from '../lib/settings.js';
import { buildCatalog, checkForUpdates, getCachedCheck } from '../lib/updates.js';
import { ollamaFetch, ollamaJson, ndjson, listTags, invalidateShow, friendlyError, ollamaVersion } from '../ollama.js';
import { openSse } from '../lib/sse.js';
import { DATA_DIR } from '../config.js';

const PullSchema = z.object({ name: z.string().min(1).max(200), makeDefault: z.boolean().optional() });

export function registerModelRoutes(app: FastifyInstance, db: DB): void {
  app.get('/api/health', async () => {
    const version = await ollamaVersion();
    let modelCount = 0;
    if (version) {
      try {
        modelCount = (await listTags()).length;
      } catch {
        /* ignore */
      }
    }
    return {
      ollama: version ? 'running' : 'not_running',
      ollamaVersion: version ?? undefined,
      modelCount,
      defaultModel: getSettings(db).defaultModel,
      totalRamBytes: os.totalmem(),
      platform: process.platform,
      dataDir: DATA_DIR,
    };
  });

  app.get('/api/models', async (_req, reply) => {
    try {
      return await listInstalled(db);
    } catch (e) {
      const f = friendlyError(e);
      return reply.code(503).send({ error: f.message, kind: f.kind });
    }
  });

  app.post('/api/models/default', async (req, reply) => {
    const { name } = z.object({ name: z.string() }).parse(req.body);
    const tags = await listTags();
    if (!tags.some((t) => t.name === name)) return reply.code(404).send({ error: 'That model is not installed.' });
    return patchSettings(db, { defaultModel: name });
  });

  app.delete('/api/models', async (req, reply) => {
    const { name } = z.object({ name: z.string() }).parse(req.query);
    const models = await listInstalled(db);
    const chatModels = models.filter((m) => !m.isEmbedding);
    const target = models.find((m) => m.name === name);
    if (!target) return reply.code(404).send({ error: 'Model not found.' });
    if (!target.isEmbedding && chatModels.length <= 1)
      return reply.code(400).send({ error: 'This is your only chat model. Install another one before deleting it.' });
    await ollamaFetch('/api/delete', { method: 'DELETE', json: { model: name } });
    invalidateShow(name);
    if (getSettings(db).defaultModel === name) {
      const next = chatModels.find((m) => m.name !== name);
      patchSettings(db, { defaultModel: next?.name ?? null });
    }
    return { ok: true };
  });

  // Pull with live progress. Aborting the request cancels the download; Ollama keeps partial
  // layers on disk, so pulling the same tag again resumes where it stopped.
  app.post('/api/models/pull', async (req, reply) => {
    const body = PullSchema.parse(req.body);
    const sse = openSse(reply);
    try {
      const res = await ollamaFetch('/api/pull', { method: 'POST', json: { model: body.name, stream: true }, signal: sse.signal });
      for await (const ev of ndjson<{ status: string; digest?: string; total?: number; completed?: number; error?: string }>(res)) {
        if (ev.error) throw new Error(ev.error);
        sse.send('progress', ev);
      }
      invalidateShow(body.name);
      let madeDefault = false;
      const current = getSettings(db).defaultModel;
      if (body.makeDefault || !current) {
        sse.send('stage', { text: 'Running a quick test prompt…' });
        const ok = await quickTest(body.name);
        if (ok) {
          patchSettings(db, { defaultModel: body.name });
          madeDefault = true;
        } else {
          sse.send('warning', { message: `${body.name} downloaded but failed the test prompt, so your previous default was kept.` });
        }
      }
      sse.send('done', { name: body.name, madeDefault });
    } catch (e) {
      if (sse.signal.aborted) sse.send('cancelled', {});
      else sse.send('error', { message: friendlyError(e).kind === 'other' ? ((e as Error).message || friendlyError(e).message).slice(0, 200) : friendlyError(e).message });
    }
    sse.end();
  });

  app.get('/api/catalog', async (_req, reply) => {
    try {
      const installed = await listInstalled(db).catch(() => []);
      const items: CatalogItem[] = buildCatalog(installed);
      const cached = getCachedCheck(db);
      const updates = new Set(cached.suggestions.filter((s) => s.kind === 'update').map((s) => s.tag));
      return items.map((i) => ({ ...i, updateAvailable: updates.has(i.tag) }));
    } catch (e) {
      return reply.code(500).send({ error: friendlyError(e).message });
    }
  });

  app.get('/api/updates', async () => getCachedCheck(db));
  app.post('/api/updates/check', async () => {
    const installed = await listInstalled(db).catch(() => []);
    return checkForUpdates(db, installed);
  });

  app.get('/api/settings', async () => getSettings(db));
  app.patch('/api/settings', async (req) => {
    const patch = z
      .object({
        defaultModel: z.string().nullable().optional(),
        defaultTemperature: z.number().min(0).max(2).optional(),
        defaultNumCtx: z.number().int().min(512).max(262144).optional(),
        globalSystemPrompt: z.string().max(20000).optional(),
        theme: z.enum(['system', 'light', 'dark']).optional(),
        artifactReview: z.boolean().optional(),
      })
      .parse(req.body);
    return patchSettings(db, patch);
  });
}

/** A model passes if it produces any text for a trivial prompt. */
export async function quickTest(model: string): Promise<boolean> {
  try {
    const r = await ollamaJson<{ message?: { content?: string; thinking?: string } }>('/api/chat', {
      model,
      stream: false,
      messages: [{ role: 'user', content: 'Reply with the single word: OK' }],
      options: { num_predict: 64, num_ctx: 2048 },
    });
    return !!(r.message?.content?.trim() || r.message?.thinking?.trim());
  } catch {
    return false;
  }
}

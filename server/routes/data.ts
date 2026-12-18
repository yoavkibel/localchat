import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { DB } from '../db.js';

const TABLES = ['settings', 'projects', 'files', 'chats', 'messages'] as const;

export function registerDataRoutes(app: FastifyInstance, db: DB): void {
  // Everything except embeddings (they are rebuilt automatically when needed).
  app.get('/api/export', async (_req, reply) => {
    const dump: Record<string, unknown> = { app: 'localchat', version: 1, exportedAt: new Date().toISOString() };
    for (const t of TABLES) dump[t] = db.prepare(`SELECT * FROM ${t}${t === 'messages' ? ' ORDER BY seq' : ''}`).all();
    reply.header('content-type', 'application/json');
    reply.header('content-disposition', `attachment; filename="localchat-export-${new Date().toISOString().slice(0, 10)}.json"`);
    return JSON.stringify(dump);
  });

  // Merge import: rows with the same id are replaced, everything else is kept.
  app.post('/api/import', { bodyLimit: 512 * 1024 * 1024 }, async (req, reply) => {
    const dump = z
      .object({ app: z.literal('localchat'), version: z.number() })
      .passthrough()
      .safeParse(req.body);
    if (!dump.success) return reply.code(400).send({ error: 'This is not a LocalChat export file.' });
    const data = dump.data as Record<string, unknown>;
    const counts: Record<string, number> = {};
    const tx = db.transaction(() => {
      for (const t of TABLES) {
        const rows = (data[t] as Record<string, unknown>[] | undefined) ?? [];
        counts[t] = rows.length;
        for (const row of rows) {
          // `seq` is re-assigned on import so it can never clobber an existing message
          const cols = Object.keys(row).filter((c) => /^[a-z_]+$/.test(c) && !(t === 'messages' && c === 'seq'));
          if (cols.length === 0) continue;
          const sql = `INSERT OR REPLACE INTO ${t} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`;
          db.prepare(sql).run(...cols.map((c) => row[c] as string | number | null));
        }
      }
    });
    try {
      tx();
    } catch (e) {
      req.log.warn({ err: e }, 'import failed');
      return reply.code(400).send({ error: 'Import failed: the file is damaged or from an incompatible version. Nothing was changed.' });
    }
    return { ok: true, counts };
  });
}

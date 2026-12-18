import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Repo } from '../lib/repo.js';
import type { SearchHit } from '../../shared/types.js';
import { resolveModel } from '../lib/models.js';
import { ollamaJson, friendlyError } from '../ollama.js';

const PatchSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  model: z.string().nullable().optional(),
  pinned: z.boolean().optional(),
  systemPrompt: z.string().max(50000).optional(),
  temperature: z.number().min(0).max(2).nullable().optional(),
  numCtx: z.number().int().min(512).max(262144).nullable().optional(),
  projectId: z.string().nullable().optional(),
});

/** Turn free text into a safe FTS5 query: every word quoted, last word as a prefix match. */
export function toFtsQuery(q: string): string | null {
  const words = q.split(/[^\p{L}\p{N}_]+/u).filter(Boolean).slice(0, 12);
  if (words.length === 0) return null;
  return words.map((w, i) => `"${w}"${i === words.length - 1 ? '*' : ''}`).join(' ');
}

async function oneShot(model: string, prompt: string, maxTokens: number): Promise<string> {
  const r = await ollamaJson<{ message?: { content?: string } }>('/api/chat', {
    model,
    stream: false,
    think: false,
    messages: [{ role: 'user', content: prompt }],
    options: { temperature: 0.3, num_predict: maxTokens, num_ctx: 4096 },
  });
  return (r.message?.content ?? '').trim();
}

export function registerChatRoutes(app: FastifyInstance, repo: Repo): void {
  app.get('/api/chats', async () => repo.listChats());

  app.post('/api/chats', async (req) => {
    const b = z.object({ projectId: z.string().nullable().optional(), model: z.string().nullable().optional() }).parse(req.body ?? {});
    const project = b.projectId ? repo.getProject(b.projectId) : null;
    return repo.createChat({ projectId: project?.id ?? null, model: b.model ?? project?.defaultModel ?? null });
  });

  app.get('/api/chats/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const chat = repo.getChat(id);
    if (!chat) return reply.code(404).send({ error: 'Chat not found' });
    return { ...chat, messages: repo.listMessages(id) };
  });

  app.patch('/api/chats/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const p = PatchSchema.parse(req.body);
    if (!repo.getChat(id)) return reply.code(404).send({ error: 'Chat not found' });
    if (p.projectId && !repo.getProject(p.projectId)) return reply.code(404).send({ error: 'Project not found' });
    return repo.updateChat(id, { ...p, ...(p.title ? { titleManual: true } : {}) });
  });

  app.delete('/api/chats/:id', async (req) => {
    repo.deleteChat((req.params as { id: string }).id);
    return { ok: true };
  });

  app.delete('/api/messages/:id', async (req, reply) => {
    const m = repo.getMessage((req.params as { id: string }).id);
    if (!m) return reply.code(404).send({ error: 'Message not found' });
    repo.deleteMessage(m.id);
    return { ok: true };
  });

  app.get('/api/search', async (req) => {
    const { q } = z.object({ q: z.string().max(200) }).parse(req.query);
    const hits: SearchHit[] = [];
    const seen = new Set<string>();
    const fts = toFtsQuery(q);
    if (fts) {
      const rows = repo.db
        .prepare(
          `SELECT f.chat_id AS chatId, f.message_id AS messageId, c.title AS title,
                  snippet(messages_fts, 0, '<mark>', '</mark>', '…', 14) AS snippet
           FROM messages_fts f JOIN chats c ON c.id = f.chat_id
           WHERE messages_fts MATCH ? ORDER BY rank LIMIT 60`,
        )
        .all(fts) as SearchHit[];
      for (const r of rows) {
        if (seen.has(r.chatId)) continue;
        seen.add(r.chatId);
        hits.push(r);
      }
    }
    const titleRows = repo.db
      .prepare(`SELECT id AS chatId, title FROM chats WHERE title LIKE ? ESCAPE '\\' ORDER BY updated_at DESC LIMIT 20`)
      .all(`%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%`) as { chatId: string; title: string }[];
    for (const r of titleRows) {
      if (seen.has(r.chatId)) continue;
      seen.add(r.chatId);
      hits.unshift({ chatId: r.chatId, title: r.title, snippet: '', messageId: null });
    }
    return hits;
  });

  // Title generation: client calls this after the first exchange; never blocks the stream.
  app.post('/api/chats/:id/title', async (req, reply) => {
    const { id } = req.params as { id: string };
    const chat = repo.getChat(id);
    if (!chat) return reply.code(404).send({ error: 'Chat not found' });
    if (chat.titleManual) return chat;
    const msgs = repo.listMessages(id).filter((m) => m.role !== 'system');
    const firstUser = msgs.find((m) => m.role === 'user');
    const firstAsst = msgs.find((m) => m.role === 'assistant');
    if (!firstUser) return chat;
    const fallback = firstUser.content.trim().replace(/\s+/g, ' ').slice(0, 50) || 'New chat';
    let title = fallback;
    try {
      const model = await resolveModel(repo.db, chat.model);
      if (model) {
        const raw = await oneShot(
          model,
          `Write a title of at most 5 words for this conversation. Reply with only the title, no quotes, no punctuation at the end.\n\nUser: ${firstUser.content.slice(0, 600)}\n\nAssistant: ${(firstAsst?.content ?? '').slice(0, 600)}`,
          200,
        );
        const cleaned = raw.split('\n')[0].replace(/^["'“”*#\s]+|["'“”*.\s]+$/g, '').slice(0, 80);
        if (cleaned) title = cleaned;
      }
    } catch (e) {
      req.log.info({ err: friendlyError(e).message }, 'title generation skipped');
    }
    return repo.updateChat(id, { title });
  });

  // Summarize older turns so the context window has room again.
  app.post('/api/chats/:id/summarize', async (req, reply) => {
    const { id } = req.params as { id: string };
    const chat = repo.getChat(id);
    if (!chat) return reply.code(404).send({ error: 'Chat not found' });
    const msgs = repo.listMessages(id).filter((m) => m.seq > chat.summaryUptoSeq && m.role !== 'system' && !m.error);
    if (msgs.length <= 4) return reply.code(400).send({ error: 'Not enough older messages to summarize yet.' });
    const older = msgs.slice(0, msgs.length - 4); // keep the 4 most recent messages verbatim
    const model = await resolveModel(repo.db, chat.model);
    if (!model) return reply.code(400).send({ error: 'No model available.' });
    const transcript = older.map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content.slice(0, 4000)}`).join('\n\n');
    try {
      const r = await ollamaJson<{ message?: { content?: string } }>('/api/chat', {
        model,
        stream: false,
        think: false,
        messages: [
          {
            role: 'user',
            content: `Summarize this conversation so it can be continued later. Keep decisions, facts, names, code identifiers and open questions. Be concise.\n\n${chat.summary ? `Earlier summary:\n${chat.summary}\n\n` : ''}${transcript}`,
          },
        ],
        options: { temperature: 0.2, num_predict: 700, num_ctx: 8192 },
      });
      const summary = (r.message?.content ?? '').trim();
      if (!summary) return reply.code(502).send({ error: 'The model returned an empty summary. Try again.' });
      return repo.updateChat(id, { summary, summaryUptoSeq: older[older.length - 1].seq });
    } catch (e) {
      return reply.code(503).send({ error: friendlyError(e).message });
    }
  });
}

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Repo } from '../lib/repo.js';
import type { Attachment, MessageStats, SourceRef } from '../../shared/types.js';
import { estimateTokens } from '../../shared/tokens.js';
import { getSettings } from '../lib/settings.js';
import { resolveModel } from '../lib/models.js';
import { showModel, modelInfoNum, ollamaFetch, ndjson, friendlyError, OllamaError } from '../ollama.js';
import { trimToContext, type PromptMessage } from '../lib/context.js';
import { retrieveForProject } from '../lib/retrieval.js';
import { openSse } from '../lib/sse.js';
import { extractArtifacts, ARTIFACT_PROMPT, REVIEW_PROMPT } from '../../shared/artifacts.js';

const AttachmentSchema = z.object({
  name: z.string().max(300),
  kind: z.enum(['text', 'image']),
  text: z.string().max(5_000_000).optional(),
  data: z.string().max(30_000_000).optional(),
  mime: z.string().optional(),
});

const SendSchema = z.object({
  content: z.string().max(200_000).optional(),
  attachments: z.array(AttachmentSchema).max(10).optional(),
  /** edit: replace this user message and everything after it */
  editMessageId: z.string().optional(),
  /** regenerate: drop this assistant message (and anything after) and answer again */
  regenerateMessageId: z.string().optional(),
  /** override model for this send (also saved on the chat) */
  model: z.string().optional(),
});

function userContentForModel(content: string, attachments: Attachment[]): string {
  const texts = attachments.filter((a) => a.kind === 'text' && a.text);
  if (texts.length === 0) return content;
  const docs = texts.map((a) => `<attachment name="${a.name}">\n${a.text}\n</attachment>`).join('\n\n');
  return `${docs}\n\n${content}`;
}

interface OllamaChatChunk {
  message?: { content?: string; thinking?: string };
  done?: boolean;
  prompt_eval_count?: number;
  eval_count?: number;
  eval_duration?: number;
  total_duration?: number;
  error?: string;
}

export function registerChatSend(app: FastifyInstance, repo: Repo): void {
  app.post('/api/chats/:id/send', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = SendSchema.parse(req.body ?? {});
    const chat = repo.getChat(id);
    if (!chat) return reply.code(404).send({ error: 'Chat not found' });
    const db = repo.db;
    const settings = getSettings(db);
    const project = chat.projectId ? repo.getProject(chat.projectId) : null;

    // Resolve model first so we can fail with a friendly message before touching history.
    let model: string | null;
    try {
      model = await resolveModel(db, body.model, chat.model, project?.defaultModel);
    } catch (e) {
      return reply.code(503).send({ error: friendlyError(e).message, kind: friendlyError(e).kind });
    }
    if (body.model && model !== body.model)
      return reply.code(404).send({ error: `Model "${body.model}" is not installed. Pull it from Settings → Models.`, kind: 'not_found' });
    if (!model) return reply.code(400).send({ error: 'No model installed. Open Settings → Models to download one.', kind: 'not_found' });

    let caps: string[] = [];
    let modelCtx: number | null = null;
    try {
      const info = await showModel(model);
      caps = info.capabilities ?? [];
      modelCtx = modelInfoNum(info, 'context_length');
    } catch (e) {
      return reply.code(e instanceof OllamaError ? e.status : 503).send({ error: friendlyError(e).message, kind: friendlyError(e).kind });
    }

    // ---- mutate history
    const attachments = (body.attachments ?? []) as Attachment[];
    if (attachments.some((a) => a.kind === 'image') && !caps.includes('vision')) {
      return reply.code(400).send({ error: `${model} cannot read images. Choose a vision-capable model.`, kind: 'other' });
    }
    if (body.regenerateMessageId) {
      const m = repo.getMessage(body.regenerateMessageId);
      if (!m || m.chatId !== id) return reply.code(404).send({ error: 'Message not found' });
      repo.truncateFrom(id, m.seq);
    } else if (body.editMessageId) {
      const m = repo.getMessage(body.editMessageId);
      if (!m || m.chatId !== id || m.role !== 'user') return reply.code(404).send({ error: 'Message not found' });
      repo.truncateFrom(id, m.seq);
      repo.addMessage({ chatId: id, role: 'user', content: body.content ?? '', attachments });
    } else {
      if (!body.content?.trim() && attachments.length === 0) return reply.code(400).send({ error: 'Message is empty' });
      repo.addMessage({ chatId: id, role: 'user', content: body.content ?? '', attachments });
    }
    if (model !== chat.model) repo.updateChat(id, { model });
    const history = repo.listMessages(id);
    const lastUser = [...history].reverse().find((m) => m.role === 'user');
    if (!lastUser || history[history.length - 1].role !== 'user') return reply.code(400).send({ error: 'Nothing to answer' });

    const assistant = repo.addMessage({ chatId: id, role: 'assistant', model });
    const sse = openSse(reply);
    sse.send('messages', { user: lastUser, assistant, history: repo.listMessages(id) });

    let content = '';
    let thinking = '';
    let sources: SourceRef[] = [];
    let error: string | null = null;
    let stats: MessageStats | null = null;
    const started = Date.now();

    try {
      const numCtx = Math.min(chat.numCtx ?? settings.defaultNumCtx, modelCtx ?? Infinity);
      const temperature = chat.temperature ?? settings.defaultTemperature;

      // ---- system prompt
      const base = chat.systemPrompt.trim() || project?.instructions.trim() || settings.globalSystemPrompt.trim();
      let system = `${base}${base ? '\n\n' : ''}${ARTIFACT_PROMPT}`;
      if (chat.projectId && project) {
        const r = await retrieveForProject(db, project.id, lastUser.content, numCtx, (s) => sse.send('status', { text: s }));
        sources = r.sources;
        if (r.context) {
          system += `${system ? '\n\n' : ''}Use the following project knowledge when relevant and say which file you used.\n\n${r.context}`;
        }
        if (sources.length) sse.send('sources', sources);
      }
      if (chat.summary) system += `${system ? '\n\n' : ''}Summary of the earlier conversation:\n${chat.summary}`;

      // ---- messages
      const live = history.filter((m) => m.seq > chat.summaryUptoSeq && m.id !== assistant.id && m.role !== 'system');
      const prompt: PromptMessage[] = [];
      if (system) prompt.push({ role: 'system', content: system });
      for (const m of live) {
        const images = m.attachments.filter((a) => a.kind === 'image' && a.data).map((a) => a.data as string);
        prompt.push({
          role: m.role as 'user' | 'assistant',
          content: m.role === 'user' ? userContentForModel(m.content, m.attachments) : m.content,
          ...(images.length ? { images } : {}),
        });
      }
      const trimmed = trimToContext(prompt, numCtx, 1024);

      let completionTokens = 0;
      let evalNs = 0;
      let promptTokens: number | undefined;
      // One streamed generation; tokens are forwarded to the client and appended to `content`.
      const runPass = async (messages: PromptMessage[]): Promise<string> => {
        let out = '';
        const res = await ollamaFetch('/api/chat', {
          method: 'POST',
          signal: sse.signal,
          json: {
            model,
            stream: true,
            messages,
            options: { temperature, num_ctx: numCtx },
            ...(caps.includes('thinking') ? { think: true } : {}),
          },
        });
        for await (const ev of ndjson<OllamaChatChunk>(res)) {
          if (ev.error) throw new OllamaError(ev.error, 'other');
          if (ev.message?.thinking) {
            thinking += ev.message.thinking;
            sse.send('thinking', { c: ev.message.thinking });
          }
          if (ev.message?.content) {
            out += ev.message.content;
            content += ev.message.content;
            sse.send('token', { c: ev.message.content });
          }
          if (ev.done) {
            completionTokens += ev.eval_count ?? estimateTokens(out);
            evalNs += ev.eval_duration ?? 0;
            promptTokens ??= ev.prompt_eval_count;
          }
        }
        return out;
      };
      const finishStats = () => {
        stats = {
          promptTokens,
          completionTokens,
          tokensPerSec: evalNs > 0 ? Math.round((completionTokens / (evalNs / 1e9)) * 10) / 10 : undefined,
          durationMs: Date.now() - started,
          trimmed: trimmed.trimmedTurns || undefined,
        };
      };

      const draft = await runPass(trimmed.messages);
      finishStats();

      // Self-review: if the draft is a runnable page, have the model proofread it and keep the corrected version.
      if (settings.artifactReview && extractArtifacts(draft).some((a) => a.complete)) {
        sse.send('reset', { status: 'Reviewing the page for bugs…' });
        const draftContent = content;
        content = '';
        try {
          const reviewed = await runPass([...trimmed.messages, { role: 'assistant', content: draft }, { role: 'user', content: REVIEW_PROMPT }]);
          if (!extractArtifacts(reviewed).some((a) => a.complete)) throw new Error('review returned no page');
          finishStats();
        } catch (e) {
          if (sse.signal.aborted || (e as Error).name === 'AbortError') {
            // stopped mid-review: fall back to the finished draft rather than a half-written rewrite
            content = draftContent;
            sse.send('reset', { status: '' });
            sse.send('token', { c: draftContent });
            throw e;
          }
          // review failed or came back empty: keep the draft
          content = draftContent;
          sse.send('reset', { status: '' });
          sse.send('token', { c: draftContent });
          req.log.warn({ err: e }, 'artifact review failed; kept draft');
        }
      }
    } catch (e) {
      if (sse.signal.aborted || (e as Error).name === 'AbortError') {
        stats = { ...(stats ?? {}), completionTokens: estimateTokens(content), durationMs: Date.now() - started, stopped: true };
      } else {
        error = friendlyError(e).message;
        if (e instanceof OllamaError) error = e.message;
        req.log.warn({ err: e }, 'chat stream failed');
      }
    }

    repo.finishMessage(assistant.id, { content, thinking, stats, sources, error });
    repo.touchChat(id);
    const final = repo.getMessage(assistant.id);
    if (error) sse.send('error', { message: error });
    sse.send('done', { message: final });
    sse.end();
  });
}

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import type { FastifyInstance } from 'fastify';

// Real-model integration test. Skipped automatically when Ollama is not running.
const OLLAMA = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
const MODEL = 'llama3.2:3b';
let available = false;
let app: FastifyInstance;
let base = '';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'localchat-test-'));

async function sse(url: string, body: unknown) {
  const res = await fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const text = await res.text();
  return text.split('\n\n').filter(Boolean).map((blk) => {
    const ev = /event: (.*)/.exec(blk)?.[1] ?? '';
    const data = JSON.parse(/data: (.*)/.exec(blk)?.[1] ?? 'null');
    return { ev, data };
  });
}

beforeAll(async () => {
  try {
    available = (await fetch(OLLAMA + '/api/version', { signal: AbortSignal.timeout(1500) })).ok;
  } catch {
    available = false;
  }
  if (!available) return;
  const tags = (await (await fetch(OLLAMA + '/api/tags')).json()) as { models: { name: string }[] };
  const have = tags.models.some((m) => m.name === MODEL);
  if (!have && process.env.LOCALCHAT_TEST_PULL === '1') spawnSync('ollama', ['pull', MODEL], { stdio: 'inherit' });
  else if (!have) {
    console.warn(`[integration] ${MODEL} not installed: skipping. Run "ollama pull ${MODEL}" or set LOCALCHAT_TEST_PULL=1.`);
    available = false;
    return;
  }
  process.env.LOCALCHAT_DATA_DIR = tmp;
  const { buildApp } = await import('../server/index');
  app = await buildApp(path.join(tmp, 'test.db'));
  await app.listen({ host: '127.0.0.1', port: 0 });
  base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
}, 600000);

afterAll(async () => {
  await app?.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('streaming chat against llama3.2:3b', () => {
  it('streams tokens, persists, edits, regenerates and stops cleanly', async (ctx) => {
    if (!available) return ctx.skip();
    const chat = (await (await fetch(base + '/api/chats', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json()) as { id: string };

    const events = await sse(`/api/chats/${chat.id}/send`, { content: 'Reply with exactly: pong', model: MODEL });
    const tokens = events.filter((e) => e.ev === 'token');
    expect(tokens.length).toBeGreaterThan(0);
    const done = events.find((e) => e.ev === 'done')!;
    expect(done.data.message.content.toLowerCase()).toContain('pong');
    expect(done.data.message.stats.completionTokens).toBeGreaterThan(0);

    // persisted
    let full = (await (await fetch(`${base}/api/chats/${chat.id}`)).json()) as { messages: { id: string; role: string }[] };
    expect(full.messages.map((m) => m.role)).toEqual(['user', 'assistant']);

    // edit user message => thread truncated and replaced
    await sse(`/api/chats/${chat.id}/send`, { content: 'Reply with exactly: ping', editMessageId: full.messages[0].id, model: MODEL });
    full = (await (await fetch(`${base}/api/chats/${chat.id}`)).json()) as typeof full;
    expect(full.messages).toHaveLength(2);

    // regenerate
    await sse(`/api/chats/${chat.id}/send`, { content: '', regenerateMessageId: full.messages[1].id, model: MODEL });
    full = (await (await fetch(`${base}/api/chats/${chat.id}`)).json()) as typeof full;
    expect(full.messages).toHaveLength(2);

    // full-text search finds it
    const hits = (await (await fetch(`${base}/api/search?q=ping`)).json()) as unknown[];
    expect(hits.length).toBeGreaterThan(0);
  }, 300000);

  it('abort keeps the partial reply and marks it stopped', async (ctx) => {
    if (!available) return ctx.skip();
    const chat = (await (await fetch(base + '/api/chats', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json()) as { id: string };
    const ctrl = new AbortController();
    const res = await fetch(`${base}/api/chats/${chat.id}/send`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, signal: ctrl.signal,
      body: JSON.stringify({ content: 'Write a very long story about a dragon.', model: MODEL }),
    });
    const reader = res.body!.getReader();
    let seen = '';
    while (!seen.includes('event: token')) seen += new TextDecoder().decode((await reader.read()).value);
    ctrl.abort();
    await new Promise((r) => setTimeout(r, 1500));
    const full = (await (await fetch(`${base}/api/chats/${chat.id}`)).json()) as { messages: { role: string; content: string; stats: { stopped?: boolean } }[] };
    const a = full.messages.find((m) => m.role === 'assistant')!;
    expect(a.stats.stopped).toBe(true);
  }, 120000);
});

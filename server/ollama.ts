import { OLLAMA_URL } from './config.js';

export class OllamaError extends Error {
  constructor(
    message: string,
    public kind: 'unreachable' | 'not_found' | 'oom' | 'other',
    public status = 500,
  ) {
    super(message);
  }
}

/** Turn any low-level failure into a short, human-readable message. Never leaks stack traces. */
export function friendlyError(e: unknown): { kind: OllamaError['kind']; message: string } {
  if (e instanceof OllamaError) return { kind: e.kind, message: e.message };
  const msg = e instanceof Error ? e.message : String(e);
  const cause = (e as { cause?: { code?: string } })?.cause?.code;
  if (cause === 'ECONNREFUSED' || /fetch failed|ECONNREFUSED|ECONNRESET|terminated/i.test(msg))
    return { kind: 'unreachable', message: 'Lost connection to Ollama. Make sure it is running (ollama serve), then retry.' };
  return { kind: 'other', message: 'Something went wrong talking to the model. Please retry.' };
}

function classify(status: number, body: string): OllamaError {
  let text = body;
  try {
    const j = JSON.parse(body) as { error?: string };
    if (j.error) text = j.error;
  } catch {
    /* keep raw */
  }
  if (status === 404 || /not found/i.test(text))
    return new OllamaError(`Model not found. Pull it from Settings → Models. (${text.slice(0, 120)})`, 'not_found', 404);
  if (/memory|alloc|out of/i.test(text))
    return new OllamaError('Not enough memory to load this model with the current context size. Pick a smaller model or lower the context length.', 'oom', 500);
  return new OllamaError(text.slice(0, 200) || `Ollama error ${status}`, 'other', status);
}

export async function ollamaFetch(path: string, init: RequestInit & { json?: unknown } = {}): Promise<Response> {
  const { json, ...rest } = init;
  const headers: Record<string, string> = { ...(rest.headers as Record<string, string> | undefined) };
  let body = rest.body;
  if (json !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(json);
  }
  let res: Response;
  try {
    res = await fetch(OLLAMA_URL + path, { ...rest, headers, body });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new OllamaError(friendlyError(e).message, 'unreachable', 503);
  }
  if (!res.ok) throw classify(res.status, await res.text().catch(() => ''));
  return res;
}

export async function ollamaJson<T>(path: string, json?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await ollamaFetch(path, json === undefined ? { signal } : { method: 'POST', json, signal });
  return (await res.json()) as T;
}

/** Iterate NDJSON lines from a streaming Ollama response. */
export async function* ndjson<T>(res: Response): AsyncGenerator<T> {
  if (!res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (line) yield JSON.parse(line) as T;
      }
    }
    const rest = buf.trim();
    if (rest) yield JSON.parse(rest) as T;
  } finally {
    reader.releaseLock();
  }
}

export interface OllamaTag {
  name: string;
  digest: string;
  size: number;
  modified_at: string;
  details: { family?: string; parameter_size?: string; quantization_level?: string };
}

export interface OllamaShow {
  capabilities?: string[];
  details?: { family?: string; parameter_size?: string; quantization_level?: string };
  model_info?: Record<string, number | string>;
}

export async function listTags(): Promise<OllamaTag[]> {
  return (await ollamaJson<{ models: OllamaTag[] }>('/api/tags')).models ?? [];
}

export async function listRunning(): Promise<{ name: string; size: number; size_vram?: number }[]> {
  return (await ollamaJson<{ models: { name: string; size: number; size_vram?: number }[] }>('/api/ps')).models ?? [];
}

export async function ollamaVersion(): Promise<string | null> {
  try {
    const res = await fetch(OLLAMA_URL + '/api/version', { signal: AbortSignal.timeout(2000) });
    if (!res.ok) return null;
    return ((await res.json()) as { version: string }).version;
  } catch {
    return null;
  }
}

const showCache = new Map<string, { digest: string; info: OllamaShow }>();

export async function showModel(name: string, digest?: string): Promise<OllamaShow> {
  const hit = showCache.get(name);
  if (hit && (!digest || hit.digest === digest)) return hit.info;
  const info = await ollamaJson<OllamaShow>('/api/show', { model: name });
  showCache.set(name, { digest: digest ?? '', info });
  return info;
}

export function invalidateShow(name: string): void {
  showCache.delete(name);
}

export function modelInfoNum(info: OllamaShow, suffix: string): number | null {
  for (const [k, v] of Object.entries(info.model_info ?? {})) {
    if (k.endsWith('.' + suffix) && typeof v === 'number') return v;
  }
  return null;
}

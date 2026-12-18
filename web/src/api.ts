import type { Attachment, Chat, ChatWithMessages, InstalledModel, CatalogItem, Project, ProjectFile, SearchHit, UpdateCheckResult, AppSettings, HealthStatus, PullProgress } from '@shared/types';

export class ApiError extends Error {
  constructor(message: string, public status: number, public kind?: string) {
    super(message);
  }
}

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('Cannot reach the LocalChat server. Is it still running?', 0, 'unreachable');
  }
  if (!res.ok) {
    const j = (await res.json().catch(() => ({}))) as { error?: string; kind?: string };
    throw new ApiError(j.error ?? `Request failed (${res.status})`, res.status, j.kind);
  }
  return (await res.json()) as T;
}

export type SseHandler = (event: string, data: any) => void; // eslint-disable-line @typescript-eslint/no-explicit-any

/** POST and read a Server-Sent-Events response with fetch (so we can abort it). */
export async function streamPost(url: string, body: unknown, onEvent: SseHandler, signal: AbortSignal): Promise<void> {
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
  } catch (e) {
    if ((e as Error).name === 'AbortError') return;
    throw new ApiError('Cannot reach the LocalChat server. Is it still running?', 0, 'unreachable');
  }
  if (!res.ok || !res.body) {
    const j = (await res.json().catch(() => ({}))) as { error?: string; kind?: string };
    throw new ApiError(j.error ?? `Request failed (${res.status})`, res.status, j.kind);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buf.indexOf('\n\n')) >= 0) {
        const raw = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        let ev = 'message';
        let data = '';
        for (const line of raw.split('\n')) {
          if (line.startsWith('event: ')) ev = line.slice(7);
          else if (line.startsWith('data: ')) data += line.slice(6);
        }
        if (data) onEvent(ev, JSON.parse(data));
      }
    }
  } catch (e) {
    if ((e as Error).name !== 'AbortError') throw new ApiError('Connection to the server was lost.', 0, 'unreachable');
  }
}

export const api = {
  health: () => req<HealthStatus>('GET', '/api/health'),
  models: () => req<InstalledModel[]>('GET', '/api/models'),
  catalog: () => req<CatalogItem[]>('GET', '/api/catalog'),
  updates: () => req<UpdateCheckResult>('GET', '/api/updates'),
  checkUpdates: () => req<UpdateCheckResult>('POST', '/api/updates/check'),
  setDefaultModel: (name: string) => req<AppSettings>('POST', '/api/models/default', { name }),
  deleteModel: (name: string) => req<{ ok: true }>('DELETE', `/api/models?name=${encodeURIComponent(name)}`),
  settings: () => req<AppSettings>('GET', '/api/settings'),
  patchSettings: (p: Partial<AppSettings>) => req<AppSettings>('PATCH', '/api/settings', p),

  chats: () => req<Chat[]>('GET', '/api/chats'),
  chat: (id: string) => req<ChatWithMessages>('GET', `/api/chats/${id}`),
  createChat: (p: { projectId?: string | null; model?: string | null }) => req<Chat>('POST', '/api/chats', p),
  patchChat: (id: string, p: Record<string, unknown>) => req<Chat>('PATCH', `/api/chats/${id}`, p),
  deleteChat: (id: string) => req<{ ok: true }>('DELETE', `/api/chats/${id}`),
  deleteMessage: (id: string) => req<{ ok: true }>('DELETE', `/api/messages/${id}`),
  titleChat: (id: string) => req<Chat>('POST', `/api/chats/${id}/title`),
  summarizeChat: (id: string) => req<Chat>('POST', `/api/chats/${id}/summarize`),
  search: (q: string) => req<SearchHit[]>('GET', `/api/search?q=${encodeURIComponent(q)}`),

  projects: () => req<Project[]>('GET', '/api/projects'),
  project: (id: string) => req<Project & { files: ProjectFile[]; chats: Chat[] }>('GET', `/api/projects/${id}`),
  createProject: (name: string) => req<Project>('POST', '/api/projects', { name }),
  patchProject: (id: string, p: Record<string, unknown>) => req<Project>('PATCH', `/api/projects/${id}`, p),
  deleteProject: (id: string, deleteChats: boolean) => req<{ ok: true }>('DELETE', `/api/projects/${id}?deleteChats=${deleteChats}`),
  deleteFile: (id: string) => req<{ ok: true }>('DELETE', `/api/files/${id}`),

  async uploadFiles(url: string, files: File[]): Promise<{ files?: ProjectFile[]; attachments?: Attachment[]; errors: string[] }> {
    const fd = new FormData();
    for (const f of files) fd.append('file', f, f.name);
    let res: Response;
    try {
      res = await fetch(url, { method: 'POST', body: fd });
    } catch {
      throw new ApiError('Cannot reach the LocalChat server.', 0);
    }
    if (!res.ok) throw new ApiError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'Upload failed', res.status);
    return res.json();
  },
  async importData(file: File): Promise<{ counts: Record<string, number> }> {
    const text = await file.text();
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new ApiError('That file is not valid JSON.', 400);
    }
    return req('POST', '/api/import', parsed);
  },
};

export type { PullProgress };

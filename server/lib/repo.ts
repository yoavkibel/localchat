import type { DB } from '../db.js';
import type { Chat, Message, Project, ProjectFile, Attachment, SourceRef, MessageStats, Role } from '../../shared/types.js';
import { newId, now } from './util.js';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export const chatFromRow = (r: Row): Chat => ({
  id: r.id,
  projectId: r.project_id,
  title: r.title,
  titleManual: !!r.title_manual,
  model: r.model,
  pinned: !!r.pinned,
  systemPrompt: r.system_prompt,
  temperature: r.temperature,
  numCtx: r.num_ctx,
  summary: r.summary,
  summaryUptoSeq: r.summary_upto_seq,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const parse = <T>(s: string | null, fb: T): T => {
  if (!s) return fb;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fb;
  }
};

export const messageFromRow = (r: Row): Message & { seq: number } => ({
  seq: r.seq,
  id: r.id,
  chatId: r.chat_id,
  role: r.role as Role,
  content: r.content,
  thinking: r.thinking,
  model: r.model,
  attachments: parse<Attachment[]>(r.attachments, []),
  sources: parse<SourceRef[]>(r.sources, []),
  stats: parse<MessageStats | null>(r.stats, null),
  error: r.error,
  createdAt: r.created_at,
});

export const projectFromRow = (r: Row): Project => ({
  id: r.id,
  name: r.name,
  instructions: r.instructions,
  defaultModel: r.default_model,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const fileFromRow = (r: Row): ProjectFile => ({
  id: r.id,
  projectId: r.project_id,
  name: r.name,
  mime: r.mime,
  size: r.size,
  tokens: r.tokens,
  createdAt: r.created_at,
});

export class Repo {
  constructor(public db: DB) {}

  // ---- chats
  listChats(): Chat[] {
    return this.db.prepare('SELECT * FROM chats ORDER BY pinned DESC, updated_at DESC').all().map((r) => chatFromRow(r as Row));
  }
  getChat(id: string): Chat | null {
    const r = this.db.prepare('SELECT * FROM chats WHERE id = ?').get(id);
    return r ? chatFromRow(r as Row) : null;
  }
  createChat(p: { projectId?: string | null; model?: string | null }): Chat {
    const id = newId();
    const t = now();
    this.db
      .prepare('INSERT INTO chats (id, project_id, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, p.projectId ?? null, p.model ?? null, t, t);
    return this.getChat(id)!;
  }
  updateChat(id: string, patch: Partial<Record<string, unknown>>): Chat | null {
    const map: Record<string, string> = {
      title: 'title',
      titleManual: 'title_manual',
      model: 'model',
      pinned: 'pinned',
      systemPrompt: 'system_prompt',
      temperature: 'temperature',
      numCtx: 'num_ctx',
      projectId: 'project_id',
      summary: 'summary',
      summaryUptoSeq: 'summary_upto_seq',
    };
    const sets: string[] = [];
    const vals: unknown[] = [];
    for (const [k, v] of Object.entries(patch)) {
      if (!(k in map)) continue;
      sets.push(`${map[k]} = ?`);
      vals.push(typeof v === 'boolean' ? (v ? 1 : 0) : v);
    }
    if (sets.length === 0) return this.getChat(id);
    this.db.prepare(`UPDATE chats SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id);
    return this.getChat(id);
  }
  touchChat(id: string): void {
    this.db.prepare('UPDATE chats SET updated_at = ? WHERE id = ?').run(now(), id);
  }
  deleteChat(id: string): void {
    this.db.prepare('DELETE FROM chats WHERE id = ?').run(id);
  }

  // ---- messages
  listMessages(chatId: string): (Message & { seq: number })[] {
    return this.db.prepare('SELECT * FROM messages WHERE chat_id = ? ORDER BY seq').all(chatId).map((r) => messageFromRow(r as Row));
  }
  getMessage(id: string): (Message & { seq: number }) | null {
    const r = this.db.prepare('SELECT * FROM messages WHERE id = ?').get(id);
    return r ? messageFromRow(r as Row) : null;
  }
  addMessage(m: {
    chatId: string;
    role: Role;
    content?: string;
    model?: string | null;
    attachments?: Attachment[];
    sources?: SourceRef[];
  }): Message & { seq: number } {
    const id = newId();
    this.db
      .prepare(
        'INSERT INTO messages (id, chat_id, role, content, model, attachments, sources, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(id, m.chatId, m.role, m.content ?? '', m.model ?? null, JSON.stringify(m.attachments ?? []), JSON.stringify(m.sources ?? []), now());
    this.touchChat(m.chatId);
    return this.getMessage(id)!;
  }
  finishMessage(
    id: string,
    p: { content: string; thinking: string; stats: MessageStats | null; sources: SourceRef[]; error: string | null },
  ): void {
    this.db
      .prepare('UPDATE messages SET content = ?, thinking = ?, stats = ?, sources = ?, error = ? WHERE id = ?')
      .run(p.content, p.thinking, p.stats ? JSON.stringify(p.stats) : null, JSON.stringify(p.sources), p.error, id);
  }
  updateMessageContent(id: string, content: string): void {
    this.db.prepare('UPDATE messages SET content = ? WHERE id = ?').run(content, id);
  }
  deleteMessage(id: string): void {
    this.db.prepare('DELETE FROM messages WHERE id = ?').run(id);
  }
  /** Delete the message with `seq` and everything after it in the same chat. */
  truncateFrom(chatId: string, seq: number): void {
    this.db.prepare('DELETE FROM messages WHERE chat_id = ? AND seq >= ?').run(chatId, seq);
  }

  // ---- projects
  listProjects(): Project[] {
    return this.db.prepare('SELECT * FROM projects ORDER BY updated_at DESC').all().map((r) => projectFromRow(r as Row));
  }
  getProject(id: string): Project | null {
    const r = this.db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
    return r ? projectFromRow(r as Row) : null;
  }
  createProject(name: string): Project {
    const id = newId();
    const t = now();
    this.db.prepare('INSERT INTO projects (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)').run(id, name, t, t);
    return this.getProject(id)!;
  }
  updateProject(id: string, patch: { name?: string; instructions?: string; defaultModel?: string | null }): Project | null {
    const p = this.getProject(id);
    if (!p) return null;
    this.db
      .prepare('UPDATE projects SET name = ?, instructions = ?, default_model = ?, updated_at = ? WHERE id = ?')
      .run(
        patch.name ?? p.name,
        patch.instructions ?? p.instructions,
        patch.defaultModel === undefined ? p.defaultModel : patch.defaultModel,
        now(),
        id,
      );
    return this.getProject(id);
  }
  deleteProject(id: string, deleteChats: boolean): void {
    const tx = this.db.transaction(() => {
      if (deleteChats) this.db.prepare('DELETE FROM chats WHERE project_id = ?').run(id);
      this.db.prepare('DELETE FROM projects WHERE id = ?').run(id);
    });
    tx();
  }

  // ---- files
  listFiles(projectId: string): ProjectFile[] {
    return this.db.prepare('SELECT * FROM files WHERE project_id = ? ORDER BY created_at').all(projectId).map((r) => fileFromRow(r as Row));
  }
  getFileText(id: string): { name: string; text: string } | null {
    return (this.db.prepare('SELECT name, text FROM files WHERE id = ?').get(id) as { name: string; text: string } | undefined) ?? null;
  }
  addFile(f: { id: string; projectId: string; name: string; mime: string; size: number; text: string; tokens: number }): ProjectFile {
    this.db
      .prepare('INSERT INTO files (id, project_id, name, mime, size, text, tokens, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(f.id, f.projectId, f.name, f.mime, f.size, f.text, f.tokens, now());
    this.db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(now(), f.projectId);
    return fileFromRow(this.db.prepare('SELECT * FROM files WHERE id = ?').get(f.id) as Row);
  }
  deleteFile(id: string): void {
    this.db.prepare('DELETE FROM files WHERE id = ?').run(id);
  }
}

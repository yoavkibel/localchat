import { useEffect, useRef, useState, useCallback } from 'react';
import { PanelLeft, Upload, FileText, Trash2, Plus, MessageSquare } from 'lucide-react';
import type { Chat, Project, ProjectFile } from '@shared/types';
import { useStore } from '../store';
import { api } from '../api';
import { ModelPicker } from './ModelPicker';
import { Spinner, formatBytes } from './ui';

type Full = Project & { files: ProjectFile[]; chats: Chat[] };

export function ProjectView({ id }: { id: string }) {
  const [p, setP] = useState<Full | null>(null);
  const [name, setName] = useState('');
  const [instr, setInstr] = useState('');
  const [uploading, setUploading] = useState(false);
  const [drag, setDrag] = useState(false);
  const [saved, setSaved] = useState(true);
  const input = useRef<HTMLInputElement>(null);
  const go = useStore((s) => s.go);
  const toast = useStore((s) => s.toast);
  const models = useStore((s) => s.models).filter((m) => !m.isEmbedding);
  const refreshProjects = useStore((s) => s.refreshProjects);
  const refreshChats = useStore((s) => s.refreshChats);
  const sidebarOpen = useStore((s) => s.sidebarOpen);
  const setSidebar = useStore((s) => s.setSidebar);

  const load = useCallback(async () => {
    try {
      const full = await api.project(id);
      setP(full);
      setName(full.name);
      setInstr(full.instructions);
      setSaved(true);
    } catch (e) {
      toast((e as Error).message, 'error');
      void go({ kind: 'chat', id: null });
    }
  }, [id, go, toast]);
  useEffect(() => { void load(); }, [load]);

  const save = async (patch: Record<string, unknown>) => {
    await api.patchProject(id, patch);
    await refreshProjects();
    setSaved(true);
  };

  const upload = async (files: File[]) => {
    if (!files.length) return;
    setUploading(true);
    try {
      const r = await api.uploadFiles(`/api/projects/${id}/files`, files);
      r.errors.forEach((e) => toast(e, 'error'));
      await load();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setUploading(false);
    }
  };

  if (!p) return <div className="flex flex-1 items-center justify-center"><Spinner /></div>;
  const totalTokens = p.files.reduce((n, f) => n + f.tokens, 0);

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col overflow-y-auto">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line/60 px-3">
        {!sidebarOpen && <button className="icon-btn" aria-label="Open sidebar" onClick={() => setSidebar(true)}><PanelLeft className="h-4 w-4" /></button>}
        <span className="text-sm font-medium">Project</span>
      </header>
      <div className="mx-auto w-full max-w-3xl space-y-8 px-4 py-8">
        <div className="flex items-start gap-3">
          <input className="w-full bg-transparent text-2xl font-semibold tracking-tight outline-none focus:underline" aria-label="Project name" value={name}
            onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== p.name && void save({ name: name.trim() })} />
          <button className="btn-primary shrink-0" onClick={() => go({ kind: 'chat', id: null, projectId: id })}><Plus className="h-4 w-4" /> New chat</button>
        </div>

        <section>
          <h2 className="mb-1 text-sm font-semibold">Custom instructions</h2>
          <p className="mb-2 text-xs text-muted">Applied as the system prompt to every chat in this project.</p>
          <textarea className="input min-h-[120px] resize-y" value={instr} placeholder="e.g. You are a careful code reviewer. Answer concisely."
            onChange={(e) => { setInstr(e.target.value); setSaved(false); }} onBlur={() => instr !== p.instructions && void save({ instructions: instr })} aria-label="Custom instructions" />
          <div className="mt-1 h-4 text-xs text-muted">{saved ? '' : 'Unsaved — click outside to save'}</div>
        </section>

        <section>
          <h2 className="mb-1 text-sm font-semibold">Default model</h2>
          <div className="flex items-center gap-2">
            <select className="input max-w-xs" aria-label="Default model for this project" value={p.defaultModel ?? ''} onChange={async (e) => { await save({ defaultModel: e.target.value || null }); await load(); }}>
              <option value="">Use app default</option>
              {models.map((m) => <option key={m.name} value={m.name}>{m.name}</option>)}
            </select>
          </div>
        </section>

        <section>
          <div className="mb-1 flex items-baseline justify-between">
            <h2 className="text-sm font-semibold">Knowledge files</h2>
            <span className="text-xs text-muted">~{totalTokens.toLocaleString()} tokens total</span>
          </div>
          <p className="mb-2 text-xs text-muted">Small sets are placed in context directly; larger sets are indexed locally with embeddings and searched per message.</p>
          <div role="button" tabIndex={0} aria-label="Upload knowledge files"
            className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed px-4 py-8 text-sm transition-colors ${drag ? 'border-accent bg-accent/5' : 'border-line hover:bg-fg/5'}`}
            onClick={() => input.current?.click()} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); void upload([...e.dataTransfer.files]); }}>
            {uploading ? <Spinner /> : <Upload className="h-5 w-5 text-muted" />}
            <span>{uploading ? 'Extracting text…' : 'Drop files here or click to browse'}</span>
            <span className="text-xs text-muted">.txt .md .pdf .docx .csv and source code</span>
          </div>
          <input ref={input} type="file" multiple hidden onChange={(e) => { void upload([...(e.target.files ?? [])]); e.target.value = ''; }} />
          <ul className="mt-3 space-y-1.5">
            {p.files.map((f) => (
              <li key={f.id} className="card flex items-center gap-3 px-3 py-2 text-sm">
                <FileText className="h-4 w-4 shrink-0 text-muted" />
                <span className="min-w-0 flex-1 truncate">{f.name}</span>
                <span className="text-xs text-muted">{formatBytes(f.size)} · ~{f.tokens.toLocaleString()} tok</span>
                <button className="icon-btn h-7 w-7" aria-label={`Remove ${f.name}`} onClick={async () => { await api.deleteFile(f.id); await load(); }}><Trash2 className="h-3.5 w-3.5" /></button>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h2 className="mb-2 text-sm font-semibold">Chats in this project</h2>
          {p.chats.length === 0 && <p className="text-sm text-muted">No chats yet. Start one, or move an existing chat here from the sidebar menu.</p>}
          <ul className="space-y-1">
            {p.chats.map((c) => (
              <li key={c.id}><button className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-fg/5" onClick={() => go({ kind: 'chat', id: c.id })}><MessageSquare className="h-4 w-4 text-muted" /> <span className="truncate">{c.title}</span></button></li>
            ))}
          </ul>
        </section>

        <section className="border-t border-line pt-6">
          <button className="btn-danger" onClick={async () => {
            if (!confirm(`Delete project “${p.name}” and its files?`)) return;
            const alsoChats = p.chats.length > 0 && confirm(`Also delete its ${p.chats.length} chat(s)?\n\nOK = delete chats too, Cancel = keep them as standalone chats.`);
            await api.deleteProject(id, alsoChats);
            await Promise.all([refreshProjects(), refreshChats()]);
            void go({ kind: 'chat', id: null });
          }}><Trash2 className="h-4 w-4" /> Delete project</button>
        </section>
      </div>
    </div>
  );
}

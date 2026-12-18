import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, MessageSquare, Plus, Cpu, Settings, Folder, Sun } from 'lucide-react';
import { useStore } from '../store';
import { api } from '../api';
import type { SearchHit } from '@shared/types';

interface Cmd {
  id: string;
  label: string;
  hint?: string;
  icon: React.ReactElement;
  run: () => void;
}

export function CommandPalette() {
  const open = useStore((s) => s.paletteOpen);
  const setOpen = useStore((s) => s.setPalette);
  const chats = useStore((s) => s.chats);
  const projects = useStore((s) => s.projects);
  const models = useStore((s) => s.models).filter((m) => !m.isEmbedding);
  const go = useStore((s) => s.go);
  const patchChat = useStore((s) => s.patchChat);
  const chat = useStore((s) => s.chat);
  const setDraft = useStore((s) => s.setDraftModel);
  const setTheme = useStore((s) => s.setTheme);
  const theme = useStore((s) => s.settings?.theme);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => { if (open) { setQ(''); setSel(0); setHits([]); } }, [open]);
  useEffect(() => {
    if (!open || q.trim().length < 2) { setHits([]); return; }
    const t = setTimeout(() => api.search(q.trim()).then(setHits).catch(() => setHits([])), 150);
    return () => clearTimeout(t);
  }, [q, open]);

  const items: Cmd[] = useMemo(() => {
    const close = () => setOpen(false);
    const base: Cmd[] = [
      { id: 'new', label: 'New chat', hint: '⌘N', icon: <Plus className="h-4 w-4" />, run: () => { close(); void go({ kind: 'chat', id: null }); } },
      { id: 'models', label: 'Open model manager', icon: <Cpu className="h-4 w-4" />, run: () => { close(); void go({ kind: 'settings', tab: 'models' }); } },
      { id: 'settings', label: 'Open settings', icon: <Settings className="h-4 w-4" />, run: () => { close(); void go({ kind: 'settings', tab: 'general' }); } },
      { id: 'theme', label: `Toggle theme (now ${theme ?? 'system'})`, icon: <Sun className="h-4 w-4" />, run: () => { close(); void setTheme(document.documentElement.classList.contains('dark') ? 'light' : 'dark'); } },
      ...models.map((m): Cmd => ({ id: 'model:' + m.name, label: `Switch model: ${m.name}`, icon: <Cpu className="h-4 w-4" />, run: () => { close(); if (chat) void patchChat({ model: m.name }); else setDraft(m.name); } })),
      ...projects.map((p): Cmd => ({ id: 'proj:' + p.id, label: `Project: ${p.name}`, icon: <Folder className="h-4 w-4" />, run: () => { close(); void go({ kind: 'project', id: p.id }); } })),
      ...chats.slice(0, 50).map((c): Cmd => ({ id: 'chat:' + c.id, label: c.title, hint: 'Chat', icon: <MessageSquare className="h-4 w-4" />, run: () => { close(); void go({ kind: 'chat', id: c.id }); } })),
    ];
    const needle = q.trim().toLowerCase();
    const filtered = needle ? base.filter((c) => c.label.toLowerCase().includes(needle)) : base;
    const known = new Set(filtered.map((c) => c.id));
    const fromSearch = hits.filter((h) => !known.has('chat:' + h.chatId)).map((h): Cmd => ({
      id: 'hit:' + h.chatId, label: h.title, hint: 'Match in messages', icon: <Search className="h-4 w-4" />, run: () => { close(); void go({ kind: 'chat', id: h.chatId }); },
    }));
    return [...filtered, ...fromSearch].slice(0, 40);
  }, [q, hits, chats, projects, models, chat, theme, go, patchChat, setDraft, setOpen, setTheme]);

  useEffect(() => { setSel(0); }, [q]);
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [sel]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[55] flex items-start justify-center bg-black/40 p-4 pt-[15vh] fade-in" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div className="card w-full max-w-xl overflow-hidden shadow-2xl" role="dialog" aria-modal="true" aria-label="Command palette">
        <div className="flex items-center gap-2 border-b border-line px-3">
          <Search className="h-4 w-4 text-muted" />
          <input autoFocus className="h-12 w-full bg-transparent text-sm outline-none" placeholder="Type a command, chat, model or search…" aria-label="Command palette search" value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(items.length - 1, s + 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
              else if (e.key === 'Enter') { e.preventDefault(); items[sel]?.run(); }
              else if (e.key === 'Escape') setOpen(false);
            }} />
        </div>
        <div ref={list} className="max-h-[50vh] overflow-y-auto p-1" role="listbox">
          {items.map((c, i) => (
            <button key={c.id} role="option" aria-selected={i === sel} onMouseMove={() => setSel(i)} onClick={c.run}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm ${i === sel ? 'bg-fg/10' : ''}`}>
              <span className="text-muted">{c.icon}</span><span className="flex-1 truncate">{c.label}</span>{c.hint && <span className="text-xs text-muted">{c.hint}</span>}
            </button>
          ))}
          {items.length === 0 && <div className="p-4 text-center text-sm text-muted">No results</div>}
        </div>
      </div>
    </div>
  );
}

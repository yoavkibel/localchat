import { useEffect, useMemo, useState } from 'react';
import { PanelLeftClose, Plus, Search, Settings, Pin, Trash2, Pencil, FolderPlus, Folder, MoreHorizontal, FolderInput, X } from 'lucide-react';
import type { Chat, SearchHit } from '@shared/types';
import { useStore } from '../store';
import { api } from '../api';

function group(chats: Chat[]): { label: string; items: Chat[] }[] {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const day = 86400000;
  const t0 = startOfToday.getTime();
  const buckets: Record<string, Chat[]> = { Pinned: [], Today: [], Yesterday: [], 'Previous 7 days': [], Older: [] };
  for (const c of chats) {
    if (c.pinned) buckets.Pinned.push(c);
    else if (c.updatedAt >= t0) buckets.Today.push(c);
    else if (c.updatedAt >= t0 - day) buckets.Yesterday.push(c);
    else if (c.updatedAt >= t0 - 7 * day) buckets['Previous 7 days'].push(c);
    else buckets.Older.push(c);
  }
  return Object.entries(buckets).filter(([, v]) => v.length).map(([label, items]) => ({ label, items }));
}

function ChatRow({ c, active }: { c: Chat; active: boolean }) {
  const go = useStore((s) => s.go);
  const refresh = useStore((s) => s.refreshChats);
  const projects = useStore((s) => s.projects);
  const toast = useStore((s) => s.toast);
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [val, setVal] = useState(c.title);
  const [moving, setMoving] = useState(false);

  useEffect(() => {
    if (!menu) return;
    const close = () => { setMenu(false); setMoving(false); };
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menu]);

  const rename = async () => {
    setRenaming(false);
    if (val.trim() && val !== c.title) {
      await api.patchChat(c.id, { title: val.trim() });
      await refresh();
      if (active) await useStore.getState().loadChat(c.id);
    }
  };

  if (renaming) {
    return <input autoFocus aria-label="Rename chat" className="input my-0.5 py-1" value={val} onChange={(e) => setVal(e.target.value)} onBlur={rename}
      onKeyDown={(e) => { if (e.key === 'Enter') void rename(); if (e.key === 'Escape') setRenaming(false); }} />;
  }
  return (
    <div className={`group relative flex items-center rounded-lg ${active ? 'bg-fg/10' : 'hover:bg-fg/5'}`}>
      <button className="min-w-0 flex-1 truncate px-2.5 py-1.5 text-left text-sm" onClick={() => go({ kind: 'chat', id: c.id })} title={c.title}>
        {c.pinned && <Pin className="mr-1 inline h-3 w-3 text-muted" />}{c.title}
      </button>
      <button className="icon-btn mr-0.5 h-7 w-7 opacity-0 focus:opacity-100 group-hover:opacity-100" aria-label={`Options for ${c.title}`} onClick={(e) => { e.stopPropagation(); setMenu(!menu); }}>
        <MoreHorizontal className="h-4 w-4" />
      </button>
      {menu && (
        <div className="card absolute right-1 top-8 z-30 w-44 p-1 text-sm shadow-xl" onClick={(e) => e.stopPropagation()}>
          {!moving ? (
            <>
              <button className="flex w-full items-center gap-2 rounded px-2 py-1.5 hover:bg-fg/10" onClick={async () => { setMenu(false); await api.patchChat(c.id, { pinned: !c.pinned }); await refresh(); }}><Pin className="h-3.5 w-3.5" /> {c.pinned ? 'Unpin' : 'Pin'}</button>
              <button className="flex w-full items-center gap-2 rounded px-2 py-1.5 hover:bg-fg/10" onClick={() => { setMenu(false); setVal(c.title); setRenaming(true); }}><Pencil className="h-3.5 w-3.5" /> Rename</button>
              <button className="flex w-full items-center gap-2 rounded px-2 py-1.5 hover:bg-fg/10" onClick={() => setMoving(true)}><FolderInput className="h-3.5 w-3.5" /> Move to project…</button>
              <button className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-danger hover:bg-danger/10" onClick={async () => {
                setMenu(false);
                if (!confirm(`Delete “${c.title}”? This cannot be undone.`)) return;
                await api.deleteChat(c.id);
                await refresh();
                if (active) await go({ kind: 'chat', id: null });
              }}><Trash2 className="h-3.5 w-3.5" /> Delete</button>
            </>
          ) : (
            <div className="max-h-56 overflow-y-auto">
              <button className="w-full rounded px-2 py-1.5 text-left hover:bg-fg/10" onClick={async () => { setMenu(false); setMoving(false); await api.patchChat(c.id, { projectId: null }); await refresh(); if (active) await useStore.getState().loadChat(c.id); }}>No project</button>
              {projects.map((p) => (
                <button key={p.id} className="w-full truncate rounded px-2 py-1.5 text-left hover:bg-fg/10" onClick={async () => { setMenu(false); setMoving(false); await api.patchChat(c.id, { projectId: p.id }); await refresh(); toast(`Moved to ${p.name}`); if (active) await useStore.getState().loadChat(c.id); }}>{p.name}</button>
              ))}
              {projects.length === 0 && <div className="px-2 py-1.5 text-muted">No projects yet</div>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function Sidebar() {
  const chats = useStore((s) => s.chats);
  const projects = useStore((s) => s.projects);
  const view = useStore((s) => s.view);
  const activeId = useStore((s) => s.chat?.id);
  const go = useStore((s) => s.go);
  const setSidebar = useStore((s) => s.setSidebar);
  const refreshProjects = useStore((s) => s.refreshProjects);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [addingProject, setAddingProject] = useState(false);
  const [projName, setProjName] = useState('');

  useEffect(() => {
    if (!q.trim()) { setHits(null); return; }
    const t = setTimeout(() => { api.search(q.trim()).then(setHits).catch(() => setHits([])); }, 200);
    return () => clearTimeout(t);
  }, [q]);

  const groups = useMemo(() => group(chats), [chats]);

  return (
    <aside className="flex h-full w-[280px] shrink-0 flex-col border-r border-line bg-panel" aria-label="Sidebar">
      <div className="flex items-center justify-between px-3 pt-3">
        <span className="px-1 text-sm font-semibold tracking-tight">LocalChat</span>
        <button className="icon-btn" aria-label="Collapse sidebar" onClick={() => setSidebar(false)}><PanelLeftClose className="h-4 w-4" /></button>
      </div>
      <div className="space-y-2 p-3">
        <button className="btn-outline w-full justify-start bg-raised" onClick={() => go({ kind: 'chat', id: null })}><Plus className="h-4 w-4" /> New chat <kbd className="ml-auto text-[11px] text-muted">⌘N</kbd></button>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted" />
          <input className="input !pl-8 !pr-8" placeholder="Search chats" aria-label="Search chats" value={q} onChange={(e) => setQ(e.target.value)} />
          {q && <button className="absolute right-2 top-2 text-muted" aria-label="Clear search" onClick={() => setQ('')}><X className="h-4 w-4" /></button>}
        </div>
      </div>

      <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {hits ? (
          <div>
            <div className="px-2 pb-1 text-xs font-medium text-muted">{hits.length} result{hits.length === 1 ? '' : 's'}</div>
            {hits.map((h) => (
              <button key={h.chatId} className="w-full rounded-lg px-2.5 py-1.5 text-left hover:bg-fg/5" onClick={() => { setQ(''); void go({ kind: 'chat', id: h.chatId }); }}>
                <div className="truncate text-sm">{h.title}</div>
                {h.snippet && <div className="truncate text-xs text-muted" dangerouslySetInnerHTML={{ __html: escapeSnippet(h.snippet) }} />}
              </button>
            ))}
          </div>
        ) : (
          <>
            <div className="mb-2">
              <div className="flex items-center justify-between px-2 pb-1 pt-1">
                <span className="text-xs font-medium text-muted">Projects</span>
                <button className="icon-btn h-6 w-6" aria-label="New project" onClick={() => setAddingProject(true)}><FolderPlus className="h-3.5 w-3.5" /></button>
              </div>
              {addingProject && (
                <input autoFocus className="input mb-1 py-1" placeholder="Project name" aria-label="Project name" value={projName} onChange={(e) => setProjName(e.target.value)}
                  onBlur={() => { setAddingProject(false); setProjName(''); }}
                  onKeyDown={async (e) => {
                    if (e.key === 'Escape') { setAddingProject(false); setProjName(''); }
                    if (e.key === 'Enter' && projName.trim()) {
                      const p = await api.createProject(projName.trim());
                      setAddingProject(false); setProjName('');
                      await refreshProjects();
                      void go({ kind: 'project', id: p.id });
                    }
                  }} />
              )}
              {projects.map((p) => (
                <button key={p.id} className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm ${view.kind === 'project' && view.id === p.id ? 'bg-fg/10' : 'hover:bg-fg/5'}`} onClick={() => go({ kind: 'project', id: p.id })}>
                  <Folder className="h-4 w-4 shrink-0 text-muted" /> <span className="truncate">{p.name}</span>
                </button>
              ))}
              {projects.length === 0 && !addingProject && <div className="px-2.5 py-1 text-xs text-muted">Group chats with instructions and files.</div>}
            </div>
            {groups.map((g) => (
              <div key={g.label} className="mb-2">
                <div className="px-2 pb-1 pt-1 text-xs font-medium text-muted">{g.label}</div>
                {g.items.map((c) => <ChatRow key={c.id} c={c} active={view.kind === 'chat' && activeId === c.id} />)}
              </div>
            ))}
            {chats.length === 0 && <div className="px-2.5 py-3 text-sm text-muted">No chats yet.</div>}
          </>
        )}
      </nav>
      <div className="border-t border-line p-2">
        <button className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm hover:bg-fg/5 ${view.kind === 'settings' ? 'bg-fg/10' : ''}`} onClick={() => go({ kind: 'settings', tab: 'models' })}>
          <Settings className="h-4 w-4" /> Settings &amp; models
        </button>
      </div>
    </aside>
  );
}

/** Snippets come from SQLite with <mark> tags around hits; escape everything else. */
function escapeSnippet(s: string): string {
  return s
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/&lt;mark&gt;/g, '<mark class="rounded bg-accent/30 text-fg">').replace(/&lt;\/mark&gt;/g, '</mark>');
}

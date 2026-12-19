import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PanelLeft, Pencil, FolderOpen, ArrowDown } from 'lucide-react';
import { useStore } from '../store';
import { api } from '../api';
import { MessageItem } from './MessageItem';
import { Composer } from './Composer';
import { ModelPicker } from './ModelPicker';
import { ChatSettingsButton } from './ChatSettings';
import { ArtifactPanel } from './ArtifactPanel';

function TitleEditor() {
  const chat = useStore((s) => s.chat);
  const patchChat = useStore((s) => s.patchChat);
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState('');
  if (!chat) return <span className="px-2 text-sm text-muted">New chat</span>;
  if (editing) {
    return (
      <input autoFocus aria-label="Chat title" className="input h-8 max-w-xs py-1" value={val} onChange={(e) => setVal(e.target.value)}
        onBlur={() => { setEditing(false); if (val.trim() && val !== chat.title) void patchChat({ title: val.trim() }); }}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setVal(chat.title); setEditing(false); } }} />
    );
  }
  return (
    <button className="group flex max-w-[40vw] items-center gap-1.5 rounded-lg px-2 py-1 text-sm hover:bg-fg/10" onClick={() => { setVal(chat.title); setEditing(true); }} title="Rename chat">
      <span className="truncate font-medium">{chat.title}</span>
      <Pencil className="h-3 w-3 shrink-0 text-muted opacity-0 group-hover:opacity-100" />
    </button>
  );
}

export function ChatView() {
  const chat = useStore((s) => s.chat);
  const view = useStore((s) => s.view);
  const streaming = useStore((s) => s.streaming);
  const statusText = useStore((s) => s.statusText);
  const chatError = useStore((s) => s.chatError);
  const sidebarOpen = useStore((s) => s.sidebarOpen);
  const setSidebar = useStore((s) => s.setSidebar);
  const send = useStore((s) => s.send);
  const projects = useStore((s) => s.projects);
  const go = useStore((s) => s.go);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [showJump, setShowJump] = useState(false);

  const messages = chat?.messages ?? [];
  const projectId = chat?.projectId ?? (view.kind === 'chat' ? view.projectId : null) ?? null;
  const project = projects.find((p) => p.id === projectId);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    stick.current = near;
    setShowJump(!near);
  };

  // Stay pinned to the bottom while streaming unless the user scrolled up.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  });

  useEffect(() => {
    stick.current = true;
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat?.id]);

  const lastUserIdx = [...messages].map((m) => m.role).lastIndexOf('user');

  const retry = () => {
    const last = messages[messages.length - 1];
    if (last?.role === 'assistant') void send({ content: '', regenerateMessageId: last.id });
  };

  return (
    <div className="flex h-full min-w-0 flex-1">
    <div className="flex h-full min-w-0 flex-1 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-1 border-b border-line/60 px-3">
        {!sidebarOpen && <button className="icon-btn" aria-label="Open sidebar" onClick={() => setSidebar(true)}><PanelLeft className="h-4 w-4" /></button>}
        <ModelPicker />
        {project && (
          <button className="btn-ghost px-2 py-1 text-xs text-muted" onClick={() => go({ kind: 'project', id: project.id })}>
            <FolderOpen className="h-3.5 w-3.5" /> {project.name}
          </button>
        )}
        <div className="flex-1" />
        <TitleEditor />
        <div className="flex-1" />
        <ChatSettingsButton />
      </header>

      <div ref={scroller} onScroll={onScroll} className="relative min-h-0 flex-1 overflow-y-auto" aria-live="polite">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-4 pb-24 text-center">
            <div className="mb-3 text-3xl font-semibold tracking-tight">{project ? project.name : 'How can I help?'}</div>
            <p className="max-w-md text-sm text-muted">
              {project ? 'Chats in this project use its instructions and knowledge files.' : 'Everything runs on this Mac. Your chats never leave it, and it works without internet.'}
            </p>
          </div>
        ) : (
          <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-6">
            {messages.map((m, i) => (
              <MessageItem key={m.id} m={m} isLast={i === messages.length - 1} streaming={streaming} statusText={statusText}
                onRegenerate={(id) => send({ content: '', regenerateMessageId: id })}
                onEdit={(id, text) => send({ content: text, editMessageId: id })}
                onDelete={async (id) => {
                  if (!chat || id.startsWith('tmp')) return;
                  await api.deleteMessage(id);
                  await useStore.getState().loadChat(chat.id);
                }}
                onRetry={retry}
              />
            ))}
            {chatError && !messages[messages.length - 1]?.error && (
              <div className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">
                {chatError}
                {lastUserIdx >= 0 && !streaming && <button className="btn-outline ml-3 px-2 py-0.5 text-xs" onClick={retry}>Retry</button>}
              </div>
            )}
          </div>
        )}
        {showJump && messages.length > 0 && (
          <button className="icon-btn card sticky bottom-3 left-1/2 -translate-x-1/2 shadow-lg" aria-label="Scroll to bottom"
            onClick={() => { const el = scroller.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }); }}>
            <ArrowDown className="h-4 w-4" />
          </button>
        )}
      </div>
      {messages.length === 0 && chatError && <div className="mx-auto mb-2 max-w-3xl px-4 text-sm text-danger" role="alert">{chatError}</div>}
      <Composer autoFocusKey={chat?.id ?? 'new'} />
    </div>
    <ArtifactPanel />
    </div>
  );
}

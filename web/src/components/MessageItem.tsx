import { useState, memo } from 'react';
import { Copy, Check, RefreshCw, Pencil, Trash2, ChevronRight, FileText, Brain, AlertTriangle, Image as ImageIcon } from 'lucide-react';
import type { Message } from '@shared/types';
import { Markdown, CopyButton } from './Markdown';

interface Props {
  m: Message;
  isLast: boolean;
  streaming: boolean;
  statusText: string;
  onRegenerate: (id: string) => void;
  onEdit: (id: string, text: string) => void;
  onDelete: (id: string) => void;
  onRetry: () => void;
}

function Sources({ m }: { m: Message }) {
  const [open, setOpen] = useState(false);
  if (!m.sources.length) return null;
  return (
    <div className="mt-3 rounded-lg border border-line text-sm">
      <button className="flex w-full items-center gap-2 px-3 py-2 text-muted hover:text-fg" onClick={() => setOpen(!open)} aria-expanded={open}>
        <ChevronRight className={`h-4 w-4 transition-transform ${open ? 'rotate-90' : ''}`} />
        Sources ({m.sources.length} file{m.sources.length > 1 ? 's' : ''})
      </button>
      {open && (
        <div className="space-y-3 border-t border-line px-3 py-2">
          {m.sources.map((s) => (
            <div key={s.fileId}>
              <div className="flex items-center gap-1.5 font-medium"><FileText className="h-3.5 w-3.5" /> {s.fileName}
                <span className="text-xs font-normal text-muted">{s.mode === 'full' ? '· whole file in context' : `· ${s.chunks.length} excerpt${s.chunks.length > 1 ? 's' : ''}`}</span>
              </div>
              {s.chunks.map((c) => (
                <details key={c.index} className="mt-1 rounded bg-fg/5 px-2 py-1">
                  <summary className="cursor-pointer text-xs text-muted">Part {c.index + 1}{c.score !== undefined ? ` · similarity ${c.score}` : ''}</summary>
                  <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap font-mono text-xs">{c.text}</pre>
                </details>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Thinking({ text, live }: { text: string; live: boolean }) {
  const [open, setOpen] = useState(false);
  if (!text) return null;
  return (
    <div className="mb-3 rounded-lg border border-line text-sm">
      <button className="flex w-full items-center gap-2 px-3 py-2 text-muted hover:text-fg" onClick={() => setOpen(!open)} aria-expanded={open}>
        <Brain className="h-4 w-4" /> {live ? 'Thinking…' : 'Thought process'}
        <ChevronRight className={`ml-auto h-4 w-4 transition-transform ${open ? 'rotate-90' : ''}`} />
      </button>
      {open && <div className="max-h-72 overflow-auto whitespace-pre-wrap border-t border-line px-3 py-2 text-muted">{text}</div>}
    </div>
  );
}

export const MessageItem = memo(function MessageItem({ m, isLast, streaming, statusText, onRegenerate, onEdit, onDelete, onRetry }: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(m.content);
  const [copied, setCopied] = useState(false);
  const live = streaming && isLast && m.role === 'assistant';

  if (m.role === 'user') {
    return (
      <div className="group flex flex-col items-end fade-in" data-role="user">
        {m.attachments.length > 0 && (
          <div className="mb-1 flex flex-wrap justify-end gap-1.5">
            {m.attachments.map((a, i) =>
              a.kind === 'image' && a.data ? (
                <img key={i} src={`data:${a.mime ?? 'image/png'};base64,${a.data}`} alt={a.name} className="h-24 rounded-lg border border-line object-cover" />
              ) : (
                <span key={i} className="inline-flex items-center gap-1 rounded-lg border border-line bg-raised px-2 py-1 text-xs">
                  {a.kind === 'image' ? <ImageIcon className="h-3.5 w-3.5" /> : <FileText className="h-3.5 w-3.5" />} {a.name}
                </span>
              ),
            )}
          </div>
        )}
        {editing ? (
          <div className="w-full">
            <textarea className="input min-h-[80px] resize-y" value={draft} autoFocus aria-label="Edit message"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  setEditing(false);
                  onEdit(m.id, draft);
                } else if (e.key === 'Escape') {
                  setEditing(false);
                }
              }} />
            <div className="mt-2 flex justify-end gap-2">
              <button className="btn-ghost" onClick={() => setEditing(false)}>Cancel</button>
              <button className="btn-primary" disabled={!draft.trim()} onClick={() => { setEditing(false); onEdit(m.id, draft); }}>Save &amp; resend</button>
            </div>
            <p className="mt-1 text-right text-xs text-muted">Messages after this one will be replaced.</p>
          </div>
        ) : (
          <>
            {m.content && <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl bg-fg/[0.07] px-4 py-2.5 text-[15px] leading-7">{m.content}</div>}
            <div className="mt-1 flex gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
              <button className="icon-btn h-7 w-7" aria-label="Copy message" onClick={async () => { await navigator.clipboard.writeText(m.content); setCopied(true); setTimeout(() => setCopied(false), 1200); }}>
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
              <button className="icon-btn h-7 w-7" aria-label="Edit message" disabled={streaming} onClick={() => { setDraft(m.content); setEditing(true); }}><Pencil className="h-3.5 w-3.5" /></button>
              <button className="icon-btn h-7 w-7" aria-label="Delete message" disabled={streaming} onClick={() => onDelete(m.id)}><Trash2 className="h-3.5 w-3.5" /></button>
            </div>
          </>
        )}
      </div>
    );
  }

  const empty = !m.content && !m.thinking;
  return (
    <div className="group fade-in" data-role="assistant">
      <Thinking text={m.thinking} live={live && !m.content} />
      {live && empty && (
        <div className="flex items-center gap-1 py-2 text-muted" aria-label="Generating">
          {statusText ? <span className="text-sm">{statusText}</span> : [0, 1, 2].map((i) => (
            <span key={i} className="typing-dot h-1.5 w-1.5 rounded-full bg-muted" style={{ animationDelay: `${i * 0.2}s` }} />
          ))}
        </div>
      )}
      {m.content && <Markdown text={m.content} messageId={m.id} />}
      {m.error && (
        <div className="mt-2 flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="flex-1">{m.error}</div>
          {isLast && !streaming && <button className="btn-outline px-2 py-0.5 text-xs" onClick={onRetry}>Retry</button>}
        </div>
      )}
      <Sources m={m} />
      {!live && (
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          <div className="flex gap-0.5 opacity-60 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
            <CopyButton text={m.content} />
            <button className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-fg/10 hover:text-fg" disabled={streaming} aria-label="Regenerate" onClick={() => onRegenerate(m.id)}>
              <RefreshCw className="h-3.5 w-3.5" /> Regenerate
            </button>
            <button className="icon-btn h-6 w-6" aria-label="Delete message" disabled={streaming} onClick={() => onDelete(m.id)}><Trash2 className="h-3.5 w-3.5" /></button>
          </div>
          {m.stats && (
            <span title={m.model ?? ''}>
              {m.model ? `${m.model} · ` : ''}
              {m.stats.completionTokens ?? 0} tokens
              {m.stats.tokensPerSec ? ` · ${m.stats.tokensPerSec} tok/s` : ''}
              {m.stats.stopped ? ' · stopped' : ''}
              {m.stats.trimmed ? ` · ${m.stats.trimmed} older message${m.stats.trimmed > 1 ? 's' : ''} trimmed to fit context` : ''}
            </span>
          )}
        </div>
      )}
    </div>
  );
});

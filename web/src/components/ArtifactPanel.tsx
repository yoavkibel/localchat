import { useEffect, useMemo, useRef, useState } from 'react';
import { X, RefreshCw, Download, Maximize2, Minimize2, Globe, Wrench, Copy, Check } from 'lucide-react';
import { extractArtifacts } from '@shared/artifacts';
import { useStore } from '../store';
import { buildSrcDoc, downloadName } from './sandbox';

export function ArtifactPanel() {
  const chat = useStore((s) => s.chat);
  const sel = useStore((s) => s.artifact);
  const open = useStore((s) => s.openArtifact);
  const streaming = useStore((s) => s.streaming);
  const send = useStore((s) => s.send);

  const [tab, setTab] = useState<'preview' | 'code'>('preview');
  const [net, setNet] = useState(false);
  const [wide, setWide] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [errors, setErrors] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const [note, setNote] = useState('');
  const frame = useRef<HTMLIFrameElement>(null);

  // Every artifact in the chat, oldest first, so versions can be compared.
  const all = useMemo(() => {
    const out: { messageId: string; index: number; title: string; code: string; kind: 'html' | 'svg'; n: number }[] = [];
    for (const m of chat?.messages ?? []) {
      if (m.role !== 'assistant') continue;
      extractArtifacts(m.content).forEach((a, index) => {
        if (a.complete) out.push({ messageId: m.id, index, title: a.title, code: a.code, kind: a.kind, n: out.length + 1 });
      });
    }
    return out;
  }, [chat?.messages]);

  const current = sel ? all.find((a) => a.messageId === sel.messageId && a.index === sel.index) : undefined;
  const code = current?.code;
  const srcDoc = useMemo(() => (current ? buildSrcDoc(current, net) : ''), [current?.code, current?.kind, net]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { setErrors([]); }, [code, net, nonce]);
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || !e.data?.__lc) return;
      setErrors((x) => (x.includes(e.data.message) || x.length >= 5 ? x : [...x, e.data.message]));
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, []);
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (e.key === 'Escape' && wide) setWide(false); };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [wide]);

  if (!sel || !current) return null;

  const download = () => {
    const url = URL.createObjectURL(new Blob([current.code], { type: current.kind === 'svg' ? 'image/svg+xml' : 'text/html' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = downloadName(current);
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <aside
      aria-label="Artifact"
      className={`flex min-h-0 flex-col border-l border-line bg-bg ${wide ? 'fixed inset-0 z-40' : 'max-lg:fixed max-lg:inset-0 max-lg:z-40 lg:w-[48%] lg:max-w-[820px] lg:shrink-0'}`}
    >
      <header className="flex h-12 shrink-0 items-center gap-1 border-b border-line/60 px-3">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{current.title}</div>
        </div>
        {all.length > 1 && (
          <select
            aria-label="Version"
            className="rounded-lg border border-line bg-raised px-1.5 py-1 text-xs"
            value={`${current.messageId}:${current.index}`}
            onChange={(e) => {
              const [messageId, index] = e.target.value.split(':');
              open({ messageId, index: Number(index) });
            }}
          >
            {all.map((a) => (
              <option key={`${a.messageId}:${a.index}`} value={`${a.messageId}:${a.index}`}>v{a.n}{a.n === all.length ? ' (latest)' : ''} · {a.title.slice(0, 24)}</option>
            ))}
          </select>
        )}
        <div className="ml-1 flex rounded-lg border border-line p-0.5 text-xs" role="tablist">
          {(['preview', 'code'] as const).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
              className={`rounded-md px-2.5 py-1 capitalize ${tab === t ? 'bg-fg/10 font-medium' : 'text-muted hover:text-fg'}`}>{t}</button>
          ))}
        </div>
        {current.kind === 'html' && (
          <button className={`icon-btn ${net ? 'text-warn' : ''}`} aria-pressed={net}
            title={net ? 'Internet access is ON for this page. Click to block it.' : 'Page is offline. Click to allow internet access (CDN scripts, fetch).'}
            onClick={() => setNet(!net)}><Globe className="h-4 w-4" /></button>
        )}
        <button className="icon-btn" aria-label="Reload" title="Reload" onClick={() => setNonce(nonce + 1)}><RefreshCw className="h-4 w-4" /></button>
        <button className="icon-btn" aria-label="Copy code" title="Copy code" onClick={async () => { await navigator.clipboard.writeText(current.code); setCopied(true); setTimeout(() => setCopied(false), 1200); }}>
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
        </button>
        <button className="icon-btn" aria-label="Download" title="Download" onClick={download}><Download className="h-4 w-4" /></button>
        <button className="icon-btn" aria-label={wide ? 'Exit full screen' : 'Full screen'} onClick={() => setWide(!wide)}>
          {wide ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
        </button>
        <button className="icon-btn" aria-label="Close artifact" onClick={() => { setWide(false); open(null); }}><X className="h-4 w-4" /></button>
      </header>

      {tab === 'preview' && errors.length > 0 && (
        <div className="flex items-start gap-2 border-b border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger" role="alert">
          <div className="min-w-0 flex-1 space-y-0.5">{errors.map((e, i) => <div key={i} className="truncate font-mono" title={e}>{e}</div>)}</div>
          <button className="btn-outline shrink-0 px-2 py-1 text-xs" disabled={streaming}
            onClick={() => void send({ content: `The page threw this error:\n\n${errors.join('\n')}\n\nFix it and send the full updated document.` })}>
            <Wrench className="h-3.5 w-3.5" /> Ask to fix
          </button>
        </div>
      )}

      <div className="relative min-h-0 flex-1">
        {tab === 'preview' ? (
          <iframe
            key={`${nonce}:${net}`}
            ref={frame}
            title={current.title}
            sandbox="allow-scripts"
            srcDoc={srcDoc}
            className="h-full w-full border-0 bg-white"
          />
        ) : (
          <pre className="h-full overflow-auto p-4 font-mono text-xs leading-5"><code>{current.code}</code></pre>
        )}
      </div>

      <form
        className="flex shrink-0 gap-2 border-t border-line/60 p-2"
        onSubmit={(e) => {
          e.preventDefault();
          const text = note.trim();
          if (!text || streaming) return;
          setNote('');
          void send({ content: `Something is wrong with the page: ${text}\n\nFix it and send the full updated document.` });
        }}
      >
        <input className="input h-9 py-1" aria-label="Describe what is wrong" placeholder="Something off? Describe it and the model will fix the page…"
          value={note} onChange={(e) => setNote(e.target.value)} />
        <button className="btn-primary h-9 shrink-0" type="submit" disabled={!note.trim() || streaming}><Wrench className="h-3.5 w-3.5" /> Fix</button>
      </form>
    </aside>
  );
}

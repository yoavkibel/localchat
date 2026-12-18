import { useState } from 'react';
import { Copy, RefreshCw, Download } from 'lucide-react';
import type { CatalogItem } from '@shared/types';
import { useStore } from '../store';
import { api } from '../api';
import { usePulls } from './pulls';
import { CopyButton } from './Markdown';
import { FitBadge, Spinner } from './ui';
import { useEffect } from 'react';

function Cmd({ cmd }: { cmd: string }) {
  return (
    <div className="flex items-center justify-between rounded-lg bg-[#1c1b1a] px-3 py-2 font-mono text-sm text-[#e6e1cf]">
      <span>{cmd}</span><CopyButton text={cmd} />
    </div>
  );
}

export function OllamaDown() {
  const boot = useStore((s) => s.boot);
  const loading = useStore((s) => s.healthLoading);
  const health = useStore((s) => s.health);
  return (
    <div className="flex h-full items-center justify-center p-6">
      <div className="card w-full max-w-lg space-y-4 p-6">
        <h1 className="text-xl font-semibold">Ollama is not running</h1>
        <p className="text-sm text-muted">LocalChat uses Ollama to run models on your Mac. {health ? 'It is installed but the server is not responding.' : 'Could not reach the LocalChat server or Ollama.'}</p>
        <div className="space-y-2 text-sm">
          <p className="font-medium">1. If Ollama is not installed:</p>
          <Cmd cmd="brew install ollama" />
          <p className="font-medium">2. Start it:</p>
          <Cmd cmd="ollama serve" />
          <p className="text-muted">Or with Homebrew services: <code>brew services start ollama</code></p>
        </div>
        <button className="btn-primary" onClick={() => boot()} disabled={loading}>{loading ? <Spinner /> : <RefreshCw className="h-4 w-4" />} Retry</button>
      </div>
    </div>
  );
}

export function PickFirstModel() {
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const start = usePulls((s) => s.start);
  const pulls = usePulls((s) => s.pulls);
  const boot = useStore((s) => s.boot);
  const ram = useStore((s) => s.health?.totalRamBytes ?? 0);
  useEffect(() => { void api.catalog().then(setCatalog).catch(() => undefined); }, []);
  const doneAny = Object.values(pulls).some((p) => p.phase === 'done');
  useEffect(() => { if (doneAny) void boot(); }, [doneAny, boot]);
  const rec = catalog.filter((c) => c.category !== 'embedding' && c.fit !== 'too_large' && ['gemma4:26b', 'gemma4:12b', 'llama3.2:3b'].includes(c.tag));
  return (
    <div className="flex h-full items-center justify-center overflow-y-auto p-6">
      <div className="card w-full max-w-xl space-y-4 p-6">
        <h1 className="text-xl font-semibold">Download your first model</h1>
        <p className="text-sm text-muted">No models are installed. This Mac has {Math.round(ram / 1024 ** 3)} GB of memory; these fit. Downloading needs internet once, then everything works offline.</p>
        {rec.map((c) => {
          const p = pulls[c.tag];
          return (
            <div key={c.tag} className="rounded-lg border border-line p-3">
              <div className="flex items-center gap-2"><span className="font-medium">{c.title}</span><FitBadge fit={c.fit} /><span className="ml-auto text-xs text-muted">{c.sizeGB} GB</span></div>
              <p className="my-1 text-sm text-muted">{c.description}</p>
              {p ? (
                <div className="text-xs text-muted">{p.status} {p.percent != null ? `· ${p.percent}%` : ''}{p.phase === 'error' && <span className="text-danger"> {p.message}</span>}</div>
              ) : (
                <button className="btn-primary mt-1" onClick={() => start(c.tag, true)}><Download className="h-4 w-4" /> Download{c.recommended ? ' (recommended)' : ''}</button>
              )}
              {p && (p.phase === 'pulling') && <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-fg/10"><div className="h-full bg-accent transition-all" style={{ width: `${p.percent ?? 5}%` }} /></div>}
            </div>
          );
        })}
        <button className="btn-ghost" onClick={() => boot()}><Copy className="hidden" /> I already installed one: refresh</button>
      </div>
    </div>
  );
}

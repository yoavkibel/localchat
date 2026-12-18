import { useState } from 'react';
import { useStore } from '../store';
import { api } from '../api';
import { estimateTokens } from '@shared/tokens';
import { Spinner } from './ui';

export function useContextUsage(draft: string) {
  const chat = useStore((s) => s.chat);
  const settings = useStore((s) => s.settings);
  const models = useStore((s) => s.models);
  const model = models.find((m) => m.name === (chat?.model ?? settings?.defaultModel));
  const limit = Math.min(chat?.numCtx ?? settings?.defaultNumCtx ?? 8192, model?.contextLength ?? Infinity);
  const msgs = chat?.messages ?? [];
  // Prefer the real count Ollama reported for the last reply; otherwise estimate.
  const lastIdx = [...msgs].map((m, i) => ({ m, i })).reverse().find((x) => x.m.role === 'assistant' && x.m.stats?.promptTokens)?.i ?? -1;
  let used = 0;
  if (lastIdx >= 0) {
    const s = msgs[lastIdx].stats!;
    used = (s.promptTokens ?? 0) + (s.completionTokens ?? 0);
    for (const m of msgs.slice(lastIdx + 1)) used += estimateTokens(m.content);
  } else {
    used = msgs.reduce((n, m) => n + estimateTokens(m.content) + 4, 0);
  }
  used += estimateTokens(draft);
  return { used, limit, ratio: Math.min(1, used / limit) };
}

export function ContextMeter({ draft }: { draft: string }) {
  const { used, limit, ratio } = useContextUsage(draft);
  const chat = useStore((s) => s.chat);
  const streaming = useStore((s) => s.streaming);
  const [busy, setBusy] = useState(false);
  const toast = useStore((s) => s.toast);
  const near = ratio > 0.85;
  const color = ratio > 0.95 ? 'bg-danger' : near ? 'bg-warn' : 'bg-accent';
  return (
    <div className="flex items-center gap-2 text-xs text-muted" title={`${used.toLocaleString()} of ${limit.toLocaleString()} tokens of context used (estimate)`}>
      <div className="h-1.5 w-20 overflow-hidden rounded-full bg-fg/10" role="progressbar" aria-label="Context used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio * 100)}>
        <div className={`h-full ${color} transition-all`} style={{ width: `${ratio * 100}%` }} />
      </div>
      <span>{Math.round(ratio * 100)}% of {limit >= 1000 ? Math.round(limit / 1024) + 'K' : limit}</span>
      {near && chat && chat.messages.length > 4 && (
        <button className="rounded px-1.5 py-0.5 text-accent hover:bg-fg/10" disabled={busy || streaming}
          onClick={async () => {
            setBusy(true);
            try {
              const c = await api.summarizeChat(chat.id);
              useStore.setState((s) => ({ chat: s.chat ? { ...s.chat, ...c } : s.chat }));
              toast('Older messages summarized.');
            } catch (e) {
              toast((e as Error).message, 'error');
            } finally {
              setBusy(false);
            }
          }}>
          {busy ? <Spinner /> : 'Summarize older turns'}
        </button>
      )}
      {near && <span className="text-warn">Oldest turns are trimmed automatically when full.</span>}
    </div>
  );
}

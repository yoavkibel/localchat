import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Check } from 'lucide-react';
import { useStore } from '../store';
import { FitBadge, CapBadges } from './ui';

export function ModelPicker() {
  const models = useStore((s) => s.models).filter((m) => !m.isEmbedding);
  const chat = useStore((s) => s.chat);
  const settings = useStore((s) => s.settings);
  const draft = useStore((s) => s.draftModel);
  const patchChat = useStore((s) => s.patchChat);
  const setDraft = useStore((s) => s.setDraftModel);
  const go = useStore((s) => s.go);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const current = chat?.model ?? draft ?? settings?.defaultModel ?? models[0]?.name ?? null;

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', key);
    };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button className="btn-ghost max-w-[260px]" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)} aria-label="Choose model">
        <span className="truncate font-medium">{current ?? 'No model'}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-muted" />
      </button>
      {open && (
        <div role="listbox" className="card absolute left-0 top-full z-40 mt-1 max-h-[60vh] w-[360px] max-w-[90vw] overflow-y-auto p-1 shadow-xl fade-in">
          {models.length === 0 && <div className="p-3 text-sm text-muted">No models installed.</div>}
          {models.map((m) => (
            <button key={m.name} role="option" aria-selected={m.name === current}
              className="flex w-full items-start gap-2 rounded-lg px-3 py-2 text-left hover:bg-fg/10"
              onClick={() => {
                setOpen(false);
                if (chat) void patchChat({ model: m.name });
                else setDraft(m.name);
              }}>
              <Check className={`mt-0.5 h-4 w-4 shrink-0 ${m.name === current ? '' : 'opacity-0'}`} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-medium">{m.name}</span>
                  {m.isDefault && <span className="text-[11px] text-muted">default</span>}
                  {m.loaded && <span className="h-1.5 w-1.5 rounded-full bg-ok" title="Loaded in memory" />}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                  {m.parameterSize} · {(m.size / 1e9).toFixed(1)} GB <FitBadge fit={m.fit} /> <CapBadges caps={m.capabilities} />
                </div>
              </div>
            </button>
          ))}
          <button className="mt-1 w-full rounded-lg border-t border-line px-3 py-2 text-left text-sm text-accent hover:bg-fg/10" onClick={() => { setOpen(false); void go({ kind: 'settings', tab: 'models' }); }}>
            Manage models…
          </button>
        </div>
      )}
    </div>
  );
}

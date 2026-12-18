import { useEffect, useRef, type ReactNode } from 'react';
import { X, Loader2 } from 'lucide-react';
import { useStore } from '../store';

export function Spinner({ className = '' }: { className?: string }) {
  return <Loader2 className={`h-4 w-4 animate-spin ${className}`} aria-label="Loading" />;
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      prev?.focus();
    };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 fade-in" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title}
        className={`card max-h-[90vh] w-full overflow-y-auto p-5 shadow-2xl outline-none ${wide ? 'max-w-3xl' : 'max-w-lg'}`}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold">{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X className="h-4 w-4" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex flex-col gap-2" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`card fade-in pointer-events-auto max-w-sm px-4 py-2.5 text-sm shadow-lg ${t.tone === 'error' ? 'border-danger/50 text-danger' : ''}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

export function formatBytes(n: number): string {
  if (n >= 1e9) return (n / 1e9).toFixed(1) + ' GB';
  if (n >= 1e6) return (n / 1e6).toFixed(0) + ' MB';
  if (n >= 1e3) return (n / 1e3).toFixed(0) + ' KB';
  return n + ' B';
}

export function FitBadge({ fit }: { fit: 'great' | 'tight' | 'too_large' | null }) {
  if (!fit) return null;
  const map = {
    great: ['Runs great', 'bg-ok/15 text-ok'],
    tight: ['Runs but tight', 'bg-warn/15 text-warn'],
    too_large: ['Too large for this Mac', 'bg-danger/15 text-danger'],
  } as const;
  const [label, cls] = map[fit];
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${cls}`}>{label}</span>;
}

export function CapBadges({ caps }: { caps: string[] }) {
  const show = caps.filter((c) => ['vision', 'thinking', 'tools', 'embedding'].includes(c));
  return (
    <>
      {show.map((c) => (
        <span key={c} className="rounded-full border border-line px-2 py-0.5 text-[11px] text-muted">{c}</span>
      ))}
    </>
  );
}

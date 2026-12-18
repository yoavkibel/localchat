import { create } from 'zustand';
import { streamPost } from '../api';
import { useStore } from '../store';

export interface PullState {
  name: string;
  status: string;
  percent: number | null;
  completed: number;
  total: number;
  phase: 'pulling' | 'testing' | 'done' | 'error' | 'cancelled';
  message?: string;
  makeDefault: boolean;
  controller: AbortController;
}

interface PullStore {
  pulls: Record<string, PullState>;
  start: (name: string, makeDefault?: boolean) => Promise<void>;
  cancel: (name: string) => void;
  dismiss: (name: string) => void;
}

export const usePulls = create<PullStore>((set, get) => ({
  pulls: {},
  async start(name, makeDefault = false) {
    if (get().pulls[name]?.phase === 'pulling') return;
    const controller = new AbortController();
    const patch = (p: Partial<PullState>) => set((s) => ({ pulls: { ...s.pulls, [name]: { ...s.pulls[name], ...p } } }));
    set((s) => ({
      pulls: { ...s.pulls, [name]: { name, status: 'Starting…', percent: null, completed: 0, total: 0, phase: 'pulling', makeDefault, controller } },
    }));
    try {
      await streamPost('/api/models/pull', { name, makeDefault }, (ev, d) => {
        if (ev === 'progress') {
          const pct = d.total ? Math.floor(((d.completed ?? 0) / d.total) * 100) : null;
          patch({ status: d.status, percent: pct ?? get().pulls[name]?.percent ?? null, completed: d.completed ?? 0, total: d.total ?? 0 });
        } else if (ev === 'stage') patch({ status: d.text, phase: 'testing' });
        else if (ev === 'warning') useStore.getState().toast(d.message, 'error');
        else if (ev === 'done') patch({ phase: 'done', percent: 100, status: d.madeDefault ? 'Installed and set as default' : 'Installed' });
        else if (ev === 'cancelled') patch({ phase: 'cancelled', status: 'Cancelled. Pull again to resume.' });
        else if (ev === 'error') patch({ phase: 'error', message: d.message, status: 'Failed' });
      }, controller.signal);
      if (controller.signal.aborted) patch({ phase: 'cancelled', status: 'Cancelled. Pull again to resume.' });
    } catch (e) {
      patch({ phase: 'error', message: (e as Error).message, status: 'Failed' });
    }
    const st = get().pulls[name];
    if (st?.phase === 'pulling') patch({ phase: 'error', message: 'Connection lost during download. Pull again to resume.', status: 'Failed' });
    await useStore.getState().refreshModels();
    const settings = await fetch('/api/settings').then((r) => r.json()).catch(() => null);
    if (settings) useStore.setState({ settings });
  },
  cancel(name) {
    get().pulls[name]?.controller.abort();
  },
  dismiss(name) {
    set((s) => {
      const { [name]: _drop, ...rest } = s.pulls;
      return { pulls: rest };
    });
  },
}));

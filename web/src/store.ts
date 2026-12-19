import { create } from 'zustand';
import type { Attachment, Chat, ChatWithMessages, HealthStatus, InstalledModel, Message, Project, AppSettings } from '@shared/types';
import { api, streamPost, ApiError } from './api';
import { extractArtifacts } from '@shared/artifacts';

export type View =
  | { kind: 'chat'; id: string | null; projectId?: string | null }
  | { kind: 'project'; id: string }
  | { kind: 'settings'; tab: 'models' | 'general' };

export interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'error';
}

interface State {
  health: HealthStatus | null;
  healthLoading: boolean;
  models: InstalledModel[];
  settings: AppSettings | null;
  chats: Chat[];
  projects: Project[];
  view: View;
  chat: ChatWithMessages | null;
  streaming: boolean;
  statusText: string;
  chatError: string | null;
  sidebarOpen: boolean;
  paletteOpen: boolean;
  toasts: Toast[];
  abort: AbortController | null;
  draftModel: string | null;
  /** artifact shown in the side panel: nth artifact of a message */
  artifact: { messageId: string; index: number } | null;

  boot: () => Promise<void>;
  refreshModels: () => Promise<void>;
  refreshChats: () => Promise<void>;
  refreshProjects: () => Promise<void>;
  go: (v: View) => Promise<void>;
  loadChat: (id: string) => Promise<void>;
  send: (p: { content: string; attachments?: Attachment[]; model?: string; editMessageId?: string; regenerateMessageId?: string }) => Promise<void>;
  stop: () => void;
  toast: (text: string, tone?: Toast['tone']) => void;
  setSidebar: (open: boolean) => void;
  setPalette: (open: boolean) => void;
  patchChat: (patch: Record<string, unknown>) => Promise<void>;
  setTheme: (t: AppSettings['theme']) => Promise<void>;
  setDraftModel: (m: string | null) => void;
  openArtifact: (sel: { messageId: string; index: number } | null) => void;
}

let toastId = 1;

export function applyTheme(t: AppSettings['theme']): void {
  localStorage.setItem('lc-theme', t);
  const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
}

export const useStore = create<State>((set, get) => ({
  health: null,
  healthLoading: true,
  models: [],
  settings: null,
  chats: [],
  projects: [],
  view: { kind: 'chat', id: null },
  chat: null,
  streaming: false,
  statusText: '',
  chatError: null,
  sidebarOpen: localStorage.getItem('lc-sidebar') !== '0',
  paletteOpen: false,
  toasts: [],
  abort: null,
  draftModel: null,
  artifact: null,

  async boot() {
    set({ healthLoading: true });
    try {
      const health = await api.health();
      set({ health });
      if (health.ollama === 'running') {
        const [settings] = await Promise.all([api.settings(), get().refreshModels(), get().refreshChats(), get().refreshProjects()]);
        set({ settings });
        applyTheme(settings.theme);
        // make sure there is always a working default
        const { models } = get();
        const usable = models.filter((m) => !m.isEmbedding);
        if (!settings.defaultModel || !usable.some((m) => m.name === settings.defaultModel)) {
          const pick = usable.find((m) => m.fit === 'great') ?? usable[0];
          if (pick) set({ settings: await api.setDefaultModel(pick.name) });
        }
      }
    } catch {
      set({ health: null });
    } finally {
      set({ healthLoading: false });
    }
  },

  async refreshModels() {
    try {
      set({ models: await api.models() });
    } catch {
      /* keep old list */
    }
  },
  async refreshChats() {
    try {
      set({ chats: await api.chats() });
    } catch {
      /* ignore */
    }
  },
  async refreshProjects() {
    try {
      set({ projects: await api.projects() });
    } catch {
      /* ignore */
    }
  },

  async go(v) {
    if (get().streaming && v.kind === 'chat' && v.id !== get().chat?.id) {
      // leaving a chat mid-stream: stop it cleanly so nothing is lost (partial text is saved)
      get().stop();
    }
    set({ view: v, chatError: null, draftModel: null, ...(v.kind === 'chat' && v.id === get().chat?.id ? {} : { artifact: null }) });
    if (v.kind === 'chat') {
      if (v.id) await get().loadChat(v.id);
      else set({ chat: null });
    }
  },

  async loadChat(id) {
    try {
      const chat = await api.chat(id);
      set({ chat });
    } catch (e) {
      get().toast(e instanceof ApiError ? e.message : 'Could not open chat', 'error');
      set({ view: { kind: 'chat', id: null }, chat: null });
    }
  },

  async send(p) {
    const s = get();
    if (s.streaming) return;
    set({ chatError: null });
    let chat = s.chat;
    try {
      if (!chat) {
        const view = s.view;
        const projectId = view.kind === 'chat' ? (view.projectId ?? null) : null;
        const created = await api.createChat({ projectId, model: p.model ?? s.draftModel ?? null });
        chat = { ...created, messages: [] };
        set({ chat, view: { kind: 'chat', id: created.id } });
        void get().refreshChats();
      }
    } catch (e) {
      set({ chatError: e instanceof ApiError ? e.message : 'Could not create chat' });
      return;
    }
    const chatId = chat.id;
    const isFirst = chat.messages.length === 0;

    // optimistic UI: show the user message and an empty assistant bubble immediately
    const tmpUser: Message = {
      id: 'tmp-user', chatId, role: 'user', content: p.content, thinking: '', model: null,
      attachments: p.attachments ?? [], sources: [], stats: null, error: null, createdAt: Date.now(),
    };
    const tmpAsst: Message = { ...tmpUser, id: 'tmp-asst', role: 'assistant', content: '', attachments: [], model: p.model ?? chat.model };
    let base = chat.messages;
    if (p.regenerateMessageId) base = base.slice(0, base.findIndex((m) => m.id === p.regenerateMessageId));
    else if (p.editMessageId) base = base.slice(0, base.findIndex((m) => m.id === p.editMessageId));
    const pending = p.regenerateMessageId ? [tmpAsst] : [tmpUser, tmpAsst];
    set({ chat: { ...chat, messages: [...base, ...pending] }, streaming: true, statusText: '' });

    const controller = new AbortController();
    set({ abort: controller });

    // Token batching: flush at most once per animation frame so the UI never janks.
    let bufC = '';
    let bufT = '';
    let raf = 0;
    const flush = () => {
      raf = 0;
      if (!bufC && !bufT) return;
      const c = bufC;
      const t = bufT;
      bufC = '';
      bufT = '';
      set((st) => {
        if (!st.chat || st.chat.id !== chatId) return st;
        const msgs = st.chat.messages.slice();
        const last = msgs[msgs.length - 1];
        if (!last || last.role !== 'assistant') return st;
        msgs[msgs.length - 1] = { ...last, content: last.content + c, thinking: last.thinking + t };
        return { chat: { ...st.chat, messages: msgs }, statusText: '' };
      });
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(flush);
    };

    try {
      await streamPost(
        `/api/chats/${chatId}/send`,
        { content: p.content, attachments: p.attachments, editMessageId: p.editMessageId, regenerateMessageId: p.regenerateMessageId, model: p.model },
        (ev, data) => {
          if (ev === 'messages') {
            set((st) => (st.chat?.id === chatId ? { chat: { ...st.chat, messages: data.history } } : st));
          } else if (ev === 'token') {
            bufC += data.c;
            schedule();
          } else if (ev === 'thinking') {
            bufT += data.c;
            schedule();
          } else if (ev === 'reset') {
            // the server is replacing the draft (self-review): drop what we showed so far
            bufC = '';
            if (raf) { cancelAnimationFrame(raf); raf = 0; }
            set((st) => {
              if (!st.chat || st.chat.id !== chatId) return st;
              const msgs = st.chat.messages.slice();
              const last = msgs[msgs.length - 1];
              if (last?.role === 'assistant') msgs[msgs.length - 1] = { ...last, content: '' };
              return { chat: { ...st.chat, messages: msgs }, statusText: data.status ?? '' };
            });
          } else if (ev === 'status') {
            set({ statusText: data.text });
          } else if (ev === 'sources') {
            set((st) => {
              if (!st.chat) return st;
              const msgs = st.chat.messages.slice();
              msgs[msgs.length - 1] = { ...msgs[msgs.length - 1], sources: data };
              return { chat: { ...st.chat, messages: msgs } };
            });
          } else if (ev === 'error') {
            set({ chatError: data.message });
          } else if (ev === 'done') {
            if (raf) cancelAnimationFrame(raf);
            flush();
            set((st) => {
              if (!st.chat || st.chat.id !== chatId) return st;
              const msgs = st.chat.messages.slice();
              msgs[msgs.length - 1] = data.message;
              const arts = extractArtifacts(data.message.content).filter((a) => a.complete);
              return {
                chat: { ...st.chat, messages: msgs },
                ...(arts.length ? { artifact: { messageId: data.message.id as string, index: arts.length - 1 } } : {}),
              };
            });
          }
        },
        controller.signal,
      );
    } catch (e) {
      // pre-stream failure (e.g. model missing): restore real history from the server
      set({ chatError: e instanceof ApiError ? e.message : 'Something went wrong. Please retry.' });
      await get().loadChat(chatId);
    }
    if (raf) cancelAnimationFrame(raf);
    flush();
    set({ streaming: false, abort: null, statusText: '' });
    void get().refreshChats();
    void get().refreshModels();

    // auto-title after the first exchange (non-blocking)
    if (isFirst && !get().chatError) {
      api.titleChat(chatId)
        .then((c) => {
          set((st) => ({ chat: st.chat?.id === chatId ? { ...st.chat, title: c.title } : st.chat }));
          void get().refreshChats();
        })
        .catch(() => undefined);
    }
  },

  stop() {
    get().abort?.abort();
  },

  toast(text, tone = 'info') {
    const id = toastId++;
    set((s) => ({ toasts: [...s.toasts, { id, text, tone }] }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), tone === 'error' ? 6000 : 3000);
  },

  setSidebar(open) {
    localStorage.setItem('lc-sidebar', open ? '1' : '0');
    set({ sidebarOpen: open });
  },
  setPalette(open) {
    set({ paletteOpen: open });
  },

  async patchChat(patch) {
    const chat = get().chat;
    if (!chat) return;
    const updated = await api.patchChat(chat.id, patch);
    set((s) => ({ chat: s.chat ? { ...s.chat, ...updated } : s.chat }));
    void get().refreshChats();
  },

  openArtifact(sel) {
    set({ artifact: sel });
  },

  setDraftModel(m) {
    set({ draftModel: m });
  },

  async setTheme(t) {
    applyTheme(t);
    set({ settings: await api.patchSettings({ theme: t }) });
  },
}));

/** Resolve which model a chat will use right now. */
export function activeModelName(): string | null {
  const s = useStore.getState();
  return s.chat?.model ?? s.settings?.defaultModel ?? null;
}

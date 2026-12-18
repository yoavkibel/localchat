import { useEffect } from 'react';
import { useStore } from './store';
import { Sidebar } from './components/Sidebar';
import { ChatView } from './components/ChatView';
import { ProjectView } from './components/ProjectView';
import { SettingsView } from './components/Settings';
import { CommandPalette } from './components/CommandPalette';
import { OllamaDown, PickFirstModel } from './components/FirstRun';
import { Toasts, Spinner } from './components/ui';

export default function App() {
  const health = useStore((s) => s.health);
  const loading = useStore((s) => s.healthLoading);
  const models = useStore((s) => s.models);
  const view = useStore((s) => s.view);
  const sidebarOpen = useStore((s) => s.sidebarOpen);
  const boot = useStore((s) => s.boot);

  useEffect(() => { void boot(); }, [boot]);

  // follow system theme changes when set to "system"
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const on = () => {
      if ((localStorage.getItem('lc-theme') || 'system') === 'system') document.documentElement.classList.toggle('dark', mq.matches);
    };
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  // global shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useStore.getState();
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); s.setPalette(!s.paletteOpen); }
      else if (mod && e.key.toLowerCase() === 'n' && !e.shiftKey) { e.preventDefault(); void s.go({ kind: 'chat', id: null }); }
      else if (mod && e.key === ',') { e.preventDefault(); void s.go({ kind: 'settings', tab: 'general' }); }
      else if (e.key === 'Escape' && s.streaming && !s.paletteOpen) { s.stop(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (loading && !health) return <div className="flex h-full items-center justify-center"><Spinner className="h-6 w-6" /></div>;
  if (!health || health.ollama !== 'running') return <><OllamaDown /><Toasts /></>;
  if (models.filter((m) => !m.isEmbedding).length === 0 && !loading) return <><PickFirstModel /><Toasts /></>;

  return (
    <div className="flex h-full">
      {sidebarOpen && <Sidebar />}
      <main className="flex min-w-0 flex-1">
        {view.kind === 'chat' && <ChatView />}
        {view.kind === 'project' && <ProjectView key={view.id} id={view.id} />}
        {view.kind === 'settings' && <SettingsView tab={view.tab} />}
      </main>
      <CommandPalette />
      <Toasts />
    </div>
  );
}

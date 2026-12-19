import { useEffect, useState } from 'react';
import { PanelLeft, Download, Trash2, Star, RefreshCw, X, Check, Sun, Moon, Monitor, Upload, WifiOff, Sparkles } from 'lucide-react';
import type { CatalogItem, UpdateCheckResult, AppSettings } from '@shared/types';
import { useStore } from '../store';
import { api } from '../api';
import { usePulls } from './pulls';
import { FitBadge, CapBadges, Spinner, formatBytes } from './ui';

function PullBar({ name }: { name: string }) {
  const p = usePulls((s) => s.pulls[name]);
  const cancel = usePulls((s) => s.cancel);
  const dismiss = usePulls((s) => s.dismiss);
  if (!p) return null;
  const active = p.phase === 'pulling' || p.phase === 'testing';
  return (
    <div className="mt-2 w-full" role="status">
      <div className="flex items-center justify-between text-xs text-muted">
        <span className="truncate">{p.status}{p.total ? ` · ${formatBytes(p.completed)} / ${formatBytes(p.total)}` : ''}</span>
        {active ? <button className="ml-2 flex items-center gap-1 text-danger hover:underline" onClick={() => cancel(name)}><X className="h-3 w-3" /> Cancel</button>
          : <button className="ml-2 hover:underline" onClick={() => dismiss(name)}>Dismiss</button>}
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-fg/10" role="progressbar" aria-valuenow={p.percent ?? 0} aria-valuemin={0} aria-valuemax={100} aria-label={`Downloading ${name}`}>
        <div className={`h-full transition-all ${p.phase === 'error' ? 'bg-danger' : p.phase === 'done' ? 'bg-ok' : 'bg-accent'} ${p.percent == null && active ? 'w-1/3 animate-pulse' : ''}`} style={p.percent != null ? { width: `${p.percent}%` } : undefined} />
      </div>
      {p.phase === 'error' && <p className="mt-1 text-xs text-danger">{p.message}</p>}
    </div>
  );
}

function ModelsTab() {
  const models = useStore((s) => s.models);
  const refreshModels = useStore((s) => s.refreshModels);
  const toast = useStore((s) => s.toast);
  const health = useStore((s) => s.health);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [updates, setUpdates] = useState<UpdateCheckResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [tag, setTag] = useState('');
  const start = usePulls((s) => s.start);
  const pulls = usePulls((s) => s.pulls);
  const ramGB = health ? Math.round(health.totalRamBytes / 1024 ** 3) : 0;

  const loadCatalog = () => api.catalog().then(setCatalog).catch(() => undefined);
  useEffect(() => {
    void loadCatalog();
    void api.updates().then(setUpdates).catch(() => undefined);
    void refreshModels();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // refresh lists when a pull finishes
  const doneCount = Object.values(pulls).filter((p) => p.phase === 'done').length;
  useEffect(() => { void loadCatalog(); }, [doneCount]);

  const check = async () => {
    setChecking(true);
    try {
      const r = await api.checkUpdates();
      setUpdates(r);
      void loadCatalog();
      if (!r.online) toast('You appear to be offline. Showing the last saved result.');
    } catch {
      toast('Could not check for updates right now.');
    } finally {
      setChecking(false);
    }
  };

  const installed = models.filter((m) => !m.isEmbedding);
  const byCat = (c: string) => catalog.filter((i) => i.category === c);
  const tagValid = /^[\w.\-/]+(:[\w.\-]+)?$/.test(tag.trim());

  return (
    <div className="space-y-10">
      <section>
        <h2 className="mb-1 text-lg font-semibold">Installed models</h2>
        <p className="mb-3 text-sm text-muted">This Mac has {ramGB} GB of memory. A model fits when its file plus context cache stays under 70% of it.</p>
        <div className="space-y-2">
          {models.map((m) => (
            <div key={m.name} className="card px-4 py-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-medium">{m.name}</span>
                {m.isDefault && <span className="rounded-full bg-accent/15 px-2 py-0.5 text-xs font-medium text-accent">Default</span>}
                {m.loaded && <span className="rounded-full bg-ok/15 px-2 py-0.5 text-xs text-ok">Loaded · {formatBytes(m.loadedSize ?? 0)} in memory</span>}
                <FitBadge fit={m.fit} /> <CapBadges caps={m.capabilities} />
                <div className="ml-auto flex gap-1">
                  {!m.isDefault && !m.isEmbedding && (
                    <button className="btn-outline px-2 py-1 text-xs" onClick={async () => { await api.setDefaultModel(m.name); useStore.setState({ settings: await api.settings() }); await refreshModels(); }}><Star className="h-3.5 w-3.5" /> Set as default</button>
                  )}
                  <button className="btn-danger px-2 py-1 text-xs" aria-label={`Delete ${m.name}`} onClick={async () => {
                    if (!confirm(`Delete ${m.name} from this Mac? You can download it again later.`)) return;
                    try { await api.deleteModel(m.name); await refreshModels(); useStore.setState({ settings: await api.settings() }); void loadCatalog(); } catch (e) { toast((e as Error).message, 'error'); }
                  }}><Trash2 className="h-3.5 w-3.5" /> Delete</button>
                </div>
              </div>
              <div className="mt-1 text-xs text-muted">
                {m.parameterSize} · {m.quantization} · {formatBytes(m.size)} on disk · modified {new Date(m.modifiedAt).toLocaleDateString()}
                {m.contextLength ? ` · ${Math.round(m.contextLength / 1024)}K context` : ''}
              </div>
            </div>
          ))}
          {models.length === 0 && <div className="text-sm text-muted">No models installed yet.</div>}
        </div>
      </section>

      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold"><Sparkles className="h-4 w-4 text-accent" /> Upgrades for this Mac</h2>
            <p className="text-sm text-muted">
              {updates?.checkedAt ? `Last checked ${new Date(updates.checkedAt).toLocaleString()}` : 'Never checked'}
              {updates && !updates.online && updates.checkedAt ? ' (saved result)' : ''}
            </p>
          </div>
          <button className="btn-primary" onClick={check} disabled={checking}>{checking ? <Spinner /> : <RefreshCw className="h-4 w-4" />} Check for newer models</button>
        </div>
        {updates && !updates.online && updates.error && (
          <div className="mb-3 flex items-center gap-2 rounded-lg border border-line bg-fg/5 px-3 py-2 text-sm text-muted"><WifiOff className="h-4 w-4" /> {updates.error}</div>
        )}
        {updates && updates.suggestions.length === 0 && updates.checkedAt && <p className="text-sm text-muted">You are up to date. Nothing newer fits this Mac.</p>}
        <div className="space-y-2">
          {updates?.suggestions.map((s) => (
            <div key={s.kind + s.tag} className="card px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-accent/15 px-2 py-0.5 text-xs font-medium text-accent">{s.kind === 'update' ? 'Update' : 'Newer'}</span>
                <span className="font-medium">{s.tag}</span>
                {s.sizeGB != null && <span className="text-xs text-muted">{s.sizeGB} GB</span>}
                <FitBadge fit={s.fit} /> <CapBadges caps={s.capabilities} />
                <div className="ml-auto flex gap-1">
                  {s.kind === 'update' ? (
                    <button className="btn-outline px-2 py-1 text-xs" onClick={() => start(s.tag, false)}><Download className="h-3.5 w-3.5" /> Update</button>
                  ) : (
                    <button className="btn-primary px-2 py-1 text-xs" disabled={s.fit === 'too_large'} onClick={() => start(s.tag, true)}><Download className="h-3.5 w-3.5" /> Install and make default</button>
                  )}
                </div>
              </div>
              <p className="mt-1 text-sm text-muted">{s.reason}</p>
              <PullBar name={s.tag} />
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted">Your current default stays in place until the new model finishes downloading and answers a test prompt.</p>
      </section>

      <section>
        <h2 className="mb-3 text-lg font-semibold">Download a model</h2>
        <form className="mb-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (tagValid) { void start(tag.trim(), false); setTag(''); } }}>
          <input className="input max-w-sm" placeholder="Any tag, e.g. qwen3:14b" aria-label="Model tag" value={tag} onChange={(e) => setTag(e.target.value)} />
          <button className="btn-primary" disabled={!tagValid}><Download className="h-4 w-4" /> Pull</button>
        </form>
        <p className="mb-4 text-xs text-muted">Needs internet. Interrupted downloads resume when you pull the same tag again.</p>
        {Object.values(pulls).filter((p) => !catalog.some((c) => c.tag === p.name)).map((p) => (
          <div key={p.name} className="card mb-2 px-4 py-3"><div className="font-medium">{p.name}</div><PullBar name={p.name} /></div>
        ))}
        {(['general', 'coding', 'reasoning', 'vision', 'small'] as const).map((cat) => (
          <div key={cat} className="mb-5">
            <h3 className="mb-2 text-sm font-semibold capitalize text-muted">{cat === 'small' ? 'Small & fast' : cat}</h3>
            <div className="grid gap-2 md:grid-cols-2">
              {byCat(cat).map((c) => (
                <div key={c.tag} className="card flex flex-col px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{c.title}</span>
                    {c.recommended && <span className="rounded-full bg-accent/15 px-2 py-0.5 text-xs text-accent">Recommended</span>}
                    {c.isDefault && <span className="rounded-full bg-accent/15 px-2 py-0.5 text-xs text-accent">Default</span>}
                  </div>
                  <div className="mt-0.5 font-mono text-xs text-muted">{c.tag} · {c.sizeGB} GB · {c.contextK}K ctx</div>
                  <p className="my-2 flex-1 text-sm text-muted">{c.description}</p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <FitBadge fit={c.fit} /> <CapBadges caps={c.capabilities} />
                    <div className="ml-auto">
                      {c.installed ? (
                        <span className="flex items-center gap-1 text-xs text-ok"><Check className="h-3.5 w-3.5" /> Installed{c.updateAvailable ? ' · update available' : ''}</span>
                      ) : (
                        <button className="btn-outline px-2 py-1 text-xs" disabled={c.fit === 'too_large' || pulls[c.tag]?.phase === 'pulling'} onClick={() => start(c.tag, false)}><Download className="h-3.5 w-3.5" /> Download</button>
                      )}
                    </div>
                  </div>
                  <PullBar name={c.tag} />
                </div>
              ))}
            </div>
          </div>
        ))}
        {installed.length === 0 && <p className="text-sm text-muted">Tip: start with the Recommended model.</p>}
      </section>
    </div>
  );
}

function GeneralTab() {
  const settings = useStore((s) => s.settings);
  const setTheme = useStore((s) => s.setTheme);
  const toast = useStore((s) => s.toast);
  const health = useStore((s) => s.health);
  const [local, setLocal] = useState<AppSettings | null>(settings);
  useEffect(() => setLocal(settings), [settings]);
  if (!local) return null;
  const save = async (p: Partial<AppSettings>) => {
    useStore.setState({ settings: await api.patchSettings(p) });
    toast('Saved');
  };
  return (
    <div className="space-y-8">
      <section>
        <h2 className="mb-2 text-lg font-semibold">Appearance</h2>
        <div className="inline-flex rounded-lg border border-line p-0.5" role="radiogroup" aria-label="Theme">
          {([['system', Monitor, 'System'], ['light', Sun, 'Light'], ['dark', Moon, 'Dark']] as const).map(([v, Icon, label]) => (
            <button key={v} role="radio" aria-checked={local.theme === v} className={`btn px-3 ${local.theme === v ? 'bg-fg/10' : 'hover:bg-fg/5'}`} onClick={() => setTheme(v)}><Icon className="h-4 w-4" /> {label}</button>
          ))}
        </div>
      </section>
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Defaults for new chats</h2>
        <label className="block max-w-xs text-sm"><span className="mb-1 block font-medium">Temperature</span>
          <input className="input" type="number" min={0} max={2} step={0.1} value={local.defaultTemperature} onChange={(e) => setLocal({ ...local, defaultTemperature: Number(e.target.value) })} onBlur={() => save({ defaultTemperature: local.defaultTemperature })} /></label>
        <label className="block max-w-xs text-sm"><span className="mb-1 block font-medium">Context length (tokens)</span>
          <input className="input" type="number" min={512} step={1024} value={local.defaultNumCtx} onChange={(e) => setLocal({ ...local, defaultNumCtx: Number(e.target.value) })} onBlur={() => save({ defaultNumCtx: Math.max(512, local.defaultNumCtx) })} /></label>
        <label className="block max-w-xl text-sm"><span className="mb-1 block font-medium">Global system prompt</span>
          <textarea className="input min-h-[90px]" value={local.globalSystemPrompt} onChange={(e) => setLocal({ ...local, globalSystemPrompt: e.target.value })} onBlur={() => save({ globalSystemPrompt: local.globalSystemPrompt })} /></label>
        <label className="flex max-w-xl items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={local.artifactReview} onChange={(e) => { setLocal({ ...local, artifactReview: e.target.checked }); save({ artifactReview: e.target.checked }); }} />
          <span><span className="block font-medium">Self-review generated pages</span>
            <span className="text-muted">After the model writes an HTML page, it re-checks its own work for stubs and bugs and rewrites it before the result is final. Better pages, about twice the wait.</span></span>
        </label>
      </section>
      <section>
        <h2 className="mb-1 text-lg font-semibold">Your data</h2>
        <p className="mb-3 text-sm text-muted">Stored only on this Mac in <code className="rounded bg-fg/10 px-1">{health?.dataDir}</code></p>
        <div className="flex flex-wrap gap-2">
          <a className="btn-outline" href="/api/export" download><Download className="h-4 w-4" /> Export everything (JSON)</a>
          <label className="btn-outline cursor-pointer"><Upload className="h-4 w-4" /> Import…
            <input type="file" accept="application/json,.json" hidden onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              try {
                const r = await api.importData(f);
                toast(`Imported ${r.counts.chats ?? 0} chats and ${r.counts.projects ?? 0} projects.`);
                await Promise.all([useStore.getState().refreshChats(), useStore.getState().refreshProjects()]);
              } catch (err) { toast((err as Error).message, 'error'); }
            }} />
          </label>
        </div>
        <p className="mt-2 text-xs text-muted">Import merges into existing data; items with the same id are overwritten.</p>
      </section>
    </div>
  );
}

export function SettingsView({ tab }: { tab: 'models' | 'general' }) {
  const go = useStore((s) => s.go);
  const sidebarOpen = useStore((s) => s.sidebarOpen);
  const setSidebar = useStore((s) => s.setSidebar);
  return (
    <div className="flex h-full min-w-0 flex-1 flex-col overflow-y-auto">
      <header className="sticky top-0 z-10 flex h-12 shrink-0 items-center gap-2 border-b border-line/60 bg-bg px-3">
        {!sidebarOpen && <button className="icon-btn" aria-label="Open sidebar" onClick={() => setSidebar(true)}><PanelLeft className="h-4 w-4" /></button>}
        <div className="flex gap-1" role="tablist">
          {(['models', 'general'] as const).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} className={`btn ${tab === t ? 'bg-fg/10' : 'hover:bg-fg/5'}`} onClick={() => go({ kind: 'settings', tab: t })}>{t === 'models' ? 'Models' : 'General'}</button>
          ))}
        </div>
      </header>
      <div className="mx-auto w-full max-w-4xl px-4 py-8">{tab === 'models' ? <ModelsTab /> : <GeneralTab />}</div>
    </div>
  );
}

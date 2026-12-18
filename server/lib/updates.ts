import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DB } from '../db.js';
import type { CatalogEntry, CatalogItem, InstalledModel, UpdateCheckResult, UpdateSuggestion } from '../../shared/types.js';
import { estimateFit } from './fit.js';
import { FIT_CTX } from './models.js';
import { getSetting, setSetting } from './settings.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const GB = 1e9; // Ollama shows decimal GB

export function loadCatalog(): CatalogEntry[] {
  const raw = JSON.parse(fs.readFileSync(path.join(here, '..', 'catalog.json'), 'utf8')) as { models: CatalogEntry[] };
  return raw.models;
}

export function catalogFit(e: CatalogEntry): CatalogItem['fit'] {
  return estimateFit({
    modelBytes: e.sizeGB * GB,
    kvBytes: e.kvKBPerToken * 1024 * FIT_CTX,
    totalRamBytes: os.totalmem(),
  }).label;
}

export function buildCatalog(installed: InstalledModel[]): CatalogItem[] {
  const names = new Map(installed.map((m) => [m.name, m]));
  return loadCatalog().map((e) => {
    const inst = names.get(e.tag) ?? names.get(e.tag + ':latest');
    return { ...e, fit: catalogFit(e), installed: !!inst, isDefault: !!inst?.isDefault, updateAvailable: false };
  });
}

// ---------- ollama.com scraping (best-effort; every failure degrades to "offline")

const UA = { 'user-agent': 'LocalChat/1.0 (local app; model update check)' };

class HttpError extends Error {
  constructor(public status: number) {
    super(`HTTP ${status}`);
  }
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new HttpError(res.status);
  return res.text();
}

export interface LibraryEntry {
  name: string;
  capabilities: string[];
  sizes: string[];
  updated: string;
}

export function parseLibrary(html: string): LibraryEntry[] {
  const items = html.split('<li  class="flex items-baseline').slice(1);
  const out: LibraryEntry[] = [];
  for (const it of items) {
    const name = it.match(/href="\/library\/([^"]+)"/)?.[1];
    if (!name) continue;
    const spans = [...it.matchAll(/<span\s+class="inline-flex[^>]*>([^<]+)<\/span>/g)].map((m) => m[1].trim());
    const updated = it.match(/Updated&nbsp;<\/span>\s*<span >([^<]+)</)?.[1] ?? '';
    out.push({
      name,
      capabilities: spans.filter((s) => ['vision', 'tools', 'thinking', 'embedding', 'audio', 'cloud', 'decision'].includes(s)),
      sizes: spans.filter((s) => /^\d+(\.\d+)?[bm]$/i.test(s) || /^e\d+b$/i.test(s)),
      updated,
    });
  }
  return out;
}

export interface TagEntry {
  tag: string;
  digest: string;
  sizeGB: number | null;
}

export function parseTags(family: string, html: string): TagEntry[] {
  const blocks = html.split('<div class="group px-4 py-3').slice(1);
  const out: TagEntry[] = [];
  const seen = new Set<string>();
  for (const b of blocks) {
    const tag = b.match(new RegExp(`href="/library/${family.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:([^"]+)"`))?.[1];
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    const digest = b.match(/font-mono[^>]*>\s*([0-9a-f]{12})/)?.[1] ?? '';
    const sz = b.match(/([\d.]+)\s?(GB|MB)/);
    const sizeGB = sz ? (sz[2] === 'GB' ? parseFloat(sz[1]) : parseFloat(sz[1]) / 1000) : null;
    out.push({ tag, digest, sizeGB });
  }
  return out;
}

function ageDays(updated: string): number {
  const m = updated.match(/(\d+|yesterday|an?)\s*(hour|day|week|month|year)?/i);
  if (!m) return 9999;
  if (/hour|minute/i.test(updated)) return 0;
  if (/yesterday/i.test(updated)) return 1;
  const n = parseInt(m[1], 10) || 1;
  const unit = (m[2] ?? '').toLowerCase();
  return unit === 'day' ? n : unit === 'week' ? n * 7 : unit === 'month' ? n * 30 : unit === 'year' ? n * 365 : 9999;
}

const VARIANT_RE = /(mlx|nvfp4|mxfp8|bf16|fp16|q\d|mtp|dflash|cloud|coding|instruct|qat|gguf)/i;

export async function checkForUpdates(db: DB, installed: InstalledModel[]): Promise<UpdateCheckResult> {
  const suggestions: UpdateSuggestion[] = [];
  const total = os.totalmem();
  const fitOf = (sizeGB: number | null, kvKB = 120): UpdateSuggestion['fit'] =>
    sizeGB == null ? null : estimateFit({ modelBytes: sizeGB * GB, kvBytes: kvKB * 1024 * FIT_CTX, totalRamBytes: total }).label;

  try {
    // (a) updated versions of models I already have: compare digests with the registry page
    const families = new Map<string, TagEntry[]>();
    for (const m of installed) {
      if (m.name.includes('/') || m.name.startsWith('hf.co')) continue;
      const [family, tag = 'latest'] = m.name.split(':');
      if (!families.has(family)) {
        try {
          families.set(family, parseTags(family, await fetchText(`https://ollama.com/library/${family}/tags`)));
        } catch (e) {
          if (!(e instanceof HttpError)) throw e; // network failure: treat as offline
          families.set(family, []);
        }
      }
      const remote = families.get(family)!.find((t) => t.tag === tag);
      if (remote?.digest && !m.digest.startsWith(remote.digest)) {
        suggestions.push({
          kind: 'update',
          tag: m.name,
          family,
          reason: `A newer build of ${m.name} is published (digest ${remote.digest}). Re-pull to update.`,
          sizeGB: remote.sizeGB,
          fit: fitOf(remote.sizeGB),
          capabilities: m.capabilities,
        });
      }
    }

    // (b1) catalog models that are better than the current default and fit this Mac
    const catalog = loadCatalog();
    const def = installed.find((m) => m.isDefault);
    const defRank = def ? (catalog.find((c) => c.tag === def.name)?.rank ?? 50) : 0;
    const have = new Set(installed.map((m) => m.name));
    const better = catalog
      .filter((c) => c.category === 'general' && !have.has(c.tag) && c.rank > defRank && catalogFit(c) !== 'too_large')
      .sort((a, b) => b.rank - a.rank)
      .slice(0, 2);
    for (const c of better) {
      const fit = catalogFit(c);
      suggestions.push({
        kind: 'new',
        tag: c.tag,
        family: c.family,
        reason: `${c.title} ranks higher than your default${def ? ` (${def.name})` : ''} and ${fit === 'great' ? 'runs great' : 'fits (tight)'} on this Mac.`,
        sizeGB: c.sizeGB,
        fit,
        capabilities: c.capabilities,
      });
    }

    // (b2) brand-new families on ollama.com that are not in the catalog
    const lib = parseLibrary(await fetchText('https://ollama.com/library?sort=newest'));
    const known = new Set([...catalog.map((c) => c.family), ...installed.map((m) => m.name.split(':')[0])]);
    const fresh = lib
      .filter((l) => !known.has(l.name) && ageDays(l.updated) <= 45)
      .filter((l) => !l.capabilities.includes('decision') && !l.capabilities.includes('embedding'))
      .filter((l) => l.sizes.length > 0 && (l.capabilities.includes('tools') || l.capabilities.includes('thinking')))
      .slice(0, 6);
    for (const l of fresh) {
      try {
        const tags = parseTags(l.name, await fetchText(`https://ollama.com/library/${l.name}/tags`));
        const plain = tags.filter((t) => /^(latest|\d+(\.\d+)?b|e\d+b|\d+b-a\d+b)$/i.test(t.tag) && !VARIANT_RE.test(t.tag) && t.sizeGB);
        const fitting = plain.filter((t) => fitOf(t.sizeGB) !== 'too_large').sort((a, b) => (b.sizeGB ?? 0) - (a.sizeGB ?? 0));
        const best = fitting.find((t) => fitOf(t.sizeGB) === 'great') ?? fitting[0];
        if (!best) continue;
        if (suggestions.filter((x) => x.kind === 'new').length >= 5) break;
        suggestions.push({
          kind: 'new',
          tag: `${l.name}:${best.tag}`,
          family: l.name,
          reason: `New on ollama.com (${l.updated}). Largest variant that fits your RAM.`,
          sizeGB: best.sizeGB,
          fit: fitOf(best.sizeGB),
          capabilities: l.capabilities,
        });
      } catch {
        /* skip this family */
      }
    }
  } catch {
    const prev = getCachedCheck(db);
    return { ...prev, online: false, error: 'Offline: showing the last saved result.' };
  }

  const result: UpdateCheckResult = { checkedAt: Date.now(), online: true, suggestions };
  setSetting(db, 'updates.last', result);
  return result;
}

export function getCachedCheck(db: DB): UpdateCheckResult {
  return getSetting<UpdateCheckResult>(db, 'updates.last', { checkedAt: null, online: false, suggestions: [] });
}

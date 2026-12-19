import type { DB } from '../db.js';
import type { AppSettings } from '../../shared/types.js';

const DEFAULTS: AppSettings = {
  defaultModel: null,
  defaultTemperature: 0.7,
  defaultNumCtx: 8192,
  globalSystemPrompt: '',
  theme: 'system',
  artifactReview: true,
};

export function getSetting<T>(db: DB, key: string, fallback: T): T {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  if (!row) return fallback;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return fallback;
  }
}

export function setSetting(db: DB, key: string, value: unknown): void {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    key,
    JSON.stringify(value),
  );
}

export function getSettings(db: DB): AppSettings {
  const out = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS) as (keyof AppSettings)[]) {
    (out as Record<string, unknown>)[k] = getSetting(db, 'app.' + k, DEFAULTS[k]);
  }
  return out;
}

export function patchSettings(db: DB, patch: Partial<AppSettings>): AppSettings {
  for (const [k, v] of Object.entries(patch)) setSetting(db, 'app.' + k, v);
  return getSettings(db);
}

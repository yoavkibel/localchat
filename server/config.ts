import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

export const HOST = '127.0.0.1'; // never bind anywhere else
export const PORT = Number(process.env.LOCALCHAT_PORT || 3000);
export const OLLAMA_URL = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
export const EMBED_MODEL = 'nomic-embed-text';

export const DATA_DIR =
  process.env.LOCALCHAT_DATA_DIR || path.join(os.homedir(), 'Library', 'Application Support', 'LocalChat');
export const FILES_DIR = path.join(DATA_DIR, 'files');
export const DB_PATH = path.join(DATA_DIR, 'localchat.db');

export function ensureDirs(): void {
  fs.mkdirSync(FILES_DIR, { recursive: true });
}

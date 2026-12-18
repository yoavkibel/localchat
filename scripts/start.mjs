#!/usr/bin/env node
// `npm run start`: build the frontend if it is missing or stale, start the server, open the browser.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'web', 'dist', 'index.html');
const port = process.env.LOCALCHAT_PORT || 3000;
const url = `http://127.0.0.1:${port}`;

function newestMtime(dir) {
  let newest = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) newest = Math.max(newest, newestMtime(p));
    else newest = Math.max(newest, fs.statSync(p).mtimeMs);
  }
  return newest;
}

function needsBuild() {
  if (!fs.existsSync(dist)) return true;
  const built = fs.statSync(dist).mtimeMs;
  const srcs = [path.join(root, 'web', 'src'), path.join(root, 'shared'), path.join(root, 'web', 'public')];
  return srcs.some((d) => fs.existsSync(d) && newestMtime(d) > built) ||
    fs.statSync(path.join(root, 'web', 'index.html')).mtimeMs > built;
}

if (needsBuild()) {
  console.log('Building the web app…');
  const r = spawnSync('npx', ['vite', 'build', '--config', 'web/vite.config.ts'], { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

// Already running? Just open it.
try {
  const res = await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(800) });
  if (res.ok) {
    console.log(`LocalChat is already running at ${url}`);
    if (!process.env.LOCALCHAT_NO_OPEN) spawn('open', [url], { stdio: 'ignore' });
    process.exit(0);
  }
} catch { /* not running */ }

const server = spawn(process.execPath, [path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'), 'server/index.ts'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, LOG_LEVEL: process.env.LOG_LEVEL || 'warn' },
});
server.on('exit', (code) => process.exit(code ?? 0));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.kill(sig));

// open the browser once the server answers
for (let i = 0; i < 60; i++) {
  try {
    const res = await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(500) });
    if (res.ok) break;
  } catch { /* wait */ }
  await new Promise((r) => setTimeout(r, 250));
}
if (!process.env.LOCALCHAT_NO_OPEN) spawn('open', [url], { stdio: 'ignore' });

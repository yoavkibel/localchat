# LocalChat

A private, offline-first ChatGPT/Claude-style app for your Mac. Models run locally through [Ollama](https://ollama.com); the app is a small Node server plus a React UI. Chats, projects and files never leave your machine.

## Setup

Requirements: macOS on Apple Silicon, Node 20+ (tested on 23), [Ollama](https://ollama.com).

```bash
brew install ollama        # if missing
ollama serve               # or: brew services start ollama
git clone <this repo> && cd localchat
npm install
```

## Run

```bash
npm run start   # builds the web app if needed, starts the server, opens http://127.0.0.1:3000
npm run dev     # development: API on :3000, Vite UI on :5173 with hot reload
npm test        # unit tests (+ integration test if Ollama and llama3.2:3b are installed)
npm run typecheck
```

On first launch with no models, the app offers a model sized for your RAM. After a model is downloaded, nothing requires a network.

### Start at login / Dock

```bash
scripts/install-launchd.sh     # server starts at login, restarts if it crashes
scripts/uninstall-launchd.sh   # remove it
```

For a Dock icon, open http://127.0.0.1:3000 in Chrome or Edge, then use the menu: Save and Share → Install page as app. Safari: File → Add to Dock. A web manifest is included.

## Features

- Streaming chat with Stop (Esc), regenerate, edit (replaces the thread from that message on), delete, copy.
- Markdown with GFM tables, KaTeX math and highlighted code with copy buttons. Fonts, icons and KaTeX are bundled.
- Chats: auto titles, rename, pin, move to a project, grouped by date, full-text search (SQLite FTS5).
- Per-chat model, temperature, context length and system prompt. Tokens and tokens/sec under each reply.
- Context meter. When the window is nearly full the oldest turns are dropped (never the system prompt), or you can summarize them with one click.
- Projects: instructions, default model, knowledge files (txt, md, pdf, docx, csv, source code). See Retrieval below.
- Attachments per message. Images are enabled only for models that report `vision` via `/api/show`.
- Artifacts: ask for a game, app, tool or visualization and the reply shows a card that opens it live in a side panel (sandboxed iframe, no network by default). Preview/Code tabs, version picker across the chat, reload, copy, download, full screen, an "Ask to fix" button when the page throws, and a box to describe logic problems ("pieces are missing") that sends the model back to fix them. With Settings → "Self-review generated pages" on (default), the model proofreads its own page and rewrites it before the result is final. Works with any model that can write a single-file HTML page (```html block); the instruction is added to the system prompt in `shared/artifacts.ts`.
- Model manager, command palette (Cmd+K), Cmd+N, light/dark/system theme, export/import.

## Retrieval

If a project's files total at most 40% of the context window, they are put in the prompt directly. Otherwise each file is split into ~800-token chunks (100 overlap), embedded with `nomic-embed-text` (pulled automatically on first use, needs internet once), stored in SQLite, and the top chunks by cosine similarity are injected per message (similarity is plain TypeScript). The reply shows a collapsible "Sources" list.

## Models and upgrades

Settings → Models shows installed models with size, quantization, last-modified, loaded state (`/api/ps`), **Delete** and **Set as default**.

- **Fit labels:** model file size + KV cache (computed from the model's layer/head metadata at an 8K context) is compared with `os.totalmem()`. Over 70% of RAM: *Too large*. 60–70%: *Runs but tight*. Below 60%: *Runs great*. On a 32 GB Mac the limit is about 22.4 GB.
- **Pull any tag** with a live progress bar and Cancel. Pulling the same tag again resumes.
- **Catalog:** `server/catalog.json`, with tags and sizes checked against ollama.com/library on 2026-12-18.
- **Check for newer models** (online only): re-pull candidates are found by comparing the digest of each installed tag with the one on ollama.com. It also suggests higher-ranked catalog models and brand-new families whose largest variant fits your RAM. Offline, you get the last saved result with its timestamp and a quiet notice.
- **Install and make default:** the new model is downloaded, must answer a test prompt, and only then becomes the default. The old default stays until then. If you delete the default, another installed model is promoted. The last chat model can't be deleted.

### Default for a 32 GB M2 Pro: `gemma4:26b`

16 GB download, mixture-of-experts with ~4B active parameters, so it generates much faster than a dense 27B on this chip. It also has vision, tools and thinking, and leaves about 10 GB for context and the OS. Higher quality but slower and tighter: `qwen3.8:27b` (18 GB). Coding: `qwen3-coder:30b`. `qwen4:35b-a3b` (37 GB) is listed as an example of something that is too large.

## Data and backup

Everything is in `~/Library/Application Support/LocalChat/`:

| Path | Contents |
|---|---|
| `localchat.db` | SQLite (chats, messages, projects, extracted text, embeddings, settings) |
| `files/<id>/` | Original uploaded project files |

Back up: Settings → General → **Export everything (JSON)**, or copy the folder while the app is stopped. Import merges into existing data (same id = overwritten); embeddings are rebuilt on demand. Override the location with `LOCALCHAT_DATA_DIR`. Models live in Ollama's own folder (`~/.ollama`).

Env vars: `LOCALCHAT_PORT` (3000), `OLLAMA_URL` (http://127.0.0.1:11434), `LOCALCHAT_DATA_DIR`, `LOG_LEVEL`.

## Decisions

- The server binds to `127.0.0.1` only. No telemetry. The only outbound calls are Ollama pulls (by Ollama itself) and the manual update check to ollama.com.
- One npm package with `server/`, `web/`, `shared/` folders. The server runs through `tsx`, so there is no server build step.
- Edit truncates the thread (no branching).
- Token counts before sending are an estimate (~3.6 chars/token); the context meter switches to Ollama's real counts after each reply.
- Export is JSON, not zip: original binaries are kept on disk, and the extracted text is in the export.
- The model's reasoning (`thinking`) is shown in a collapsible block, and it is not fed back into later prompts.
- Inline `$…$` is treated as math, so a message with two dollar amounts can render oddly.

## Troubleshooting

| Problem | Fix |
|---|---|
| "Ollama is not running" screen | `ollama serve` (or `brew services start ollama`), then Retry |
| Port 3000 busy | `LOCALCHAT_PORT=3100 npm run start` |
| `better-sqlite3` fails to load after a Node upgrade | `npm rebuild better-sqlite3` |
| Out-of-memory error or slow replies | Lower the chat's context length (chat settings), or pick a smaller model |
| Project files not searched | The first search over big files needs `nomic-embed-text`; download it once while online |
| Update check says offline | Expected without internet; the last saved result is shown |
| Embedding or pull errors | Check `ollama list` and network; re-pull resumes |
| Server logs | Run with `LOG_LEVEL=info`; launchd logs are in `~/Library/Logs/LocalChat/` |

## Layout

```
server/   Fastify API, SQLite (migrations in db.ts), Ollama client, retrieval, catalog.json
web/      React + Vite + Tailwind UI
shared/   Types and token estimate used by both sides
tests/    Unit tests and the llama3.2:3b integration test
scripts/  start.mjs, launchd install/uninstall
```

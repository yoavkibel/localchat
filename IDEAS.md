# LocalChat ideas

Ordered roughly from an afternoon of work to "this is a research project." Each item notes where it would touch the code. Effort tags: **S** (hours), **M** (a day or two), **L** (about a week), **XL** (weeks, or may not pan out).

## Quick wins (S)

- **Keep-alive control.** Ollama unloads a model after 5 minutes by default, so the first message after a break pays a multi-second load. Send `keep_alive` per request, expose it in Settings (5m / 1h / forever), and add a "Warm up" call that runs on app open for the default model. Biggest felt-speed win for the least code (`server/ollama.ts`, `server/routes/chat-send.ts`).
- **Show load time vs. generation time.** Ollama returns `load_duration`, `prompt_eval_duration` and `eval_duration`. Show them in the message footer next to tokens/sec so slow starts are visible and explainable.
- **Prompt snippets / slash commands.** `/summarize`, `/translate`, `/explain` expand to saved prompts. Store in the settings table, trigger from the Composer, list in the command palette.
- **Message branching indicator for edits.** Right now edit truncates the thread. Before that, keep the old tail in a hidden `archived` column so an "undo edit" toast can restore it. Not full branching, but kills the fear of editing.
- **Drag-and-drop and paste for files and images.** Paste a screenshot straight into the Composer.
- **Keyboard polish.** Up arrow to edit the last message, Cmd+Shift+C to copy the last reply, Cmd+/ for a shortcut sheet, Cmd+[ and Cmd+] to move between chats.
- **Per-chat and per-project export as Markdown.** Export is JSON only today. Markdown is what people actually paste into notes.
- **Fix the `$…$` math problem.** Only treat `$` as math when there's no space after the opening `$` and no digit directly after the closing one (Pandoc's rule). Removes the known quirk in the README.
- **Stop sequence and max-tokens fields** in chat settings. Also seed, top_p, top_k and repeat penalty under an "Advanced" fold.
- **Auto-delete or archive old chats.** Archive instead of delete, with a retention setting.
- **Clipboard-friendly code blocks.** Show language label, line count, "wrap" toggle, and a "Save as file" button.

## Speed and resource optimization (S to M)

- **Prompt cache awareness.** Ollama reuses the KV cache when the prompt prefix matches the last request. Anything that edits the start of the prompt (a timestamp in the system prompt, re-ordered retrieved chunks) throws that away. Audit `server/lib/context.ts` so the prefix stays byte-stable: system prompt, then history, then retrieval context last. Measure with `prompt_eval_count` before and after.
- **Sliding-window trimming that doesn't move the prefix.** Dropping the oldest turn on every message shifts everything and invalidates the cache each time. Drop in chunks instead (say 25% of history at once) so the cache survives for many turns in between.
- **Embedding speed.** Batch chunks into one `/api/embed` call (it takes an array) instead of one call per chunk. Index in a background queue with progress, so uploading a 300-page PDF doesn't block.
- **Vector search at scale.** Plain TypeScript cosine similarity is fine to maybe 20k chunks. Past that, store embeddings as `Float32Array` blobs, keep a normalized in-memory matrix, and use dot products. If that's still slow, load `sqlite-vec` as a SQLite extension.
- **Hybrid retrieval.** FTS5 is already in the database. Run BM25 over chunks alongside the vector search and merge with reciprocal rank fusion. Fixes the cases where embeddings miss exact names, error codes and identifiers.
- **Reranking.** Pull 20 chunks, have a small model (or a reranker via Ollama if one is available) score them, keep the top 5. Better answers with less context used.
- **Virtualize the message list.** Long chats with big code blocks get heavy. Use `react-window` or similar. Also memoize `Markdown` per message so streaming only re-renders the last one.
- **Throttle streaming renders.** Batch tokens into one state update per animation frame instead of per token. Markdown re-parsing on every token is the main UI cost at 80+ tokens/sec.
- **Cold-start trimming.** `tsx` adds startup time. A one-time `esbuild` bundle of the server would cut launch to near-instant, at the cost of a build step (this reverses a current decision, so weigh it).
- **Speculative decoding / draft models.** Not exposed by Ollama today. If it lands, surface it as a toggle. Until then, nothing to do. Worth a watch on their releases.
- **KV cache quantization.** Ollama supports `OLLAMA_KV_CACHE_TYPE=q8_0` with flash attention. Roughly halves KV memory, which lets a bigger context fit on 32 GB. Add a Settings switch and write it into the launchd plist. Update the fit labels to account for it.
- **Memory pressure guard.** Watch `os.freemem()` and `vm_stat`. If a pull or a big context would push the Mac into swap, warn before it happens, not after the system crawls.

## Chat features (M)

- **Real branching.** Edit or regenerate creates a sibling message, with a `< 2/3 >` switcher like ChatGPT. Needs `parent_id` on messages and a "current leaf" per chat. Touches the schema, context builder, and export format.
- **Compare mode.** Send one prompt to two models side by side. Great for deciding if a new catalog model is actually better than the current default. Run them sequentially (RAM), show both streams as they complete.
- **Regenerate with a different model.** A dropdown on the regenerate button.
- **Tool use with built-in tools.** Models like gemma4 and qwen report `tools`. Start with safe ones: calculator, current date/time, read a project file, search the chat history. Show each call as a collapsible step.
- **Web search tool (opt-in).** Breaks the offline promise, so it must be off by default, clearly labeled when on, and use a local SearXNG instance or a plain fetch of a search page. Per-chat toggle.
- **Structured output mode.** Give a JSON schema, get validated JSON back (Ollama supports `format` with a schema). Useful for extraction tasks, with a "copy as JSON" button.
- **Thinking controls.** Toggle thinking on or off per chat and set effort where the model supports it. Show elapsed thinking time on the collapsed block.
- **Artifacts pane.** When a reply contains a full HTML/SVG/Mermaid block, offer a side panel that renders it in a sandboxed iframe.
- **Mermaid and chart rendering** inline, from fenced blocks.
- **Voice input.** `whisper.cpp` running locally, push-to-talk in the Composer. Transcribe, then edit before sending.
- **Text to speech.** macOS `say` or a local Piper voice, with a play button on each reply. Cheap on a Mac since `say` is already there.
- **Conversation memory.** After each chat, a small model extracts durable facts ("uses TypeScript, prefers metric units"). Stored in a table, editable in Settings, injected into new chats. Needs a clear "what the model knows about me" screen and a kill switch.
- **Global custom instructions** that apply to every chat, layered under project and chat prompts.
- **Prompt library with variables.** `Translate to {{language}}:` prompts that open a small form.
- **Tags and folders** besides projects, plus saved searches.
- **Message-level search with jump-to.** FTS already works at chat level. Add snippet highlighting and scroll to the exact message.

## Projects and knowledge (M to L)

- **Watched folders.** Point a project at a directory on disk. Re-index changed files automatically (chokidar or `fs.watch`). Beats re-uploading.
- **Better extraction.** OCR for scanned PDFs (Apple's Vision framework through a tiny Swift CLI, or `tesseract`). Table-aware PDF extraction. HTML, EPUB, Obsidian vault and Apple Notes import.
- **Code-aware chunking.** Split source files at function and class boundaries (tree-sitter) instead of fixed 800-token windows. Include the file path and symbol name in each chunk's embedded text.
- **Chunk preview and debugging.** A screen showing what got indexed, how it was split, and which chunks a given query would retrieve with scores. Retrieval bugs are invisible without it.
- **Citations that jump.** Clicking a source opens the file at the right page or line with the chunk highlighted.
- **Query rewriting.** Rewrite the user's last message into a standalone search query using the chat history ("what about the second one?" becomes something searchable). One small-model call, large gain in multi-turn retrieval.
- **Contextual chunk summaries.** At index time, prepend a one-line description of where each chunk sits in the document. Known to improve retrieval noticeably, costs index time only.
- **Per-project model and embedding settings**, including a different embedding model for code vs. prose.
- **Project-level summaries.** Auto-generated overview of all files, shown at the top of the project and used as a cheap first-pass context.

## Models and fit (M)

- **Real benchmark on your machine.** A "Test this model" button that runs a fixed prompt and records load time, prompt speed and generation speed. Store results per model and show them in the manager, so "Runs great" has numbers behind it.
- **Smarter fit labels.** Use the measured numbers above, the chosen context length and KV cache type, rather than a fixed 8K assumption. Show "fits up to 32K context" per model.
- **Auto model routing.** A small fast model classifies the request (quick chat, code, long document, image) and picks from installed models. Opt-in, and always shows which model answered.
- **Modelfile editor.** Create custom variants with a system prompt, parameters and template from the UI (`/api/create`). Handy for per-project personas.
- **Import GGUF files** from Hugging Face by pasting a URL. Ollama can pull `hf.co/...` tags directly, so this is mostly UI.
- **Disk usage view.** Show what each model costs on disk, which ones haven't been used in 60 days, and a one-click cleanup.
- **LoRA adapters** attached to a base model through a Modelfile, for people who have trained one.
- **Catalog auto-refresh.** The catalog is a JSON file edited by hand. Add a script that scrapes ollama.com/library and opens a diff for review, instead of waiting for someone to update it.

## Platform and app shell (M to L)

- **Native menu bar app.** Wrap with Tauri or Electron-lite: menu bar icon, global hotkey (Option+Space) that opens a quick-ask popup, real Dock icon, no browser tab. Tauri keeps it small, and the Node server can run as a sidecar.
- **Spotlight and Shortcuts integration.** An App Intent or `x-callback-url` so Shortcuts can send a prompt and get text back. Also a CLI: `lc "summarize this" < file.txt`.
- **macOS Services menu.** Select text anywhere, right-click, "Ask LocalChat about this". Needs the native wrapper.
- **Share extension / Finder action.** Right-click a file, "Add to project."
- **LAN and phone access.** Optional bind to the local network with a token and HTTPS (Tailscale makes this easy and safe). Use the Mac as a private server for your phone. Needs real auth, which the app doesn't have because it's loopback-only. Don't ship it without that.
- **PWA offline polish.** Service worker caching of the shell so the UI loads even if the server is restarting, with a reconnect banner.
- **Multi-user profiles** with separate databases, for a shared family Mac.
- **Encrypted database.** SQLCipher with the key in the macOS Keychain. Chats are plain on disk today. Matters if the laptop is lost without FileVault.
- **Automatic backups.** Nightly snapshot using SQLite's `VACUUM INTO` to a rotating folder, optionally to iCloud Drive. Easy to do, easy to forget, painful to miss.
- **Auto-update.** `git pull`, `npm install`, rebuild, restart launchd, with a version check and a rollback.
- **Plugin system.** Drop a folder in the data directory with a manifest, tool definitions and optional UI panels. Makes the tool-use feature extensible without forking.
- **Telemetry-free crash reports.** A local log viewer in Settings with "copy diagnostics" that scrubs paths and content.

## Developer experience and quality (S to M)

- **Playwright smoke tests.** Start the server with a fake Ollama (a tiny stub that streams canned tokens), click through new chat, send, stop, regenerate, export. Runs in CI without a GPU.
- **Fake Ollama server** as a test helper, also useful for UI work on a plane.
- **Retrieval eval set.** A folder of documents with questions and expected sources. A script reports hit rate at k. Without this, every retrieval change is guesswork.
- **Performance budget script.** Records time to first token, UI frame times during a long stream, and memory after 100 messages. Fail a check on regressions.
- **GitHub Actions.** Typecheck, unit tests, build, on macOS.
- **Schema migration tests** that open databases from every past version.

## Ambitious (L to XL)

- **Local agent mode.** Give the model a goal and a sandbox (a project folder it can read and write, a shell with an allowlist). Plan, act, observe loop with step-by-step approval. Requires careful permissioning and a good undo story. Small local models are unreliable at long loops, so start with 3-5 step tasks.
- **Mixture of models pipeline.** A fast model drafts, a bigger one reviews and rewrites only if needed. Or a router that escalates to the large model when the small one's answer has low confidence (track token logprobs).
- **Knowledge graph over projects.** Extract entities and relations from documents at index time, answer "how are X and Y connected" questions by graph traversal plus retrieval (GraphRAG style). Heavy on indexing time with local models.
- **Screen and clipboard context.** With permission, capture the active window (screenshot into a vision model) or selected text, so "what's this error?" works without copying anything. Needs macOS accessibility and screen recording permissions, which means the native wrapper.
- **Whole-Mac search and recall.** Index Mail, Notes, Messages exports, PDFs in Documents, and browser history locally, then chat with them. Privacy-wise it's the best argument for running locally. Engineering-wise it's a large pile of connectors plus permission prompts.
- **Meeting assistant.** Record system audio and mic, transcribe locally with whisper, diarize speakers, summarize and extract action items afterwards. All offline.
- **Fine-tuning from your own chats.** Export thumbs-up conversations as a dataset and run an MLX LoRA fine-tune on the Mac, then register the result as an Ollama model. Fun, but gains on a small dataset are modest, and it needs a real eval to know if the new model is better.
- **MLX backend.** Add MLX (or llama.cpp server) as an alternative to Ollama behind an interface. MLX is often faster on Apple Silicon and gets new architectures early. Requires abstracting `server/ollama.ts` into a provider layer, then handling model storage, templates and tool formats per backend.
- **Distributed inference across your own machines.** Run a model too big for one Mac across two (exo-style). Mac mini plus MacBook on the same network. Latency and setup complexity make this a project on its own.
- **Real-time collaborative chats** between two people on a LAN, with a shared model. Mostly a sync and auth problem, not an AI one.
- **Long-term personal assistant.** Combines memory, tools, scheduled tasks ("every morning, summarize my notes folder"), and notifications. Each piece is listed above. The ambitious part is making them reliable enough to trust unattended.
- **On-device small model for UI tasks.** Use a tiny model (1B) just for titles, chat summaries, query rewriting and routing, always loaded alongside the main model. Needs the RAM budget logic to understand two resident models.

## If I had to pick five

1. Keep-alive control and load-time display. Cheapest speedup.
2. Stable prompt prefix and chunked history trimming. Faster follow-up messages on long chats.
3. Hybrid retrieval with query rewriting, plus a retrieval eval set to prove it works.
4. Real branching. The biggest gap against the apps this one imitates.
5. Menu bar wrapper with a global hotkey. Changes how often you actually reach for it.

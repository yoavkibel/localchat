import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Square, Paperclip, X, FileText } from 'lucide-react';
import type { Attachment } from '@shared/types';
import { useStore } from '../store';
import { api } from '../api';
import { ContextMeter } from './ContextMeter';

export function Composer({ autoFocusKey }: { autoFocusKey: string }) {
  const [text, setText] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [drag, setDrag] = useState(false);
  const [uploading, setUploading] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const streaming = useStore((s) => s.streaming);
  const send = useStore((s) => s.send);
  const stop = useStore((s) => s.stop);
  const toast = useStore((s) => s.toast);
  const chat = useStore((s) => s.chat);
  const models = useStore((s) => s.models);
  const settings = useStore((s) => s.settings);
  const draftModel = useStore((s) => s.draftModel);
  const modelName = chat?.model ?? draftModel ?? settings?.defaultModel;
  const vision = !!models.find((m) => m.name === modelName)?.capabilities.includes('vision');

  useEffect(() => {
    ta.current?.focus();
  }, [autoFocusKey]);

  // auto-grow
  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 280) + 'px';
  }, [text]);

  async function addFiles(files: File[]) {
    if (files.length === 0) return;
    const images = files.filter((f) => f.type.startsWith('image/'));
    if (images.length && !vision) {
      toast(`${modelName ?? 'This model'} cannot read images. Pick a vision model (e.g. gemma4 or qwen3-vl).`, 'error');
      files = files.filter((f) => !f.type.startsWith('image/'));
      if (files.length === 0) return;
    }
    setUploading(true);
    try {
      const r = await api.uploadFiles('/api/extract', files);
      setAttachments((a) => [...a, ...(r.attachments ?? [])]);
      r.errors.forEach((e) => toast(e, 'error'));
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setUploading(false);
    }
  }

  function submit() {
    const content = text.trim();
    if ((!content && attachments.length === 0) || streaming) return;
    const atts = attachments;
    setText('');
    setAttachments([]);
    void send({ content, attachments: atts });
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-4">
      <div
        className={`card relative rounded-2xl p-2 shadow-sm transition-colors ${drag ? 'border-accent ring-2 ring-accent/30' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); void addFiles([...e.dataTransfer.files]); }}
      >
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-1.5 px-2 pb-1 pt-1">
            {attachments.map((a, i) => (
              <span key={i} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-bg px-2 py-1 text-xs">
                {a.kind === 'image' && a.data ? <img alt="" src={`data:${a.mime};base64,${a.data}`} className="h-5 w-5 rounded object-cover" /> : <FileText className="h-3.5 w-3.5" />}
                <span className="max-w-[180px] truncate">{a.name}</span>
                <button aria-label={`Remove ${a.name}`} onClick={() => setAttachments(attachments.filter((_, j) => j !== i))}><X className="h-3 w-3" /></button>
              </span>
            ))}
          </div>
        )}
        <textarea
          ref={ta}
          rows={1}
          value={text}
          aria-label="Message"
          placeholder={drag ? 'Drop files to attach…' : 'Message LocalChat…'}
          className="block max-h-[280px] w-full resize-none focus-visible:outline-none bg-transparent px-3 py-2 text-[15px] leading-6 outline-none placeholder:text-muted"
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            const files = [...e.clipboardData.files];
            if (files.length) { e.preventDefault(); void addFiles(files); }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-1">
            <input ref={fileInput} type="file" multiple hidden onChange={(e) => { void addFiles([...(e.target.files ?? [])]); e.target.value = ''; }} />
            <button className="icon-btn" aria-label="Attach files" title={vision ? 'Attach files or images' : 'Attach files (images need a vision model)'} onClick={() => fileInput.current?.click()} disabled={uploading}>
              <Paperclip className="h-4 w-4" />
            </button>
            <input ref={imageInput} type="file" accept="image/*" multiple hidden onChange={(e) => { void addFiles([...(e.target.files ?? [])]); e.target.value = ''; }} />
            <button className="icon-btn disabled:opacity-30" aria-label="Attach image" title={vision ? 'Attach an image' : 'The selected model has no vision support'} disabled={!vision}
              onClick={() => imageInput.current?.click()}>
              <span className="text-[11px] font-semibold">IMG</span>
            </button>
          </div>
          {streaming ? (
            <button className="btn-primary h-8 w-8 rounded-full p-0" aria-label="Stop generating" title="Stop (Esc)" onClick={stop}><Square className="h-3.5 w-3.5 fill-current" /></button>
          ) : (
            <button className="btn-primary h-8 w-8 rounded-full p-0" aria-label="Send message" disabled={(!text.trim() && attachments.length === 0) || uploading} onClick={submit}><ArrowUp className="h-4 w-4" /></button>
          )}
        </div>
      </div>
      <div className="mt-1.5 flex items-center justify-between px-2">
        <ContextMeter draft={text} />
        <span className="hidden text-xs text-muted sm:block">Enter to send · Shift+Enter for newline</span>
      </div>
    </div>
  );
}

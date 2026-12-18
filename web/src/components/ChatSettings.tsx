import { useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { useStore } from '../store';
import { Modal } from './ui';

export function ChatSettingsButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="icon-btn" aria-label="Chat settings" title="Chat settings" onClick={() => setOpen(true)}><SlidersHorizontal className="h-4 w-4" /></button>
      {open && <ChatSettingsModal onClose={() => setOpen(false)} />}
    </>
  );
}

function ChatSettingsModal({ onClose }: { onClose: () => void }) {
  const chat = useStore((s) => s.chat);
  const settings = useStore((s) => s.settings);
  const patchChat = useStore((s) => s.patchChat);
  const models = useStore((s) => s.models);
  const model = models.find((m) => m.name === (chat?.model ?? settings?.defaultModel));
  const [temp, setTemp] = useState<string>(chat?.temperature?.toString() ?? '');
  const [ctx, setCtx] = useState<string>(chat?.numCtx?.toString() ?? '');
  const [sys, setSys] = useState(chat?.systemPrompt ?? '');
  if (!chat) {
    return (
      <Modal title="Chat settings" onClose={onClose}>
        <p className="text-sm text-muted">Send a first message to create the chat, then you can adjust its settings here.</p>
      </Modal>
    );
  }
  const maxCtx = model?.contextLength ?? 262144;
  return (
    <Modal title="Chat settings" onClose={onClose}>
      <div className="space-y-4 text-sm">
        <label className="block">
          <span className="mb-1 block font-medium">Temperature <span className="font-normal text-muted">(default {settings?.defaultTemperature})</span></span>
          <input className="input" type="number" min={0} max={2} step={0.1} placeholder="Use default" value={temp} onChange={(e) => setTemp(e.target.value)} />
        </label>
        <label className="block">
          <span className="mb-1 block font-medium">Context length (tokens) <span className="font-normal text-muted">(default {settings?.defaultNumCtx}, model max {model?.contextLength ?? '?'})</span></span>
          <input className="input" type="number" min={512} max={maxCtx} step={1024} placeholder="Use default" value={ctx} onChange={(e) => setCtx(e.target.value)} />
          <span className="mt-1 block text-xs text-muted">Larger contexts use more memory (KV cache) and run slower.</span>
        </label>
        <label className="block">
          <span className="mb-1 block font-medium">System prompt override</span>
          <textarea className="input min-h-[110px] resize-y" placeholder="Replaces project instructions and the global system prompt for this chat" value={sys} onChange={(e) => setSys(e.target.value)} />
        </label>
        <div className="flex justify-end gap-2">
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" onClick={async () => {
            const t = temp.trim() === '' ? null : Math.min(2, Math.max(0, Number(temp)));
            const c = ctx.trim() === '' ? null : Math.min(maxCtx, Math.max(512, Math.round(Number(ctx))));
            await patchChat({ temperature: Number.isNaN(t) ? null : t, numCtx: Number.isNaN(c) ? null : c, systemPrompt: sys });
            onClose();
          }}>Save</button>
        </div>
      </div>
    </Modal>
  );
}

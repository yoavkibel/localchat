import { memo, createContext, useContext, useMemo, useState, type ReactNode, isValidElement } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import rehypeHighlight from 'rehype-highlight';
import { Copy, Check, AppWindow, ChevronRight } from 'lucide-react';
import { extractArtifacts, type Artifact } from '@shared/artifacts';
import { useStore } from '../store';

function nodeText(n: ReactNode): string {
  if (typeof n === 'string') return n;
  if (Array.isArray(n)) return n.map(nodeText).join('');
  if (isValidElement(n)) return nodeText((n.props as { children?: ReactNode }).children);
  return '';
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted hover:bg-fg/10 hover:text-fg"
      aria-label={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          const ta = document.createElement('textarea');
          ta.value = text;
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          ta.remove();
        }
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      {done ? 'Copied' : label}
    </button>
  );
}

function ArtifactCard({ a, messageId, index }: { a: Artifact; messageId: string; index: number }) {
  const sel = useStore((s) => s.artifact);
  const open = useStore((s) => s.openArtifact);
  const active = sel?.messageId === messageId && sel.index === index;
  return (
    <button
      className={`my-3 flex w-full items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors hover:bg-fg/5 ${active ? 'border-accent' : 'border-line'}`}
      onClick={() => open(active ? null : { messageId, index })}
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent"><AppWindow className="h-5 w-5" /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{a.title}</span>
        <span className="block text-xs text-muted">{a.kind === 'svg' ? 'SVG' : 'HTML page'} · {a.code.split('\n').length} lines · {active ? 'open' : 'click to open'}</span>
      </span>
      <ChevronRight className="h-4 w-4 text-muted" />
    </button>
  );
}

const ArtifactCtx = createContext<{ arts: Artifact[]; messageId?: string }>({ arts: [] });

function Pre({ children }: { children?: ReactNode }) {
  const { arts, messageId } = useContext(ArtifactCtx);
  const codeEl = isValidElement(children) ? (children as React.ReactElement<{ className?: string; children?: ReactNode }>) : null;
  const text = nodeText(codeEl?.props.children ?? children).replace(/\n$/, '');
  const index = messageId ? arts.findIndex((a) => a.complete && a.code.trim() === text.trim()) : -1;
  if (index >= 0) return <ArtifactCard a={arts[index]} messageId={messageId as string} index={index} />;
  return <CodePre>{children}</CodePre>;
}

function CodePre({ children }: { children?: ReactNode }) {
  const codeEl = isValidElement(children) ? (children as React.ReactElement<{ className?: string; children?: ReactNode }>) : null;
  const lang = /language-([\w-]+)/.exec(codeEl?.props.className ?? '')?.[1] ?? '';
  const text = nodeText(codeEl?.props.children ?? children).replace(/\n$/, '');
  return (
    <div className="codeblock my-3 overflow-hidden rounded-xl border border-line">
      <div className="flex items-center justify-between bg-[#2b2a28] px-3 py-1 text-[#b9b4a3]">
        <span className="font-mono text-xs">{lang || 'text'}</span>
        <CopyButton text={text} label="Copy code" />
      </div>
      <pre>{children}</pre>
    </div>
  );
}

const components = {
  pre: Pre,
  table: ({ children }: { children?: ReactNode }) => (
    <div className="table-wrap"><table>{children}</table></div>
  ),
  a: ({ href, children }: { href?: string; children?: ReactNode }) => (
    <a href={href} target="_blank" rel="noreferrer noopener">{children}</a>
  ),
};

export const Markdown = memo(function Markdown({ text, messageId }: { text: string; messageId?: string }) {
  const ctx = useMemo(() => ({ arts: extractArtifacts(text), messageId }), [text, messageId]);
  return (
    <ArtifactCtx.Provider value={ctx}>
    <div className="prose-chat">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { throwOnError: false }], [rehypeHighlight, { detect: true, ignoreMissing: true }]]}
        components={components}
      >
        {normalizeMath(text)}
      </ReactMarkdown>
    </div>
    </ArtifactCtx.Provider>
  );
});

/** Models often emit \( \) and \[ \] delimiters; convert them to $ / $$ which remark-math understands. */
function normalizeMath(t: string): string {
  return t
    .replace(/\\\[([\s\S]+?)\\\]/g, (_m, g) => `\n$$\n${g}\n$$\n`)
    .replace(/\\\(([\s\S]+?)\\\)/g, (_m, g) => `$${g}$`);
}

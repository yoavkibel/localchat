import { memo, useState, type ReactNode, isValidElement } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import rehypeHighlight from 'rehype-highlight';
import { Copy, Check } from 'lucide-react';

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

function Pre({ children }: { children?: ReactNode }) {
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

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="prose-chat">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { throwOnError: false }], [rehypeHighlight, { detect: true, ignoreMissing: true }]]}
        components={components}
      >
        {normalizeMath(text)}
      </ReactMarkdown>
    </div>
  );
});

/** Models often emit \( \) and \[ \] delimiters; convert them to $ / $$ which remark-math understands. */
function normalizeMath(t: string): string {
  return t
    .replace(/\\\[([\s\S]+?)\\\]/g, (_m, g) => `\n$$\n${g}\n$$\n`)
    .replace(/\\\(([\s\S]+?)\\\)/g, (_m, g) => `$${g}$`);
}

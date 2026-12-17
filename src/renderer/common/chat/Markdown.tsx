/**
 * Renders a model's answer as Markdown: GitHub tables and task lists, LaTeX formulas (KaTeX)
 * and highlighted code with a Copy button. Raw HTML in the answer is shown as text, never run.
 * Images are not loaded (an answer could point at a tracking image); links open in a new tab
 * only for http(s) addresses, after the user clicks them.
 */
import { memo, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import rehypeHighlight from 'rehype-highlight';
import 'katex/dist/katex.min.css';
import { call } from '../api';
import { CopyButton } from './CopyButton';

function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (typeof node === 'object' && 'props' in node) return textOf((node as { props: { children?: ReactNode } }).props.children);
  return '';
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const code = textOf(children).replace(/\n$/, '');
  const child = Array.isArray(children) ? children[0] : children;
  const cls = (child && typeof child === 'object' && 'props' in child ? (child as { props: { className?: string } }).props.className : '') ?? '';
  const language = /language-([\w+-]+)/.exec(cls)?.[1] ?? '';
  return (
    <div className="ae-code my-2 rounded-[var(--ae-radius-sm)] border border-ae-border overflow-hidden">
      <div className="flex items-center justify-between px-2.5 h-7 text-[11px] text-muted bg-[var(--ae-raised)]">
        <span>{language || 'code'}</span>
        <CopyButton text={code} label="Copy code" />
      </div>
      <pre className="m-0 p-2.5 overflow-x-auto text-[12px] leading-relaxed">{children}</pre>
    </div>
  );
}

const components: Components = {
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
  a: ({ href, children }) => {
    const safe = typeof href === 'string' && /^https?:\/\//i.test(href);
    if (!safe) return <span className="underline decoration-dotted">{children}</span>;
    return (
      <a
        href={href}
        title={href}
        className="text-[var(--ae-accent)] underline underline-offset-2"
        onClick={(e) => {
          e.preventDefault();
          void call('tab:create', { url: href, activate: true });
        }}
      >
        {children}
      </a>
    );
  },
  img: ({ alt, src }) => <span className="text-muted">[image{alt ? `: ${alt}` : ''}{typeof src === 'string' ? ` (${src.slice(0, 80)})` : ''}]</span>,
  table: ({ children }) => (
    <div className="overflow-x-auto my-2">
      <table className="ae-md-table">{children}</table>
    </div>
  ),
};

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="ae-markdown select-text break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, [remarkMath, { singleDollarTextMath: true }]]}
        rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: 'ignore', trust: false }], [rehypeHighlight, { detect: false }]]}
        components={components}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
});

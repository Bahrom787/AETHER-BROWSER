/**
 * Reader mode: the article structure shared by the main process and the aether://reader page.
 *
 * An article is never stored or shown as HTML. The extraction script turns the page's main
 * content into a small tree of allowed elements; the main process checks that tree again with
 * `cleanNodes` (the page controls what goes into it) and the reader page renders it as React
 * elements. Links keep only http(s) addresses and images only http(s) sources.
 */

export const READER_TAGS = [
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'blockquote',
  'pre',
  'code',
  'em',
  'strong',
  'a',
  'img',
  'figure',
  'figcaption',
  'br',
  'hr',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'sup',
  'sub',
  'dl',
  'dt',
  'dd',
] as const;
export type ReaderTag = (typeof READER_TAGS)[number];

export interface ReaderElement {
  t: ReaderTag;
  c?: ReaderNode[];
  /** Links only: an http(s) address. */
  href?: string;
  /** Images only: an http(s) address. */
  src?: string;
  alt?: string;
  /** Headings only: anchor for the table of contents (set by `cleanNodes`). */
  id?: string;
}
export type ReaderNode = string | ReaderElement;

export interface ReaderHeading {
  id: string;
  text: string;
  level: number;
}

export interface ReaderArticle {
  id: string;
  url: string;
  title: string;
  byline: string | null;
  siteName: string | null;
  lang: string | null;
  dir: 'ltr' | 'rtl' | null;
  excerpt: string | null;
  publishedTime: string | null;
  content: ReaderNode[];
  headings: ReaderHeading[];
  words: number;
  /** Reading time at about 230 words a minute. */
  minutes: number;
  /** The site asked not to keep copies (robots noarchive), so it cannot be saved. */
  noArchive: boolean;
  saved: boolean;
  savedAt: number | null;
  notes: string;
  createdAt: number;
}

export interface ReaderArticleSummary {
  id: string;
  url: string;
  title: string;
  siteName: string | null;
  excerpt: string | null;
  minutes: number;
  savedAt: number;
  hasNotes: boolean;
}

export type ReaderTheme = 'auto' | 'light' | 'dark' | 'sepia';
export type ReaderFont = 'serif' | 'sans' | 'mono';

export const READER_LIMITS = { nodes: 30_000, depth: 40, chars: 2_000_000, notes: 50_000 } as const;

const TAGS = new Set<string>(READER_TAGS);
const VOID = new Set(['br', 'hr', 'img']);
/** Dropped with their content (the extraction script skips them too). */
const DROP = new Set(['script', 'style', 'noscript', 'template', 'iframe', 'object', 'embed', 'svg', 'canvas', 'form', 'button', 'select', 'textarea']);

function safeUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 4096) return null;
  try {
    const u = new URL(value);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch {
    return null;
  }
}

function slug(text: string, used: Set<string>): string {
  const base =
    text
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'section';
  let id = `h-${base}`;
  for (let i = 2; used.has(id); i++) id = `h-${base}-${i}`;
  used.add(id);
  return id;
}

export function nodeText(node: ReaderNode): string {
  if (typeof node === 'string') return node;
  if (node.t === 'img') return node.alt ? `[${node.alt}]` : '';
  if (node.t === 'br') return '\n';
  return (node.c ?? []).map(nodeText).join('');
}

/**
 * Checks a tree that came from a page and returns a copy with only allowed tags, safe
 * addresses, heading anchors and within size limits. Unknown elements are replaced by their
 * children; anything that is not a string or an object is dropped.
 */
export function cleanNodes(input: unknown): { content: ReaderNode[]; headings: ReaderHeading[] } {
  let count = 0;
  let chars = 0;
  const used = new Set<string>();
  const headings: ReaderHeading[] = [];
  const walk = (value: unknown, depth: number): ReaderNode[] => {
    if (count >= READER_LIMITS.nodes || chars >= READER_LIMITS.chars) return [];
    if (typeof value === 'string') {
      const text = value.slice(0, READER_LIMITS.chars - chars);
      chars += text.length;
      count++;
      return text ? [text] : [];
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
    const raw = value as Record<string, unknown>;
    if (typeof raw.t === 'string' && DROP.has(raw.t)) return [];
    const children = depth < READER_LIMITS.depth && Array.isArray(raw.c) ? raw.c.flatMap((c) => walk(c, depth + 1)) : [];
    const tag = typeof raw.t === 'string' && TAGS.has(raw.t) ? (raw.t as ReaderTag) : null;
    if (!tag) return children;
    count++;
    const el: ReaderElement = { t: tag };
    if (tag === 'a') {
      const href = safeUrl(raw.href);
      if (!href) return children;
      el.href = href;
    }
    if (tag === 'img') {
      const src = safeUrl(raw.src);
      if (!src) return typeof raw.alt === 'string' && raw.alt ? [`[${raw.alt.slice(0, 300)}]`] : [];
      el.src = src;
      if (typeof raw.alt === 'string' && raw.alt) el.alt = raw.alt.slice(0, 300);
    }
    if (!VOID.has(tag)) el.c = children;
    if (/^h[1-6]$/.test(tag)) {
      const text = children.map(nodeText).join('').replace(/\s+/g, ' ').trim();
      if (!text) return [];
      el.id = slug(text, used);
      headings.push({ id: el.id, text: text.slice(0, 200), level: Number(tag[1]) });
    }
    return [el];
  };
  const content = Array.isArray(input) ? input.flatMap((n) => walk(n, 0)) : [];
  return { content, headings };
}



/** Plain text of an article, with blank lines between blocks, for the assistant. */
export function articleText(content: ReaderNode[]): string {
  const BLOCK = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote', 'pre', 'figcaption', 'tr', 'dt', 'dd']);
  const out: string[] = [];
  const walk = (n: ReaderNode) => {
    if (typeof n === 'string') {
      out.push(n);
      return;
    }
    if (BLOCK.has(n.t)) {
      out.push('\n\n');
      if (n.t === 'li') out.push('- ');
    }
    if (n.t === 'img' || n.t === 'br') out.push(nodeText(n));
    (n.c ?? []).forEach(walk);
    if (n.t === 'td' || n.t === 'th') out.push(' | ');
  };
  content.forEach(walk);
  return out
    .join('')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function countWords(content: ReaderNode[]): number {
  return (articleText(content).match(/[\p{L}\p{N}]+/gu) ?? []).length;
}

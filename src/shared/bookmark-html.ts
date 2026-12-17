/**
 * Reads and writes the Netscape bookmark file format (bookmarks.html) that Chrome, Edge,
 * Firefox and Safari export and import. Parsing is a small tokenizer over the few tags the
 * format uses; nothing in the file is run or rendered.
 */
import type { BookmarkNode } from './types';

export interface ImportedBookmark {
  type: 'folder' | 'bookmark';
  title: string;
  url: string | null;
  tags: string[];
  addedAt: number | null;
  children: ImportedBookmark[];
}

export const BOOKMARK_IMPORT_LIMITS = { bytes: 20 * 1024 * 1024, items: 50_000, depth: 30 } as const;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", nbsp: ' ' };

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, code: string) => {
    const lower = code.toLowerCase();
    if (lower.startsWith('#x')) return safeChar(parseInt(lower.slice(2), 16)) ?? m;
    if (lower.startsWith('#')) return safeChar(parseInt(lower.slice(1), 10)) ?? m;
    return ENTITIES[lower] ?? m;
  });
}

function safeChar(code: number): string | null {
  return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : null;
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Tags are short, lower-case and unique; commas separate them. */
export function normalizeTags(input: string | string[]): string[] {
  const list = Array.isArray(input) ? input : input.split(',');
  const out: string[] = [];
  for (const raw of list) {
    const tag = raw.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 40);
    if (tag && !out.includes(tag)) out.push(tag);
    if (out.length >= 20) break;
  }
  return out;
}

/** Only web addresses come in from a file: javascript:, data:, file: and browser-internal ones are left out. */
export function importableUrl(url: string): string | null {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}

function attr(attrs: string, name: string): string | null {
  const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(attrs);
  if (!m) return null;
  return decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
}

const stripTags = (html: string) => decodeEntities(html.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();

export interface ParseResult {
  items: ImportedBookmark[];
  /** Links left out because their address is not a web address. */
  skipped: number;
  /** True when the file was larger than the limits and was read only in part. */
  truncated: boolean;
}

export function parseBookmarksHtml(html: string): ParseResult {
  let truncated = false;
  if (html.length > BOOKMARK_IMPORT_LIMITS.bytes) {
    html = html.slice(0, BOOKMARK_IMPORT_LIMITS.bytes);
    truncated = true;
  }
  const root: ImportedBookmark = { type: 'folder', title: '', url: null, tags: [], addedAt: null, children: [] };
  const stack: ImportedBookmark[] = [root];
  let pendingFolder: ImportedBookmark | null = null;
  let count = 0;
  let skipped = 0;
  const token = /<(\/?)(dl|h3|a)\b([^>]*)>|<\/(h3|a)>/gi;
  let match: RegExpExecArray | null;
  while ((match = token.exec(html))) {
    const closing = match[1] === '/';
    const tag = (match[2] ?? '').toLowerCase();
    const attrs = match[3] ?? '';
    const parent = stack[stack.length - 1] as ImportedBookmark;
    if (tag === 'dl') {
      if (closing) {
        if (stack.length > 1) stack.pop();
      } else if (pendingFolder && stack.length < BOOKMARK_IMPORT_LIMITS.depth) {
        stack.push(pendingFolder);
        pendingFolder = null;
      } else {
        // A list with no heading (the file's outer list) keeps adding to the current folder.
        stack.push(parent);
      }
      continue;
    }
    if (closing || (tag !== 'h3' && tag !== 'a')) continue;
    const end = html.toLowerCase().indexOf(`</${tag}>`, token.lastIndex);
    if (end < 0) break;
    const title = stripTags(html.slice(token.lastIndex, end)).slice(0, 500);
    token.lastIndex = end + tag.length + 3;
    if (count >= BOOKMARK_IMPORT_LIMITS.items) {
      truncated = true;
      break;
    }
    const added = Number(attr(attrs, 'add_date'));
    const addedAt = Number.isFinite(added) && added > 0 ? added * 1000 : null;
    if (tag === 'h3') {
      const folder: ImportedBookmark = { type: 'folder', title: title || 'Folder', url: null, tags: [], addedAt, children: [] };
      parent.children.push(folder);
      pendingFolder = folder;
      count++;
    } else {
      const url = importableUrl(attr(attrs, 'href') ?? '');
      if (!url) {
        skipped++;
        continue;
      }
      parent.children.push({ type: 'bookmark', title: title || url, url, tags: normalizeTags(attr(attrs, 'tags') ?? ''), addedAt, children: [] });
      count++;
    }
  }
  return { items: root.children, skipped, truncated };
}

/** Writes the profile's bookmarks as a bookmarks.html file other browsers can import. */
export function serializeBookmarksHtml(nodes: BookmarkNode[], roots: { id: string; title: string }[]): string {
  const byParent = new Map<string, BookmarkNode[]>();
  for (const n of nodes) {
    if (!n.parentId) continue;
    const list = byParent.get(n.parentId) ?? [];
    list.push(n);
    byParent.set(n.parentId, list);
  }
  const lines = [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<!-- This is an automatically generated file. It will be read and overwritten. DO NOT EDIT! -->',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>Bookmarks</TITLE>',
    '<H1>Bookmarks</H1>',
    '<DL><p>',
  ];
  const write = (parentId: string, indent: string) => {
    for (const n of (byParent.get(parentId) ?? []).sort((a, b) => a.position - b.position)) {
      const date = Math.floor(n.createdAt / 1000);
      if (n.type === 'folder') {
        lines.push(`${indent}<DT><H3 ADD_DATE="${date}">${escapeHtml(n.title)}</H3>`, `${indent}<DL><p>`);
        write(n.id, `${indent}    `);
        lines.push(`${indent}</DL><p>`);
      } else if (n.url) {
        const tags = n.tags.length ? ` TAGS="${escapeHtml(n.tags.join(','))}"` : '';
        lines.push(`${indent}<DT><A HREF="${escapeHtml(n.url)}" ADD_DATE="${date}"${tags}>${escapeHtml(n.title)}</A>`);
      }
    }
  };
  for (const root of roots) {
    const extra = root.id === 'bar' ? ' PERSONAL_TOOLBAR_FOLDER="true"' : '';
    lines.push(`    <DT><H3${extra}>${escapeHtml(root.title)}</H3>`, '    <DL><p>');
    write(root.id, '        ');
    lines.push('    </DL><p>');
  }
  lines.push('</DL><p>', '');
  return lines.join('\n');
}

/** Key that two bookmarks of the same page share: no fragment, no trailing slash, host in lower case. */
export function duplicateKey(url: string): string {
  try {
    const u = new URL(url);
    u.hash = '';
    const s = u.href;
    return s.endsWith('/') && u.pathname !== '/' ? s.slice(0, -1) : s;
  } catch {
    return url;
  }
}

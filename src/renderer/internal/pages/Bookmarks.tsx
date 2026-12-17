import { Bookmark, CopyMinus, Download, Folder, FolderOpen, FolderPlus, Pencil, Plus, Star, Tag, Trash2, Upload } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BookmarkNode } from '@shared/types';
import { displayUrl, normalizeInput } from '@shared/url';
import { call } from '@common/api';
import { Empty } from '@common/ui';
import { PageHeader, errorText } from '../Shell';

const ROOTS = [
  { id: 'bar', title: 'Bookmarks bar' },
  { id: 'other', title: 'Other bookmarks' },
];

interface Editing {
  id: string | null;
  type: 'folder' | 'bookmark';
  title: string;
  url: string;
  tags: string;
}

type SortKey = 'manual' | 'name' | 'added' | 'address';
const FAVORITES = 'favorites';
const TAG_PREFIX = 'tag:';

export function sortBookmarks(list: BookmarkNode[], key: SortKey): BookmarkNode[] {
  const out = [...list];
  const folderFirst = (a: BookmarkNode, b: BookmarkNode) => (a.type === b.type ? 0 : a.type === 'folder' ? -1 : 1);
  switch (key) {
    case 'name':
      return out.sort((a, b) => folderFirst(a, b) || a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
    case 'added':
      return out.sort((a, b) => folderFirst(a, b) || b.createdAt - a.createdAt);
    case 'address':
      return out.sort((a, b) => folderFirst(a, b) || (a.url ?? '').localeCompare(b.url ?? ''));
    default:
      return out.sort((a, b) => a.position - b.position);
  }
}

export default function Bookmarks() {
  const [nodes, setNodes] = useState<BookmarkNode[]>([]);
  const [folder, setFolder] = useState('bar');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Editing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dropFolder, setDropFolder] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>(() => (localStorage.getItem('bookmarks.sort') as SortKey | null) ?? 'manual');
  const [tags, setTags] = useState<{ tag: string; count: number }[]>([]);
  const [duplicates, setDuplicates] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const reload = useCallback(() => {
    void call('bookmarks:list').then(setNodes);
    void call('bookmarks:tags').then(setTags);
  }, []);
  useEffect(reload, [reload]);
  useEffect(() => localStorage.setItem('bookmarks.sort', sort), [sort]);

  const folders = useMemo(() => nodes.filter((n) => n.type === 'folder'), [nodes]);
  const children = (parentId: string) => nodes.filter((n) => n.parentId === parentId);
  const virtual = folder === FAVORITES || folder.startsWith(TAG_PREFIX);
  const q = query.toLowerCase();
  const shown = sortBookmarks(
    query
      ? nodes.filter((n) => n.type === 'bookmark' && `${n.title} ${n.url} ${n.tags.join(' ')}`.toLowerCase().includes(q))
      : folder === FAVORITES
        ? nodes.filter((n) => n.favorite)
        : folder.startsWith(TAG_PREFIX)
          ? nodes.filter((n) => n.tags.includes(folder.slice(TAG_PREFIX.length)))
          : children(folder),
    query || virtual ? (sort === 'manual' ? 'name' : sort) : sort,
  );
  const canReorder = !query && !virtual && sort === 'manual';

  const importFile = async (file: File) => {
    setError(null);
    setMessage(null);
    try {
      const result = await call('bookmarks:importHtml', await file.text());
      reload();
      if (result.folderId) setFolder(result.folderId);
      const parts = [`Imported ${result.added} bookmark${result.added === 1 ? '' : 's'}.`];
      if (result.skipped) parts.push(`${result.skipped} link${result.skipped === 1 ? ' was' : 's were'} left out because ${result.skipped === 1 ? 'it is' : 'they are'} not a web address.`);
      if (result.truncated) parts.push('The file was larger than the import limit, so only its first part was read.');
      if (!result.folderId) parts.splice(0, 1, 'No bookmarks were found in that file.');
      setMessage(parts.join(' '));
    } catch (e) {
      setError(errorText(e));
    }
  };

  const findDuplicates = async () => {
    const groups = await call('bookmarks:duplicates');
    setDuplicates(groups.reduce((sum, g) => sum + g.length - 1, 0));
  };

  const save = async () => {
    if (!editing) return;
    setError(null);
    try {
      const url = editing.type === 'bookmark' ? normalizeInput(editing.url.trim()) : null;
      const tagList = editing.tags.split(',').map((t) => t.trim()).filter(Boolean);
      if (editing.id) await call('bookmarks:update', editing.id, { title: editing.title.trim(), url, ...(editing.type === 'bookmark' ? { tags: tagList } : {}) });
      else {
        const id = await call('bookmarks:add', { parentId: virtual ? 'other' : folder, type: editing.type, title: editing.title.trim() || 'New folder', url });
        if (editing.type === 'bookmark' && (tagList.length || folder === FAVORITES)) await call('bookmarks:update', id, { tags: tagList, favorite: folder === FAVORITES });
      }
      setEditing(null);
      reload();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const FolderTree = ({ parentId, depth }: { parentId: string; depth: number }) => (
    <>
      {folders
        .filter((f) => f.parentId === parentId)
        .sort((a, b) => a.position - b.position)
        .map((f) => (
          <div key={f.id}>
            <FolderButton id={f.id} title={f.title} depth={depth} />
            <FolderTree parentId={f.id} depth={depth + 1} />
          </div>
        ))}
    </>
  );

  const FolderButton = ({ id, title, depth }: { id: string; title: string; depth: number }) => (
    <button
      className={`ae-btn subtle w-full !justify-start ${folder === id && !query ? '!bg-[var(--ae-accent-soft)]' : ''}`}
      style={{ paddingLeft: 10 + depth * 14, outline: dropFolder === id ? '2px solid var(--ae-accent)' : undefined }}
      onClick={() => {
        setQuery('');
        setFolder(id);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setDropFolder(id);
      }}
      onDragLeave={() => setDropFolder(null)}
      onDrop={(e) => {
        setDropFolder(null);
        const dragged = e.dataTransfer.getData('application/x-aether-bookmark');
        if (dragged && dragged !== id) void call('bookmarks:move', dragged, id, 100_000).then(reload, (err) => setError(errorText(err)));
      }}
    >
      {folder === id ? <FolderOpen size={15} /> : <Folder size={15} />}
      <span className="truncate-1">{title}</span>
    </button>
  );

  return (
    <div className="max-w-5xl mx-auto px-8 py-10">
      <PageHeader
        title="Bookmarks"
        icon={<Bookmark size={26} />}
        actions={<input className="ae-input !w-72" placeholder="Search bookmarks and tags" value={query} onChange={(e) => setQuery(e.target.value)} />}
      />
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <button className="ae-btn subtle" onClick={() => fileInput.current?.click()}>
          <Upload /> Import from HTML
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".html,.htm,text/html"
          className="hidden"
          data-testid="bookmarks-import"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void importFile(file);
          }}
        />
        <button className="ae-btn subtle" onClick={() => void call('bookmarks:exportToFile').catch((e: unknown) => setError(errorText(e)))}>
          <Download /> Export to HTML
        </button>
        <button className="ae-btn subtle" onClick={() => void findDuplicates()}>
          <CopyMinus /> Find duplicates
        </button>
        <span className="flex-1" />
        <label className="text-xs text-muted flex items-center gap-2">
          Sort
          <select className="ae-input !w-40 !h-8" value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Sort bookmarks">
            <option value="manual">Your order</option>
            <option value="name">Name</option>
            <option value="added">Newest first</option>
            <option value="address">Address</option>
          </select>
        </label>
      </div>
      {duplicates !== null ? (
        <div className="mb-3 flex items-center gap-3 text-sm" data-testid="bookmarks-duplicates">
          {duplicates === 0 ? (
            <span>No duplicate bookmarks.</span>
          ) : (
            <>
              <span>
                {duplicates} duplicate bookmark{duplicates === 1 ? '' : 's'}. The oldest copy of each page stays and keeps the tags of the others.
              </span>
              <button
                className="ae-btn primary"
                onClick={() =>
                  void call('bookmarks:removeDuplicates').then((n) => {
                    setDuplicates(null);
                    setMessage(`Removed ${n} duplicate bookmark${n === 1 ? '' : 's'}.`);
                    reload();
                  })
                }
              >
                Remove duplicates
              </button>
            </>
          )}
          <button className="ae-btn subtle" onClick={() => setDuplicates(null)}>
            Close
          </button>
        </div>
      ) : null}
      {message ? (
        <div className="mb-3 text-sm" role="status">
          {message}
        </div>
      ) : null}
      {error ? <div className="mb-3 text-sm text-[var(--ae-danger)]">{error}</div> : null}
      <div className="grid grid-cols-[240px_1fr] gap-5">
        <nav className="glass rim ae-card p-2 h-fit flex flex-col gap-0.5">
          <button
            className={`ae-btn subtle w-full !justify-start ${folder === FAVORITES && !query ? '!bg-[var(--ae-accent-soft)]' : ''}`}
            onClick={() => {
              setQuery('');
              setFolder(FAVORITES);
            }}
          >
            <Star size={15} /> <span>Favorites</span>
          </button>
          {ROOTS.map((r) => (
            <div key={r.id}>
              <FolderButton id={r.id} title={r.title} depth={0} />
              <FolderTree parentId={r.id} depth={1} />
            </div>
          ))}
          {tags.length ? <div className="text-[11px] text-muted px-2.5 pt-3 pb-1">Tags</div> : null}
          {tags.map((t) => (
            <button
              key={t.tag}
              className={`ae-btn subtle w-full !justify-start ${folder === TAG_PREFIX + t.tag && !query ? '!bg-[var(--ae-accent-soft)]' : ''}`}
              onClick={() => {
                setQuery('');
                setFolder(TAG_PREFIX + t.tag);
              }}
            >
              <Tag size={14} /> <span className="truncate-1 flex-1 text-left">{t.tag}</span>
              <span className="text-[11px] text-muted">{t.count}</span>
            </button>
          ))}
        </nav>
        <div className="glass rim ae-card p-2">
          {!query ? (
            <div className="flex gap-2 p-2 border-b border-ae-border mb-1">
              <button className="ae-btn subtle" onClick={() => setEditing({ id: null, type: 'bookmark', title: '', url: 'https://', tags: virtual && folder.startsWith(TAG_PREFIX) ? folder.slice(TAG_PREFIX.length) : '' })}>
                <Plus /> Add bookmark
              </button>
              {!virtual ? (
                <button className="ae-btn subtle" onClick={() => setEditing({ id: null, type: 'folder', title: '', url: '', tags: '' })}>
                  <FolderPlus /> Add folder
                </button>
              ) : null}
            </div>
          ) : null}
          {editing ? (
            <div className="flex flex-wrap gap-2 p-2 items-center border-b border-ae-border mb-1">
              <input className="ae-input !w-56" placeholder="Name" autoFocus value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
              {editing.type === 'bookmark' ? (
                <>
                  <input className="ae-input flex-1 min-w-[220px]" placeholder="Address" value={editing.url} onChange={(e) => setEditing({ ...editing, url: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && void save()} />
                  <input className="ae-input !w-56" placeholder="Tags, separated by commas" aria-label="Tags" value={editing.tags} onChange={(e) => setEditing({ ...editing, tags: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && void save()} />
                </>
              ) : null}
              <button className="ae-btn primary" onClick={() => void save()}>
                Save
              </button>
              <button className="ae-btn subtle" onClick={() => setEditing(null)}>
                Cancel
              </button>
            </div>
          ) : null}
          {shown.length === 0 ? <Empty icon={<Bookmark size={22} />} title={query ? 'No matching bookmarks' : 'This folder is empty'} /> : null}
          {shown.map((n) => (
            <div
              key={n.id}
              draggable={canReorder || n.type === 'bookmark'}
              data-testid="bookmark-row"
              onDragStart={(e) => e.dataTransfer.setData('application/x-aether-bookmark', n.id)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                const dragged = e.dataTransfer.getData('application/x-aether-bookmark');
                if (canReorder && dragged && dragged !== n.id) void call('bookmarks:move', dragged, n.parentId, n.position).then(reload, (err) => setError(errorText(err)));
              }}
              className="group flex items-center gap-3 px-3 py-2 rounded-[var(--ae-radius-sm)] hover:bg-ae-raised"
            >
              {n.type === 'folder' ? <Folder size={16} className="text-muted" /> : <Bookmark size={16} className="text-muted" />}
              <button
                className="flex-1 min-w-0 text-left"
                onClick={(e) => {
                  if (n.type === 'folder') {
                    setQuery('');
                    setFolder(n.id);
                  } else if (n.url) {
                    if (e.ctrlKey || e.metaKey) void call('tab:create', { url: n.url, activate: false });
                    else void call('tab:navigate', null, n.url);
                  }
                }}
              >
                <div className="text-sm truncate-1">{n.title || (n.url ? displayUrl(n.url) : 'Untitled')}</div>
                {n.url ? <div className="text-xs text-muted truncate-1">{displayUrl(n.url)}</div> : null}
                {n.tags.length ? (
                  <div className="flex flex-wrap gap-1 mt-1">
                    {n.tags.map((t) => (
                      <span key={t} className="text-[10px] px-1.5 py-px rounded-full bg-ae-raised text-muted">
                        {t}
                      </span>
                    ))}
                  </div>
                ) : null}
              </button>
              {n.type === 'bookmark' ? (
                <button
                  className={`ae-icon-btn ${n.favorite ? '' : 'opacity-0 group-hover:opacity-100'}`}
                  aria-label={n.favorite ? 'Remove from favorites' : 'Add to favorites'}
                  aria-pressed={n.favorite}
                  onClick={() => void call('bookmarks:update', n.id, { favorite: !n.favorite }).then(reload)}
                >
                  <Star fill={n.favorite ? 'currentColor' : 'none'} />
                </button>
              ) : null}
              <button className="ae-icon-btn opacity-0 group-hover:opacity-100" aria-label="Edit" onClick={() => setEditing({ id: n.id, type: n.type, title: n.title, url: n.url ?? '', tags: n.tags.join(', ') })}>
                <Pencil />
              </button>
              <button className="ae-icon-btn opacity-0 group-hover:opacity-100" aria-label="Delete" onClick={() => void call('bookmarks:remove', n.id).then(reload)}>
                <Trash2 />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

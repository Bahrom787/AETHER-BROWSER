import { Bookmark, Folder, FolderOpen, FolderPlus, Pencil, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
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
}

export default function Bookmarks() {
  const [nodes, setNodes] = useState<BookmarkNode[]>([]);
  const [folder, setFolder] = useState('bar');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Editing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dropFolder, setDropFolder] = useState<string | null>(null);

  const reload = useCallback(() => void call('bookmarks:list').then(setNodes), []);
  useEffect(reload, [reload]);

  const folders = useMemo(() => nodes.filter((n) => n.type === 'folder'), [nodes]);
  const children = (parentId: string) => nodes.filter((n) => n.parentId === parentId).sort((a, b) => a.position - b.position);
  const shown = query
    ? nodes.filter((n) => n.type === 'bookmark' && `${n.title} ${n.url}`.toLowerCase().includes(query.toLowerCase()))
    : children(folder);

  const save = async () => {
    if (!editing) return;
    setError(null);
    try {
      const url = editing.type === 'bookmark' ? normalizeInput(editing.url.trim()) : null;
      if (editing.id) await call('bookmarks:update', editing.id, { title: editing.title.trim(), url });
      else await call('bookmarks:add', { parentId: folder, type: editing.type, title: editing.title.trim() || 'New folder', url });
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
        actions={<input className="ae-input !w-72" placeholder="Search bookmarks" value={query} onChange={(e) => setQuery(e.target.value)} />}
      />
      {error ? <div className="mb-3 text-sm text-[var(--ae-danger)]">{error}</div> : null}
      <div className="grid grid-cols-[240px_1fr] gap-5">
        <nav className="glass rim ae-card p-2 h-fit flex flex-col gap-0.5">
          {ROOTS.map((r) => (
            <div key={r.id}>
              <FolderButton id={r.id} title={r.title} depth={0} />
              <FolderTree parentId={r.id} depth={1} />
            </div>
          ))}
        </nav>
        <div className="glass rim ae-card p-2">
          {!query ? (
            <div className="flex gap-2 p-2 border-b border-ae-border mb-1">
              <button className="ae-btn subtle" onClick={() => setEditing({ id: null, type: 'bookmark', title: '', url: 'https://' })}>
                <Plus /> Add bookmark
              </button>
              <button className="ae-btn subtle" onClick={() => setEditing({ id: null, type: 'folder', title: '', url: '' })}>
                <FolderPlus /> Add folder
              </button>
            </div>
          ) : null}
          {editing ? (
            <div className="flex flex-wrap gap-2 p-2 items-center border-b border-ae-border mb-1">
              <input className="ae-input !w-56" placeholder="Name" autoFocus value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
              {editing.type === 'bookmark' ? (
                <input className="ae-input flex-1 min-w-[220px]" placeholder="Address" value={editing.url} onChange={(e) => setEditing({ ...editing, url: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && void save()} />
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
              draggable
              onDragStart={(e) => e.dataTransfer.setData('application/x-aether-bookmark', n.id)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                const dragged = e.dataTransfer.getData('application/x-aether-bookmark');
                if (dragged && dragged !== n.id) void call('bookmarks:move', dragged, n.parentId, n.position).then(reload, (err) => setError(errorText(err)));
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
              </button>
              <button className="ae-icon-btn opacity-0 group-hover:opacity-100" aria-label="Edit" onClick={() => setEditing({ id: n.id, type: n.type, title: n.title, url: n.url ?? '' })}>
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

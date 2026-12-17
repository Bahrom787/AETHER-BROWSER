/** Saved chats of the current profile: search, pinned chats, folders, rename, export and delete. */
import { ChevronDown, ChevronRight, Download, Folder, FolderPlus, MessageSquare, MoreHorizontal, Pin, PinOff, Plus, Search, Trash2 } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import type { ChatFolder, ChatSummary } from '@shared/ai-chat';
import { call, on } from '../api';

export function useChatList(query: string) {
  const [data, setData] = useState<{ chats: ChatSummary[]; folders: ChatFolder[] }>({ chats: [], folders: [] });
  useEffect(() => {
    let alive = true;
    const load = () => void call('chats:list', query).then((d) => alive && setData(d));
    const t = setTimeout(load, query ? 150 : 0);
    const off = on('chats:changed', load);
    return () => {
      alive = false;
      clearTimeout(t);
      off();
    };
  }, [query]);
  return data;
}

function ChatRow({ chat, folders, active, onOpen, onDeleted }: { chat: ChatSummary; folders: ChatFolder[]; active: boolean; onOpen: () => void; onDeleted: () => void }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(chat.title);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => setTitle(chat.title), [chat.title]);
  return (
    <div className={`rounded-[var(--ae-radius-sm)] ${active ? 'bg-[var(--ae-accent-soft)]' : 'hover:bg-[var(--ae-raised)]'}`}>
      <div className="flex items-center gap-1 pl-2 pr-1 h-8 group">
        <button className="flex-1 min-w-0 text-left text-[12.5px] truncate flex items-center gap-1.5" onClick={onOpen} title={chat.title} aria-current={active ? 'true' : undefined}>
          {chat.pinned ? <Pin size={11} className="shrink-0 text-[var(--ae-accent)]" /> : null}
          <span className="truncate">{chat.title}</span>
        </button>
        <button className="ae-icon-btn !w-6 !h-6 opacity-0 group-hover:opacity-100 focus:opacity-100" aria-label={`Actions for ${chat.title}`} aria-expanded={open} onClick={() => setOpen(!open)}>
          <MoreHorizontal size={13} />
        </button>
      </div>
      {chat.match ? <div className="px-2 pb-1.5 -mt-1 text-[11px] text-muted line-clamp-2">{chat.match}</div> : null}
      {open ? (
        <div className="px-2 pb-2 flex flex-col gap-1.5 text-[11.5px]">
          <form
            className="flex gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              void call('chats:update', chat.id, { title });
            }}
          >
            <input className="ae-input !h-7 !text-[11.5px] flex-1" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Chat name" maxLength={200} />
            <button className="ae-btn subtle !h-7 text-[11px]" type="submit" disabled={!title.trim() || title === chat.title}>
              Rename
            </button>
          </form>
          <div className="flex gap-1 flex-wrap">
            <button className="ae-btn subtle !h-7 text-[11px]" onClick={() => void call('chats:update', chat.id, { pinned: !chat.pinned })}>
              {chat.pinned ? <PinOff size={12} /> : <Pin size={12} />} {chat.pinned ? 'Unpin' : 'Pin'}
            </button>
            <select
              className="ae-input !h-7 !text-[11px] !w-auto"
              value={chat.folderId ?? ''}
              aria-label="Folder"
              onChange={(e) => void call('chats:update', chat.id, { folderId: e.target.value || null })}
            >
              <option value="">No folder</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
            <button className="ae-btn subtle !h-7 text-[11px]" onClick={() => void call('chats:export', chat.id, 'md')}>
              <Download size={12} /> Markdown
            </button>
            <button className="ae-btn subtle !h-7 text-[11px]" onClick={() => void call('chats:export', chat.id, 'txt')}>
              <Download size={12} /> Text
            </button>
            {confirm ? (
              <button
                className="ae-btn danger !h-7 text-[11px]"
                onClick={() => {
                  void call('chats:delete', chat.id).then(onDeleted);
                }}
              >
                <Trash2 size={12} /> Delete for good
              </button>
            ) : (
              <button className="ae-btn subtle !h-7 text-[11px]" onClick={() => setConfirm(true)}>
                <Trash2 size={12} /> Delete
              </button>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function FolderGroup({ folder, children, count }: { folder: ChatFolder; children: ReactNode; count: number }) {
  const [open, setOpen] = useState(true);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(folder.name);
  return (
    <div>
      <div className="flex items-center gap-1 px-1 h-7 text-[11.5px] text-muted group">
        <button className="flex items-center gap-1 flex-1 min-w-0" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          <Folder size={12} />
          {editing ? null : <span className="truncate">{folder.name}</span>}
          <span className="tabular-nums">({count})</span>
        </button>
        {editing ? (
          <form
            className="flex gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              void call('chats:folderRename', folder.id, name).then(() => setEditing(false));
            }}
          >
            <input className="ae-input !h-6 !text-[11px] w-28" value={name} onChange={(e) => setName(e.target.value)} aria-label="Folder name" autoFocus />
          </form>
        ) : (
          <>
            <button className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-[11px]" onClick={() => setEditing(true)}>
              Rename
            </button>
            <button className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-[11px]" title="Delete the folder; its chats are kept" onClick={() => void call('chats:folderDelete', folder.id)}>
              Delete
            </button>
          </>
        )}
      </div>
      {open ? <div className="pl-3">{children}</div> : null}
    </div>
  );
}

export function ChatHistory({ activeId, onOpen }: { activeId: string | null; onOpen: (id: string | null) => void }) {
  const [query, setQuery] = useState('');
  const { chats, folders } = useChatList(query);
  const [newFolder, setNewFolder] = useState<string | null>(null);
  const loose = chats.filter((c) => !c.folderId || !folders.some((f) => f.id === c.folderId));
  const row = (c: ChatSummary) => (
    <ChatRow key={c.id} chat={c} folders={folders} active={c.id === activeId} onOpen={() => onOpen(c.id)} onDeleted={() => c.id === activeId && onOpen(null)} />
  );
  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex gap-1.5 p-2 shrink-0">
        <button className="ae-btn primary !h-8 text-[12px] flex-1" onClick={() => onOpen(null)}>
          <Plus size={14} /> New chat
        </button>
        <button className="ae-icon-btn !w-8 !h-8" aria-label="New folder" title="New folder" onClick={() => setNewFolder('')}>
          <FolderPlus size={14} />
        </button>
      </div>
      {newFolder !== null ? (
        <form
          className="flex gap-1 px-2 pb-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (newFolder.trim()) void call('chats:folderCreate', newFolder).then(() => setNewFolder(null));
          }}
        >
          <input className="ae-input !h-7 !text-[12px] flex-1" placeholder="Folder name" value={newFolder} onChange={(e) => setNewFolder(e.target.value)} aria-label="New folder name" autoFocus />
          <button className="ae-btn subtle !h-7 text-[11px]" type="submit">
            Add
          </button>
          <button className="ae-btn subtle !h-7 text-[11px]" type="button" onClick={() => setNewFolder(null)}>
            Cancel
          </button>
        </form>
      ) : null}
      <label className="mx-2 mb-2 flex items-center gap-1.5 ae-input !h-8 shrink-0">
        <Search size={13} className="text-muted" />
        <input className="bg-transparent outline-none flex-1 text-[12px]" placeholder="Search chats" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search chats" />
      </label>
      <div className="flex-1 overflow-y-auto px-1.5 pb-2 flex flex-col gap-0.5" data-testid="chat-list">
        {chats.length === 0 ? (
          <div className="text-[12px] text-muted p-3 flex flex-col items-center gap-1.5 text-center">
            <MessageSquare size={18} />
            {query ? 'No chats match.' : 'Your chats are saved here, separately for each profile.'}
          </div>
        ) : null}
        {folders.map((f) => {
          const inside = chats.filter((c) => c.folderId === f.id);
          if (query && !inside.length) return null;
          return (
            <FolderGroup key={f.id} folder={f} count={inside.length}>
              {inside.map(row)}
            </FolderGroup>
          );
        })}
        {loose.map(row)}
      </div>
    </div>
  );
}

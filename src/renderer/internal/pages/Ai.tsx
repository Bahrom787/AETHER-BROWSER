/**
 * aether://ai — the assistant as a full page: saved chats on the left (resizable), the chat on
 * the right, and the performance monitor on demand. The chat id is kept in the address
 * (?chat=...), so a chat can be reopened, bookmarked or put beside a page in split view.
 */
import { Activity, Bot, PanelLeft, Settings2 } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { isInternalUrl } from '@shared/url';
import { useCore } from '@common/store';
import { ChatView } from '@common/chat/ChatView';
import { ChatHistory } from '@common/chat/ChatHistory';
import { AiMonitor } from '@common/chat/AiMonitor';
import { ProviderSetup } from '@common/chat/ProviderSetup';
import { useChat } from '@common/chat/useChat';
import { useConnection } from '@common/chat/useConnection';

const LIST_WIDTH_KEY = 'aether.ai.listWidth';

function chatFromAddress(): string | null {
  return new URLSearchParams(location.search).get('chat');
}

function setAddress(id: string | null) {
  const url = new URL(location.href);
  if (id) url.searchParams.set('chat', id);
  else url.searchParams.delete('chat');
  history.replaceState(null, '', url.toString());
}

export default function AiPage() {
  const settings = useCore((s) => s.settings);
  const snapshot = useCore((s) => s.snapshot);
  const connection = useConnection();
  const chat = useChat(chatFromAddress(), (id) => setAddress(id));
  const [showList, setShowList] = useState(true);
  const [showMonitor, setShowMonitor] = useState(false);
  const [setup, setSetup] = useState<'new' | 'edit' | null>(null);
  const [listWidth, setListWidth] = useState(() => Number(localStorage.getItem(LIST_WIDTH_KEY)) || 280);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    document.title = 'AI Chat';
  }, []);

  if (!settings) return null;
  const { provider } = connection;

  // Pages that can be attached: web pages of the current workspace, the most recent first.
  const pageTabs = (snapshot?.tabs ?? [])
    .filter((t) => t.workspaceId === snapshot?.activeWorkspaceId && !isInternalUrl(t.url) && /^(https?|file):/.test(t.url))
    .sort((a, b) => (b.lastActiveAt ?? 0) - (a.lastActiveAt ?? 0));

  const open = (id: string | null) => {
    void chat.open(id);
    setAddress(id);
  };

  const startResize = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    const w0 = listWidth;
    let next = w0;
    const move = (ev: globalThis.PointerEvent) => {
      next = Math.min(520, Math.max(200, w0 + ev.clientX - x0));
      if (listRef.current) listRef.current.style.width = `${next}px`;
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      setListWidth(next);
      localStorage.setItem(LIST_WIDTH_KEY, String(next));
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
  };

  return (
    <div className="h-screen flex text-[var(--ae-text)]">
      {showList ? (
        <div ref={listRef} className="relative shrink-0 h-full glass-solid border-r border-ae-border" style={{ width: listWidth }}>
          <ChatHistory activeId={chat.chatId} onOpen={open} />
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize chat list"
            className="absolute right-0 top-0 bottom-0 w-1.5 translate-x-1/2 cursor-col-resize hover:bg-[var(--ae-accent-soft)] z-10"
            onPointerDown={startResize}
          />
        </div>
      ) : null}
      <main className="flex-1 min-w-0 h-full flex flex-col">
        <header className="flex items-center gap-1.5 px-3 h-12 shrink-0">
          <button className={`ae-icon-btn !w-8 !h-8 ${showList ? 'active' : ''}`} aria-label="Show chat list" aria-pressed={showList} onClick={() => setShowList(!showList)}>
            <PanelLeft size={16} />
          </button>
          <Bot size={17} className="text-[var(--ae-accent)]" />
          <h1 className="text-[14px] font-medium flex-1 truncate">AI Chat</h1>
          <button className={`ae-icon-btn !w-8 !h-8 ${showMonitor ? 'active' : ''}`} aria-label="AI performance" aria-pressed={showMonitor} title="AI performance" onClick={() => setShowMonitor(!showMonitor)}>
            <Activity size={16} />
          </button>
          {provider ? (
            <button className="ae-icon-btn !w-8 !h-8" aria-label="Connection settings" title="Connection settings" onClick={() => setSetup(setup ? null : 'edit')}>
              <Settings2 size={16} />
            </button>
          ) : null}
        </header>
        {showMonitor ? (
          <div className="shrink-0 border-b border-ae-border max-h-[45%] overflow-y-auto">
            <AiMonitor status={connection.status} />
          </div>
        ) : null}
        <div className="flex-1 min-h-0 w-full max-w-4xl mx-auto">
          {!provider || setup ? (
            <div className="h-full overflow-y-auto">
              {setup === 'edit' && provider ? (
                <>
                  <ProviderSetup existing={provider} onDone={() => setSetup(null)} />
                  <div className="px-3">
                    <button className="ae-btn subtle text-[12px]" onClick={() => setSetup('new')}>
                      Add another connection
                    </button>
                  </div>
                </>
              ) : (
                <ProviderSetup onDone={() => setSetup(null)} />
              )}
            </div>
          ) : (
            <ChatView chat={chat} connection={connection} pageTabs={pageTabs} onEditConnection={() => setSetup('edit')} />
          )}
        </div>
      </main>
    </div>
  );
}

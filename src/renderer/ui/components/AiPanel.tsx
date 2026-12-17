/**
 * AI assistant side panel. The assistant only sees what the user types, plus the page text or
 * files the user attaches after seeing exactly what will be sent. It has no access to files,
 * commands or browser actions. Chats are saved per profile and can be continued on the
 * aether://ai page, in a tab or beside the page.
 */
import { Activity, Bot, Columns2, ExternalLink, History, Plus, Settings2, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { findAiAction } from '@shared/ai-actions';
import { isInternalUrl } from '@shared/url';
import type { ChatPrefill } from '@common/chat/ChatView';
import { call } from '@common/api';
import { useCore } from '@common/store';
import { ChatView } from '@common/chat/ChatView';
import { ChatHistory } from '@common/chat/ChatHistory';
import { AiMonitor } from '@common/chat/AiMonitor';
import { ProviderSetup } from '@common/chat/ProviderSetup';
import { useChat } from '@common/chat/useChat';
import { useConnection } from '@common/chat/useConnection';
import { useTargetTab } from '../hooks';
import { useUi } from '../store';


export function AiPanel() {
  const settings = useCore((s) => s.settings);
  const tab = useTargetTab();
  const pending = useUi((s) => s.pendingAiText);
  const connection = useConnection();
  const chat = useChat();
  const [view, setView] = useState<'chat' | 'history' | 'monitor' | 'setup-new' | 'setup-edit'>('chat');
  const [prefill, setPrefill] = useState<ChatPrefill | null>(null);

  // Text sent here from the page context menu: prefill, never send automatically.
  useEffect(() => {
    if (!pending) return;
    const action = findAiAction(pending.action);
    if (action?.mode && chat.messages.length === 0) chat.setMode(action.mode);
    setPrefill({
      text: action?.prompt ?? '',
      nonce: Date.now(),
      attachTabId: action?.page ? pending.tabId : null,
      selection: !action?.page && pending.text ? { text: pending.text, tabId: pending.tabId, label: pending.label } : null,
    });
    setView('chat');
    useUi.getState().set({ pendingAiText: null });
  }, [pending]); // eslint-disable-line react-hooks/exhaustive-deps -- runs once per request

  if (!settings) return null;
  const { provider } = connection;
  const pageTabs = tab && !isInternalUrl(tab.url) && /^(https?|file):/.test(tab.url) ? [tab] : [];
  const chatUrl = `aether://ai/${chat.chatId ? `?chat=${encodeURIComponent(chat.chatId)}` : ''}`;

  const openInTab = async () => {
    await call('tab:create', { url: chatUrl, activate: true });
    useUi.getState().set({ sidePanel: null });
  };
  const openBeside = async () => {
    if (!tab) return openInTab();
    const created = await call('tab:create', { url: chatUrl, activate: false, afterTabId: tab.id });
    await call('split:create', [tab.id, created], 'horizontal');
    useUi.getState().set({ sidePanel: null });
  };

  const header = (
    <div className="flex items-center gap-1 px-3 h-11 shrink-0">
      <Bot size={16} className="text-[var(--ae-accent)]" />
      <span className="font-medium text-[13px] flex-1 truncate">AI Assistant</span>
      <button className={`ae-icon-btn !w-7 !h-7 ${view === 'history' ? 'active' : ''}`} aria-label="Chat history" title="Chat history" onClick={() => setView(view === 'history' ? 'chat' : 'history')}>
        <History size={15} />
      </button>
      <button
        className="ae-icon-btn !w-7 !h-7"
        aria-label="New chat"
        title="New chat"
        onClick={() => {
          void chat.open(null);
          setView('chat');
        }}
      >
        <Plus size={15} />
      </button>
      <button className={`ae-icon-btn !w-7 !h-7 ${view === 'monitor' ? 'active' : ''}`} aria-label="AI performance" title="AI performance" onClick={() => setView(view === 'monitor' ? 'chat' : 'monitor')}>
        <Activity size={15} />
      </button>
      <button className="ae-icon-btn !w-7 !h-7" aria-label="Open in a tab" title="Open in a tab" onClick={() => void openInTab()}>
        <ExternalLink size={15} />
      </button>
      <button className="ae-icon-btn !w-7 !h-7" aria-label="Open beside the page" title="Open beside the page" onClick={() => void openBeside()}>
        <Columns2 size={15} />
      </button>
      {provider ? (
        <button className="ae-icon-btn !w-7 !h-7" aria-label="Connection settings" title="Connection settings" onClick={() => setView('setup-edit')}>
          <Settings2 size={15} />
        </button>
      ) : null}
      <button className="ae-icon-btn !w-7 !h-7" aria-label="Close assistant" onClick={() => useUi.getState().set({ sidePanel: null })}>
        <X size={15} />
      </button>
    </div>
  );

  if (!provider || view === 'setup-new' || view === 'setup-edit') {
    return (
      <div className="flex flex-col h-full">
        {header}
        <div className="flex-1 overflow-y-auto">
          {view === 'setup-edit' && provider ? (
            <>
              <ProviderSetup existing={provider} onDone={() => setView('chat')} />
              <div className="px-3 pb-3 flex gap-2">
                <button className="ae-btn subtle text-[12px]" onClick={() => setView('setup-new')}>
                  <Plus size={14} /> Add another connection
                </button>
                <button
                  className="ae-btn danger text-[12px]"
                  onClick={async () => {
                    await call('ai:removeKey', provider.id);
                    const providers = settings.ai.providers.filter((p) => p.id !== provider.id);
                    await useCore.getState().replaceSection('ai', { ...settings.ai, providers, activeProviderId: providers[0]?.id ?? null });
                    setView('chat');
                  }}
                >
                  <Trash2 size={14} /> Remove
                </button>
              </div>
            </>
          ) : (
            <ProviderSetup onDone={() => setView('chat')} />
          )}
          <p className="px-3 pb-4 text-[11px] text-muted leading-relaxed">
            You choose the server and model. Messages go only to that server. Page text and files are sent only when you attach them, you see what is sent first, and Aether
            asks before sending them off this computer.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      {header}
      {view === 'history' ? (
        <div className="flex-1 min-h-0">
          <ChatHistory
            activeId={chat.chatId}
            onOpen={(id) => {
              void chat.open(id);
              setView('chat');
            }}
          />
        </div>
      ) : view === 'monitor' ? (
        <div className="flex-1 overflow-y-auto">
          <AiMonitor status={connection.status} />
        </div>
      ) : (
        <div className="flex-1 min-h-0">
          <ChatView chat={chat} connection={connection} pageTabs={pageTabs} onEditConnection={() => setView('setup-edit')} prefill={prefill} compact />
        </div>
      )}
    </div>
  );
}

/**
 * One chat: its messages, the answer being streamed, and saving to the profile's chat history.
 * The model only gets what is in the chat: the user's messages, earlier answers (without the
 * model's reasoning) and the page or file text the user attached and saw before sending.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { splitThinking } from '@shared/ai';
import type { ChatMessage } from '@shared/ai-chat';
import { findMode, systemPromptFor } from '@shared/ai-modes';
import type { AiChatMessage } from '@shared/ipc';
import { call, on } from '../api';
import { useCore } from '../store';
import { cleanError, newId } from './useConnection';

/** Text the user approved for sending: a page or a file, already redacted and wrapped. */
export interface ContextItem {
  kind: 'page' | 'file';
  label: string;
  content: string;
}

/** The text sent back as history: the answer only, without the model's reasoning. */
export const historyText = (m: ChatMessage) => (m.role === 'assistant' ? splitThinking(m.content).answer : m.content);

export interface ChatState {
  chatId: string | null;
  mode: string;
  messages: ChatMessage[];
  streaming: string | null;
  setMode: (mode: string) => void;
  open: (id: string | null) => Promise<void>;
  send: (text: string, contexts: ContextItem[], providerId: string) => Promise<void>;
  regenerate: (providerId: string) => Promise<void>;
  editAndResend: (messageId: string, text: string, providerId: string) => Promise<void>;
  remove: (messageId: string) => void;
  stop: () => void;
}

export function useChat(initialChatId: string | null = null, onSaved?: (id: string) => void): ChatState {
  const settings = useCore((s) => s.settings);
  const [chatId, setChatId] = useState<string | null>(initialChatId);
  const [mode, setModeState] = useState<string>(settings?.ai.defaultMode ?? 'general');
  const [messages, setMessagesState] = useState<ChatMessage[]>([]);
  const [streaming, setStreaming] = useState<string | null>(null);
  const messagesRef = useRef<ChatMessage[]>([]);
  const chatIdRef = useRef<string | null>(initialChatId);
  const modeRef = useRef(mode);
  const streamTarget = useRef<string | null>(null);
  const savedRef = useRef(onSaved);
  savedRef.current = onSaved;

  const setMessages = (next: ChatMessage[]) => {
    messagesRef.current = next;
    setMessagesState(next);
  };
  const update = (id: string, change: (m: ChatMessage) => ChatMessage) => setMessages(messagesRef.current.map((m) => (m.id === id ? change(m) : m)));

  const persist = useCallback(async () => {
    const list = messagesRef.current;
    if (!list.some((m) => m.role === 'user' && !m.context)) return;
    const id = chatIdRef.current ?? newId();
    const fresh = chatIdRef.current === null;
    chatIdRef.current = id;
    setChatId(id);
    try {
      await call('chats:save', { id, mode: modeRef.current, messages: list });
      if (fresh) savedRef.current?.(id);
    } catch {
      /* the chat stays on screen; saving is tried again after the next answer */
    }
  }, []);

  useEffect(
    () =>
      on('ai:stream', (event) => {
        if (event.requestId !== streamTarget.current) return;
        const id = event.requestId;
        switch (event.type) {
          case 'queued':
            update(id, (m) => ({ ...m, note: 'Waiting for the previous answer to finish…' }));
            break;
          case 'started':
            update(id, (m) => {
              const { note: _drop, ...rest } = m;
              return {
                ...rest,
                model: event.model,
                ...(event.trimmed ? { note: `${event.trimmed} older message${event.trimmed === 1 ? ' was' : 's were'} left out to fit the model’s context.` } : {}),
              };
            });
            break;
          case 'delta':
            update(id, (m) => ({ ...m, content: m.content + event.text }));
            break;
          case 'reasoning':
            update(id, (m) => ({ ...m, reasoning: (m.reasoning ?? '') + event.text }));
            break;
          case 'error':
            update(id, (m) => ({
              ...m,
              content: m.content || event.message,
              error: !m.content,
              ...(m.content ? { note: event.message } : {}),
              ...(event.stats ? { stats: event.stats } : {}),
            }));
            streamTarget.current = null;
            setStreaming(null);
            void persist();
            break;
          case 'done':
            update(id, (m) => ({ ...m, ...(event.stats ? { stats: event.stats } : {}), ...(event.cancelled ? { note: 'Stopped.' } : {}) }));
            streamTarget.current = null;
            setStreaming(null);
            void persist();
            break;
        }
      }),
    [persist], // eslint-disable-line react-hooks/exhaustive-deps -- update only uses refs
  );

  const open = useCallback(async (id: string | null) => {
    if (streamTarget.current) void call('ai:cancel', streamTarget.current);
    streamTarget.current = null;
    setStreaming(null);
    chatIdRef.current = id;
    setChatId(id);
    if (!id) {
      setMessages([]);
      const def = useCore.getState().settings?.ai.defaultMode ?? 'general';
      modeRef.current = def;
      setModeState(def);
      return;
    }
    const chat = await call('chats:get', id);
    if (!chat) {
      chatIdRef.current = null;
      setChatId(null);
      setMessages([]);
      return;
    }
    modeRef.current = chat.mode;
    setModeState(chat.mode);
    setMessages(chat.messages);
  }, []);

  useEffect(() => {
    if (initialChatId) void open(initialChatId);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Asks the model to answer the history as it stands. */
  const run = async (history: ChatMessage[], providerId: string) => {
    const s = useCore.getState().settings;
    const m = findMode(modeRef.current, s?.ai.customModes);
    const answer: ChatMessage = { id: newId(), role: 'assistant', content: '', createdAt: Date.now() };
    setMessages([...history, answer]);
    streamTarget.current = answer.id;
    setStreaming(answer.id);
    const wire: AiChatMessage[] = [
      { role: 'system', content: systemPromptFor(m) },
      ...history.filter((x) => !x.error && historyText(x)).map((x) => ({ role: x.role, content: historyText(x) })),
    ];
    try {
      await call('ai:chat', { requestId: answer.id, providerId, messages: wire, ...(m.temperature !== null ? { temperature: m.temperature } : {}) });
    } catch (e) {
      streamTarget.current = null;
      setStreaming(null);
      update(answer.id, (x) => ({ ...x, content: cleanError(e), error: true }));
    }
  };

  return {
    chatId,
    mode,
    messages,
    streaming,
    setMode: (next) => {
      modeRef.current = next;
      setModeState(next);
      if (chatIdRef.current) void persist();
    },
    open,
    send: async (text, contexts, providerId) => {
      if (streamTarget.current || (!text.trim() && !contexts.length)) return;
      const now = Date.now();
      const added: ChatMessage[] = contexts.map((c) => ({ id: newId(), role: 'user', content: c.content, label: c.label, context: c.kind, createdAt: now }));
      if (text.trim()) added.push({ id: newId(), role: 'user', content: text.trim(), createdAt: now });
      else added.push({ id: newId(), role: 'user', content: 'Summarize the attached material in a few short bullet points.', createdAt: now });
      await run([...messagesRef.current, ...added], providerId);
    },
    regenerate: async (providerId) => {
      if (streamTarget.current) return;
      const list = messagesRef.current;
      let end = list.length;
      while (end > 0 && list[end - 1]?.role === 'assistant') end--;
      if (end === 0) return;
      await run(list.slice(0, end), providerId);
    },
    editAndResend: async (messageId, text, providerId) => {
      if (streamTarget.current || !text.trim()) return;
      const list = messagesRef.current;
      const index = list.findIndex((m) => m.id === messageId);
      if (index < 0) return;
      const edited: ChatMessage = { ...(list[index] as ChatMessage), content: text.trim(), createdAt: Date.now() };
      await run([...list.slice(0, index), edited], providerId);
    },
    remove: (messageId) => {
      if (streamTarget.current) return;
      setMessages(messagesRef.current.filter((m) => m.id !== messageId));
      if (chatIdRef.current) void persist();
    },
    stop: () => {
      if (streamTarget.current) void call('ai:cancel', streamTarget.current);
    },
  };
}

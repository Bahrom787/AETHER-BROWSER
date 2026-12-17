/**
 * The chat itself, shared by the side panel and the aether://ai page: connection bar, messages
 * and the composer with modes, page context and attached files. Before anything from a page or
 * a file is sent, the user sees exactly what will go and where it goes.
 */
import { AlertTriangle, ChevronRight, FileText, Globe, Paperclip, Pencil, RefreshCw, RotateCcw, Send, Square, Trash2, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState, type DragEvent } from 'react';
import { formatStats, isPaidService, modelLabel, splitThinking } from '@shared/ai';
import { MAX_ATTACHMENTS, MAX_ATTACHMENT_BYTES, describeRedactions, isTextFile, prepareContext, wrapUntrusted, type Redaction } from '@shared/ai-context';
import { allModes, findMode } from '@shared/ai-modes';
import type { ChatMessage } from '@shared/ai-chat';
import { networkOfUrl } from '@shared/network';
import type { TabState } from '@shared/types';
import { hostOf } from '@shared/url';
import { call } from '../api';
import { useCore } from '../store';
import { Empty } from '../ui';
import { NetworkNote, StartServerSteps, StatusDot, statusText } from '../ai-status';
import { CopyButton } from './CopyButton';

// The Markdown renderer (formulas, code highlighting) is large, so it loads with the first answer.
const Markdown = lazy(() => import('./Markdown').then((m) => ({ default: m.Markdown })));
import type { ChatState, ContextItem } from './useChat';
import { cleanError, type Connection } from './useConnection';

/** A page or file the user is about to send, with what was removed from it. */
interface PendingContext extends ContextItem {
  key: string;
  /** The cleaned text, before wrapping; shown in the preview. */
  preview: string;
  redactions: Redaction[];
  injection: string[];
  truncated?: boolean;
}

/** Something to start a message with, from the page context menu; never sent automatically. */
export interface ChatPrefill {
  text: string;
  nonce: number;
  /** Attach this tab's page text. */
  attachTabId?: string | null;
  /** Attach text the user selected on a page. */
  selection?: { text: string; tabId: string | null; label?: string | undefined } | null;
}

export interface ChatViewProps {
  chat: ChatState;
  connection: Connection;
  /** Open web pages that may be attached, the most relevant first. */
  pageTabs: TabState[];
  onEditConnection: () => void;
  /** Text to put in the composer (from the page context menu); never sent automatically. */
  prefill?: ChatPrefill | null;
  compact?: boolean;
}

function ConnectionBar({ connection, onEditConnection }: { connection: Connection; onEditConnection: () => void }) {
  const { provider, providers, status, checking } = connection;
  if (!provider) return null;
  const models = status?.models ?? [];
  const problem = status && status.state !== 'online' ? status : null;
  return (
    <>
      <div className="flex items-center gap-1.5 px-3 pb-1.5 shrink-0">
        {providers.length > 1 ? (
          <select className="ae-input !h-7 !text-[12px] max-w-[45%]" value={provider.id} onChange={(e) => connection.setActive(e.target.value)} aria-label="Connection">
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-[12px] text-muted truncate max-w-[40%]">{provider.name}</span>
        )}
        {models.length ? (
          <select className="ae-input !h-7 !text-[12px] flex-1 min-w-0" value={provider.model} onChange={(e) => connection.setModel(e.target.value)} aria-label="Model">
            {!models.some((m) => m.id === provider.model) ? <option value={provider.model}>{provider.model ? `${provider.model} (not on the server)` : 'Choose a model'}</option> : null}
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {modelLabel(m)}
              </option>
            ))}
          </select>
        ) : (
          <input
            className="ae-input !h-7 !text-[12px] flex-1 min-w-0"
            defaultValue={provider.model}
            key={provider.id}
            placeholder="Model name"
            aria-label="Model"
            onBlur={(e) => e.target.value.trim() !== provider.model && connection.setModel(e.target.value.trim())}
          />
        )}
        <button className="ae-icon-btn !w-7 !h-7" title="Check the connection and reload the model list" aria-label="Check connection" onClick={() => void connection.recheck()} disabled={checking}>
          <RefreshCw size={14} className={checking ? 'animate-spin' : ''} />
        </button>
      </div>
      <div className="flex items-center gap-1.5 px-3 pb-2 text-[11px] text-muted shrink-0" role="status" aria-label="Connection status">
        <StatusDot status={status} />
        <span className="truncate">{statusText(status, checking)}</span>
        <span className="ml-auto shrink-0 truncate max-w-[50%]" title={provider.baseUrl}>
          <NetworkNote baseUrl={provider.baseUrl} />
        </span>
      </div>
      {problem ? (
        <div className="mx-3 mb-2 p-2.5 rounded-[var(--ae-radius-sm)] bg-[var(--ae-raised)] text-[12px] flex flex-col gap-1.5" role="alert">
          <div>{problem.message}</div>
          {problem.state === 'offline' || problem.code === 'no-model-loaded' ? (
            <div className="text-muted text-[11px]">
              <StartServerSteps kind={provider.kind} baseUrl={provider.baseUrl} />
            </div>
          ) : null}
          <div className="flex gap-2">
            <button className="ae-btn subtle !h-7 text-[11px]" onClick={() => void connection.recheck()} disabled={checking}>
              Check again
            </button>
            {problem.state === 'unauthorized' || problem.code === 'bad-address' ? (
              <button className="ae-btn subtle !h-7 text-[11px]" onClick={onEditConnection}>
                Edit connection
              </button>
            ) : null}
          </div>
          {problem.state === 'offline' && providers.length > 1 ? (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
              <span>Use another connection:</span>
              {providers
                .filter((p) => p.id !== provider.id)
                .slice(0, 3)
                .map((p) => (
                  <button key={p.id} className="ae-btn subtle !h-6 text-[11px]" onClick={() => connection.setActive(p.id)} title={p.baseUrl}>
                    {p.name}
                    {isPaidService(p) ? ' (paid service)' : ''}
                  </button>
                ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return <span className="tabular-nums">{Math.max(0, Math.round((now - since) / 1000))} s</span>;
}

function MessageView({
  m,
  chat,
  streaming,
  isLastAnswer,
  providerId,
}: {
  m: ChatMessage;
  chat: ChatState;
  streaming: boolean;
  isLastAnswer: boolean;
  providerId: string | null;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const busy = chat.streaming !== null;
  if (m.context) {
    return (
      <div className="group rounded-[var(--ae-radius-sm)] px-3 py-2 text-[12px] bg-[var(--ae-accent-soft)] self-end max-w-[92%]" data-role="context">
        <details>
          <summary className="cursor-pointer flex items-center gap-1.5 text-muted list-none">
            {m.context === 'page' ? <Globe size={13} /> : <FileText size={13} />} {m.label}
          </summary>
          <pre className="mt-1.5 max-h-60 overflow-auto whitespace-pre-wrap text-[11px] select-text">{m.content}</pre>
        </details>
        {!busy ? (
          <button className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-[11px] text-muted mt-1 flex items-center gap-1" onClick={() => chat.remove(m.id)}>
            <Trash2 size={11} /> Remove
          </button>
        ) : null}
      </div>
    );
  }
  const parts = m.role === 'assistant' ? splitThinking(m.content) : { reasoning: '', answer: m.content };
  const reasoning = [m.reasoning?.trim(), parts.reasoning].filter(Boolean).join('\n');
  return (
    <div
      className={`group rounded-[var(--ae-radius-sm)] px-3 py-2 text-[13px] leading-relaxed ${m.role === 'user' ? 'bg-[var(--ae-accent-soft)] self-end max-w-[92%]' : 'bg-[var(--ae-raised)]'}`}
      data-role={m.role}
    >
      {reasoning ? (
        <details className="mb-1.5 text-[12px] text-muted">
          <summary className="cursor-pointer flex items-center gap-1 list-none">
            <ChevronRight size={12} /> Reasoning
          </summary>
          <div className="whitespace-pre-wrap break-words select-text mt-1 pl-3 border-l border-ae-border">{reasoning}</div>
        </details>
      ) : null}
      {editing !== null ? (
        <div className="flex flex-col gap-1.5">
          <textarea className="ae-input !h-auto min-h-[70px] text-[13px]" value={editing} onChange={(e) => setEditing(e.target.value)} aria-label="Edit message" autoFocus />
          <div className="flex gap-1.5 justify-end">
            <button className="ae-btn subtle !h-7 text-[11px]" onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button
              className="ae-btn primary !h-7 text-[11px]"
              disabled={!editing.trim() || !providerId}
              onClick={() => {
                if (providerId) void chat.editAndResend(m.id, editing, providerId);
                setEditing(null);
              }}
            >
              Save and send
            </button>
          </div>
        </div>
      ) : m.role === 'assistant' ? (
        <div className={m.error ? 'text-[var(--ae-danger)] whitespace-pre-wrap' : ''} data-testid="ai-answer">
          {parts.answer ? (
            m.error ? (
              parts.answer
            ) : (
              <Suspense fallback={<div className="whitespace-pre-wrap">{parts.answer}</div>}>
                <Markdown text={parts.answer} />
              </Suspense>
            )
          ) : streaming ? (
            <span className="text-muted">
              {reasoning ? 'Thinking…' : 'Waiting for the model…'} <Elapsed since={m.createdAt} />
            </span>
          ) : null}
        </div>
      ) : (
        <div className="whitespace-pre-wrap break-words select-text">{m.content}</div>
      )}
      {m.note ? <div className="text-[11px] text-muted mt-1">{m.note}</div> : null}
      {m.stats && m.stats.outcome !== 'error' ? (
        <div className="text-[10.5px] text-muted mt-1 tabular-nums" data-testid="ai-stats">
          {m.model ? `${m.model} · ` : ''}
          {formatStats(m.stats)}
        </div>
      ) : null}
      {!streaming && editing === null ? (
        <div className="flex gap-3 mt-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
          {m.role === 'assistant' && parts.answer && !m.error ? <CopyButton text={parts.answer} /> : null}
          {m.role === 'user' ? <CopyButton text={m.content} /> : null}
          {m.role === 'user' && !busy ? (
            <button className="flex items-center gap-1 text-[11px] text-muted hover:text-[var(--ae-text)]" onClick={() => setEditing(m.content)}>
              <Pencil size={11} /> Edit
            </button>
          ) : null}
          {m.role === 'assistant' && isLastAnswer && !busy && providerId ? (
            <button className="flex items-center gap-1 text-[11px] text-muted hover:text-[var(--ae-text)]" onClick={() => void chat.regenerate(providerId)}>
              <RotateCcw size={11} /> Regenerate
            </button>
          ) : null}
          {!busy ? (
            <button className="flex items-center gap-1 text-[11px] text-muted hover:text-[var(--ae-text)]" onClick={() => chat.remove(m.id)}>
              <Trash2 size={11} /> Delete
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function ContextPreview({ item, onRemove }: { item: PendingContext; onRemove: () => void }) {
  return (
    <div className="rounded-[var(--ae-radius-sm)] bg-[var(--ae-raised)] p-2 text-[11.5px] flex flex-col gap-1" data-testid="context-preview">
      <div className="flex items-center gap-1.5">
        {item.kind === 'page' ? <Globe size={13} /> : <FileText size={13} />}
        <span className="truncate flex-1">{item.label}</span>
        <span className="text-muted tabular-nums shrink-0">{item.preview.length.toLocaleString()} characters</span>
        <button className="ae-icon-btn !w-6 !h-6" aria-label={`Remove ${item.label}`} onClick={onRemove}>
          <X size={12} />
        </button>
      </div>
      {item.redactions.length ? <div className="text-muted">Removed before sending: {describeRedactions(item.redactions)}.</div> : null}
      {item.injection.length ? (
        <div className="flex gap-1.5 text-[var(--ae-warning)]" role="note">
          <AlertTriangle size={13} className="shrink-0 mt-0.5" />
          <span>
            This text contains lines that look like instructions to an AI (for example “{item.injection[0]}”). It is sent as untrusted data and the assistant is told not
            to follow it, but check the answer with care.
          </span>
        </div>
      ) : null}
      <details>
        <summary className="cursor-pointer text-muted">Show exactly what will be sent</summary>
        <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap text-[11px] select-text">{item.content}</pre>
      </details>
    </div>
  );
}

export function ChatView({ chat, connection, pageTabs, onEditConnection, prefill, compact }: ChatViewProps) {
  const settings = useCore((s) => s.settings);
  const { provider } = connection;
  const [input, setInput] = useState('');
  const [contexts, setContexts] = useState<PendingContext[]>([]);
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [chat.messages]);

  useEffect(() => {
    if (!prefill) return;
    setInput(prefill.text);
    if (prefill.attachTabId) void attachPage({ id: prefill.attachTabId });
    if (prefill.selection) attachSelection(prefill.selection.text, prefill.selection.tabId, prefill.selection.label);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [prefill?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setContexts([]);
    setConsent(false);
  }, [chat.chatId]);

  if (!settings) return null;
  const redact = settings.ai.redactSensitive;
  const modes = allModes(settings.ai.customModes);
  const mode = findMode(chat.mode, settings.ai.customModes);
  const remote = provider ? networkOfUrl(provider.baseUrl) !== 'this-device' : false;
  const lastAnswerId = [...chat.messages].reverse().find((m) => m.role === 'assistant')?.id;

  const attachSelection = (text: string, tabId: string | null, label?: string) => {
    const tab = tabId ? useCore.getState().snapshot?.tabs.find((t) => t.id === tabId) : undefined;
    const prepared = prepareContext(text, redact);
    setContexts((list) => [
      ...list.filter((c) => c.key !== 'selection'),
      {
        key: 'selection',
        kind: 'page',
        label: label ?? `Selected text${tab ? ` from ${hostOf(tab.url)}` : ''}`,
        preview: prepared.text,
        redactions: prepared.redactions,
        injection: prepared.injection,
        content: wrapUntrusted('web page', { Title: tab?.title ?? '', URL: tab?.url ?? '', Part: label ?? 'text selected by the user' }, prepared.text),
      },
    ]);
  };

  const attachPage = async (tab: Pick<TabState, 'id'>) => {
    setError(null);
    try {
      const page = await call('ai:pageContent', tab.id);
      if (!page.text.trim()) {
        setError('This page has no text that can be read.');
        return;
      }
      const prepared = prepareContext(page.text, redact);
      const label = `Page: ${page.title || hostOf(page.url)}${page.truncated ? ' (shortened)' : ''}`;
      setContexts((list) => [
        ...list.filter((c) => c.key !== `page:${tab.id}`),
        {
          key: `page:${tab.id}`,
          kind: 'page',
          label,
          preview: prepared.text,
          redactions: prepared.redactions,
          injection: prepared.injection,
          content: wrapUntrusted('web page', { Title: page.title, URL: page.url }, prepared.text),
          truncated: page.truncated,
        },
      ]);
    } catch (e) {
      setError(cleanError(e));
    }
  };

  const attachFiles = async (files: FileList | File[]) => {
    setError(null);
    const list = [...files];
    const room = MAX_ATTACHMENTS - contexts.filter((c) => c.kind === 'file').length;
    if (list.length > room) setError(`You can attach up to ${MAX_ATTACHMENTS} files to one message.`);
    const added: PendingContext[] = [];
    for (const file of list.slice(0, Math.max(0, room))) {
      if (!isTextFile(file.name, file.type)) {
        setError(`${file.name}: only text files (code, Markdown, CSV, JSON, logs…) can be attached. Images and binary files are not sent.`);
        continue;
      }
      if (file.size > MAX_ATTACHMENT_BYTES) {
        setError(`${file.name} is larger than ${MAX_ATTACHMENT_BYTES / 1024} KB.`);
        continue;
      }
      const text = await file.text();
      const prepared = prepareContext(text, redact);
      added.push({
        key: `file:${file.name}:${file.size}:${file.lastModified}`,
        kind: 'file',
        label: `File: ${file.name}`,
        preview: prepared.text,
        redactions: prepared.redactions,
        injection: prepared.injection,
        content: wrapUntrusted('file', { 'File name': file.name }, prepared.text),
      });
    }
    setContexts((current) => [...current.filter((c) => !added.some((a) => a.key === c.key)), ...added]);
  };

  const send = async (confirmed = false) => {
    if (!provider || chat.streaming) return;
    if (!input.trim() && !contexts.length) return;
    if (contexts.length && remote && settings.ai.confirmBeforeSendingPage && !confirmed) {
      setConsent(true);
      return;
    }
    setConsent(false);
    const text = input;
    const items = contexts.map(({ kind, label, content }) => ({ kind, label, content }));
    setInput('');
    setContexts([]);
    await chat.send(text, items, provider.id);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files.length) void attachFiles(e.dataTransfer.files);
  };

  const streamingMessage = chat.messages.find((m) => m.id === chat.streaming);
  const firstPage = pageTabs[0] ?? null;

  return (
    <div
      className={`flex flex-col h-full min-h-0 relative ${dragging ? 'ring-2 ring-inset ring-[var(--ae-accent)]' : ''}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={onDrop}
    >
      <ConnectionBar connection={connection} onEditConnection={onEditConnection} />
      <div ref={listRef} className={`flex-1 overflow-y-auto px-3 flex flex-col gap-2.5 pb-3 ${compact ? '' : 'md:px-6'}`} aria-live="polite">
        {chat.messages.length === 0 ? (
          <Empty icon={<FileText size={22} />} title="Ask anything">
            <span className="text-xs">
              Mode: {mode.name}. {mode.description} You can attach a page or text files; you will see what is sent first.
            </span>
          </Empty>
        ) : null}
        {chat.messages.map((m) => (
          <MessageView key={m.id} m={m} chat={chat} streaming={chat.streaming === m.id} isLastAnswer={m.id === lastAnswerId} providerId={provider?.id ?? null} />
        ))}
      </div>
      {consent && provider ? (
        <div className="mx-3 mb-2 p-3 rounded-[var(--ae-radius-sm)] bg-[var(--ae-raised)] text-[12px]" role="alertdialog" aria-label="Confirm sending">
          <div className="mb-2">
            This sends {contexts.map((c) => c.label).join(', ')} to <b>{provider.name}</b> at {hostOf(provider.baseUrl)}
            {networkOfUrl(provider.baseUrl) === 'private-network' ? ', a computer on your private network' : ', a service on the internet'}. It leaves this computer, so check
            that your organization allows sending this content there. Send it?
          </div>
          <div className="flex gap-2 justify-end">
            <button className="ae-btn subtle !h-7" onClick={() => setConsent(false)}>
              Cancel
            </button>
            <button className="ae-btn primary !h-7" onClick={() => void send(true)}>
              Send
            </button>
          </div>
        </div>
      ) : null}
      <div className={`px-3 pb-3 shrink-0 ${compact ? '' : 'md:px-6'}`}>
        {error ? (
          <div className="text-[11.5px] text-[var(--ae-danger)] mb-1.5 flex items-center gap-1.5" role="alert">
            <span className="flex-1">{error}</span>
            <button className="ae-icon-btn !w-5 !h-5" aria-label="Dismiss" onClick={() => setError(null)}>
              <X size={11} />
            </button>
          </div>
        ) : null}
        {contexts.length ? (
          <div className="flex flex-col gap-1.5 mb-1.5">
            {contexts.map((c) => (
              <ContextPreview key={c.key} item={c} onRemove={() => setContexts((list) => list.filter((x) => x.key !== c.key))} />
            ))}
          </div>
        ) : null}
        <div className="glass rounded-[var(--ae-radius)] p-2">
          <textarea
            ref={inputRef}
            className="w-full bg-transparent outline-none resize-none text-[13px] min-h-[56px] max-h-[200px]"
            placeholder={provider ? `Message ${provider.model || provider.name}…` : 'Connect a model first'}
            aria-label="Message"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onPaste={(e) => {
              if (e.clipboardData.files.length) {
                e.preventDefault();
                void attachFiles(e.clipboardData.files);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send();
              }
            }}
          />
          <div className="flex items-center gap-1.5 flex-wrap">
            <select className="ae-input !h-7 !text-[11.5px] !w-auto max-w-[150px]" value={mode.id} onChange={(e) => chat.setMode(e.target.value)} aria-label="Mode" title={mode.description}>
              {modes.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            <input
              ref={fileRef}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                if (e.target.files) void attachFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <button className="ae-icon-btn !w-7 !h-7" aria-label="Attach text files" title="Attach text files (or drop them here)" onClick={() => fileRef.current?.click()}>
              <Paperclip size={14} />
            </button>
            {pageTabs.length > 1 ? (
              <select
                className="ae-input !h-7 !text-[11.5px] !w-auto max-w-[160px]"
                value=""
                aria-label="Attach a page"
                onChange={(e) => {
                  const tab = pageTabs.find((t) => t.id === e.target.value);
                  if (tab) void attachPage(tab);
                }}
              >
                <option value="">Attach a page…</option>
                {pageTabs.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title || hostOf(t.url)}
                  </option>
                ))}
              </select>
            ) : (
              <button
                className="ae-btn subtle !h-7 text-[11px]"
                disabled={!firstPage}
                title={firstPage ? `Attach the text of ${hostOf(firstPage.url)}` : 'Open a web page to attach it'}
                onClick={() => firstPage && void attachPage(firstPage)}
              >
                <Globe size={13} /> Include this page
              </button>
            )}
            <span className="ml-auto flex items-center gap-1.5 text-[11px] text-muted">
              {streamingMessage ? (
                <>
                  Generating… <Elapsed since={streamingMessage.createdAt} />
                </>
              ) : null}
            </span>
            {chat.streaming ? (
              <button className="ae-icon-btn !w-8 !h-8" aria-label="Stop" title="Stop the answer" onClick={chat.stop}>
                <Square size={14} />
              </button>
            ) : (
              <button className="ae-icon-btn !w-8 !h-8 active" aria-label="Send" disabled={!provider || (!input.trim() && !contexts.length)} onClick={() => void send()}>
                <Send size={14} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

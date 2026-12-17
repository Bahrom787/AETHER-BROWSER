/**
 * AI assistant side panel. The assistant only sees what the user types, plus the text of the
 * current page when the user explicitly includes it (with a confirmation for remote providers).
 * It has no access to files, commands or browser actions.
 */
import { Bot, ChevronRight, Copy, FileText, KeyRound, Plus, Radar, RefreshCw, Send, Settings2, Square, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AI_PROVIDER_KINDS,
  DEFAULT_BASE_URLS,
  KEY_OPTIONAL,
  KEY_REQUIRED,
  formatStats,
  isLocalBaseUrl,
  modelLabel,
  newProviderConfig,
  splitThinking,
  type AiConnectionStatus,
  type AiDetectedServer,
  type AiRequestStats,
} from '@shared/ai';
import type { AiChatMessage } from '@shared/ipc';
import type { AiProviderConfig, AiProviderKind } from '@shared/settings';
import { hostOf, isInternalUrl } from '@shared/url';
import { call, on } from '@common/api';
import { useCore } from '@common/store';
import { Empty } from '@common/ui';
import { NetworkNote, StartServerSteps, StatusDot, statusText } from '@common/ai-status';
import { networkOfUrl } from '@shared/network';
import { useTargetTab } from '../hooks';
import { useUi } from '../store';

interface ChatItem extends AiChatMessage {
  id: string;
  /** Shown instead of the full content (page text is long). */
  label?: string;
  error?: boolean;
  /** Reasoning the server streamed separately from the answer. */
  reasoning?: string;
  /** A short note about the request: waiting, older messages left out, stopped. */
  note?: string;
  stats?: AiRequestStats;
}

const cleanError = (e: unknown) => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e));

/** The text to send back as history: the answer only, without the model's reasoning. */
const historyText = (m: ChatItem) => (m.role === 'assistant' ? splitThinking(m.content).answer : m.content);

const newId = () => Math.random().toString(36).slice(2, 12);

function ProviderSetup({ onDone, existing }: { onDone: () => void; existing?: AiProviderConfig }) {
  const settings = useCore((s) => s.settings);
  const [kind, setKind] = useState<AiProviderKind>(existing?.kind ?? 'openrouter');
  const [baseUrl, setBaseUrl] = useState(existing?.baseUrl ?? DEFAULT_BASE_URLS.openrouter);
  const [model, setModel] = useState(existing?.model ?? '');
  const [key, setKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [encryption, setEncryption] = useState(true);
  const [detected, setDetected] = useState<AiDetectedServer[] | null>(null);
  const [detecting, setDetecting] = useState(false);
  useEffect(() => void call('ai:encryptionAvailable').then(setEncryption), []);
  if (!settings) return null;
  const needsKey = KEY_REQUIRED[kind];
  const detect = async () => {
    setDetecting(true);
    try {
      setDetected(await call('ai:detectLocal'));
    } finally {
      setDetecting(false);
    }
  };

  const save = async () => {
    setError(null);
    try {
      const id = existing?.id ?? `${kind}-${newId()}`;
      const name = AI_PROVIDER_KINDS.find((p) => p.kind === kind)?.name ?? kind;
      const provider: AiProviderConfig = existing
        ? { ...existing, kind, name: existing.kind === kind ? existing.name : name, baseUrl: baseUrl.trim(), model: model.trim() }
        : newProviderConfig(id, kind, { name, baseUrl: baseUrl.trim(), model: model.trim() });
      const providers = [...settings.ai.providers.filter((p) => p.id !== id), provider];
      await useCore.getState().replaceSection('ai', { ...settings.ai, providers, activeProviderId: id });
      if (key.trim()) await call('ai:setKey', id, key.trim());
      setKey('');
      onDone();
    } catch (e) {
      setError(cleanError(e));
    }
  };

  return (
    <div className="p-3 flex flex-col gap-2.5 text-[13px]">
      <div className="font-medium">{existing ? 'Edit provider' : 'Connect an AI provider'}</div>
      {!existing ? (
        <div className="flex flex-col gap-1.5">
          <button className="ae-btn subtle !h-8 text-[12px] self-start" onClick={() => void detect()} disabled={detecting}>
            <Radar size={14} /> {detecting ? 'Looking on this computer…' : 'Find LM Studio or Ollama on this computer'}
          </button>
          {detected && detected.length === 0 ? (
            <span className="text-[11px] text-muted">No local server answered on the usual ports. Start the server in LM Studio or Ollama, or enter the address below.</span>
          ) : null}
          {detected?.map((d) => (
            <button
              key={d.baseUrl}
              className="ae-btn subtle !h-auto py-1.5 text-[12px] justify-start text-left"
              onClick={() => {
                setKind(d.kind);
                setBaseUrl(d.baseUrl);
                if (!model && d.models[0]) setModel(d.models[0]);
              }}
            >
              <span className="flex flex-col">
                <span>
                  {d.name} at {d.baseUrl}
                </span>
                <span className="text-muted text-[11px]">{d.models.length ? `${d.models.length} model${d.models.length === 1 ? '' : 's'}: ${d.models.slice(0, 3).join(', ')}` : 'No models listed yet'}</span>
              </span>
            </button>
          ))}
        </div>
      ) : null}
      <label className="flex flex-col gap-1">
        <span className="text-muted text-xs">Provider</span>
        <select
          className="ae-input"
          value={kind}
          onChange={(e) => {
            const k = e.target.value as AiProviderKind;
            setKind(k);
            setBaseUrl(DEFAULT_BASE_URLS[k]);
          }}
        >
          {AI_PROVIDER_KINDS.map((p) => (
            <option key={p.kind} value={p.kind}>
              {p.name}
            </option>
          ))}
        </select>
        <span className="text-[11px] text-muted">{AI_PROVIDER_KINDS.find((p) => p.kind === kind)?.hint}</span>
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-muted text-xs">Server address</span>
        <input className="ae-input" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} spellCheck={false} />
        <span className="text-[11px] text-muted">
          <NetworkNote baseUrl={baseUrl} />
          {kind === 'lmstudio' ? '. For a model on another computer, use its private address, for example https://home-pc.your-tailnet.ts.net/v1. Never open LM Studio’s port to the internet.' : ''}
        </span>
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-muted text-xs">Model (leave empty to pick from the server’s list)</span>
        <input className="ae-input" value={model} onChange={(e) => setModel(e.target.value)} placeholder="Chosen from the server’s list" spellCheck={false} />
      </label>
      {needsKey || KEY_OPTIONAL[kind] ? (
        <label className="flex flex-col gap-1">
          <span className="text-muted text-xs">{needsKey ? 'API key' : kind === 'lmstudio' ? 'API token (only if LM Studio requires authentication)' : 'API key (optional)'}</span>
          <input
            className="ae-input"
            type="password"
            autoComplete="off"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder={existing ? 'Leave empty to keep the saved key' : ''}
          />
          <span className="text-[11px] text-muted flex items-center gap-1">
            <KeyRound size={11} />
            {encryption ? 'Stored encrypted with your system keychain, never in settings files.' : 'System encryption is unavailable, so keys cannot be saved on this computer.'}
          </span>
        </label>
      ) : null}
      {error ? <div className="text-[12px] text-[var(--ae-danger)]">{error}</div> : null}
      <div className="flex gap-2 justify-end">
        <button className="ae-btn subtle" onClick={onDone}>
          Cancel
        </button>
        <button className="ae-btn primary" onClick={() => void save()} disabled={!baseUrl.trim() || (needsKey && !existing && !key.trim())}>
          Save
        </button>
      </div>
    </div>
  );
}

export function AiPanel() {
  const settings = useCore((s) => s.settings);
  const tab = useTargetTab();
  const pending = useUi((s) => s.pendingAiText);
  const [setup, setSetup] = useState<'new' | 'edit' | null>(null);
  const [items, setItems] = useState<ChatItem[]>([]);
  const [input, setInput] = useState('');
  const [includePage, setIncludePage] = useState(false);
  const [consent, setConsent] = useState<{ text: string } | null>(null);
  const [streaming, setStreaming] = useState<string | null>(null);
  const [status, setStatus] = useState<AiConnectionStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const streamTarget = useRef<string | null>(null);

  const provider = useMemo(
    () => settings?.ai.providers.find((p) => p.id === settings.ai.activeProviderId) ?? settings?.ai.providers[0] ?? null,
    [settings],
  );
  const providerId = provider?.id ?? null;
  const providerKey = provider ? `${provider.id}|${provider.baseUrl}` : null;

  const update = (id: string, change: (m: ChatItem) => ChatItem) => setItems((list) => list.map((m) => (m.id === id ? change(m) : m)));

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
              return event.trimmed
                ? { ...rest, note: `${event.trimmed} older message${event.trimmed === 1 ? ' was' : 's were'} left out to fit the model’s context.` }
                : rest;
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
            setStreaming(null);
            break;
          case 'done':
            update(id, (m) => ({ ...m, ...(event.stats ? { stats: event.stats } : {}), ...(event.cancelled ? { note: 'Stopped.' } : {}) }));
            setStreaming(null);
            break;
        }
      }),
    [],
  );

  // Keep the connection status fresh while the panel is open; reconnects when the server returns.
  useEffect(() => {
    setStatus(null);
    if (!providerId) return;
    void call('ai:status', providerId).then((s) => s && setStatus(s));
    const off = on('ai:status', (s) => {
      if (s.providerId !== providerId) return;
      setStatus(s);
      setChecking(false);
    });
    setChecking(true);
    void call('ai:watch', providerId);
    return () => {
      off();
      void call('ai:watch', null);
    };
  }, [providerKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // With no model chosen yet, take the one the server has loaded (or its first one).
  useEffect(() => {
    if (!settings || !provider || provider.model || status?.state !== 'online') return;
    const pick = status.models.find((m) => m.loaded) ?? status.models[0];
    if (pick) setModel(pick.id);
  }, [status, provider?.model]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [items]);

  // Text sent here from the page context menu: prefill, never send automatically.
  useEffect(() => {
    if (!pending) return;
    const prefix = pending.kind === 'ai-explain' ? 'Explain this:' : pending.kind === 'ai-translate' ? 'Translate this into English:' : '';
    setInput(prefix ? `${prefix}\n\n${pending.text}` : pending.text);
    useUi.getState().set({ pendingAiText: null });
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [pending]);

  const recheck = async () => {
    if (!provider) return;
    setChecking(true);
    try {
      setStatus(await call('ai:check', provider.id));
    } finally {
      setChecking(false);
    }
  };

  const setModel = (model: string) => {
    if (!settings || !provider) return;
    void useCore.getState().replaceSection('ai', {
      ...settings.ai,
      providers: settings.ai.providers.map((p) => (p.id === provider.id ? { ...p, model } : p)),
    });
  };

  const pageAllowedForAi = tab && !isInternalUrl(tab.url) && /^(https?|file):/.test(tab.url);

  const send = async (text: string, withPage: boolean, confirmed = false) => {
    if (!provider || !text.trim() || streaming) return;
    if (withPage && pageAllowedForAi && !confirmed && settings?.ai.confirmBeforeSendingPage && !isLocalBaseUrl(provider.baseUrl)) {
      setConsent({ text });
      return;
    }
    setConsent(null);
    const history: ChatItem[] = [...items];
    if (withPage && tab && pageAllowedForAi) {
      try {
        const page = await call('ai:pageContent', tab.id);
        history.push({
          id: newId(),
          role: 'user',
          label: `Page: ${page.title || hostOf(page.url)}${page.truncated ? ' (shortened)' : ''}`,
          content: `Here is the text of the web page I am looking at.\nTitle: ${page.title}\nURL: ${page.url}\n\n${page.text}`,
        });
      } catch (e) {
        useUi.getState().notify('error', e instanceof Error ? e.message : 'Could not read the page');
        return;
      }
    }
    const user: ChatItem = { id: newId(), role: 'user', content: text.trim() };
    const answer: ChatItem = { id: newId(), role: 'assistant', content: '' };
    const next = [...history, user, answer];
    setItems(next);
    setInput('');
    setIncludePage(false);
    streamTarget.current = answer.id;
    setStreaming(answer.id);
    const messages: AiChatMessage[] = [
      { role: 'system', content: 'You are the assistant built into the Aether web browser. Answer clearly and concisely. You cannot take actions in the browser.' },
      ...next.filter((m) => m.id !== answer.id && !m.error && historyText(m)).map((m) => ({ role: m.role, content: historyText(m) })),
    ];
    try {
      await call('ai:chat', { requestId: answer.id, providerId: provider.id, messages });
    } catch (e) {
      setStreaming(null);
      update(answer.id, (m) => ({ ...m, content: cleanError(e), error: true }));
    }
  };

  if (!settings) return null;

  const header = (
    <div className="flex items-center gap-2 px-3 h-11 shrink-0">
      <Bot size={16} className="text-[var(--ae-accent)]" />
      <span className="font-medium text-[13px] flex-1">AI Assistant</span>
      {provider ? (
        <button className="ae-icon-btn !w-7 !h-7" aria-label="Provider settings" title="Provider settings" onClick={() => setSetup('edit')}>
          <Settings2 size={15} />
        </button>
      ) : null}
      <button className="ae-icon-btn !w-7 !h-7" aria-label="New chat" title="New chat" onClick={() => setItems([])}>
        <Trash2 size={15} />
      </button>
      <button className="ae-icon-btn !w-7 !h-7" aria-label="Close assistant" onClick={() => useUi.getState().set({ sidePanel: null })}>
        <X size={15} />
      </button>
    </div>
  );

  if (!provider || setup) {
    return (
      <div className="flex flex-col h-full">
        {header}
        <div className="flex-1 overflow-y-auto">
          {setup === 'edit' && provider ? (
            <>
              <ProviderSetup existing={provider} onDone={() => setSetup(null)} />
              <div className="px-3 pb-3 flex gap-2">
                <button className="ae-btn subtle text-[12px]" onClick={() => setSetup('new')}>
                  <Plus size={14} /> Add another provider
                </button>
                <button
                  className="ae-btn danger text-[12px]"
                  onClick={async () => {
                    await call('ai:removeKey', provider.id);
                    const providers = settings.ai.providers.filter((p) => p.id !== provider.id);
                    await useCore.getState().replaceSection('ai', { ...settings.ai, providers, activeProviderId: providers[0]?.id ?? null });
                    setSetup(null);
                  }}
                >
                  <Trash2 size={14} /> Remove
                </button>
              </div>
            </>
          ) : (
            <ProviderSetup onDone={() => setSetup(null)} />
          )}
          <p className="px-3 pb-4 text-[11px] text-muted leading-relaxed">
            You choose the provider and model. Messages go only to the server above. Page content is sent only when you include it, and Aether asks before sending it to a remote
            service.
          </p>
        </div>
      </div>
    );
  }

  const models = status?.models ?? [];
  const problem = status && status.state !== 'online' ? status : null;

  return (
    <div className="flex flex-col h-full">
      {header}
      <div className="flex items-center gap-1.5 px-3 pb-1.5 shrink-0">
        {settings.ai.providers.length > 1 ? (
          <select
            className="ae-input !h-7 !text-[12px] max-w-[45%]"
            value={provider.id}
            onChange={(e) => void useCore.getState().replaceSection('ai', { ...settings.ai, activeProviderId: e.target.value })}
            aria-label="Provider"
          >
            {settings.ai.providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-[12px] text-muted">{provider.name}</span>
        )}
        {models.length ? (
          <select className="ae-input !h-7 !text-[12px] flex-1 min-w-0" value={provider.model} onChange={(e) => setModel(e.target.value)} aria-label="Model">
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
            onBlur={(e) => e.target.value.trim() !== provider.model && setModel(e.target.value.trim())}
          />
        )}
        <button className="ae-icon-btn !w-7 !h-7" title="Check the connection and reload the model list" aria-label="Check connection" onClick={() => void recheck()} disabled={checking}>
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
            <button className="ae-btn subtle !h-7 text-[11px]" onClick={() => void recheck()} disabled={checking}>
              Check again
            </button>
            {problem.state === 'unauthorized' || problem.code === 'bad-address' ? (
              <button className="ae-btn subtle !h-7 text-[11px]" onClick={() => setSetup('edit')}>
                Edit connection
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      <div ref={listRef} className="flex-1 overflow-y-auto px-3 flex flex-col gap-2.5 pb-3">
        {items.length === 0 ? (
          <Empty icon={<Bot size={22} />} title="Ask anything">
            <span className="text-xs">Tick “Include this page” to ask about the page you are reading.</span>
          </Empty>
        ) : null}
        {items.map((m) => {
          const parts = m.role === 'assistant' ? splitThinking(m.content) : { reasoning: '', answer: m.content };
          const reasoning = [m.reasoning?.trim(), parts.reasoning].filter(Boolean).join('\n');
          return (
            <div
              key={m.id}
              className={`group rounded-[var(--ae-radius-sm)] px-3 py-2 text-[13px] leading-relaxed ${m.role === 'user' ? 'bg-[var(--ae-accent-soft)] self-end max-w-[92%]' : 'bg-[var(--ae-raised)]'}`}
              data-role={m.role}
            >
              {m.label ? (
                <div className="flex items-center gap-1.5 text-xs text-muted">
                  <FileText size={13} /> {m.label}
                </div>
              ) : (
                <>
                  {reasoning ? (
                    <details className="mb-1.5 text-[12px] text-muted">
                      <summary className="cursor-pointer flex items-center gap-1 list-none">
                        <ChevronRight size={12} /> Reasoning
                      </summary>
                      <div className="whitespace-pre-wrap break-words select-text mt-1 pl-3 border-l border-ae-border">{reasoning}</div>
                    </details>
                  ) : null}
                  <div className={`whitespace-pre-wrap break-words select-text ${m.error ? 'text-[var(--ae-danger)]' : ''}`} data-testid={m.role === 'assistant' ? 'ai-answer' : undefined}>
                    {parts.answer || (streaming === m.id ? <span className="text-muted">{reasoning ? 'Thinking…' : 'Waiting for the model…'}</span> : '')}
                  </div>
                </>
              )}
              {m.note ? <div className="text-[11px] text-muted mt-1">{m.note}</div> : null}
              {m.stats && m.stats.outcome !== 'error' ? (
                <div className="text-[10.5px] text-muted mt-1 tabular-nums" data-testid="ai-stats">
                  {formatStats(m.stats)}
                </div>
              ) : null}
              {m.role === 'assistant' && parts.answer && !m.error ? (
                <button className="opacity-0 group-hover:opacity-100 text-[11px] text-muted mt-1 flex items-center gap-1" onClick={() => void navigator.clipboard.writeText(parts.answer)}>
                  <Copy size={11} /> Copy
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
      {consent ? (
        <div className="mx-3 mb-2 p-3 rounded-[var(--ae-radius-sm)] bg-[var(--ae-raised)] text-[12px]" role="alertdialog">
          <div className="mb-2">
            This sends the text of <b>{tab ? hostOf(tab.url) : 'this page'}</b> to <b>{provider.name}</b> at {hostOf(provider.baseUrl)}
            {networkOfUrl(provider.baseUrl) === 'private-network' ? ', a computer on your private network' : ', a service on the internet'}. It leaves this computer, so check
            that your organization allows sending this content there. Send it?
          </div>
          <div className="flex gap-2 justify-end">
            <button className="ae-btn subtle !h-7" onClick={() => setConsent(null)}>
              Cancel
            </button>
            <button className="ae-btn primary !h-7" onClick={() => void send(consent.text, true, true)}>
              Send page
            </button>
          </div>
        </div>
      ) : null}
      <div className="px-3 pb-3 shrink-0">
        <div className="glass rounded-[var(--ae-radius)] p-2">
          <textarea
            ref={inputRef}
            className="w-full bg-transparent outline-none resize-none text-[13px] min-h-[56px] max-h-[200px]"
            placeholder={`Message ${provider.model || provider.name}…`}
            aria-label="Message"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send(input, includePage);
              }
            }}
          />
          <div className="flex items-center gap-2">
            <label className={`flex items-center gap-1.5 text-[11px] ${pageAllowedForAi ? 'text-muted' : 'text-muted opacity-50'}`}>
              <input type="checkbox" disabled={!pageAllowedForAi} checked={includePage && !!pageAllowedForAi} onChange={(e) => setIncludePage(e.target.checked)} />
              Include this page
            </label>
            <button
              className="ae-btn subtle !h-7 text-[11px] ml-auto"
              disabled={!pageAllowedForAi || !!streaming}
              onClick={() => void send('Summarize this page in a few short bullet points.', true)}
            >
              Summarize page
            </button>
            {streaming ? (
              <button className="ae-icon-btn !w-8 !h-8" aria-label="Stop" onClick={() => void call('ai:cancel', streaming)}>
                <Square size={14} />
              </button>
            ) : (
              <button className="ae-icon-btn !w-8 !h-8 active" aria-label="Send" disabled={!input.trim()} onClick={() => void send(input, includePage)}>
                <Send size={14} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

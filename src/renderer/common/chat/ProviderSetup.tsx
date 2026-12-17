/** Adding or editing an AI connection: templates, local server detection, address, model and key. */
import { KeyRound, Radar } from 'lucide-react';
import { useEffect, useState } from 'react';
import { AI_CONNECTION_TEMPLATES, AI_PROVIDER_KINDS, DEFAULT_BASE_URLS, KEY_OPTIONAL, KEY_REQUIRED, newProviderConfig, type AiDetectedServer } from '@shared/ai';
import type { AiProviderConfig, AiProviderKind } from '@shared/settings';
import { call } from '../api';
import { useCore } from '../store';
import { NetworkNote } from '../ai-status';
import { cleanError, newId } from './useConnection';

export function ProviderSetup({ onDone, existing }: { onDone: () => void; existing?: AiProviderConfig }) {
  const settings = useCore((s) => s.settings);
  const [template, setTemplate] = useState<string | null>(existing ? null : 'home-local');
  const first = AI_CONNECTION_TEMPLATES[0];
  const [name, setName] = useState(existing?.name ?? first?.name ?? 'LM Studio');
  const [kind, setKind] = useState<AiProviderKind>(existing?.kind ?? first?.kind ?? 'lmstudio');
  const [baseUrl, setBaseUrl] = useState(existing?.baseUrl ?? first?.baseUrl ?? '');
  const [placeholder, setPlaceholder] = useState<string | undefined>(undefined);
  const [model, setModel] = useState(existing?.model ?? '');
  const [key, setKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [encryption, setEncryption] = useState(true);
  const [detected, setDetected] = useState<AiDetectedServer[] | null>(null);
  const [detecting, setDetecting] = useState(false);
  useEffect(() => void call('ai:encryptionAvailable').then(setEncryption), []);
  if (!settings) return null;
  const needsKey = KEY_REQUIRED[kind];

  const pickTemplate = (id: string) => {
    const t = AI_CONNECTION_TEMPLATES.find((x) => x.id === id);
    if (!t) return;
    setTemplate(id);
    setName(t.name);
    setKind(t.kind);
    setBaseUrl(t.baseUrl);
    setPlaceholder(t.placeholder);
  };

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
      const cleanName = name.trim() || AI_PROVIDER_KINDS.find((p) => p.kind === kind)?.name || kind;
      const provider: AiProviderConfig = existing
        ? { ...existing, kind, name: cleanName.slice(0, 64), baseUrl: baseUrl.trim(), model: model.trim() }
        : newProviderConfig(id, kind, { name: cleanName.slice(0, 64), baseUrl: baseUrl.trim(), model: model.trim() });
      const providers = [...settings.ai.providers.filter((p) => p.id !== id), provider];
      await useCore.getState().replaceSection('ai', { ...settings.ai, providers, activeProviderId: id });
      if (key.trim()) await call('ai:setKey', id, key.trim());
      setKey('');
      onDone();
    } catch (e) {
      setError(cleanError(e));
    }
  };

  const hint = template ? AI_CONNECTION_TEMPLATES.find((t) => t.id === template)?.hint : AI_PROVIDER_KINDS.find((p) => p.kind === kind)?.hint;

  return (
    <div className="p-3 flex flex-col gap-2.5 text-[13px]">
      <div className="font-medium">{existing ? 'Edit connection' : 'Connect an AI model'}</div>
      {!existing ? (
        <>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Connection template">
            {AI_CONNECTION_TEMPLATES.map((t) => (
              <button
                key={t.id}
                role="radio"
                aria-checked={template === t.id}
                className={`ae-btn subtle !h-7 text-[11.5px] ${template === t.id ? 'active ring-1 ring-[var(--ae-accent)]' : ''}`}
                onClick={() => pickTemplate(t.id)}
              >
                {t.name}
              </button>
            ))}
          </div>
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
                  setTemplate(null);
                  setName(d.name);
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
        </>
      ) : null}
      <label className="flex flex-col gap-1">
        <span className="text-muted text-xs">Name</span>
        <input className="ae-input" value={name} maxLength={64} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-muted text-xs">Server type</span>
        <select
          className="ae-input"
          value={kind}
          onChange={(e) => {
            const k = e.target.value as AiProviderKind;
            setTemplate(null);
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
        {hint ? <span className="text-[11px] text-muted">{hint}</span> : null}
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-muted text-xs">Server address</span>
        <input className="ae-input" value={baseUrl} placeholder={placeholder} onChange={(e) => setBaseUrl(e.target.value)} spellCheck={false} />
        <span className="text-[11px] text-muted">
          {baseUrl.trim() ? <NetworkNote baseUrl={baseUrl} /> : 'Enter the address of the server.'}
          {kind === 'lmstudio' ? '. Never open LM Studio’s port to the internet; use a private network for remote access.' : ''}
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
      {needsKey ? <span className="text-[11px] text-muted">This is a paid cloud service. Aether only uses it when you choose this connection; it never switches to it by itself.</span> : null}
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

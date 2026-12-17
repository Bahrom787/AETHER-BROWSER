/** Settings → AI assistant: model parameters for one connection, and the assistant's modes. */
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { BUILT_IN_MODES, allModes } from '@shared/ai-modes';
import { aiParamsSchema, type AiCustomMode, type AiParams, type AiProviderConfig } from '@shared/settings';
import { useCore } from '@common/store';
import { Field, Section, Select, Toggle } from '@common/ui';

/**
 * A starting point for a ~30B model on one consumer GPU: a moderate context leaves memory for
 * the weights, and a low temperature keeps code steady. It is a suggestion, not a measurement.
 */
export const SUGGESTED_LOCAL_30B: Partial<AiParams> = { contextLength: 8192, temperature: 0.3, maxTokens: 2048 };

type NumberField = 'temperature' | 'maxTokens' | 'topP' | 'contextLength' | 'seed' | 'repeatPenalty';

const NUMBER_FIELDS: { field: NumberField; label: string; hint: string; step: number; integer?: boolean; lmOnly?: boolean }[] = [
  { field: 'temperature', label: 'Temperature', hint: '0 to 2. Lower is steadier; empty uses the server’s default.', step: 0.05 },
  { field: 'maxTokens', label: 'Max tokens in an answer', hint: 'Empty lets the server decide.', step: 1, integer: true },
  { field: 'topP', label: 'Top P', hint: '0 to 1. Empty uses the server’s default.', step: 0.05 },
  {
    field: 'contextLength',
    label: 'Context to fit into (tokens)',
    hint: 'Aether leaves out the oldest messages to stay within it. It does not change the model: set the context length in LM Studio when loading the model. Empty uses the length LM Studio reports.',
    step: 256,
    integer: true,
  },
  { field: 'seed', label: 'Seed', hint: 'The same seed and prompt can repeat an answer, if the server supports it.', step: 1, integer: true },
  { field: 'repeatPenalty', label: 'Repeat penalty', hint: 'Sent only to LM Studio and OpenAI-compatible servers.', step: 0.05, lmOnly: true },
];

export function ModelParameters({ provider, onChange }: { provider: AiProviderConfig; onChange: (params: AiParams) => void }) {
  const p = provider.params;
  const [error, setError] = useState<string | null>(null);
  const apply = (patch: Partial<AiParams>) => {
    const parsed = aiParamsSchema.safeParse({ ...p, ...patch });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Value out of range');
      return false;
    }
    setError(null);
    onChange(parsed.data);
    return true;
  };
  const supportsRepeat = provider.kind === 'lmstudio' || provider.kind === 'openai-compatible';
  return (
    <details className="text-xs">
      <summary className="cursor-pointer text-muted">Model parameters</summary>
      <div className="flex flex-col gap-2 pt-2" key={JSON.stringify(p)}>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
          {NUMBER_FIELDS.filter((f) => !f.lmOnly || supportsRepeat).map((f) => (
            <label key={f.field} className="flex flex-col gap-1" title={f.hint}>
              <span className="text-muted">{f.label}</span>
              <input
                className="ae-input !h-8"
                type="number"
                step={f.step}
                defaultValue={p[f.field] ?? ''}
                placeholder="Default"
                aria-label={f.label}
                onBlur={(e) => {
                  const raw = e.target.value.trim();
                  const value = raw === '' ? null : f.integer ? Math.round(Number(raw)) : Number(raw);
                  if (value !== null && !Number.isFinite(value)) return;
                  if (value === p[f.field]) return;
                  if (!apply({ [f.field]: value } as Partial<AiParams>)) e.target.value = String(p[f.field] ?? '');
                }}
              />
            </label>
          ))}
          <label className="flex flex-col gap-1" title="Up to 4 sequences, separated by commas. The answer stops when one appears.">
            <span className="text-muted">Stop sequences</span>
            <input
              className="ae-input !h-8"
              defaultValue={p.stop.join(', ')}
              placeholder="None"
              aria-label="Stop sequences"
              onBlur={(e) => {
                const stop = e.target.value
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean);
                if (stop.join('|') !== p.stop.join('|') && !apply({ stop })) e.target.value = p.stop.join(', ');
              }}
            />
          </label>
        </div>
        <label className="flex flex-col gap-1">
          <span className="text-muted">System prompt for this connection (added to every request, after the mode’s instructions)</span>
          <textarea
            className="ae-input !h-auto min-h-[60px] py-1.5"
            defaultValue={p.systemPrompt}
            aria-label="System prompt"
            maxLength={20000}
            onBlur={(e) => e.target.value !== p.systemPrompt && apply({ systemPrompt: e.target.value })}
          />
        </label>
        <p className="text-muted">
          GPU offload, quantization and the number of loaded models are set in LM Studio itself; the chat API cannot change them, so they are not offered here.
        </p>
        <div className="flex flex-wrap gap-2 items-center">
          <button className="ae-btn subtle !h-7" onClick={() => apply(SUGGESTED_LOCAL_30B)} title="Context 8,192 tokens, temperature 0.3, answers up to 2,048 tokens">
            Use suggested values for a local 30B model
          </button>
          <button className="ae-btn subtle !h-7" onClick={() => apply(aiParamsSchema.parse({}))}>
            Reset to server defaults
          </button>
          <span className="text-muted">The suggestion is a starting point, not a measured optimum. Lower the context if the model runs out of memory.</span>
        </div>
        {error ? <div className="text-[var(--ae-danger)]">{error}</div> : null}
      </div>
    </details>
  );
}

function ModeEditor({ mode, onChange, onRemove }: { mode: AiCustomMode; onChange: (m: AiCustomMode) => void; onRemove: () => void }) {
  return (
    <div className="py-2 border-b border-ae-border last:border-0 flex flex-col gap-1.5 text-xs">
      <div className="flex gap-2 items-center">
        <input className="ae-input !w-56 !h-8" defaultValue={mode.name} maxLength={60} aria-label="Mode name" onBlur={(e) => e.target.value.trim() && onChange({ ...mode, name: e.target.value.trim() })} />
        <label className="flex items-center gap-1.5 text-muted">
          Temperature
          <input
            className="ae-input !w-20 !h-8"
            type="number"
            step={0.05}
            min={0}
            max={2}
            placeholder="Default"
            defaultValue={mode.temperature ?? ''}
            aria-label="Mode temperature"
            onBlur={(e) => {
              const v = e.target.value.trim() === '' ? null : Number(e.target.value);
              if (v === null || (Number.isFinite(v) && v >= 0 && v <= 2)) onChange({ ...mode, temperature: v });
              else e.target.value = String(mode.temperature ?? '');
            }}
          />
        </label>
        <button className="ae-icon-btn ml-auto" aria-label={`Remove ${mode.name}`} onClick={onRemove}>
          <Trash2 size={15} />
        </button>
      </div>
      <textarea
        className="ae-input !h-auto min-h-[56px] py-1.5"
        defaultValue={mode.systemPrompt}
        maxLength={8000}
        placeholder="Instructions for this mode, for example: Answer as a strict code reviewer."
        aria-label="Mode instructions"
        onBlur={(e) => onChange({ ...mode, systemPrompt: e.target.value })}
      />
    </div>
  );
}

export function AiModesSettings() {
  const settings = useCore((s) => s.settings);
  const replace = useCore((s) => s.replaceSection);
  if (!settings) return null;
  const ai = settings.ai;
  const setModes = (customModes: AiCustomMode[]) => void replace('ai', { ...ai, customModes });
  const preset = (id: string) => {
    const base = BUILT_IN_MODES.find((m) => m.id === id);
    if (!base) return;
    setModes([...ai.customModes, { id: `custom-${Date.now().toString(36)}`, name: `${base.name} (my version)`.slice(0, 60), systemPrompt: base.systemPrompt, temperature: base.temperature }]);
  };
  return (
    <Section
      title="Modes and privacy"
      description="A mode adds instructions (and sometimes a temperature) to your requests. No mode gives the model web access, files or control of the browser."
      actions={
        <div className="flex gap-2">
          <select className="ae-input !w-52" value="" aria-label="New mode from a preset" onChange={(e) => e.target.value && preset(e.target.value)} disabled={ai.customModes.length >= 30}>
            <option value="">New mode from a preset…</option>
            {BUILT_IN_MODES.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          <button
            className="ae-btn subtle"
            disabled={ai.customModes.length >= 30}
            onClick={() => setModes([...ai.customModes, { id: `custom-${Date.now().toString(36)}`, name: 'My mode', systemPrompt: '', temperature: null }])}
          >
            <Plus size={14} /> New mode
          </button>
        </div>
      }
    >
      <Field label="Mode for new chats">
        <Select value={ai.defaultMode} options={allModes(ai.customModes).map((m) => ({ value: m.id, label: m.name }))} onChange={(v) => void replace('ai', { ...ai, defaultMode: v })} />
      </Field>
      <Field
        label="Remove sensitive values before sending"
        hint="Card numbers, API keys and tokens, passwords written as “password: …”, IBANs and private keys in page text and attached files are replaced with placeholders. You always see the result before sending."
      >
        <Toggle checked={ai.redactSensitive} onChange={(v) => void replace('ai', { ...ai, redactSensitive: v })} />
      </Field>
      {ai.customModes.map((m) => (
        <ModeEditor
          key={m.id}
          mode={m}
          onChange={(next) => setModes(ai.customModes.map((x) => (x.id === m.id ? next : x)))}
          onRemove={() => {
            const rest = ai.customModes.filter((x) => x.id !== m.id);
            void replace('ai', { ...ai, customModes: rest, defaultMode: ai.defaultMode === m.id ? 'general' : ai.defaultMode });
          }}
        />
      ))}
    </Section>
  );
}

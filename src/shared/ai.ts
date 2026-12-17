/**
 * Provider metadata shared by the AI settings screens and the main-process adapters.
 */
import { networkOfUrl } from './network';
import { aiParamsSchema, aiTimeoutsSchema, type AiProviderConfig, type AiProviderKind } from './settings';

export const AI_PROVIDER_KINDS: { kind: AiProviderKind; name: string; hint: string }[] = [
  { kind: 'openrouter', name: 'OpenRouter', hint: 'One key for many hosted models.' },
  { kind: 'openai', name: 'OpenAI', hint: 'Requires an OpenAI API key.' },
  { kind: 'anthropic', name: 'Anthropic', hint: 'Requires an Anthropic API key.' },
  { kind: 'gemini', name: 'Google Gemini', hint: 'Requires a Gemini API key.' },
  { kind: 'ollama', name: 'Ollama', hint: 'Local models. Nothing leaves your computer.' },
  { kind: 'lmstudio', name: 'LM Studio', hint: 'Local server started from LM Studio.' },
  { kind: 'openai-compatible', name: 'OpenAI-compatible', hint: 'Any server that speaks the OpenAI chat API.' },
];

export const DEFAULT_BASE_URLS: Record<AiProviderKind, string> = {
  openai: 'https://api.openai.com/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  anthropic: 'https://api.anthropic.com',
  gemini: 'https://generativelanguage.googleapis.com',
  // 127.0.0.1 rather than localhost: localhost may resolve to ::1 first, and LM Studio and
  // Ollama listen on IPv4 by default, which then looks like "server not running".
  ollama: 'http://127.0.0.1:11434/v1',
  lmstudio: 'http://127.0.0.1:1234/v1',
  'openai-compatible': 'http://localhost:8000/v1',
};

export const KEY_REQUIRED: Record<AiProviderKind, boolean> = {
  openai: true,
  openrouter: true,
  anthropic: true,
  gemini: true,
  ollama: false,
  lmstudio: false,
  'openai-compatible': false,
};

/** Servers on this computer: page content sent to them does not leave the device. */
export function isLocalBaseUrl(raw: string): boolean {
  return networkOfUrl(raw) === 'this-device';
}

/** Local servers that accept an optional token (LM Studio's "Require authentication", etc.). */
export const KEY_OPTIONAL: Record<AiProviderKind, boolean> = {
  openai: false,
  openrouter: false,
  anthropic: false,
  gemini: false,
  ollama: true,
  lmstudio: true,
  'openai-compatible': true,
};

export type AiConnectionState = 'unknown' | 'checking' | 'online' | 'no-models' | 'offline' | 'unauthorized' | 'error';

/** Why a request or a connection check failed, so the interface can offer the right next step. */
export type AiErrorCode =
  | 'unreachable'
  | 'not-found-host'
  | 'timeout'
  | 'tls'
  | 'unauthorized'
  | 'model-not-found'
  | 'no-model'
  | 'no-model-loaded'
  | 'out-of-memory'
  | 'context-overflow'
  | 'bad-address'
  | 'rate-limited'
  | 'server'
  | 'unknown';

/** A model as the server reports it. Fields other than id are only set when the server says so. */
export interface AiModelInfo {
  id: string;
  /** LM Studio: whether the model is in memory now. */
  loaded?: boolean;
  /** LM Studio: llm, vlm or embeddings. */
  type?: string;
  publisher?: string;
  arch?: string;
  quantization?: string;
  /** Largest context the model supports, in tokens. */
  maxContext?: number;
  /** Context the model was loaded with, in tokens. */
  loadedContext?: number;
}

export interface AiConnectionStatus {
  providerId: string;
  state: AiConnectionState;
  baseUrl: string;
  checkedAt: number;
  /** When this server last answered with models, also from earlier sessions. */
  lastOnlineAt?: number;
  latencyMs?: number;
  models: AiModelInfo[];
  code?: AiErrorCode;
  message?: string;
  /** True when the server also answered LM Studio's own REST API (load state, quantization). */
  lmStudioDetails?: boolean;
}

export interface AiRequestStats {
  requestId: string;
  providerId: string;
  model: string;
  startedAt: number;
  /** Time to the first token, when one arrived. */
  ttftMs?: number;
  totalMs: number;
  /** Token counts are shown only when the server reported them. */
  promptTokens?: number;
  completionTokens?: number;
  tokensPerSecond?: number;
  finishReason?: string;
  outcome: 'done' | 'cancelled' | 'error';
  errorCode?: AiErrorCode;
}

export interface AiMetrics {
  active: number;
  queued: number;
  recent: AiRequestStats[];
}

/** A server found on this computer by "Detect local servers". */
export interface AiDetectedServer {
  kind: AiProviderKind;
  name: string;
  baseUrl: string;
  models: string[];
}

/** Loopback addresses probed by "Detect local servers". Nothing on the network is scanned. */
export const LOCAL_SERVER_CANDIDATES: { kind: AiProviderKind; name: string; baseUrl: string }[] = [
  { kind: 'lmstudio', name: 'LM Studio', baseUrl: 'http://127.0.0.1:1234/v1' },
  { kind: 'ollama', name: 'Ollama', baseUrl: 'http://127.0.0.1:11434/v1' },
  { kind: 'openai-compatible', name: 'llama.cpp server', baseUrl: 'http://127.0.0.1:8080/v1' },
];

/** A new provider entry with default parameters and timeouts. */
export function newProviderConfig(id: string, kind: AiProviderKind, fields: Partial<Omit<AiProviderConfig, 'id' | 'kind'>> = {}): AiProviderConfig {
  return {
    id,
    kind,
    name: fields.name ?? AI_PROVIDER_KINDS.find((p) => p.kind === kind)?.name ?? kind,
    baseUrl: fields.baseUrl ?? DEFAULT_BASE_URLS[kind],
    model: fields.model ?? '',
    params: fields.params ?? aiParamsSchema.parse({}),
    timeouts: fields.timeouts ?? aiTimeoutsSchema.parse({}),
  };
}

/**
 * Splits "<think>…</think>" reasoning that some models (Qwen3, DeepSeek R1) put inside the
 * answer text. An unclosed block while streaming counts as reasoning so far.
 */
export function splitThinking(text: string): { reasoning: string; answer: string } {
  const reasoning: string[] = [];
  let answer = '';
  let rest = text;
  for (;;) {
    const open = rest.indexOf('<think>');
    if (open === -1) {
      answer += rest;
      break;
    }
    answer += rest.slice(0, open);
    const close = rest.indexOf('</think>', open + 7);
    if (close === -1) {
      reasoning.push(rest.slice(open + 7));
      break;
    }
    reasoning.push(rest.slice(open + 7, close));
    rest = rest.slice(close + 8);
  }
  return { reasoning: reasoning.join('\n').trim(), answer: answer.replace(/^\s+/, '') };
}

/** One line of measured figures. Fields the server did not report are left out, never guessed. */
export function formatStats(stats: AiRequestStats): string {
  const parts: string[] = [];
  if (stats.ttftMs !== undefined) parts.push(`first token ${(stats.ttftMs / 1000).toFixed(1)} s`);
  parts.push(`total ${(stats.totalMs / 1000).toFixed(1)} s`);
  if (stats.tokensPerSecond !== undefined) parts.push(`${stats.tokensPerSecond} tok/s`);
  if (stats.completionTokens !== undefined) parts.push(`${stats.completionTokens} tokens`);
  if (stats.finishReason === 'length' || stats.finishReason === 'max_tokens' || stats.finishReason === 'MAX_TOKENS') parts.push('cut off at the token limit');
  return parts.join(' · ');
}

export function modelLabel(m: AiModelInfo): string {
  const extra = [m.quantization, m.loaded === true ? 'loaded' : m.loaded === false ? 'not loaded' : undefined].filter(Boolean);
  return extra.length ? `${m.id} (${extra.join(', ')})` : m.id;
}

/** Starting points for a new connection. The address of a remote one is the user's to fill in. */
export interface AiConnectionTemplate {
  id: string;
  name: string;
  kind: AiProviderKind;
  baseUrl: string;
  /** Shown in an empty address field. */
  placeholder?: string;
  hint: string;
}

export const AI_CONNECTION_TEMPLATES: readonly AiConnectionTemplate[] = [
  { id: 'home-local', name: 'Home PC (this computer)', kind: 'lmstudio', baseUrl: 'http://127.0.0.1:1234/v1', hint: 'LM Studio running on this computer. Nothing leaves it.' },
  {
    id: 'home-remote',
    name: 'Home PC (remote)',
    kind: 'lmstudio',
    baseUrl: '',
    placeholder: 'https://home-pc.your-tailnet.ts.net/v1',
    hint: 'LM Studio on your home computer, reached over a private network such as Tailscale. See the remote access guide.',
  },
  { id: 'lmstudio', name: 'LM Studio', kind: 'lmstudio', baseUrl: DEFAULT_BASE_URLS.lmstudio, hint: 'LM Studio’s local server.' },
  { id: 'ollama', name: 'Ollama', kind: 'ollama', baseUrl: DEFAULT_BASE_URLS.ollama, hint: 'Ollama on this computer.' },
  { id: 'llamacpp', name: 'llama.cpp server', kind: 'openai-compatible', baseUrl: 'http://127.0.0.1:8080/v1', hint: 'llama-server from llama.cpp, OpenAI-compatible API.' },
  { id: 'openrouter', name: 'OpenRouter', kind: 'openrouter', baseUrl: DEFAULT_BASE_URLS.openrouter, hint: 'Hosted models, paid by your OpenRouter key.' },
  { id: 'openai', name: 'OpenAI', kind: 'openai', baseUrl: DEFAULT_BASE_URLS.openai, hint: 'Hosted, paid by your OpenAI key.' },
  { id: 'anthropic', name: 'Anthropic', kind: 'anthropic', baseUrl: DEFAULT_BASE_URLS.anthropic, hint: 'Hosted, paid by your Anthropic key.' },
  { id: 'gemini', name: 'Google Gemini', kind: 'gemini', baseUrl: DEFAULT_BASE_URLS.gemini, hint: 'Hosted, paid by your Gemini key.' },
  { id: 'custom', name: 'Custom', kind: 'openai-compatible', baseUrl: '', placeholder: 'http://192.168.1.20:8000/v1', hint: 'Any server with an OpenAI-compatible chat API.' },
];

/** Hosted services billed by the user's key. Aether never switches to one by itself. */
export function isPaidService(provider: Pick<AiProviderConfig, 'kind'>): boolean {
  return provider.kind === 'openai' || provider.kind === 'anthropic' || provider.kind === 'gemini' || provider.kind === 'openrouter';
}

/**
 * Provider adapters for the AI assistant. Each adapter only builds HTTP requests and parses
 * streamed responses, so they can be unit-tested without network access.
 */
import type { AiModelInfo } from '@shared/ai';
import { networkOfHost } from '@shared/network';
import type { AiChatMessage } from '@shared/ipc';
import type { AiParams, AiProviderKind } from '@shared/settings';

export { DEFAULT_BASE_URLS, KEY_REQUIRED } from '@shared/ai';

export interface HttpRequest {
  url: string;
  headers: Record<string, string>;
  body?: string;
  method: 'GET' | 'POST';
}

/**
 * Servers on the internet must use HTTPS. Plain HTTP is accepted on this computer and on
 * private networks (LAN, Tailscale, WireGuard), where the interface says it is not encrypted
 * by Aether. Certificate checks are never skipped.
 */
export function validateBaseUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('Enter a full server address, for example http://127.0.0.1:1234/v1.');
  }
  if (url.username || url.password) throw new Error('Put the API token in the token field, not in the address.');
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Use an http:// or https:// address.');
  if (url.protocol === 'http:' && networkOfHost(url.hostname) === 'internet') {
    throw new Error('Use an https:// address for servers on the internet (http:// is only allowed on this computer and private networks).');
  }
  url.hash = '';
  return url.toString().replace(/\/+$/, '');
}

function trimSlash(s: string): string {
  return s.replace(/\/+$/, '');
}

export interface ChatOptions {
  params?: Partial<AiParams>;
  /** Ask OpenAI-style servers for token counts at the end of the stream. */
  includeUsage?: boolean;
}

/** Servers that speak the OpenAI chat API. */
export function isOpenAiStyle(kind: AiProviderKind): boolean {
  return kind !== 'anthropic' && kind !== 'gemini';
}

/** Sampling fields for OpenAI-style servers. Only values the user set are sent. */
function openAiParams(kind: AiProviderKind, p: Partial<AiParams>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (p.temperature != null) out['temperature'] = p.temperature;
  if (p.topP != null) out['top_p'] = p.topP;
  // OpenAI's own API replaced max_tokens with max_completion_tokens; other servers use max_tokens.
  if (p.maxTokens != null) out[kind === 'openai' ? 'max_completion_tokens' : 'max_tokens'] = p.maxTokens;
  if (p.stop?.length) out['stop'] = p.stop;
  if (p.seed != null) out['seed'] = p.seed;
  // repeat_penalty is a llama.cpp sampler that LM Studio and llama.cpp's server accept.
  if (p.repeatPenalty != null && (kind === 'lmstudio' || kind === 'openai-compatible')) out['repeat_penalty'] = p.repeatPenalty;
  return out;
}

/** Adds the user's own system prompt after the app's, as one system message. */
export function withSystemPrompt(messages: AiChatMessage[], prompt: string | undefined): AiChatMessage[] {
  const extra = prompt?.trim();
  if (!extra) return messages;
  const index = messages.findIndex((m) => m.role === 'system');
  if (index === -1) return [{ role: 'system', content: extra }, ...messages];
  return messages.map((m, i) => (i === index ? { ...m, content: `${m.content}\n\n${extra}` } : m));
}

/** Rough token estimate (about 3.5 characters per token for mixed text). Used only for trimming. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3.5) + 4;
}

/**
 * Drops the oldest turns until the conversation fits the context length, keeping every system
 * message and the newest message. Returns how many messages were dropped.
 */
export function fitToContext(messages: AiChatMessage[], contextLength: number | null | undefined, reserve: number): { messages: AiChatMessage[]; dropped: number } {
  if (!contextLength) return { messages, dropped: 0 };
  const budget = Math.max(256, contextLength - reserve);
  const system = messages.filter((m) => m.role === 'system');
  const rest = messages.filter((m) => m.role !== 'system');
  let used = system.reduce((n, m) => n + estimateTokens(m.content), 0);
  const kept: AiChatMessage[] = [];
  for (let i = rest.length - 1; i >= 0; i--) {
    const cost = estimateTokens(rest[i]!.content);
    if (kept.length > 0 && used + cost > budget) break;
    kept.unshift(rest[i]!);
    used += cost;
  }
  return { messages: [...system, ...kept], dropped: rest.length - kept.length };
}

export function buildChatRequest(
  kind: AiProviderKind,
  baseUrl: string,
  apiKey: string | null,
  model: string,
  messages: AiChatMessage[],
  options: ChatOptions = {},
): HttpRequest {
  const base = trimSlash(baseUrl);
  const p = options.params ?? {};
  if (!model) throw new Error('Choose a model for this provider first.');
  if (kind === 'anthropic') {
    const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
    const chat = messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role, content: m.content }));
    const sampling: Record<string, unknown> = {};
    // Recent Claude models accept temperature or top_p, not both.
    if (p.temperature != null) sampling['temperature'] = Math.min(1, p.temperature);
    else if (p.topP != null) sampling['top_p'] = p.topP;
    if (p.stop?.length) sampling['stop_sequences'] = p.stop;
    return {
      method: 'POST',
      url: `${base}/v1/messages`,
      headers: {
        'content-type': 'application/json',
        'anthropic-version': '2023-06-01',
        ...(apiKey ? { 'x-api-key': apiKey } : {}),
      },
      body: JSON.stringify({ model, max_tokens: p.maxTokens ?? 4096, stream: true, ...sampling, ...(system ? { system } : {}), messages: chat }),
    };
  }
  if (kind === 'gemini') {
    const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
    const contents = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
    const modelPath = model.startsWith('models/') ? model : `models/${model}`;
    return {
      method: 'POST',
      url: `${base}/v1beta/${modelPath}:streamGenerateContent?alt=sse`,
      headers: { 'content-type': 'application/json', ...(apiKey ? { 'x-goog-api-key': apiKey } : {}) },
      body: JSON.stringify({
        contents,
        ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
        ...(Object.keys(geminiConfig(p)).length ? { generationConfig: geminiConfig(p) } : {}),
      }),
    };
  }
  // OpenAI and every OpenAI-compatible server (OpenRouter, Ollama, LM Studio, vLLM...).
  return {
    method: 'POST',
    url: `${base}/chat/completions`,
    headers: {
      'content-type': 'application/json',
      ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
      ...(kind === 'openrouter' ? { 'x-title': 'Aether Browser' } : {}),
    },
    body: JSON.stringify({
      model,
      messages,
      stream: true,
      ...(options.includeUsage ? { stream_options: { include_usage: true } } : {}),
      ...openAiParams(kind, p),
    }),
  };
}

function geminiConfig(p: Partial<AiParams>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (p.temperature != null) out['temperature'] = p.temperature;
  if (p.topP != null) out['topP'] = p.topP;
  if (p.maxTokens != null) out['maxOutputTokens'] = p.maxTokens;
  if (p.stop?.length) out['stopSequences'] = p.stop;
  if (p.seed != null) out['seed'] = p.seed;
  return out;
}

/** LM Studio's own REST API, which adds load state, quantization and context sizes. */
export function buildLmStudioModelsRequest(baseUrl: string, apiKey: string | null): HttpRequest {
  const origin = new URL(baseUrl).origin;
  return { method: 'GET', url: `${origin}/api/v0/models`, headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {} };
}

export function parseLmStudioModels(json: unknown): AiModelInfo[] {
  const data = (json as { data?: unknown })?.data;
  if (!Array.isArray(data)) return [];
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined);
  const str = (v: unknown) => (typeof v === 'string' && v ? v.slice(0, 200) : undefined);
  return data
    .filter((m): m is Record<string, unknown> => !!m && typeof m === 'object' && typeof (m as { id?: unknown }).id === 'string')
    .map((m) => {
      const info: AiModelInfo = { id: String(m['id']).slice(0, 200) };
      const state = m['state'];
      if (state === 'loaded' || state === 'not-loaded') info.loaded = state === 'loaded';
      const optional: [keyof AiModelInfo, unknown][] = [
        ['type', str(m['type'])],
        ['publisher', str(m['publisher'])],
        ['arch', str(m['arch'])],
        ['quantization', str(m['quantization'])],
        ['maxContext', num(m['max_context_length'])],
        ['loadedContext', num(m['loaded_context_length'])],
      ];
      for (const [key, value] of optional) if (value !== undefined) (info as unknown as Record<string, unknown>)[key] = value;
      return info;
    });
}

/** Merges the OpenAI model list with LM Studio's details. Embedding models cannot chat. */
export function mergeModelInfo(ids: string[], details: AiModelInfo[]): AiModelInfo[] {
  const byId = new Map(details.map((d) => [d.id, d]));
  const all = ids.length ? ids.map((id) => byId.get(id) ?? { id }) : details;
  return all
    .filter((m) => m.type !== 'embeddings' && !/(?:^|[-_/])embed(?:ding)?s?(?:[-_.]|$)/i.test(m.id))
    .sort((a, b) => Number(b.loaded === true) - Number(a.loaded === true) || a.id.localeCompare(b.id));
}

export function buildModelsRequest(kind: AiProviderKind, baseUrl: string, apiKey: string | null): HttpRequest {
  const base = trimSlash(baseUrl);
  if (kind === 'anthropic') {
    return {
      method: 'GET',
      url: `${base}/v1/models?limit=100`,
      headers: { 'anthropic-version': '2023-06-01', ...(apiKey ? { 'x-api-key': apiKey } : {}) },
    };
  }
  if (kind === 'gemini') {
    return { method: 'GET', url: `${base}/v1beta/models?pageSize=200`, headers: apiKey ? { 'x-goog-api-key': apiKey } : {} };
  }
  return { method: 'GET', url: `${base}/models`, headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {} };
}

export function parseModels(kind: AiProviderKind, json: unknown): string[] {
  const data = json as {
    data?: { id?: string }[];
    models?: { name?: string; supportedGenerationMethods?: string[] }[];
  };
  if (kind === 'gemini') {
    return (data.models ?? [])
      .filter((m) => !m.supportedGenerationMethods || m.supportedGenerationMethods.includes('generateContent'))
      .map((m) => (m.name ?? '').replace(/^models\//, ''))
      .filter(Boolean);
  }
  if (kind === 'ollama' && !data.data && data.models) {
    // Ollama's native /api/tags answer, in case the user points the base URL at it.
    return data.models.map((m) => m.name ?? '').filter(Boolean).sort();
  }
  return (data.data ?? []).map((m) => m.id ?? '').filter(Boolean).sort();
}

export interface StreamPart {
  text?: string;
  /** Reasoning ("thinking") text that some models stream separately from the answer. */
  reasoning?: string;
  done?: boolean;
  error?: string;
  usage?: { promptTokens?: number; completionTokens?: number };
  finishReason?: string;
}

const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined);

/** Extracts the text delta and any usage figures from one server-sent event's data payload. */
export function parseStreamData(kind: AiProviderKind, data: string): StreamPart {
  if (data === '[DONE]') return { done: true };
  let json: Record<string, unknown>;
  try {
    json = JSON.parse(data) as Record<string, unknown>;
  } catch {
    return {};
  }
  if (json['error']) {
    const err = json['error'] as { message?: string } | string;
    return { error: typeof err === 'string' ? err : (err.message ?? 'Provider error') };
  }
  if (kind === 'anthropic') {
    const type = json['type'];
    if (type === 'content_block_delta') {
      const delta = json['delta'] as { type?: string; text?: string; thinking?: string };
      if (delta?.type === 'text_delta') return { text: delta.text ?? '' };
      if (delta?.type === 'thinking_delta') return { reasoning: delta.thinking ?? '' };
      return {};
    }
    if (type === 'message_start') {
      const usage = (json['message'] as { usage?: { input_tokens?: number } })?.usage;
      return usage ? { usage: { promptTokens: count(usage.input_tokens) } } : {};
    }
    if (type === 'message_delta') {
      const usage = json['usage'] as { output_tokens?: number } | undefined;
      const stop = (json['delta'] as { stop_reason?: string })?.stop_reason;
      return { ...(usage ? { usage: { completionTokens: count(usage.output_tokens) } } : {}), ...(stop ? { finishReason: stop } : {}) };
    }
    if (type === 'message_stop') return { done: true };
    return {};
  }
  if (kind === 'gemini') {
    const candidates = json['candidates'] as { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[] | undefined;
    const parts = candidates?.[0]?.content?.parts ?? [];
    const text = parts.filter((p) => !p.thought).map((p) => p.text ?? '').join('');
    const reasoning = parts.filter((p) => p.thought).map((p) => p.text ?? '').join('');
    const meta = json['usageMetadata'] as { promptTokenCount?: number; candidatesTokenCount?: number } | undefined;
    const finish = candidates?.[0]?.finishReason;
    return {
      ...(text ? { text } : {}),
      ...(reasoning ? { reasoning } : {}),
      ...(meta ? { usage: { promptTokens: count(meta.promptTokenCount), completionTokens: count(meta.candidatesTokenCount) } } : {}),
      ...(finish && finish !== 'FINISH_REASON_UNSPECIFIED' ? { finishReason: finish.toLowerCase() } : {}),
    };
  }
  const choices = json['choices'] as { delta?: { content?: string | null; reasoning_content?: string | null; reasoning?: string | null }; finish_reason?: string | null }[] | undefined;
  const choice = choices?.[0];
  const usage = json['usage'] as { prompt_tokens?: number; completion_tokens?: number } | null | undefined;
  const part: StreamPart = {};
  if (choice?.delta?.content) part.text = choice.delta.content;
  const reasoning = choice?.delta?.reasoning_content ?? choice?.delta?.reasoning;
  if (reasoning) part.reasoning = reasoning;
  if (choice?.finish_reason) part.finishReason = choice.finish_reason;
  if (usage) part.usage = { promptTokens: count(usage.prompt_tokens), completionTokens: count(usage.completion_tokens) };
  return part;
}

/** Incremental SSE parser: feed it chunks, get complete "data:" payloads back. */
export class SseParser {
  private buffer = '';

  push(chunk: string): string[] {
    this.buffer += chunk.replace(/\r\n/g, '\n');
    const events: string[] = [];
    let index: number;
    while ((index = this.buffer.indexOf('\n\n')) !== -1) {
      const raw = this.buffer.slice(0, index);
      this.buffer = this.buffer.slice(index + 2);
      const data = raw
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
        .join('\n');
      if (data) events.push(data);
    }
    return events;
  }
}

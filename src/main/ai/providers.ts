/**
 * Provider adapters for the AI assistant. Each adapter only builds HTTP requests and parses
 * streamed responses, so they can be unit-tested without network access.
 */
import type { AiChatMessage } from '@shared/ipc';
import type { AiProviderKind } from '@shared/settings';

export { DEFAULT_BASE_URLS, KEY_REQUIRED } from '@shared/ai';

export interface HttpRequest {
  url: string;
  headers: Record<string, string>;
  body?: string;
  method: 'GET' | 'POST';
}

/** Remote endpoints must use HTTPS; plain HTTP is only accepted for local servers. */
export function validateBaseUrl(raw: string): string {
  const url = new URL(raw);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.hostname.endsWith('.local');
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new Error('Use an https:// address (http:// is only allowed for local servers).');
  }
  return url.toString().replace(/\/+$/, '');
}

function trimSlash(s: string): string {
  return s.replace(/\/+$/, '');
}

export function buildChatRequest(
  kind: AiProviderKind,
  baseUrl: string,
  apiKey: string | null,
  model: string,
  messages: AiChatMessage[],
): HttpRequest {
  const base = trimSlash(baseUrl);
  if (!model) throw new Error('Choose a model for this provider first.');
  if (kind === 'anthropic') {
    const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
    const chat = messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role, content: m.content }));
    return {
      method: 'POST',
      url: `${base}/v1/messages`,
      headers: {
        'content-type': 'application/json',
        'anthropic-version': '2023-06-01',
        ...(apiKey ? { 'x-api-key': apiKey } : {}),
      },
      body: JSON.stringify({ model, max_tokens: 4096, stream: true, ...(system ? { system } : {}), messages: chat }),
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
      body: JSON.stringify({ contents, ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}) }),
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
    body: JSON.stringify({ model, messages, stream: true }),
  };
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

/** Extracts the text delta from one server-sent event's data payload. */
export function parseStreamData(kind: AiProviderKind, data: string): { text?: string; done?: boolean; error?: string } {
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
    if (json['type'] === 'content_block_delta') {
      const delta = json['delta'] as { type?: string; text?: string };
      return delta?.type === 'text_delta' ? { text: delta.text ?? '' } : {};
    }
    if (json['type'] === 'message_stop') return { done: true };
    return {};
  }
  if (kind === 'gemini') {
    const candidates = json['candidates'] as { content?: { parts?: { text?: string }[] } }[] | undefined;
    const text = candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    return text ? { text } : {};
  }
  const choices = json['choices'] as { delta?: { content?: string | null } }[] | undefined;
  const text = choices?.[0]?.delta?.content;
  return text ? { text } : {};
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

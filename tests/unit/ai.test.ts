import { describe, expect, it } from 'vitest';
import { classifyHttpError, classifyNetworkError, errorBodyText } from '../../src/main/ai/errors';
import {
  buildChatRequest,
  buildModelsRequest,
  fitToContext,
  parseLmStudioModels,
  parseModels,
  parseStreamData,
  SseParser,
  validateBaseUrl,
  withSystemPrompt,
} from '../../src/main/ai/providers';
import { isLocalBaseUrl } from '@shared/ai';

describe('provider addresses', () => {
  it('require https except for local servers', () => {
    expect(validateBaseUrl('https://api.openai.com/v1/')).toBe('https://api.openai.com/v1');
    expect(validateBaseUrl('http://localhost:11434')).toBe('http://localhost:11434');
    expect(() => validateBaseUrl('http://api.example.com')).toThrow();
    expect(() => validateBaseUrl('file:///etc/passwd')).toThrow();
  });
  it('recognise local providers, which keep page text on the computer', () => {
    expect(isLocalBaseUrl('http://127.0.0.1:1234/v1')).toBe(true);
    expect(isLocalBaseUrl('https://openrouter.ai/api/v1')).toBe(false);
  });
});

describe('requests', () => {
  const messages = [
    { role: 'system' as const, content: 'sys' },
    { role: 'user' as const, content: 'hi' },
  ];
  it('send the key only in headers', () => {
    const r = buildChatRequest('openai', 'https://api.openai.com/v1', 'sk-test', 'gpt', messages);
    expect(r.url).toBe('https://api.openai.com/v1/chat/completions');
    expect(r.headers['authorization']).toBe('Bearer sk-test');
    expect(r.body).not.toContain('sk-test');
  });
  it('use the Anthropic format', () => {
    const r = buildChatRequest('anthropic', 'https://api.anthropic.com', 'key', 'model', messages);
    expect(r.url).toContain('/v1/messages');
    expect(r.headers['x-api-key']).toBe('key');
    const body = JSON.parse(r.body ?? '') as { system: string; messages: unknown[] };
    expect(body.system).toBe('sys');
    expect(body.messages).toHaveLength(1);
  });
  it('use the Gemini format without the key in the address', () => {
    const r = buildChatRequest('gemini', 'https://generativelanguage.googleapis.com/v1beta', 'key', 'gemini-x', messages);
    expect(r.url).not.toContain('key=');
    expect(r.headers['x-goog-api-key']).toBe('key');
  });
  it('list models for local servers without a key', () => {
    const r = buildModelsRequest('ollama', 'http://localhost:11434', null);
    expect(r.headers['authorization']).toBeUndefined();
    expect(parseModels('ollama', { models: [{ name: 'llama3' }] })).toEqual(['llama3']);
    expect(parseModels('openai', { data: [{ id: 'b' }, { id: 'a' }] })).toEqual(['a', 'b']);
  });
});

describe('streaming', () => {
  it('splits server-sent events across chunks', () => {
    const p = new SseParser();
    expect(p.push('data: {"a":1}\n')).toEqual([]);
    expect(p.push('\ndata: [DONE]\n\n')).toEqual(['{"a":1}', '[DONE]']);
  });
  it('reads deltas from each provider', () => {
    expect(parseStreamData('openai', '{"choices":[{"delta":{"content":"Hi"}}]}')).toEqual({ text: 'Hi' });
    expect(parseStreamData('anthropic', '{"type":"content_block_delta","delta":{"type":"text_delta","text":"Yo"}}')).toEqual({ text: 'Yo' });
    expect(parseStreamData('gemini', '{"candidates":[{"content":{"parts":[{"text":"Hey"}]}}]}')).toEqual({ text: 'Hey' });
    expect(parseStreamData('openai', '[DONE]')).toEqual({ done: true });
    expect(parseStreamData('openai', '{"error":{"message":"bad key"}}')).toEqual({ error: 'bad key' });
    expect(parseStreamData('openai', 'garbage')).toEqual({});
  });
});

describe('error messages', () => {
  const lm = { kind: 'lmstudio' as const, name: 'LM Studio', baseUrl: 'http://127.0.0.1:1234/v1', model: 'qwen' };
  it('recognise causes from the server’s words before the status code', () => {
    expect(classifyHttpError(500, '{"error":{"message":"CUDA error: out of memory"}}', lm).code).toBe('out-of-memory');
    expect(classifyHttpError(400, '{"error":"Trying to keep the first 9000 tokens when context the overflows. n_ctx: 4096"}', lm).code).toBe('context-overflow');
    expect(classifyHttpError(400, '{"error":"No models loaded. Please load a model in the developer page or use the `lms load` command."}', lm).code).toBe('no-model-loaded');
    expect(classifyHttpError(401, '', lm).message).toMatch(/API token/);
    expect(classifyHttpError(401, '', { ...lm, kind: 'openai', name: 'OpenAI' }).message).toMatch(/API key/);
    expect(classifyHttpError(502, '<html><body>Bad gateway</body></html>', lm).message).toBe('LM Studio had an error (502): Bad gateway');
  });
  it('name network failures by cause', () => {
    expect(classifyNetworkError(new TypeError('net::ERR_CONNECTION_REFUSED'), lm).code).toBe('unreachable');
    expect(classifyNetworkError(new TypeError('net::ERR_NAME_NOT_RESOLVED'), lm).message).toMatch(/Tailscale/);
    expect(classifyNetworkError(new TypeError('net::ERR_CERT_AUTHORITY_INVALID'), lm).code).toBe('tls');
  });
  it('do not echo long or HTML error bodies', () => {
    expect(errorBodyText('x'.repeat(1000))).toHaveLength(300);
    expect(errorBodyText('<b>busy</b>')).toBe('busy');
  });
});

describe('parameters', () => {
  const messages = [
    { role: 'system' as const, content: 'sys' },
    { role: 'user' as const, content: 'hi' },
  ];
  const params = { temperature: 0.3, topP: 0.9, maxTokens: 100, stop: ['END'], seed: 1, repeatPenalty: 1.1 };
  it('map to each API’s own field names', () => {
    const openai = JSON.parse(buildChatRequest('openai', 'https://api.openai.com/v1', 'k', 'm', messages, { params }).body!);
    expect(openai).toMatchObject({ max_completion_tokens: 100, temperature: 0.3 });
    expect(openai.repeat_penalty).toBeUndefined();
    const anthropic = JSON.parse(buildChatRequest('anthropic', 'https://api.anthropic.com', 'k', 'm', messages, { params }).body!);
    expect(anthropic).toMatchObject({ max_tokens: 100, temperature: 0.3, stop_sequences: ['END'] });
    expect(anthropic.top_p).toBeUndefined();
    const gemini = JSON.parse(buildChatRequest('gemini', 'https://g', 'k', 'm', messages, { params }).body!);
    expect(gemini.generationConfig).toEqual({ temperature: 0.3, topP: 0.9, maxOutputTokens: 100, stopSequences: ['END'], seed: 1 });
  });
  it('keep the newest message even when it alone is over the limit', () => {
    const big = [{ role: 'user' as const, content: 'x'.repeat(100_000) }];
    expect(fitToContext(big, 1024, 256)).toEqual({ messages: big, dropped: 0 });
    expect(withSystemPrompt([{ role: 'user', content: 'a' }], 'Be brief')).toEqual([
      { role: 'system', content: 'Be brief' },
      { role: 'user', content: 'a' },
    ]);
  });
  it('read usage and reasoning from every streaming format', () => {
    expect(parseStreamData('anthropic', '{"type":"message_start","message":{"usage":{"input_tokens":20}}}')).toEqual({ usage: { promptTokens: 20 } });
    expect(parseStreamData('anthropic', '{"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":5}}')).toEqual({ usage: { completionTokens: 5 }, finishReason: 'end_turn' });
    expect(parseStreamData('gemini', '{"candidates":[{"content":{"parts":[{"text":"hm","thought":true},{"text":"ok"}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":3,"candidatesTokenCount":1}}')).toEqual({
      text: 'ok',
      reasoning: 'hm',
      usage: { promptTokens: 3, completionTokens: 1 },
      finishReason: 'stop',
    });
    expect(parseStreamData('openrouter', '{"choices":[{"delta":{"reasoning":"why"}}]}')).toEqual({ reasoning: 'why' });
  });
  it('read LM Studio’s model details and ignore what it does not send', () => {
    expect(parseLmStudioModels({ data: [{ id: 'a', state: 'loaded', quantization: 'Q8_0', max_context_length: 32768 }, { id: 'b', extra: 1 }, { nope: true }] })).toEqual([
      { id: 'a', loaded: true, quantization: 'Q8_0', maxContext: 32768 },
      { id: 'b' },
    ]);
    expect(parseLmStudioModels('<html>')).toEqual([]);
  });
});

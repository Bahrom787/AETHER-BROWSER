import { describe, expect, it } from 'vitest';
import { buildChatRequest, buildModelsRequest, parseModels, parseStreamData, SseParser, validateBaseUrl } from '../../src/main/ai/providers';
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

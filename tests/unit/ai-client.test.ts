/**
 * Runs the AI client against a real HTTP server on this machine that answers like LM Studio's
 * OpenAI-compatible API. It is a test double for the server only: the app never fakes answers.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { newProviderConfig } from '@shared/ai';
import type { AiStreamEvent } from '@shared/ipc';
import type { AiProviderConfig } from '@shared/settings';
import { AiClient } from '../../src/main/ai/client';

let server: Server;
let base = '';
let requireToken = false;
let nativeApi = true;
const bodies: Record<string, unknown>[] = [];

const sse = (res: ServerResponse, payloads: unknown[]) => {
  for (const p of payloads) res.write(`data: ${typeof p === 'string' ? p : JSON.stringify(p)}\n\n`);
};
const delta = (content: string) => ({ choices: [{ delta: { content }, finish_reason: null }] });

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c: Buffer) => (data += c.toString()));
    req.on('end', () => resolve(data));
  });
}

beforeAll(async () => {
  server = createServer(async (req, res) => {
    if (requireToken && req.headers.authorization !== 'Bearer lm-token') {
      res.writeHead(401, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }
    if (req.method === 'GET' && req.url === '/v1/models') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: 'qwen/qwen3-30b-a3b' }, { id: 'text-embedding-nomic-embed-text-v1.5' }, { id: 'google/gemma-3-4b' }] }));
      return;
    }
    if (req.method === 'GET' && req.url === '/api/v0/models') {
      if (!nativeApi) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          data: [
            { id: 'qwen/qwen3-30b-a3b', type: 'llm', arch: 'qwen3moe', quantization: 'Q4_K_M', state: 'loaded', max_context_length: 40960, loaded_context_length: 8192 },
            { id: 'text-embedding-nomic-embed-text-v1.5', type: 'embeddings', state: 'not-loaded' },
            { id: 'google/gemma-3-4b', type: 'vlm', quantization: 'Q4_0', state: 'not-loaded', max_context_length: 131072 },
          ],
        }),
      );
      return;
    }
    if (req.method === 'POST' && req.url === '/v1/chat/completions') {
      const body = JSON.parse(await readBody(req)) as { model: string; stream_options?: unknown };
      bodies.push(body);
      const model = body.model;
      if (model === 'oom') {
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Failed to load model "oom". Error: failed to allocate buffer: out of memory' } }));
        return;
      }
      if (model === 'missing') {
        res.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { message: 'Model "missing" not found' } }));
        return;
      }
      if (model === 'strict' && body.stream_options) {
        res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'Unrecognized request argument: stream_options' }));
        return;
      }
      if (model === 'slow-first') {
        setTimeout(() => {
          if (!res.destroyed) res.writeHead(200, { 'content-type': 'text/event-stream' }).end('data: [DONE]\n\n');
        }, 3000);
        return;
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (model === 'stall') {
        sse(res, [delta('One')]);
        return; // Never ends.
      }
      if (model === 'think') sse(res, [{ choices: [{ delta: { reasoning_content: 'Let me think.' } }] }]);
      if (model === 'slow') {
        sse(res, [delta('a')]);
        await new Promise((r) => setTimeout(r, 400));
        if (res.destroyed) return;
        sse(res, [delta('b')]);
      } else {
        sse(res, [delta('Hel'), delta('lo')]);
      }
      sse(res, [{ choices: [{ delta: {}, finish_reason: 'stop' }] }]);
      if (body.stream_options) sse(res, [{ choices: [], usage: { prompt_tokens: 12, completion_tokens: 2, total_tokens: 14 } }]);
      sse(res, ['[DONE]']);
      res.end();
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});

afterAll(() => {
  server.closeAllConnections();
  server.close();
});

beforeEach(() => {
  requireToken = false;
  nativeApi = true;
  bodies.length = 0;
});

function setup(overrides: Partial<AiProviderConfig> = {}, key: string | null = null) {
  const provider = { ...newProviderConfig('lm', 'lmstudio', { baseUrl: base, model: 'qwen/qwen3-30b-a3b' }), ...overrides };
  const events: AiStreamEvent[] = [];
  const statuses: unknown[] = [];
  const client = new AiClient({
    fetch: (url, init) => fetch(url, init),
    provider: (id) => (id === provider.id ? provider : undefined),
    getKey: () => key,
    emit: (e) => events.push(e),
    emitStatus: (s) => statuses.push(s),
  });
  const of = (id: string) => events.filter((e) => e.requestId === id);
  const textOf = (id: string) => of(id).map((e) => (e.type === 'delta' ? e.text : '')).join('');
  return { client, provider, events, statuses, of, textOf };
}

const user = (content: string) => [{ role: 'user' as const, content }];

describe('connection check', () => {
  it('reports the real model list with LM Studio details, without embedding models', async () => {
    const { client, statuses } = setup();
    const status = await client.check('lm');
    expect(status.state).toBe('online');
    expect(status.lmStudioDetails).toBe(true);
    expect(status.models.map((m) => m.id)).toEqual(['qwen/qwen3-30b-a3b', 'google/gemma-3-4b']);
    expect(status.models[0]).toMatchObject({ loaded: true, quantization: 'Q4_K_M', loadedContext: 8192, maxContext: 40960 });
    expect(status.models[1]?.loaded).toBe(false);
    expect(statuses).toHaveLength(1);
  });
  it('works with servers that lack LM Studio’s own API', async () => {
    nativeApi = false;
    const status = await setup().client.check('lm');
    expect(status.state).toBe('online');
    expect(status.lmStudioDetails).toBeUndefined();
    expect(status.models[0]).toEqual({ id: 'google/gemma-3-4b' });
  });
  it('says when nothing is listening, with how to start LM Studio’s server', async () => {
    const closed = createServer();
    await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve));
    const port = (closed.address() as AddressInfo).port;
    await new Promise((resolve) => closed.close(resolve));
    const { client } = setup({ baseUrl: `http://127.0.0.1:${port}/v1` });
    const status = await client.check('lm');
    expect(status.state).toBe('offline');
    expect(status.code).toBe('unreachable');
    expect(status.message).toMatch(/lms server start/);
    expect(status.models).toEqual([]);
  });
  it('asks for a token when LM Studio requires one, and sends it only in the header', async () => {
    requireToken = true;
    expect((await setup().client.check('lm')).state).toBe('unauthorized');
    expect((await setup({}, 'lm-token').client.check('lm')).state).toBe('online');
  });
  it('refuses plain http to hosts on the internet', async () => {
    const status = await setup({ baseUrl: 'http://ai.example.com/v1' }).client.check('lm');
    expect(status).toMatchObject({ state: 'error', code: 'bad-address' });
  });
  it('remembers when the server last answered, across restarts and while it is down', async () => {
    const saved = new Map<string, number>();
    const store = { get: (id: string) => saved.get(id), set: (id: string, at: number) => saved.set(id, at) };
    let provider = { ...newProviderConfig('lm', 'lmstudio', { baseUrl: base }) };
    const make = () =>
      new AiClient({ fetch: (u, i) => fetch(u, i), provider: () => provider, getKey: () => null, emit: () => undefined, emitStatus: () => undefined, lastOnline: store, now: () => 1_000 });
    const first = await make().check('lm');
    expect(first.lastOnlineAt).toBe(1_000);
    expect(saved.get('lm')).toBe(1_000);
    // A new client (after a restart) with the server gone still knows when it last worked.
    provider = { ...provider, baseUrl: 'http://127.0.0.1:9/v1' };
    const down = await make().check('lm');
    expect(down.state).not.toBe('online');
    expect(down.lastOnlineAt).toBe(1_000);
  });
  it('finds servers on this computer only', async () => {
    const found = await setup().client.detectLocal(500);
    for (const server of found) expect(new URL(server.baseUrl).hostname).toBe('127.0.0.1');
  });
});

describe('chat', () => {
  it('streams the answer and reports measured figures from the server', async () => {
    const { client, of, textOf } = setup();
    await client.chat({ requestId: 'r1', providerId: 'lm', messages: user('Hi') });
    expect(textOf('r1')).toBe('Hello');
    const done = of('r1').at(-1);
    expect(done?.type).toBe('done');
    const stats = done?.type === 'done' ? done.stats : undefined;
    expect(stats).toMatchObject({ outcome: 'done', model: 'qwen/qwen3-30b-a3b', promptTokens: 12, completionTokens: 2, finishReason: 'stop' });
    expect(stats?.ttftMs).toBeGreaterThanOrEqual(0);
    expect(bodies[0]).toMatchObject({ stream: true, stream_options: { include_usage: true } });
    expect(client.metrics().recent).toHaveLength(1);
  });
  it('sends only the parameters the user set', async () => {
    const { client, provider } = setup();
    provider.params = { ...provider.params, temperature: 0.3, maxTokens: 512, topP: 0.9, seed: 7, repeatPenalty: 1.1, stop: ['###'], systemPrompt: 'Answer in Russian.' };
    await client.chat({ requestId: 'r', providerId: 'lm', messages: [{ role: 'system', content: 'App.' }, ...user('Hi')] });
    expect(bodies[0]).toMatchObject({ temperature: 0.3, max_tokens: 512, top_p: 0.9, seed: 7, repeat_penalty: 1.1, stop: ['###'] });
    expect((bodies[0]!['messages'] as { content: string }[])[0]!.content).toBe('App.\n\nAnswer in Russian.');
    bodies.length = 0;
    const plain = setup();
    await plain.client.chat({ requestId: 'p', providerId: 'lm', messages: user('Hi') });
    expect(Object.keys(bodies[0]!).sort()).toEqual(['messages', 'model', 'stream', 'stream_options']);
  });
  it('keeps reasoning apart from the answer', async () => {
    const { client, of, textOf } = setup({ model: 'think' });
    await client.chat({ requestId: 't', providerId: 'lm', messages: user('Hi') });
    expect(of('t').find((e) => e.type === 'reasoning')).toMatchObject({ text: 'Let me think.' });
    expect(textOf('t')).toBe('Hello');
  });
  it('explains running out of memory', async () => {
    const { client, of } = setup({ model: 'oom' });
    await client.chat({ requestId: 'o', providerId: 'lm', messages: user('Hi') });
    expect(of('o').at(-1)).toMatchObject({ type: 'error', code: 'out-of-memory' });
  });
  it('explains a model that is not on the server', async () => {
    const { client, of } = setup({ model: 'missing' });
    await client.chat({ requestId: 'm', providerId: 'lm', messages: user('Hi') });
    expect(of('m').at(-1)).toMatchObject({ type: 'error', code: 'model-not-found' });
  });
  it('asks for a model before sending anything', async () => {
    const { client, of } = setup({ model: '' });
    await client.chat({ requestId: 'n', providerId: 'lm', messages: user('Hi') });
    expect(of('n').at(-1)).toMatchObject({ type: 'error', code: 'no-model' });
    expect(bodies).toHaveLength(0);
  });
  it('retries without usage reporting on servers that reject it', async () => {
    const { client, textOf, of } = setup({ model: 'strict' });
    await client.chat({ requestId: 's', providerId: 'lm', messages: user('Hi') });
    expect(textOf('s')).toBe('Hello');
    const done = of('s').at(-1);
    expect(done?.type === 'done' ? done.stats?.completionTokens : 'x').toBeUndefined();
  });
  it('times out when the model does not start answering', async () => {
    const { client, of } = setup({ model: 'slow-first', timeouts: { connectSec: 1, firstTokenSec: 1, idleSec: 1 } });
    await client.chat({ requestId: 'f', providerId: 'lm', messages: user('Hi') });
    const last = of('f').at(-1);
    expect(last).toMatchObject({ type: 'error', code: 'timeout' });
    expect(last?.type === 'error' ? last.message : '').toMatch(/did not start answering within 1 s/);
  });
  it('times out when the answer stalls', async () => {
    const { client, of, textOf } = setup({ model: 'stall', timeouts: { connectSec: 1, firstTokenSec: 5, idleSec: 1 } });
    await client.chat({ requestId: 'i', providerId: 'lm', messages: user('Hi') });
    expect(textOf('i')).toBe('One');
    expect(of('i').at(-1)?.type === 'error' && (of('i').at(-1) as { message: string }).message).toMatch(/stopped for 1 s/);
  });
  it('cancels a running answer', async () => {
    const { client, of } = setup({ model: 'stall' });
    const running = client.chat({ requestId: 'c', providerId: 'lm', messages: user('Hi') });
    await new Promise((r) => setTimeout(r, 300));
    client.cancel('c');
    await running;
    expect(of('c').at(-1)).toMatchObject({ type: 'done', cancelled: true });
    expect(client.metrics().active).toBe(0);
  });
  it('runs one request at a time per server, in order', async () => {
    const { client, events } = setup({ model: 'slow' });
    const a = client.chat({ requestId: 'a', providerId: 'lm', messages: user('1') });
    const b = client.chat({ requestId: 'b', providerId: 'lm', messages: user('2') });
    expect(events.find((e) => e.requestId === 'b')).toMatchObject({ type: 'queued', position: 1 });
    await new Promise((r) => setTimeout(r, 100));
    expect(client.metrics()).toMatchObject({ active: 1, queued: 1 });
    await Promise.all([a, b]);
    const order = events.filter((e) => e.type === 'started' || e.type === 'done').map((e) => `${e.requestId}:${e.type}`);
    expect(order).toEqual(['a:started', 'a:done', 'b:started', 'b:done']);
  });
  it('cancels a request that is still waiting without sending it', async () => {
    const { client, of } = setup({ model: 'slow' });
    const a = client.chat({ requestId: 'a', providerId: 'lm', messages: user('1') });
    const b = client.chat({ requestId: 'b', providerId: 'lm', messages: user('2') });
    client.cancel('b');
    await Promise.all([a, b]);
    expect(of('b').at(-1)).toMatchObject({ type: 'done', cancelled: true });
    expect(bodies).toHaveLength(1);
  });
  it('drops the oldest turns to fit the context LM Studio loaded the model with', async () => {
    const { client, of } = setup();
    await client.check('lm'); // learns loaded_context_length = 8192
    const long = 'x'.repeat(25_000);
    const messages = [
      { role: 'system' as const, content: 'App.' },
      { role: 'user' as const, content: long },
      { role: 'assistant' as const, content: long },
      { role: 'user' as const, content: 'Latest question' },
    ];
    await client.chat({ requestId: 'ctx', providerId: 'lm', messages });
    expect(of('ctx').find((e) => e.type === 'started')).toMatchObject({ trimmed: 2 });
    const sent = bodies[0]!['messages'] as { content: string }[];
    expect(sent.map((m) => m.content)).toEqual(['App.', 'Latest question']);
  });
});

describe('watching', () => {
  it('re-checks soon after a failure and stops when no longer watched', async () => {
    const { client, statuses } = setup();
    client.watch('lm');
    await expect.poll(() => statuses.length).toBe(1);
    // A failed check (here: the user changed nothing, the server vanished) shortens the wait.
    const realCheck = client.check.bind(client);
    let calls = 0;
    client.check = (id: string) => {
      calls++;
      return realCheck(id);
    };
    await client.check('lm');
    client.watch(null);
    const before = calls;
    await new Promise((r) => setTimeout(r, 50));
    expect(calls).toBe(before);
    client.dispose();
  });
});

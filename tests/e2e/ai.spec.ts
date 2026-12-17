/**
 * The assistant panel against a stand-in for LM Studio's server, started by this test on
 * 127.0.0.1. It checks the real path: settings → main process → HTTP → streamed answer → panel.
 * The stand-in exists only in the test; the app never shows an answer no server sent.
 */
import { expect, test } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { launch, type Launched } from './helpers';

let ctx: Launched;
let server: Server;
let base = '';
let up = true;
const received: { model: string; messages: { role: string; content: string }[] }[] = [];

test.beforeAll(async () => {
  server = createServer((req, res) => {
    if (!up) {
      req.socket.destroy();
      return;
    }
    if (req.method === 'GET' && req.url === '/v1/models') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: [{ id: 'qwen/qwen3-30b-a3b' }] }));
      return;
    }
    if (req.method === 'GET' && req.url === '/api/v0/models') {
      res
        .writeHead(200, { 'content-type': 'application/json' })
        .end(JSON.stringify({ data: [{ id: 'qwen/qwen3-30b-a3b', type: 'llm', quantization: 'Q4_K_M', state: 'loaded', loaded_context_length: 8192 }] }));
      return;
    }
    if (req.method === 'POST' && req.url === '/v1/chat/completions') {
      let body = '';
      req.on('data', (c: Buffer) => (body += c.toString()));
      req.on('end', () => {
        received.push(JSON.parse(body));
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        const send = (p: unknown) => res.write(`data: ${JSON.stringify(p)}\n\n`);
        send({ choices: [{ delta: { content: '<think>The user greets me.</think>' } }] });
        send({ choices: [{ delta: { content: 'Hello from ' } }] });
        send({ choices: [{ delta: { content: 'the test server.' } }] });
        send({ choices: [], usage: { prompt_tokens: 30, completion_tokens: 6 } });
        res.end('data: [DONE]\n\n');
      });
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  ctx = await launch();
});

test.afterAll(async () => {
  await ctx?.close();
  server.closeAllConnections();
  server.close();
});

type Bridge = { invoke: (channel: string, ...args: unknown[]) => Promise<unknown> };
async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  return (await ctx.ui.evaluate(
    async ([c, a]) => (globalThis as unknown as { aether: Bridge }).aether.invoke(c as string, ...(a as unknown[])),
    [channel, args] as const,
  )) as T;
}

test('the assistant connects to LM Studio, picks the loaded model and streams an answer', async () => {
  const settings = await call<{ ai: Record<string, unknown> }>('settings:get');
  // A provider with no model yet: the panel must take the model id from the server.
  await call('settings:replaceSection', 'ai', {
    ...settings.ai,
    providers: [
      {
        id: 'lm',
        kind: 'lmstudio',
        name: 'LM Studio',
        baseUrl: base,
        model: '',
        params: { temperature: 0.3, maxTokens: null, topP: null, contextLength: null, systemPrompt: '', stop: [], seed: null, repeatPenalty: null },
        timeouts: { connectSec: 5, firstTokenSec: 30, idleSec: 30 },
      },
    ],
    activeProviderId: 'lm',
  });
  await call('command:run', 'ai.toggle');
  const status = ctx.ui.getByRole('status', { name: 'Connection status' });
  await expect(status).toContainText('Connected · 1 model');
  await expect(ctx.ui.getByRole('combobox', { name: 'Model' })).toHaveValue('qwen/qwen3-30b-a3b');
  await expect(ctx.ui.getByRole('combobox', { name: 'Model' })).toContainText('Q4_K_M, loaded');
  await expect.poll(async () => (await call<{ ai: { providers: { model: string }[] } }>('settings:get')).ai.providers[0]?.model).toBe('qwen/qwen3-30b-a3b');

  const box = ctx.ui.getByRole('textbox', { name: 'Message' });
  await box.fill('Hi');
  await box.press('Enter');
  const answer = ctx.ui.getByTestId('ai-answer').last();
  await expect(answer).toHaveText('Hello from the test server.');
  // The reasoning is folded away, and the figures are the ones the server reported.
  await expect(ctx.ui.getByText('Reasoning')).toBeVisible();
  await expect(ctx.ui.getByTestId('ai-stats').last()).toContainText('6 tokens');
  expect(received[0]).toMatchObject({ model: 'qwen/qwen3-30b-a3b', temperature: 0.3, stream: true });

  // A follow-up sends the earlier answer without its reasoning.
  await box.fill('And?');
  await box.press('Enter');
  await expect(ctx.ui.getByTestId('ai-answer')).toHaveCount(2);
  await expect.poll(() => received.length).toBe(2);
  const history = received[1]!.messages.map((m) => m.content);
  expect(history).toContain('Hello from the test server.');
  expect(history.join('\n')).not.toContain('The user greets me');
});

test('the assistant says when the server is gone and reconnects when it is back', async () => {
  up = false;
  await call('ai:check', 'lm');
  const status = ctx.ui.getByRole('status', { name: 'Connection status' });
  await expect(status).toContainText('Not reachable');
  await expect(ctx.ui.getByRole('alert')).toContainText('lms server start');
  up = true;
  // The panel re-checks by itself a few seconds after a failure.
  await expect(status).toContainText('Connected', { timeout: 15_000 });
  await expect(ctx.ui.getByRole('alert')).toHaveCount(0);
});

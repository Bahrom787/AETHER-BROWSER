/**
 * Dev Studio (stage 5) against a page served by this test on 127.0.0.1: SEO and Open Graph
 * tags, console errors, palette, performance figures, visual comparison, responsive design
 * mode, several sizes side by side, and "Explain with AI", which only fills the composer.
 */
import { expect, test } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { launch, type Launched } from './helpers';

let ctx: Launched;
let server: Server;
let pageUrl = '';

const PAGE = `<!doctype html><html lang="en"><head><title>Studio page</title>
<meta name="description" content="A test page">
<meta property="og:title" content="Shared title">
<meta property="og:site_name" content="Test site">
<meta name="twitter:card" content="summary">
<link rel="canonical" href="https://example.com/studio">
<style>body{margin:0;background:#102030;color:#f0e0d0;font:16px sans-serif} .box{background:#ff0080;width:200px;height:120px}</style>
</head><body><h1>Studio</h1><div class="box"></div><p>Text</p>
<script>console.error('Widget failed: undefined is not a function'); console.warn('Deprecated API');</script>
</body></html>`;

test.beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/studio') {
      res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE);
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  pageUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/studio`;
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

interface TabLite {
  id: string;
  url: string;
  loading: boolean;
  emulation: { width: number; zoom?: number } | null;
}
const tabs = async () => (await call<{ tabs: TabLite[]; splits?: unknown[] }>('state:get')).tabs;

test('page tools read tags, console errors, colours, speed and changes', async () => {
  const id = await call<string>('tab:create', { url: pageUrl, activate: true });
  await expect.poll(async () => (await tabs()).find((t) => t.id === id)?.loading, { timeout: 15_000 }).toBe(false);

  const info = await call<{ meta: { canonical: string; social: { key: string; value: string }[] } }>('dev:pageInfo', id);
  expect(info.meta.canonical).toBe('https://example.com/studio');
  expect(info.meta.social).toEqual(expect.arrayContaining([{ key: 'og:title', value: 'Shared title' }, { key: 'twitter:card', value: 'summary' }]));

  await expect
    .poll(async () => (await call<{ level: string; message: string }[]>('dev:console', id)).map((e) => `${e.level}:${e.message}`))
    .toEqual(['error:Widget failed: undefined is not a function', 'warning:Deprecated API']);

  const palette = await call<{ color: string }[]>('dev:palette', id);
  expect(palette.map((c) => c.color)).toEqual(expect.arrayContaining(['#102030', '#ff0080']));

  const perf = await call<{ domNodes: number; cls: number }>('dev:performance', id);
  expect(perf.domNodes).toBeGreaterThan(5);
  expect(perf.cls).toBeGreaterThanOrEqual(0);

  const before = await call<{ width: number }>('dev:baseline', id);
  expect(before.width).toBeGreaterThan(0);
  expect((await call<{ changedPixels: number }>('dev:compare', id)).changedPixels).toBe(0);
  const key = await call<string>('dev:insertCss', id, '.box{background:#00ff00 !important}');
  await expect.poll(async () => (await call<{ changedPixels: number }>('dev:compare', id)).changedPixels).toBeGreaterThan(1000);
  await call('dev:removeCss', id, key);

  await call('dev:clearConsole', id);
  expect(await call('dev:console', id)).toEqual([]);
});

test('responsive design mode shrinks a wide screen to fit, and sizes can sit side by side', async () => {
  const id = (await tabs()).find((t) => t.url === pageUrl)!.id;
  await call('dev:emulate', id, { width: 3000, height: 2000, scale: 1, mobile: false, fit: true });
  await expect.poll(async () => (await tabs()).find((t) => t.id === id)?.emulation?.zoom ?? 1).toBeLessThan(1);
  await call('dev:emulate', id, null);
  await expect.poll(async () => (await tabs()).find((t) => t.id === id)?.emulation).toBeNull();

  const copies = await call<string[]>('dev:multiView', id, [
    { width: 390, height: 844, scale: 3, mobile: true },
    { width: 1440, height: 900, scale: 1, mobile: false },
  ]);
  expect(copies).toHaveLength(1);
  const all = await tabs();
  expect(all.find((t) => t.id === copies[0])?.url).toBe(pageUrl);
  expect(all.find((t) => t.id === id)?.emulation).toMatchObject({ width: 390 });
  expect(all.find((t) => t.id === copies[0])?.emulation).toMatchObject({ width: 1440 });
});

test('the console list can be explained with AI, which only fills the composer', async () => {
  // A configured connection (not reachable; nothing is sent in this test).
  const settings = await call<{ ai: Record<string, unknown> }>('settings:get');
  await call('settings:replaceSection', 'ai', {
    ...settings.ai,
    providers: [
      {
        id: 'local',
        kind: 'openai-compatible',
        name: 'Test server',
        baseUrl: 'http://127.0.0.1:9/v1',
        model: 'test-model',
        params: { temperature: 0.7, maxTokens: null, topP: null, contextLength: null, systemPrompt: '', stop: [], seed: null, repeatPenalty: null },
        timeouts: { connectSec: 5, firstTokenSec: 30, idleSec: 30 },
      },
    ],
    activeProviderId: 'local',
  });
  const id = (await tabs()).find((t) => t.url === pageUrl)!.id;
  await call('dev:emulate', id, null);
  await call('tab:activate', id);
  await call('tab:reload', id, false);
  await expect.poll(async () => (await call<unknown[]>('dev:console', id)).length).toBe(2);
  await call('command:run', 'devmode.toggle');
  await expect(ctx.ui.getByText('Dev Studio', { exact: true })).toBeVisible();
  await ctx.ui.getByRole('tab', { name: 'Console' }).click();
  await expect(ctx.ui.getByTestId('console-list')).toContainText('Widget failed');
  await ctx.ui.getByRole('button', { name: 'Explain with AI' }).click();
  await expect(ctx.ui.getByRole('textbox', { name: 'Message' })).toHaveValue('Explain these errors or findings, what most likely causes them, and how to fix them.');
  await expect(ctx.ui.getByTestId('context-preview')).toContainText('Console errors from 127.0.0.1');
  await expect(ctx.ui.getByTestId('context-preview')).toContainText('Widget failed');
  await expect(ctx.ui.getByTestId('context-preview')).not.toContainText('Deprecated API');
});

/**
 * Reader mode (stage 5) on pages served by this test on 127.0.0.1: extraction without page
 * scripts or markup, contents, search, typography, saving for offline reading with notes, the
 * assistant (which only fills the composer), and the robots "noarchive" rule.
 */
import { expect, test } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { launch, tabPage, type Launched } from './helpers';

let ctx: Launched;
let server: Server;
let base = '';

const para = (n: number) => `<p>Paragraph ${n} talks about lighthouses, tides and the people who kept the lamps burning through long winter nights on the northern coast.</p>`;
const ARTICLE = `<!doctype html><html lang="en"><head><title>Lighthouse keepers</title><meta name="author" content="A. Writer"></head><body>
<nav><a href="/">Home</a> <a href="/about">About</a></nav>
<article><h1>Lighthouse keepers</h1>
<h2>Early years</h2>${para(1)}${para(2)}${para(3)}
<h2>The lamps</h2>${para(4)}<p>Read <a href="https://example.org/lamps">more about lamps</a> or <a href="javascript:alert(1)">this</a>.</p>${para(5)}
<script>var note = 'script text should not appear';</script>
<h2>Today</h2>${para(6)}${para(7)}<p onclick="alert(1)" style="color:red">Styled lighthouses paragraph.</p>
</article><footer>Copyright</footer></body></html>`;
const NOARCHIVE = ARTICLE.replace('<meta name="author"', '<meta name="robots" content="noarchive"><meta name="author"').replace('Lighthouse keepers</title>', 'Kept private</title>');

test.beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/article' || req.url === '/private') {
      res.writeHead(200, { 'content-type': 'text/html' }).end(req.url === '/article' ? ARTICLE : NOARCHIVE);
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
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
const tabs = async () => (await call<{ tabs: { id: string; url: string; loading: boolean }[] }>('state:get')).tabs;

async function openLoaded(url: string): Promise<string> {
  const id = await call<string>('tab:create', { url, activate: true });
  await expect.poll(async () => (await tabs()).find((t) => t.id === id)?.loading, { timeout: 15_000 }).toBe(false);
  return id;
}

test('an article opens in reader mode with contents, search and typography', async () => {
  const id = await openLoaded(`${base}/article`);
  const opened = await call<{ ok: boolean; id: string }>('reader:open', id);
  expect(opened.ok).toBe(true);
  const page = await tabPage(ctx.app, 'aether://reader/');
  const body = page.getByTestId('reader-body');
  await expect(body).toContainText('Paragraph 7 talks about lighthouses');
  await expect(page.locator('.reader-title')).toHaveText('Lighthouse keepers');
  await expect(page).toHaveTitle('Lighthouse keepers');
  // Navigation and footer are left out; scripts, handlers and styles never reach the page.
  await expect(body).not.toContainText('Copyright');
  await expect(body).not.toContainText('script text should not appear');
  expect(await body.locator('[onclick], [style], script').count()).toBe(0);
  await expect(body.getByRole('link', { name: 'more about lamps' })).toHaveAttribute('href', 'https://example.org/lamps');
  await expect(body.getByRole('link', { name: 'this' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Contents' }).click();
  await expect(page.getByTestId('reader-toc').getByRole('link')).toHaveText(['Early years', 'The lamps', 'Today']);

  await page.getByRole('textbox', { name: 'Search in article' }).fill('lighthouses');
  await expect(page.locator('.reader-count')).toHaveText('1/8');
  await page.getByRole('textbox', { name: 'Search in article' }).press('Enter');
  await expect(page.locator('.reader-count')).toHaveText('2/8');

  await page.getByRole('button', { name: 'Text and colours' }).click();
  await page.getByRole('radio', { name: 'Sepia' }).click();
  await page.getByRole('radio', { name: 'Sans' }).click();
  await expect.poll(async () => (await call<{ reader: { theme: string; font: string } }>('settings:get')).reader).toMatchObject({ theme: 'sepia', font: 'sans' });
  await expect(page.locator('.reader-root')).toHaveCSS('background-color', 'rgb(244, 236, 216)');
});

test('a saved article keeps its notes and stays in the reading list', async () => {
  const page = await tabPage(ctx.app, 'aether://reader/?id=');
  await page.getByRole('button', { name: 'Notes' }).click();
  await page.getByRole('textbox', { name: 'Notes' }).fill('Check the 1890 records');
  await page.getByRole('button', { name: 'Save offline' }).click();
  await expect(page.getByRole('status')).toContainText('Saved for offline reading');
  await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible();
  await page.waitForTimeout(700); // notes are written half a second after typing stops
  await page.goto('aether://reader/');
  await expect(page.getByTestId('reading-list')).toContainText('Lighthouse keepers');
  await expect(page.getByTestId('reading-list')).toContainText('notes');
  await page.getByTestId('reading-list').getByText('Lighthouse keepers').click();
  await expect(page.getByTestId('reader-body')).toContainText('Paragraph 1');
  await page.getByRole('button', { name: 'Notes' }).click();
  await expect(page.getByRole('textbox', { name: 'Notes' })).toHaveValue('Check the 1890 records');
});

test('the assistant gets the article only after the user presses Send', async () => {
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
  const page = await tabPage(ctx.app, 'aether://reader/?id=');
  await page.getByRole('button', { name: 'Ask AI' }).click();
  await page.getByRole('menuitem', { name: 'Summarize' }).click();
  await expect(ctx.ui.getByRole('textbox', { name: 'Message' })).toHaveValue('Summarize this article.');
  await expect(ctx.ui.getByTestId('context-preview')).toContainText('Article “Lighthouse keepers” from 127.0.0.1');
  await expect(ctx.ui.getByTestId('context-preview')).toContainText('Paragraph 4');
});

test('reader mode leaves back to the page, and noarchive pages cannot be saved', async () => {
  await call('command:run', 'reader.toggle');
  await expect.poll(async () => (await tabs()).some((t) => t.url === `${base}/article`)).toBe(true);

  const id = await openLoaded(`${base}/private`);
  expect((await call<{ ok: boolean }>('reader:open', id)).ok).toBe(true);
  await expect.poll(async () => (await tabs()).find((t) => t.id === id)?.url ?? '').toMatch(/^aether:\/\/reader\/\?id=/);
  const url = (await tabs()).find((t) => t.id === id)!.url;
  const reader = await tabPage(ctx.app, url);
  await expect(reader.getByRole('button', { name: 'Save offline' })).toBeDisabled();

  // A page with no article says so instead of opening an empty reader.
  const blank = await openLoaded(`${base}/missing`);
  expect(await call('reader:open', blank)).toEqual({ ok: false, reason: 'No article was found on this page.' });
});

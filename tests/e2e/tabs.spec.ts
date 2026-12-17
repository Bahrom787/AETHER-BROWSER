/**
 * Tab lifecycle: closing and reopening, sleeping and waking, zoom, mute and crash recovery.
 * Each test reproduces a problem found in the audit of TabManager (see CHANGELOG).
 */
import { expect, test } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { launch, type Launched } from './helpers';

let ctx: Launched;
let server: Server;
let base = '';

type Bridge = { invoke: (channel: string, ...args: unknown[]) => Promise<unknown> };
type Tab = { id: string; url: string; sleeping: boolean; crashed: boolean; loading: boolean; muted: boolean; zoom: number; canGoBack: boolean; title: string };
type Snap = { tabs: Tab[] };

async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  return (await ctx.ui.evaluate(
    async ([c, a]) => (globalThis as unknown as { aether: Bridge }).aether.invoke(c as string, ...(a as unknown[])),
    [channel, args] as const,
  )) as T;
}

async function tabState(id: string): Promise<Tab | undefined> {
  return (await call<Snap>('state:get')).tabs.find((t) => t.id === id);
}

/** Runs in the main process: facts about the live WebContents showing the given URL. */
async function liveContents(urlPrefix: string): Promise<{ count: number; muted: boolean | null; zoom: number | null; entries: number }> {
  return ctx.app.evaluate(({ webContents }, prefix) => {
    const all = webContents.getAllWebContents().filter((wc) => !wc.isDestroyed() && wc.getURL().startsWith(prefix));
    const wc = all[0];
    return {
      count: all.length,
      muted: wc ? wc.isAudioMuted() : null,
      zoom: wc ? wc.getZoomFactor() : null,
      entries: wc ? wc.navigationHistory.length() : 0,
    };
  }, urlPrefix);
}

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const name = (req.url ?? '/').replace(/[^a-z0-9]/gi, '') || 'root';
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><title>${name}</title><h1>${name}</h1>`);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  ctx = await launch();
});

test.afterAll(async () => {
  await ctx?.close();
  server?.close();
});

async function openAndWait(url: string, activate = true): Promise<string> {
  const id = await call<string>('tab:create', { url, activate });
  await expect.poll(async () => (await tabState(id))?.url).toBe(url);
  await expect.poll(async () => (await tabState(id))?.loading).toBe(false);
  return id;
}

test('a closed tab comes back with its back and forward history', async () => {
  const first = `${base}/closeA`;
  const second = `${base}/closeB`;
  const id = await openAndWait(first);
  await call('tab:navigate', id, second);
  await expect.poll(async () => (await tabState(id))?.canGoBack).toBe(true);
  await call('tab:close', id);
  await expect.poll(async () => await tabState(id)).toBeUndefined();

  const reopened = await call<string>('tab:reopenClosed');
  expect(reopened).toBeTruthy();
  await expect.poll(async () => (await tabState(reopened))?.url).toBe(second);
  await expect.poll(async () => (await tabState(reopened))?.canGoBack).toBe(true);
  const history = await call<{ entries: { url: string }[] }>('tab:history', reopened);
  expect(history.entries.map((e) => e.url)).toEqual([first, second]);
  await call('tab:close', reopened);
});

test('a muted tab is still muted after it sleeps and wakes', async () => {
  const url = `${base}/muteSleep`;
  const id = await openAndWait(url, false);
  await call('tab:mute', id, true);
  expect((await liveContents(url)).muted).toBe(true);
  expect(await call<boolean>('tab:sleep', id)).toBe(true);
  await expect.poll(async () => (await tabState(id))?.sleeping).toBe(true);
  await expect.poll(async () => (await liveContents(url)).count).toBe(0);

  await call('tab:activate', id);
  await expect.poll(async () => (await tabState(id))?.sleeping).toBe(false);
  await expect.poll(async () => (await liveContents(url)).count).toBe(1);
  expect((await tabState(id))?.muted).toBe(true);
  expect((await liveContents(url)).muted).toBe(true);
  await call('tab:close', id);
});

test('page zoom survives sleeping and waking', async () => {
  const url = `${base}/zoomSleep`;
  const id = await openAndWait(url, false);
  await call('tab:zoom', id, 1.5);
  await expect.poll(async () => (await liveContents(url)).zoom).toBeCloseTo(1.5);
  expect(await call<boolean>('tab:sleep', id)).toBe(true);
  await expect.poll(async () => (await liveContents(url)).count).toBe(0);

  await call('tab:activate', id);
  await expect.poll(async () => (await tabState(id))?.loading).toBe(false);
  await expect.poll(async () => (await liveContents(url)).zoom).toBeCloseTo(1.5);
  expect((await tabState(id))?.zoom).toBeCloseTo(1.5);
  await call('tab:zoom', id, 'reset');
  await call('tab:close', id);
});

test('a crashed tab reloads into a working page that keeps its history', async () => {
  const first = `${base}/crashA`;
  const second = `${base}/crashB`;
  const id = await openAndWait(first);
  await call('tab:navigate', id, second);
  await expect.poll(async () => (await tabState(id))?.canGoBack).toBe(true);

  await ctx.app.evaluate(({ webContents }, prefix) => {
    webContents.getAllWebContents().find((wc) => wc.getURL().startsWith(prefix))?.forcefullyCrashRenderer();
  }, second);
  await expect.poll(async () => (await tabState(id))?.crashed).toBe(true);

  await call('tab:reload', id, false);
  await expect.poll(async () => (await tabState(id))?.crashed).toBe(false);
  await expect.poll(async () => (await liveContents(second)).count).toBe(1);
  // The old, crashed page is torn down after the new one exists. That must not put the
  // recovered tab to sleep or detach its new view.
  await new Promise((r) => setTimeout(r, 1500));
  const after = await tabState(id);
  expect(after?.sleeping).toBe(false);
  expect(after?.crashed).toBe(false);
  expect((await liveContents(second)).count).toBe(1);
  const history = await call<{ entries: { url: string }[] }>('tab:history', id);
  expect(history.entries.map((e) => e.url)).toEqual([first, second]);
  await call('tab:close', id);
});

test('the palette searches the text of open tabs on request and shows a preview of the tab', async () => {
  const a = await call<string>('tab:create', { url: `${base}/quarterlyreport`, activate: true });
  const b = await call<string>('tab:create', { url: `${base}/other`, activate: true });
  await expect.poll(async () => (await tabState(a))?.loading, { timeout: 15_000 }).toBe(false);
  await expect.poll(async () => (await tabState(b))?.loading, { timeout: 15_000 }).toBe(false);
  await call('command:run', 'palette.open');
  const input = ctx.ui.getByLabel('Command palette search');
  await input.fill('quarterlyreport');
  // Titles match by name; the text search runs only when asked.
  const searchItem = ctx.ui.getByRole('option', { name: /Search the text of open tabs for “quarterlyreport”/ });
  await expect(searchItem).toBeVisible();
  await expect(ctx.ui.getByRole('option', { name: /1 match/ })).toHaveCount(0);
  await searchItem.click();
  await expect(input).toBeVisible();
  const hit = ctx.ui.getByRole('option', { name: /1 match · quarterlyreport/ });
  await expect(hit).toBeVisible();
  // The hovered result shows a preview card of its tab.
  await hit.hover();
  await expect(ctx.ui.getByTestId('tab-preview')).toContainText('quarterlyreport');
  await hit.click();
  await expect(input).toBeHidden();
  await expect.poll(async () => (await call<{ activeTabs: Record<string, string>; activeWorkspaceId: string }>('state:get')).activeTabs[(await call<{ activeWorkspaceId: string }>('state:get')).activeWorkspaceId]).toBe(a);
  await expect(ctx.ui.getByLabel('Find in page')).toHaveValue('quarterlyreport');
});

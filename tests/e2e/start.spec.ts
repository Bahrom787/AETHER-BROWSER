/**
 * Start page and theme gallery (stage 6): the new widgets (continue where you left off,
 * workspaces, AI server, local projects), the minimal start page, and the theme gallery
 * filters with the new presets.
 */
import { expect, test } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { launch, tabPage, type Launched } from './helpers';

let ctx: Launched;
let server: Server;
let base = '';

test.beforeAll(async () => {
  server = createServer((req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end(`<title>Closed ${req.url}</title>`));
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
type Tab = { id: string; url: string; title: string; loading: boolean };
const tabs = async () => (await call<{ tabs: Tab[] }>('state:get')).tabs;

test('the start page offers closed tabs again, shows the AI connection honestly and has a minimal mode', async () => {
  const id = await call<string>('tab:create', { url: `${base}/article`, activate: true });
  await expect.poll(async () => (await tabs()).find((t) => t.id === id)?.title, { timeout: 15_000 }).toBe('Closed /article');
  await call('tab:close', id);

  await call('tab:create', { url: 'aether://newtab/', activate: true });
  const page = await tabPage(ctx.app, 'aether://newtab/');
  await page.getByRole('button', { name: 'Customize' }).click();
  for (const name of ['Continue', 'AI server', 'Workspaces', 'Local projects']) await page.getByRole('button', { name, exact: true }).click();
  await page.getByRole('button', { name: 'Done' }).click();

  // Continue: the closed tab is there and comes back with one click.
  const row = page.getByTestId('continue-widget').getByRole('button', { name: 'Closed /article' });
  await expect(row).toBeVisible();
  await row.click();
  await expect.poll(async () => (await tabs()).some((t) => t.url === `${base}/article`)).toBe(true);

  // With no connection set up, the AI widget says so instead of showing a status.
  await expect(page.getByRole('region', { name: 'AI server' })).toContainText('No AI connection yet.');
  await expect(page.getByRole('region', { name: 'Local projects' })).toContainText('Dev Studio');
  await expect(page.getByRole('region', { name: 'Workspaces' })).toContainText('Personal');

  // Minimal mode keeps only the search box; the layout stays for later.
  const widgetsBefore = (await call<{ dashboard: { widgets: unknown[] } }>('settings:get')).dashboard.widgets.length;
  await page.getByRole('button', { name: 'Customize' }).click();
  await page.getByLabel('Minimal: only the search box, no widgets').check();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByTestId('newtab-minimal')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Clock' })).toHaveCount(0);
  expect((await call<{ dashboard: { widgets: unknown[]; minimal: boolean } }>('settings:get')).dashboard).toMatchObject({ minimal: true });
  expect((await call<{ dashboard: { widgets: unknown[] } }>('settings:get')).dashboard.widgets).toHaveLength(widgetsBefore);
  await call('settings:update', { dashboard: { minimal: false } });
});

test('the theme gallery filters themes and applies a new preset at once', async () => {
  await call('tab:create', { url: 'aether://studio/', activate: true });
  const page = await tabPage(ctx.app, 'aether://studio/');
  const gallery = page.getByTestId('theme-gallery');
  await expect(gallery.getByRole('button')).toHaveCount(20);
  await page.getByRole('button', { name: 'Light', exact: true }).click();
  await expect(gallery.getByRole('button', { name: /Paper/ })).toBeVisible();
  await expect(gallery.getByRole('button', { name: /Sunset/ })).toHaveCount(0);
  await page.getByLabel('Find a theme').fill('fro');
  await expect(gallery.getByRole('button')).toHaveCount(1);
  await page.getByLabel('Find a theme').fill('');
  await gallery.getByRole('button', { name: /Paper/ }).click();
  await expect.poll(async () => (await call<{ appearance: { themeId: string } }>('settings:get')).appearance.themeId).toBe('paper');
  await expect(gallery.getByRole('button', { name: /Paper/ })).toHaveAttribute('aria-pressed', 'true');
});

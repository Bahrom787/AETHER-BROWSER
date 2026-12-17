/**
 * Bookmarks, history and downloads (stage 6): favorites, tags, sorting, HTML import, duplicate
 * removal, history date filters and grouping, and download warnings for files that can run
 * programs or were renamed because the name was taken.
 */
import { expect, test } from '@playwright/test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch, tabPage, type Launched } from './helpers';

let ctx: Launched;
let server: Server;
let base = '';
let downloadDir = '';

const IMPORT = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<DL><p>
  <DT><H3>From Chrome</H3>
  <DL><p>
    <DT><A HREF="https://react.dev/" TAGS="frontend">React</A>
    <DT><A HREF="https://vite.dev/" TAGS="frontend">Vite</A>
    <DT><A HREF="javascript:void(0)">Bookmarklet</A>
  </DL><p>
  <DT><A HREF="https://react.dev/#learn">React again</A>
</DL><p>`;

test.beforeAll(async () => {
  downloadDir = mkdtempSync(join(tmpdir(), 'aether-dl-'));
  writeFileSync(join(downloadDir, 'report.txt'), 'already here');
  server = createServer((req, res) => {
    if (req.url === '/setup.exe') return void res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="setup.exe"' }).end('MZ not a real program');
    if (req.url === '/report.txt') return void res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="report.txt"' }).end('new report');
    if (req.url?.startsWith('/page')) return void res.writeHead(200, { 'content-type': 'text/html' }).end(`<title>Page ${req.url}</title>`);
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
  rmSync(downloadDir, { recursive: true, force: true });
});

type Bridge = { invoke: (channel: string, ...args: unknown[]) => Promise<unknown> };
async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  return (await ctx.ui.evaluate(
    async ([c, a]) => (globalThis as unknown as { aether: Bridge }).aether.invoke(c as string, ...(a as unknown[])),
    [channel, args] as const,
  )) as T;
}
type Tab = { id: string; url: string; loading: boolean };
const tabs = async () => (await call<{ tabs: Tab[] }>('state:get')).tabs;

test('bookmarks import from HTML, take tags and favorites, sort and lose duplicates', async () => {
  await call('tab:create', { url: 'aether://bookmarks/', activate: true });
  const page = await tabPage(ctx.app, 'aether://bookmarks/');
  await page.getByTestId('bookmarks-import').setInputFiles({ name: 'bookmarks.html', mimeType: 'text/html', buffer: Buffer.from(IMPORT) });
  await expect(page.getByRole('status')).toContainText('Imported 3 bookmarks. 1 link was left out because it is not a web address.');
  // The page opens the new folder; the imported subfolder is in it.
  await expect(page.getByTestId('bookmark-row')).toHaveText([/From Chrome/, /React again/]);

  // Tags show in the side list and filter the bookmarks.
  await page.getByRole('button', { name: /frontend/ }).click();
  await expect(page.getByTestId('bookmark-row')).toHaveCount(2);
  await page.getByRole('combobox', { name: 'Sort bookmarks' }).selectOption('name');
  await expect(page.getByTestId('bookmark-row')).toHaveText([/React/, /Vite/]);

  // Favorites.
  await page.getByTestId('bookmark-row').filter({ hasText: 'Vite' }).hover();
  await page.getByTestId('bookmark-row').filter({ hasText: 'Vite' }).getByRole('button', { name: 'Add to favorites' }).click();
  await page.getByRole('button', { name: 'Favorites', exact: true }).click();
  await expect(page.getByTestId('bookmark-row')).toHaveText([/Vite/]);

  // Searching finds tags too.
  await page.getByPlaceholder('Search bookmarks and tags').fill('frontend');
  await expect(page.getByTestId('bookmark-row')).toHaveCount(2);
  await page.getByPlaceholder('Search bookmarks and tags').fill('');

  // "React again" is the same page as "React" (only the #fragment differs).
  await page.getByRole('button', { name: 'Find duplicates' }).click();
  await expect(page.getByTestId('bookmarks-duplicates')).toContainText('1 duplicate bookmark.');
  await page.getByRole('button', { name: 'Remove duplicates' }).click();
  await expect(page.getByRole('status')).toHaveText('Removed 1 duplicate bookmark.');
  const urls = (await call<{ url: string | null }[]>('bookmarks:list')).map((b) => b.url).filter(Boolean);
  expect(urls.sort()).toEqual(['https://react.dev/', 'https://vite.dev/']);

  // The export holds them, ready for other browsers.
  const html = await page.evaluate(() => (globalThis as unknown as { aether: Bridge }).aether.invoke('bookmarks:exportHtml'));
  expect(html).toContain('<DT><A HREF="https://vite.dev/"');
  expect(html).toContain('TAGS="frontend"');
});

test('history filters by date and groups pages of the same site', async () => {
  for (const n of [1, 2, 3]) {
    const id = await call<string>('tab:create', { url: `${base}/page${n}`, activate: true });
    await expect.poll(async () => (await tabs()).find((t) => t.id === id)?.loading, { timeout: 15_000 }).toBe(false);
  }
  await call('tab:create', { url: 'aether://history/', activate: true });
  const page = await tabPage(ctx.app, 'aether://history/');
  await expect(page.getByTestId('history-row')).toHaveCount(3);
  await page.getByLabel('Group by site').check();
  await expect(page.getByTestId('history-group')).toHaveText(/127\.0\.0\.1\s*3 pages/);
  await expect(page.getByTestId('history-row')).toHaveCount(0);
  await page.getByTestId('history-group').click();
  await expect(page.getByTestId('history-row')).toHaveCount(3);
  await page.getByLabel('Group by site').uncheck();
  await page.getByRole('combobox', { name: 'Date' }).selectOption('yesterday');
  await expect(page.getByText('Nothing matches your search')).toBeVisible();
  await page.getByRole('combobox', { name: 'Date' }).selectOption('today');
  await expect(page.getByTestId('history-row')).toHaveCount(3);
});

test('downloads warn about programs, never open them without a second yes, and keep existing files', async () => {
  await call('settings:update', { downloads: { directory: downloadDir, askWhereToSave: false } });
  const tab = await call<string>('tab:create', { url: `${base}/page-dl`, activate: true });
  await expect.poll(async () => (await tabs()).find((t) => t.id === tab)?.loading, { timeout: 15_000 }).toBe(false);
  type Dl = { id: string; filename: string; status: string; danger: string | null; renamedFrom: string | null; insecure: boolean };
  await call('tab:navigate', tab, `${base}/setup.exe`);
  await expect.poll(async () => (await call<Dl[]>('downloads:list')).filter((d) => d.status === 'completed').length, { timeout: 15_000 }).toBe(1);
  await call('tab:navigate', tab, `${base}/report.txt`);
  await expect.poll(async () => (await call<Dl[]>('downloads:list')).filter((d) => d.status === 'completed').length, { timeout: 15_000 }).toBe(2);
  const list = await call<Dl[]>('downloads:list');
  const exe = list.find((d) => d.filename === 'setup.exe')!;
  expect(exe).toMatchObject({ danger: 'executable', insecure: false });
  const report = list.find((d) => d.renamedFrom === 'report.txt')!;
  expect(report.filename).toBe('report (1).txt');

  // The plain "open" request is refused for a program; only the confirmed one goes through.
  await expect(call('downloads:action', exe.id, 'open')).rejects.toThrow(/can run programs/);

  await call('tab:create', { url: 'aether://downloads/', activate: true });
  const page = await tabPage(ctx.app, 'aether://downloads/');
  const item = page.locator(`[data-testid="download-item"][data-id="${exe.id}"]`);
  await expect(item.getByTestId('download-notes')).toContainText('This file can run programs on your computer. Open it only if you trust 127.0.0.1.');
  await item.getByRole('button', { name: /setup\.exe/ }).click();
  await expect(item.getByRole('alertdialog')).toContainText('Open “setup.exe”? It can make changes to your computer.');
  await item.getByRole('button', { name: 'Cancel' }).click();
  await expect(item.getByRole('alertdialog')).toHaveCount(0);
  await expect(page.locator(`[data-testid="download-item"][data-id="${report.id}"]`).getByTestId('download-notes')).toContainText(
    'Saved as “report (1).txt” because “report.txt” was already in the folder.',
  );
});

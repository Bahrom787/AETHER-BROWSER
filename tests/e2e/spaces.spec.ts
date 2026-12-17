/**
 * Spaces (stage 6): workspace templates, saving a workspace's tabs, archiving and restoring it
 * in the profile it came from, search over saved sets, export and import, and the profile
 * choice in Settings actually sticking.
 */
import { expect, test } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { launch, tabPage, type Launched } from './helpers';

let ctx: Launched;
let server: Server;
let base = '';

test.beforeAll(async () => {
  server = createServer((req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end(`<title>Doc ${req.url}</title>`));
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
type Tab = { id: string; url: string; title: string; workspaceId: string; profileId: string; sleeping: boolean; pinned: boolean; loading: boolean };
type Ws = { id: string; name: string; icon: string; profileId: string };
type State = { tabs: Tab[]; workspaces: Ws[]; profiles: { id: string; name: string }[]; activeWorkspaceId: string };
const state = () => call<State>('state:get');

test('a workspace from a template is saved, archived, found, restored in its profile and exported', async () => {
  const profileId = await call<string>('profile:create', 'School', '#a78bfa');
  await call('tab:create', { url: 'aether://settings/#workspaces', activate: true });
  const page = await tabPage(ctx.app, 'aether://settings/');
  const settingsCall = <T,>(channel: string, ...args: unknown[]) =>
    page.evaluate(async ([c, a]) => (globalThis as unknown as { aether: Bridge }).aether.invoke(c as string, ...(a as unknown[])), [channel, args] as const) as Promise<T>;

  // Template.
  await page.getByRole('combobox', { name: 'Add from template' }).selectOption('study');
  await expect.poll(async () => (await state()).workspaces.map((w) => w.name)).toContain('Study');
  const study = (await state()).workspaces.find((w) => w.name === 'Study')!;
  expect(study.icon).toBe('education');

  // The profile picked in Settings now sticks, and new tabs use that profile's session.
  await page.locator('select[aria-label="Profile"]').nth((await state()).workspaces.findIndex((w) => w.id === study.id)).selectOption(profileId);
  await expect.poll(async () => (await state()).workspaces.find((w) => w.id === study.id)?.profileId).toBe(profileId);

  for (const n of [1, 2]) {
    const id = await call<string>('tab:create', { url: `${base}/doc${n}`, workspaceId: study.id, activate: false });
    await expect.poll(async () => (await state()).tabs.find((t) => t.id === id)?.title, { timeout: 15_000 }).toBe(`Doc /doc${n}`);
  }
  expect((await state()).tabs.filter((t) => t.workspaceId === study.id).every((t) => t.profileId === profileId || t.url.startsWith('aether://'))).toBe(true);

  // Archive: the workspace closes and its tabs wait as a set.
  await page.getByRole('button', { name: 'Archive Study' }).click();
  await expect.poll(async () => (await state()).workspaces.some((w) => w.id === study.id)).toBe(false);
  await expect(page.getByTestId('saved-set')).toHaveCount(1);
  await expect(page.getByTestId('saved-set')).toContainText('School');
  await expect(page.getByTestId('saved-set')).toContainText('archived');

  // Search looks in page titles and addresses too.
  await page.getByLabel('Search saved sets').fill('doc2');
  await expect(page.getByTestId('saved-set')).toHaveCount(1);
  await page.getByLabel('Search saved sets').fill('nothing like this');
  await expect(page.getByTestId('saved-set')).toHaveCount(0);
  await page.getByLabel('Search saved sets').fill('');

  // Export before restoring, so the archived set is in it.
  const exported = JSON.parse(await settingsCall<string>('spaces:export')) as { format: string; spaces: { name: string; profileName: string; archived: boolean; tabs: { url: string }[] }[] };
  expect(exported.format).toBe('aether-spaces');
  const archived = exported.spaces.find((s) => s.archived)!;
  expect(archived).toMatchObject({ name: 'Study', profileName: 'School' });
  expect(archived.tabs.map((t) => t.url)).toEqual([`${base}/doc1`, `${base}/doc2`]);

  // Restore: a new workspace in the same profile; only the first tab is loaded.
  await page.getByRole('button', { name: 'Open as workspace' }).click();
  await expect.poll(async () => (await state()).workspaces.filter((w) => w.name === 'Study').length).toBe(1);
  const s = await state();
  const restored = s.workspaces.find((w) => w.name === 'Study')!;
  expect(restored.profileId).toBe(profileId);
  expect(s.activeWorkspaceId).toBe(restored.id);
  const restoredTabs = s.tabs.filter((t) => t.workspaceId === restored.id);
  expect(restoredTabs.map((t) => t.url)).toEqual([`${base}/doc1`, `${base}/doc2`]);
  expect(restoredTabs.map((t) => t.sleeping)).toEqual([false, true]);
  expect(restoredTabs.every((t) => t.profileId === profileId)).toBe(true);
  // An archived set leaves the list once it is open again.
  await expect(page.getByTestId('saved-set')).toHaveCount(0);

  // Import puts the spaces back as saved sets without opening anything.
  const before = (await state()).workspaces.length;
  await page.getByTestId('spaces-import').setInputFiles({ name: 'spaces.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(exported)) });
  await expect(page.getByRole('status')).toContainText(`Imported ${exported.spaces.length} spaces`);
  await expect(page.getByTestId('saved-set')).toHaveCount(exported.spaces.length);
  expect((await state()).workspaces.length).toBe(before);
});

import { expect, test } from '@playwright/test';
import { launch, realKeyPress, tabPage, type Launched } from './helpers';

let ctx: Launched;

test.beforeAll(async () => {
  ctx = await launch();
});
test.afterAll(async () => {
  await ctx?.close();
});

test('opens a window with the new tab dashboard', async () => {
  const newTab = await tabPage(ctx.app, 'aether://newtab');
  await expect(newTab.getByText(/Good (morning|afternoon|evening|night)/)).toBeVisible();
  await expect(ctx.ui.getByRole('textbox', { name: /address/i })).toBeVisible();
});

test('web content runs sandboxed, without Node.js', async () => {
  const newTab = await tabPage(ctx.app, 'aether://newtab');
  const probe = await newTab.evaluate(() => ({
    require: typeof (globalThis as Record<string, unknown>)['require'],
    process: typeof (globalThis as Record<string, unknown>)['process'],
    bridge: typeof (globalThis as Record<string, unknown>)['aether'],
  }));
  expect(probe.require).toBe('undefined');
  expect(probe.process).toBe('undefined');
  // Internal pages get the narrow, sender-checked bridge only.
  expect(probe.bridge).toBe('object');
  const ui = await ctx.ui.evaluate(() => typeof (globalThis as Record<string, unknown>)['require']);
  expect(ui).toBe('undefined');
});

test('the address bar navigates to internal pages', async () => {
  const address = ctx.ui.getByRole('textbox', { name: /address/i });
  await address.click();
  await address.fill('aether://settings/');
  await address.press('Enter');
  const settings = await tabPage(ctx.app, 'aether://settings');
  await expect(settings.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await settings.getByRole('button', { name: 'Keyboard shortcuts' }).click();
  await expect(settings.getByText('Command palette', { exact: false }).first()).toBeVisible();
});

test('Aether Studio changes apply to settings', async () => {
  const address = ctx.ui.getByRole('textbox', { name: /address/i });
  await address.click();
  await address.fill('aether://studio/');
  await address.press('Enter');
  const studio = await tabPage(ctx.app, 'aether://studio');
  await expect(studio.getByRole('heading', { name: 'Aether Studio' })).toBeVisible();
  const cards = studio.locator('button[aria-pressed]');
  await expect(cards).toHaveCount(12);
  await cards.nth(3).click();
  await expect(cards.nth(3)).toHaveAttribute('aria-pressed', 'true');
  const themeId = await studio.evaluate(async () => {
    const bridge = (globalThis as unknown as { aether: { invoke: (c: string) => Promise<{ appearance: { themeId: string } }> } }).aether;
    return (await bridge.invoke('settings:get')).appearance.themeId;
  });
  expect(themeId).not.toBe('liquid-glass');
});

async function tabCount(): Promise<number> {
  return ctx.ui.evaluate(async () => {
    const bridge = (globalThis as unknown as { aether: { invoke: (c: string) => Promise<{ tabs: unknown[] }> } }).aether;
    return (await bridge.invoke('state:get')).tabs.length;
  });
}

test('the command palette opens and runs commands', async () => {
  const before = await tabCount();
  // A real Ctrl+K where the platform lets us send one, otherwise the same command by id.
  const real = realKeyPress(ctx.app, 'ctrl+k');
  test.info().annotations.push({ type: 'shortcut', description: real ? 'real Ctrl+K key press' : 'command:run fallback' });
  if (!real) {
    await ctx.ui.evaluate(async () => {
      const bridge = (globalThis as unknown as { aether: { invoke: (c: string, id: string) => Promise<void> } }).aether;
      await bridge.invoke('command:run', 'palette.open');
    });
  }
  const input = ctx.ui.getByLabel('Command palette search');
  await expect(input).toBeVisible();
  await input.fill('new tab');
  await expect(ctx.ui.getByRole('option').first()).toContainText(/new tab/i);
  await input.press('Enter');
  await expect.poll(tabCount).toBe(before + 1);
  await expect(input).toBeHidden();
});

type Bridge = { invoke: (channel: string, ...args: unknown[]) => Promise<unknown> };

async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  return (await ctx.ui.evaluate(
    async ([c, a]) => (globalThis as unknown as { aether: Bridge }).aether.invoke(c as string, ...(a as unknown[])),
    [channel, args] as const,
  )) as T;
}

type Snap = { tabs: { id: string; workspaceId: string }[]; splits: { tabIds: string[] }[]; activeWorkspaceId: string; workspaces: { id: string }[] };

test('split view puts two tabs side by side and closes again', async () => {
  await call('command:run', 'split.toggle');
  await expect.poll(async () => (await call<Snap>('state:get')).splits.length).toBe(1);
  const split = (await call<Snap>('state:get')).splits[0];
  expect(split?.tabIds.length).toBe(2);
  await call('command:run', 'split.close');
  await expect.poll(async () => (await call<Snap>('state:get')).splits.length).toBe(0);
});

test('a new workspace keeps its own tabs', async () => {
  const before = await call<Snap>('state:get');
  const id = await call<string>('workspace:create', { name: 'Research' });
  await call('workspace:activate', id);
  await expect.poll(async () => (await call<Snap>('state:get')).activeWorkspaceId).toBe(id);
  const after = await call<Snap>('state:get');
  expect(after.workspaces.length).toBe(before.workspaces.length + 1);
  const own = after.tabs.filter((t) => t.workspaceId === id);
  expect(own.length).toBeGreaterThanOrEqual(1);
  expect(own.every((t) => !before.tabs.some((b) => b.id === t.id))).toBe(true);
  await call('workspace:activate', before.activeWorkspaceId);
});

test('bookmarks toggle on and off and land in the database', async () => {
  const url = 'https://example.org/aether-test';
  expect(await call<boolean>('bookmarks:toggle', url, 'Aether test')).toBe(true);
  expect(await call<{ url: string } | null>('bookmarks:findByUrl', url)).toMatchObject({ url });
  expect(await call<boolean>('bookmarks:toggle', url, 'Aether test')).toBe(false);
  expect(await call<unknown>('bookmarks:findByUrl', url)).toBeNull();
});

test('immersive mode hides the interface and the exit command brings it back', async () => {
  const mode = async () => (await call<{ fullscreen: { mode: string } }>('settings:get')).fullscreen.mode;
  await call('command:run', 'mode.immersive');
  await expect.poll(mode).toBe('immersive');
  await expect(ctx.ui.getByRole('textbox', { name: /address/i })).toBeHidden();
  await call('command:run', 'fullscreen.exit');
  await expect.poll(mode).toBe('standard');
  await expect(ctx.ui.getByRole('textbox', { name: /address/i })).toBeVisible();
  // The site's remembered mode must not bring immersive back on its next navigation.
  await call('command:run', 'nav.reload');
  await ctx.ui.waitForTimeout(1500);
  expect(await mode()).toBe('standard');
  await expect(ctx.ui.getByRole('textbox', { name: /address/i })).toBeVisible();
});

test('the About page explains why updates are off in development', async () => {
  const address = ctx.ui.getByRole('textbox', { name: /address/i });
  await address.click();
  await address.fill('aether://about/');
  await address.press('Enter');
  const about = await tabPage(ctx.app, 'aether://about');
  const size = await about.evaluate(() => { const w = globalThis as unknown as { innerWidth: number; innerHeight: number }; return `${w.innerWidth}x${w.innerHeight}`; });
  test.info().annotations.push({ type: 'about viewport', description: size });
  // A synthetic click: the section can sit below the fold of a small tab view on CI.
  await about.getByRole('button', { name: 'Check for updates' }).dispatchEvent('click');
  await expect(about.getByText('Updates work in installed builds, not in development.')).toBeVisible();
});

test('closing the window quits cleanly', async () => {
  const exited = new Promise<void>((resolve) => ctx.app.process().once('exit', () => resolve()));
  await ctx.ui
    .evaluate(async () => {
      const bridge = (globalThis as unknown as { aether: { invoke: (c: string) => Promise<void> } }).aether;
      await bridge.invoke('window:close');
    })
    .catch(() => undefined); // the page goes away with the window
  await expect(exited).resolves.toBeUndefined();
});

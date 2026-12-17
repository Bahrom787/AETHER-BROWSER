/**
 * Extensions manager (stage 6): permissions and site access, the list of parts Electron does
 * not provide, turning an extension off and on, pinning it to the toolbar, and opening its
 * popup from the pinned button in the extensions panel.
 */
import { expect, test } from '@playwright/test';
import { resolve } from 'node:path';
import { launch, tabPage, type Launched } from './helpers';

let ctx: Launched;

test.beforeAll(async () => {
  ctx = await launch();
});

test.afterAll(async () => {
  await ctx?.close();
});

type Bridge = { invoke: (channel: string, ...args: unknown[]) => Promise<unknown> };
async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  return (await ctx.ui.evaluate(
    async ([c, a]) => (globalThis as unknown as { aether: Bridge }).aether.invoke(c as string, ...(a as unknown[])),
    [channel, args] as const,
  )) as T;
}
type ExtInfo = { id: string; name: string; path: string; enabled: boolean; pinned: boolean; permissions: string[]; hostPermissions: string[]; issues: string[] };

test('extensions can be inspected, turned off and on, pinned, and opened from the toolbar', async () => {
  const fixture = resolve('tests/fixtures/sample-extension');
  await ctx.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as unknown as typeof dialog.showOpenDialog;
  }, fixture);
  const info = await call<ExtInfo>('ext:load');
  expect(info.permissions).toEqual(['storage', 'scripting', 'alarms', 'contextMenus', 'notifications']);
  expect(info.hostPermissions).toEqual(['http://127.0.0.1/*']);
  expect(info.issues.join(' ')).toContain('contextMenus (right-click menu items)');

  await call('tab:create', { url: 'aether://extensions/', activate: true });
  const page = await tabPage(ctx.app, 'aether://extensions');
  const item = page.getByTestId('extension-item');
  await expect(item).toHaveCount(1);
  await expect(item).toContainText('Site access: http://127.0.0.1/*');
  await expect(item.getByTestId('extension-issues')).toContainText('notifications');

  // Turn it off: it is unloaded but stays in the list, and the panel no longer shows it.
  await item.getByRole('checkbox', { name: 'Turn on Aether Sample Extension' }).click();
  await expect(item).toHaveAttribute('data-enabled', 'false');
  await expect(item).toContainText('Turned off');
  await expect.poll(async () => (await call<ExtInfo[]>('ext:list'))[0]?.enabled).toBe(false);
  expect((await call<{ extensions: { disabled: string[] } }>('settings:get')).extensions.disabled).toEqual([fixture]);

  await item.getByRole('checkbox', { name: 'Turn on Aether Sample Extension' }).click();
  await expect(item).toHaveAttribute('data-enabled', 'true');
  const running = (await call<ExtInfo[]>('ext:list'))[0];
  expect(running?.enabled).toBe(true);
  expect(running?.id).toBeTruthy();

  // Pin it: a toolbar button appears and opens its popup in the extensions panel.
  await item.getByRole('button', { name: 'Pin Aether Sample Extension to the toolbar' }).click();
  await expect(item.getByRole('button', { name: 'Unpin Aether Sample Extension from the toolbar' })).toBeVisible();
  const pinned = ctx.ui.getByRole('button', { name: 'Aether Sample Extension', exact: true });
  await expect(pinned).toBeVisible();
  await pinned.click();
  const popup = await tabPage(ctx.app, `chrome-extension://${running!.id}/popup.html`);
  await expect(popup.locator('#count')).toHaveText(/^\d+$/);
  const panel = await tabPage(ctx.app, 'aether://extpanel');
  await expect(panel.getByRole('button', { name: 'Back to extensions' })).toBeVisible();
  await panel.getByRole('button', { name: 'Close extensions panel' }).click();
  await expect(ctx.ui.getByTestId('extensions-anchor')).toHaveCount(0);

  // Remove it from Aether: the list and the toolbar button go, the folder stays.
  await item.getByRole('button', { name: 'Remove Aether Sample Extension' }).click();
  await expect(page.getByTestId('extension-item')).toHaveCount(0);
  await expect(pinned).toHaveCount(0);
  const settings = await call<{ extensions: { paths: string[]; disabled: string[]; pinned: string[] } }>('settings:get');
  expect(settings.extensions).toEqual({ paths: [], disabled: [], pinned: [] });
});

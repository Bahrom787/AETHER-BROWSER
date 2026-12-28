import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface Launched {
  app: ElectronApplication;
  ui: Page;
  close: () => Promise<void>;
}

/** Starts the built app with a throwaway profile directory. */
export async function launch(): Promise<Launched> {
  const userData = mkdtempSync(join(tmpdir(), 'aether-e2e-'));
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${userData}`],
    env: { ...process.env, AETHER_E2E: '1' },
  });
  const child = app.process();
  const ui = await app.firstWindow();
  await ui.waitForLoadState('domcontentloaded');
  return {
    app,
    ui,
    close: async () => {
      if (child.exitCode === null && child.signalCode === null) await app.close().catch(() => undefined);
      rmSync(userData, { recursive: true, force: true });
    },
  };
}

/** Finds the page of a tab whose URL starts with the given prefix. */
export async function tabPage(app: ElectronApplication, prefix: string, timeout = 15_000): Promise<Page> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const page = app.windows().find((p) => p.url().startsWith(prefix));
    if (page) return page;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`No tab with ${prefix}. Open: ${app.windows().map((p) => p.url()).join(', ')}`);
}

/**
 * Sends a real key press through the X server. Keys sent over the DevTools protocol skip
 * Electron's before-input-event, where Aether matches its shortcuts, so they cannot test them.
 * Returns false where xdotool is not available (macOS, Windows, Linux without it).
 */
export function realKeyPress(app: ElectronApplication, keys: string): boolean {
  if (process.platform !== 'linux' || !process.env['DISPLAY']) return false;
  const pid = String(app.process().pid);
  const found = spawnSync('xdotool', ['search', '--sync', '--onlyvisible', '--pid', pid], { encoding: 'utf8', timeout: 5000 });
  const window = found.stdout?.trim().split('\n').filter(Boolean).pop();
  if (found.error || !window) return false;
  spawnSync('xdotool', ['windowfocus', '--sync', window], { timeout: 5000 });
  // To the focused window, as a keyboard does. With --window the X server marks the press as synthetic, and it was
  // sometimes lost.
  const sent = spawnSync('xdotool', ['key', '--clearmodifiers', keys], { timeout: 5000 });
  return !sent.error && sent.status === 0;
}

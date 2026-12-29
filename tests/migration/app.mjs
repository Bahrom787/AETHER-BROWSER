/** Starts a built Aether on a given profile and talks to it the way its own pages do. */
import { createRequire } from 'node:module';
import { join } from 'node:path';

export const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** `playwright` comes from the build with the packages: this repository's tests do not install their own. */
export async function start(playwright, root, profile) {
  const app = await playwright._electron.launch({ executablePath: createRequire(join(root, 'package.json'))('electron'), args: [root, `--user-data-dir=${profile}`], cwd: root, env: { ...process.env, AETHER_E2E: '1' } });
  const child = app.process();
  // The browser's own window by its address: a tab can show up before it, and tabs may not call everything.
  const isUi = (page) => page.url().startsWith('file:') && page.url().includes('/renderer/index.html');
  const first = await app.firstWindow();
  let ui = null;
  for (let i = 0; i < 75 && !ui; i++) {
    ui = app.windows().find(isUi) ?? null;
    if (!ui) await wait(200);
  }
  if (!ui) throw new Error(`the browser window did not open: ${app.windows().map((p) => p.url()).join(', ')}`);
  if (first !== ui) console.log(`  (a tab was ready before the window: ${first.url()})`);
  await ui.waitForLoadState('domcontentloaded');
  await ui.waitForFunction(() => globalThis.aether !== undefined);
  const on = (page, channel, args) => page.evaluate(([c, a]) => globalThis.aether.invoke(c, ...a), [channel, args]);
  let settingsPage = null;
  // Some channels are for the window, some for the settings page only.
  const call = async (channel, ...args) => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await on(ui, channel, args);
      } catch (first) {
        if (/Blocked IPC call|Channel not allowed/.test(String(first))) break;
        // The window redraws itself after some changes; reading again a moment later is fine, writing twice is not.
        if (attempt === 5 || !/context was destroyed|navigation/i.test(String(first)) || !/:(get|list|query|cookies)$/.test(channel)) throw first;
        await wait(500);
        await ui.waitForLoadState('domcontentloaded');
      }
    }
    {
      if (!settingsPage || settingsPage.isClosed()) {
        await on(ui, 'tab:create', [{ url: 'aether://settings/', activate: true }]);
        for (let i = 0; i < 75 && !settingsPage; i++) {
          settingsPage = app.windows().find((p) => p.url().startsWith('aether://settings/')) ?? null;
          if (!settingsPage) await wait(200);
        }
        if (!settingsPage) throw new Error(`${channel}: the settings page did not open`);
        await settingsPage.waitForLoadState('domcontentloaded');
        settingsPage.once('close', () => (settingsPage = null));
      }
      return on(settingsPage, channel, args).catch((error) => { throw new Error(`${channel} from ${settingsPage?.url()}, window ${ui.url()}: ${error}`); });
    }
  };
  const close = async () => {
    const gone = new Promise((done) => child.once('exit', done));
    await on(ui, 'window:close', []).catch(() => undefined);
    const began = Date.now();
    let how = 'by itself';
    await Promise.race([gone, wait(8000).then(() => ((how = 'asked twice'), app.close().catch(() => undefined)))]);
    await Promise.race([gone, wait(8000).then(() => ((how = 'KILLED'), child.kill()))]);
    await wait(500); // helper processes let go of the profile a moment later
    return `closed ${how} in ${Date.now() - began} ms, exit code ${child.exitCode}`;
  };
  return { app, ui, call, close };
}
export async function visit(browser, origin, path, options = {}) {
  await browser.call('tab:create', { url: `${origin}${path}`, activate: true, ...options });
  for (let i = 0; i < 75; i++) {
    const page = browser.app.windows().find((p) => p.url() === `${origin}${path}`);
    if (page && (await page.title().catch(() => '')) === `Page ${path}`) return page;
    await wait(200);
  }
  throw new Error(`${path} did not open`);
}

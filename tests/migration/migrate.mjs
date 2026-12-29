/**
 * A real profile moves from this repository's Aether Browser to PROJECT-DARK.
 *
 *   node tests/migration/migrate.mjs <built old app> <built PROJECT-DARK>
 *
 * The old app makes a profile through its own code. PROJECT-DARK then opens the very same folder, as it does after
 * an installation over the old version. Checked: what arrives, the copy it makes before changing the database, its own
 * backup and restore on an empty profile, and going back to the old app from a copy of the folder.
 */
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const [OLD, NEW] = process.argv.slice(2).map((p) => resolve(p));
const fromNew = createRequire(join(NEW, 'package.json'));
const { _electron } = fromNew('@playwright/test');
const work = mkdtempSync(join(tmpdir(), 'aether-migration-'));
const PROFILE = join(work, 'Aether Browser');
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const say = (text) => console.log(`\n=== ${text}`);
const ok = (text) => console.log(`  + ${text}`);

// A site with a sign-in cookie and stored data, and a model server that shows which key it got.
const keysSeen = [];
const site = createServer((request, response) => {
  if (request.url.startsWith('/v1/')) {
    keysSeen.push(request.headers.authorization ?? null);
    response.writeHead(200, { 'content-type': 'application/json' }).end('{"object":"list","data":[{"id":"test-model","object":"model"}]}');
    return;
  }
  response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...(request.url === '/login' ? { 'set-cookie': 'session=signed-in; Max-Age=31536000; Path=/' } : {}) });
  response.end(`<title>Page ${request.url}</title><h1>${request.url}</h1><script>if (location.pathname === '/login') localStorage.setItem('draft', 'черновик');</script>`);
});
await new Promise((done) => site.listen(0, '127.0.0.1', done));
const ORIGIN = `http://127.0.0.1:${site.address().port}`;

async function start(root, profile) {
  const app = await _electron.launch({ executablePath: createRequire(join(root, 'package.json'))('electron'), args: [root, `--user-data-dir=${profile}`], cwd: root, env: { ...process.env, AETHER_E2E: '1' } });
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
async function visit(browser, path, options = {}) {
  await browser.call('tab:create', { url: `${ORIGIN}${path}`, activate: true, ...options });
  for (let i = 0; i < 75; i++) {
    const page = browser.app.windows().find((p) => p.url() === `${ORIGIN}${path}`);
    if (page && (await page.title().catch(() => '')) === `Page ${path}`) return page;
    await wait(200);
  }
  throw new Error(`${path} did not open`);
}
const database = (profile, name = 'aether.db') => {
  const db = new DatabaseSync(join(profile, name), { readOnly: true });
  const rows = (sql) => db.prepare(sql).all().map((r) => ({ ...r }));
  const out = { version: rows('PRAGMA user_version')[0].user_version, integrity: rows('PRAGMA integrity_check')[0].integrity_check, history: rows('SELECT url, title, visit_count FROM history ORDER BY url'), bookmarks: rows('SELECT id, parent_id, type, title, url, position FROM bookmarks ORDER BY id') };
  db.close();
  return out;
};
const bare = (nodes) => nodes.map(({ id, parentId, type, title, url, position }) => ({ id, parentId, type, title, url, position })).sort((a, b) => (a.id < b.id ? -1 : 1));
const removeProfile = (profile) => rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });

try {
  say('Old Aether Browser makes a profile');
  const old = await start(OLD, PROFILE);
  const folder = await old.call('bookmarks:add', { parentId: 'bar', title: 'Учёба', url: null, type: 'folder' });
  await old.call('bookmarks:add', { parentId: folder, title: 'IELTS 7.0', url: `${ORIGIN}/ielts`, type: 'bookmark' });
  await old.call('bookmarks:add', { parentId: 'bar', title: "It's a \"quoted\" page", url: `${ORIGIN}/quoted`, type: 'bookmark' });
  await old.call('settings:update', {
    keybindings: { 'tab.new': 'Alt+Shift+N' },
    ai: { providers: [{ id: 'p-local', kind: 'openai-compatible', name: 'Local', baseUrl: `${ORIGIN}/v1`, model: 'test-model' }], activeProviderId: 'p-local' },
  });
  const themes = await old.call('settings:get');
  await old.call('settings:update', { appearance: { themeId: 'nord' } }).catch(() => undefined);
  const encrypted = await old.call('ai:encryptionAvailable');
  if (encrypted) await old.call('ai:setKey', 'p-local', 'sk-migration-test');
  const work_ = await old.call('profile:create', 'Работа', '#34d399');
  const space = await old.call('workspace:create', { name: 'Проекты', icon: 'code', color: '#34d399', profileId: work_ });
  await old.call('permissions:set', ORIGIN, 'notifications', 'deny');
  await visit(old, '/login');
  await visit(old, '/reading');
  await visit(old, '/reading');
  // Chromium writes cookies to the disk about every 30 seconds. The check is about moving a profile, not about
  // closing the browser within seconds of a sign-in, so the write is asked for now.
  await old.app.evaluate(({ webContents }) => Promise.all(webContents.getAllWebContents().map((c) => c.session.cookies.flushStore())));
  await wait(1500); // the open tabs are written with a delay
  const was = { settings: await old.call('settings:get'), bookmarks: bare(await old.call('bookmarks:list')), history: await old.call('history:query', '', 100, 0), permissions: await old.call('permissions:list'), state: await old.call('state:get') };
  assert.ok(was.history.length >= 2 && was.bookmarks.length >= 3 && was.permissions.length === 1);
  const systemKey = () => (existsSync(join(PROFILE, 'Local State')) ? JSON.parse(readFileSync(join(PROFILE, 'Local State'), 'utf8')).os_crypt?.encrypted_key ?? null : null);
  // Chromium writes that file some seconds after the first start. feature/global-update crashes while closing on
  // Windows and loses what is not written yet, so the check waits as a person's normal session would.
  if (encrypted && process.platform === 'win32') for (let i = 0; i < 80 && !systemKey(); i++) await wait(500);
  const atWork = systemKey();
  console.log(`  ${await old.close()}`);
  const before = database(PROFILE);
  // On Windows a saved model key is encrypted with a key of its own, kept in "Local State" of the profile.
  const atRest = systemKey();
  if (encrypted && process.platform === 'win32') console.log(`  encryption key of the profile: ${atWork ? 'on the disk' : 'NOT on the disk'} while open, ${atRest ? 'on the disk' : 'NOT on the disk'} after closing`);
  console.log(`  schema ${before.version}, bookmarks ${before.bookmarks.length}, history ${before.history.length}, theme ${themes.appearance.themeId} -> ${was.settings.appearance.themeId}, key storage ${encrypted ? 'available' : 'NOT available'}`);

  say('The copy of the profile folder a person makes first');
  const COPY = join(work, 'copy');
  cpSync(PROFILE, COPY, { recursive: true });
  ok('copied with the browser closed');

  say('PROJECT-DARK opens the same folder');
  let dark = await start(NEW, PROFILE);
  assert.deepEqual(bare(await dark.call('bookmarks:list')).filter((b) => was.bookmarks.some((o) => o.id === b.id)), was.bookmarks);
  ok(`bookmarks and folders: ${was.bookmarks.length} of ${was.bookmarks.length}, order kept`);
  const history = await dark.call('history:query', '', 100, 0);
  for (const h of was.history) assert.ok(history.some((n) => n.url === h.url && n.title === h.title && n.visitCount >= h.visitCount), `history: ${h.url}`);
  ok(`history: ${was.history.length} of ${was.history.length}, with visit counts`);
  const settings = await dark.call('settings:get');
  assert.equal(settings.appearance.themeId, was.settings.appearance.themeId);
  assert.equal(settings.keybindings['tab.new'], 'Alt+Shift+N');
  const provider = settings.ai.providers.find((p) => p.id === 'p-local');
  assert.deepEqual([provider?.baseUrl, provider?.model, settings.ai.activeProviderId], [`${ORIGIN}/v1`, 'test-model', 'p-local']);
  ok('theme, shortcut and model connection');
  const state = await dark.call('state:get');
  assert.ok(state.profiles.some((p) => p.id === work_ && p.name === 'Работа'));
  assert.ok(state.workspaces.some((w) => w.id === space && w.name === 'Проекты' && w.profileId === work_));
  const urls = (s) => s.tabs.map((t) => t.url).filter((u) => u.startsWith(ORIGIN)).sort();
  assert.deepEqual(urls(state), urls(was.state));
  ok(`profiles, workspaces and open tabs: ${urls(state).length} of ${urls(was.state).length}`);
  assert.deepEqual((await dark.call('permissions:list')).map(({ origin, permission, decision }) => ({ origin, permission, decision })), [{ origin: ORIGIN, permission: 'notifications', decision: 'deny' }]);
  ok('site permission');
  assert.ok((await dark.call('site:cookies', 'default', ORIGIN)).some((c) => c.name === 'session'));
  const page = await visit(dark, '/later');
  assert.equal(await page.evaluate(() => localStorage.getItem('draft')), 'черновик');
  ok('sign-in cookie and data of the site');
  if (encrypted) {
    const opens = await dark.call('ai:hasKey', 'p-local');
    if (!opens) {
      // Says whose fault it is: the same folder opened by the old app, and the encryption key now and before.
      const raw = new DatabaseSync(join(PROFILE, 'aether.db'), { readOnly: true });
      console.log(`  stored records: ${raw.prepare("SELECT key, length(value) AS size, substr(value, 1, 8) AS start FROM kv WHERE key LIKE 'ai.key.%'").all().map((r) => `${r.key} (${r.size}, ${r.start})`).join(', ') || 'none'}`);
      raw.close();
      console.log(`  encryption key of the profile: ${systemKey() === atRest ? 'the same as after the old app' : 'DIFFERENT from the one after the old app'}`);
      const control = join(work, 'control');
      cpSync(COPY, control, { recursive: true });
      const same = await start(OLD, control);
      keysSeen.length = 0;
      await same.call('ai:listModels', 'p-local').catch((error) => console.log(`  old app: ${error}`));
      console.log(`  the old app itself on the copy: ${keysSeen.includes('Bearer sk-migration-test') ? 'opens the key' : 'does NOT open the key either'}`);
      await same.close();
    }
    assert.equal(opens, true, 'the saved model key opens in PROJECT-DARK');
    keysSeen.length = 0;
    await dark.call('ai:listModels', 'p-local');
    assert.ok(keysSeen.includes('Bearer sk-migration-test'), 'the key opens and goes to its own server');
    ok('saved model key opens and works');
  } else console.log('  ? saved model key: this computer has no key storage, NOT checked');

  say("PROJECT-DARK's own copy of the database before the upgrade");
  const upgraded = database(PROFILE);
  assert.ok(upgraded.version > before.version || before.version === 5, `schema ${before.version} -> ${upgraded.version}`);
  if (before.version < upgraded.version) {
    const kept = database(PROFILE, `aether.db.backup-v${before.version}`);
    assert.deepEqual([kept.version, kept.integrity, kept.bookmarks, kept.history], [before.version, 'ok', before.bookmarks, before.history]);
    ok(`aether.db.backup-v${before.version}: whole, same bookmarks and history as before`);
  } else ok('same schema, no upgrade needed');
  assert.equal(upgraded.integrity, 'ok');

  say('Backup file of PROJECT-DARK, restored on an empty profile');
  const FILE = join(work, 'aether-backup.json');
  const parts = ['settings', 'themes', 'shortcuts', 'aiModes', 'aiConnections', 'workspaces', 'bookmarks'];
  await dark.app.evaluate(({ dialog }, path) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: path }); }, FILE);
  assert.equal(await dark.call('backup:export', parts), true);
  assert.ok(!readFileSync(FILE, 'utf8').includes('sk-migration-test'), 'no key in the backup');
  console.log(`  PROJECT-DARK ${await dark.close()}`);
  dark = await start(NEW, PROFILE);
  assert.equal((await dark.call('state:get')).profiles.length, state.profiles.length);
  console.log(`  PROJECT-DARK ${await dark.close()}`);
  ok('a second start changes nothing');
  const FRESH = join(work, 'fresh');
  const fresh = await start(NEW, FRESH);
  await fresh.app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }); }, FILE);
  const preview = await fresh.call('backup:open');
  assert.ok(preview?.id, 'a preview comes first');
  await fresh.call('backup:restore', preview.id, parts);
  const restored = await fresh.call('bookmarks:list');
  for (const b of was.bookmarks.filter((n) => n.url)) assert.ok(restored.some((n) => n.url === b.url && n.title === b.title), `restored: ${b.title}`);
  assert.ok(restored.some((n) => n.type === 'folder' && n.title === 'Учёба'));
  const again = await fresh.call('settings:get');
  assert.equal(again.appearance.themeId, was.settings.appearance.themeId);
  assert.equal(again.keybindings['tab.new'], 'Alt+Shift+N');
  assert.ok(again.ai.providers.some((p) => p.baseUrl === `${ORIGIN}/v1`));
  ok('bookmarks, theme, shortcut and connection are back');
  console.log(`  history in the backup file: ${(await fresh.call('history:query', '', 100, 0)).some((h) => h.url.endsWith('/reading')) ? 'yes' : 'no'}; sign-ins and passwords: no`);
  console.log(`  PROJECT-DARK ${await fresh.close()}`);

  say('Going back: the copied folder in place of the profile, old Aether Browser again');
  removeProfile(PROFILE);
  cpSync(COPY, PROFILE, { recursive: true });
  const back = await start(OLD, PROFILE);
  assert.deepEqual(bare(await back.call('bookmarks:list')), was.bookmarks);
  assert.equal((await back.call('settings:get')).appearance.themeId, was.settings.appearance.themeId);
  assert.ok((await back.call('site:cookies', 'default', ORIGIN)).some((c) => c.name === 'session'));
  if (encrypted) {
    keysSeen.length = 0;
    await back.call('ai:listModels', 'p-local');
    assert.ok(keysSeen.includes('Bearer sk-migration-test'));
  }
  console.log(`  old app ${await back.close()}`);
  ok('bookmarks, settings, sign-in and key work as before');
  assert.ok(existsSync(COPY));
  console.log('\nMigration, backup and restore: all passed.');
} finally {
  site.close();
  site.closeAllConnections();
  try { removeProfile(work); } catch { /* the folder is in the temporary directory */ }
}
process.exit(0);

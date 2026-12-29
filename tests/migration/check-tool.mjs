/**
 * tools/check-profile on Windows, the way a person uses it: a real profile in %APPDATA%, the packaged portable
 * PROJECT-DARK, a double click on the .cmd.
 *
 *   node tests/migration/check-tool.mjs <built old app> <folder with the packages> <portable .exe>
 *
 * It writes to %APPDATA%\Aether Browser of this computer, so it runs in CI only.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { start, visit, wait } from './app.mjs';

if (!process.env.CI || process.platform !== 'win32') throw new Error('Runs only on Windows in CI: it writes to the profile of this account.');
const [OLD, PACKAGES, EXE] = process.argv.slice(2).map((p) => resolve(p));
const playwright = createRequire(join(PACKAGES, 'package.json'))('@playwright/test');
const PROFILE = join(process.env.APPDATA, 'Aether Browser');
const WORK = join(process.env.USERPROFILE, 'Aether-check');
assert.ok(!existsSync(PROFILE) && !existsSync(WORK), 'starts on a clean computer');
const say = (text) => console.warn(`\n=== ${text}`);
const ok = (text) => console.warn(`  + ${text}`);

// Not cached: a restored tab may otherwise come from the disk and never show the site its cookie.
let cookies = [];
const site = createServer((request, response) => {
  cookies.push(`${request.url} ${request.headers.cookie ?? '-'}`);
  response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...(request.url === '/login' ? { 'set-cookie': 'session=signed-in; Max-Age=31536000; Path=/' } : {}) });
  response.end(`<title>Page ${request.url}</title><h1>${request.url}</h1>`);
});
await new Promise((done) => site.listen(0, '127.0.0.1', done));
const ORIGIN = `http://127.0.0.1:${site.address().port}`;

const prints = (folder) =>
  Object.fromEntries(
    readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => join(f.parentPath, f.name))
      .sort()
      .map((path) => [path.slice(folder.length + 1), createHash('sha256').update(readFileSync(path)).digest('hex')]),
  );
/** Runs a .cmd with nothing to type and gives its exit code and what it printed. */
const run = (script, ...args) =>
  new Promise((done, failed) => {
    const child = spawn('cmd.exe', ['/d', '/c', script, ...args], { cwd: TOOL, stdio: ['ignore', 'pipe', 'pipe'] });
    const out = [];
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => out.push(d));
    child.once('error', failed);
    child.once('close', (code) => {
      const text = Buffer.concat(out).toString('utf8');
      console.warn(text.replace(/^/gm, '    | '));
      done({ code, text });
    });
  });

// A folder name with a space and Cyrillic letters, as on the owner's computer.
const TOOL = join(mkdtempSync(join(tmpdir(), 'aether-tool-')), 'Проверка Aether');
cpSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'tools', 'check-profile'), TOOL, { recursive: true });

try {
  say('No profile on this computer');
  let result = await run('check-profile.cmd', '-Answers', '1,1,1,1,3');
  assert.equal(result.code, 1);
  assert.match(result.text, /Профиля Aether на этом ПК нет/);

  say('The old Aether Browser and its profile');
  const old = await start(playwright, OLD, PROFILE);
  const folder = await old.call('bookmarks:add', { parentId: 'bar', title: 'Учёба', url: null, type: 'folder' });
  await old.call('bookmarks:add', { parentId: folder, title: 'IELTS 7.0', url: `${ORIGIN}/ielts`, type: 'bookmark' });
  if (await old.call('ai:encryptionAvailable')) {
    await old.call('settings:update', { ai: { providers: [{ id: 'p-local', kind: 'openai-compatible', name: 'Local', baseUrl: `${ORIGIN}/v1`, model: 'test-model' }], activeProviderId: 'p-local' } });
    await old.call('ai:setKey', 'p-local', 'sk-tool-test');
  }
  await visit(old, ORIGIN, '/login');
  await visit(old, ORIGIN, '/reading');
  await old.app.evaluate(({ webContents }) => Promise.all(webContents.getAllWebContents().map((c) => c.session.cookies.flushStore())));
  await wait(5000);

  say('A wrong file, then a browser that is still open');
  const portable = join(TOOL, basename(EXE));
  cpSync(EXE, portable);
  writeFileSync(join(TOOL, 'SHA256SUMS.txt'), `${'0'.repeat(64)}  ${basename(EXE)}\n`);
  result = await run('check-profile.cmd', '-Answers', '1,1,1,1,3');
  assert.equal(result.code, 1);
  assert.match(result.text, /не совпадает с контрольной суммой/);
  writeFileSync(join(TOOL, 'SHA256SUMS.txt'), `${createHash('sha256').update(readFileSync(EXE)).digest('hex')}  ${basename(EXE)}\n`);
  result = await run('check-profile.cmd', '-Answers', '1,1,1,1,3');
  assert.equal(result.code, 1);
  assert.match(result.text, /Aether открыт/);
  assert.ok(!existsSync(WORK), 'nothing was copied from an open profile');
  console.warn(`  ${await old.close()}`);

  say('The check');
  const before = prints(PROFILE);
  cookies = [];
  result = await run('check-profile.cmd', '-Answers', '1,1,1,1,3', '-AutoCloseSeconds', '45');
  assert.equal(result.code, 0);
  assert.deepEqual(prints(PROFILE), before);
  ok(`the real profile is the same: ${Object.keys(before).length} files`);
  const [name] = readdirSync(WORK);
  assert.deepEqual(prints(join(WORK, name, 'copy')), before);
  ok('the kept copy is the same as the profile');
  const report = readFileSync(join(WORK, name, 'report.txt'), 'utf8');
  assert.match(report, /ИТОГ: перенос прошёл/);
  assert.match(report, /Версия базы: \d+ -> 5/);
  assert.match(report, /Закладки: 1 -> 1/);
  assert.ok(!report.includes('127.0.0.1') && !report.includes('IELTS') && !report.includes('sk-tool'), 'no addresses, names or keys in the report');
  // The packaged browser encrypts cookies on the disk and the old one did not; the site shows which it got.
  assert.ok(cookies.some((c) => c.includes('session=signed-in')), `the restored tab is signed in: ${cookies.join('; ') || 'no request'}`);
  ok('the packaged browser on the copy is still signed in on the site');

  say('A worse result is not called good');
  result = await run('check-profile.cmd', '-Answers', '1,2,1,1,3', '-AutoCloseSeconds', '30');
  assert.equal(result.code, 2);
  assert.match(result.text, /есть расхождения/);

  say('Going back');
  writeFileSync(join(PROFILE, 'aether.db'), 'a profile that went wrong');
  mkdirSync(join(PROFILE, 'new'));
  result = await run('restore-profile.cmd', '-Answers', '1');
  assert.equal(result.code, 0);
  assert.deepEqual(prints(PROFILE), before);
  const aside = readdirSync(process.env.APPDATA).filter((n) => n.startsWith('Aether Browser.before-'));
  assert.equal(aside.length, 1);
  assert.equal(readFileSync(join(process.env.APPDATA, aside[0], 'aether.db'), 'utf8'), 'a profile that went wrong');
  ok('the profile is as it was, the other one is kept beside it');
  const back = await start(playwright, OLD, PROFILE);
  assert.ok((await back.call('bookmarks:list')).some((b) => b.title === 'IELTS 7.0'));
  console.warn(`  ${await back.close()}`);
  console.warn('\nProfile check and restore: all passed.');
} finally {
  site.close();
  site.closeAllConnections();
}
process.exit(0);

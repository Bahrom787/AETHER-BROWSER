/**
 * Media Center (stage 5): tabs that play are listed with their Media Session title, and the
 * panel's controls act on the page's own player. Pages that turn picture-in-picture off keep it
 * off, and a playing tab is not put to sleep.
 */
import { expect, test } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { launch, type Launched } from './helpers';

let ctx: Launched;
let server: Server;
let base = '';

/** A quiet 440 Hz tone, 20 seconds, 8 kHz mono 8-bit WAV. */
function tone(): Buffer {
  const rate = 8000;
  const samples = rate * 20;
  const buf = Buffer.alloc(44 + samples);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + samples, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate, 28);
  buf.writeUInt16LE(1, 32);
  buf.writeUInt16LE(8, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(samples, 40);
  for (let i = 0; i < samples; i++) buf[44 + i] = 128 + Math.round(20 * Math.sin((2 * Math.PI * 440 * i) / rate));
  return buf;
}

const AUDIO_PAGE = `<!doctype html><html><head><title>Radio page</title></head><body>
<audio id="a" src="/tone.wav" loop></audio>
<script>navigator.mediaSession.metadata = new MediaMetadata({ title: 'Test track', artist: 'Test artist', artwork: [{ src: 'http://insecure.invalid/a.png' }] });</script>
</body></html>`;

const VIDEO_PAGE = (noPip: boolean) => `<!doctype html><html><head><title>Video page</title></head><body>
<canvas id="c" width="160" height="90"></canvas><video id="v" muted ${noPip ? 'disablepictureinpicture' : ''}></video>
<script>
const c = document.getElementById('c'); const g = c.getContext('2d'); let n = 0;
setInterval(() => { g.fillStyle = n++ % 2 ? '#f00' : '#00f'; g.fillRect(0, 0, 160, 90); }, 100);
document.getElementById('v').srcObject = c.captureStream(10);
</script></body></html>`;

test.beforeAll(async () => {
  const wav = tone();
  server = createServer((req, res) => {
    if (req.url === '/tone.wav') return void res.writeHead(200, { 'content-type': 'audio/wav', 'content-length': wav.length }).end(wav);
    if (req.url === '/audio') return void res.writeHead(200, { 'content-type': 'text/html' }).end(AUDIO_PAGE);
    if (req.url === '/video') return void res.writeHead(200, { 'content-type': 'text/html' }).end(VIDEO_PAGE(false));
    if (req.url === '/video-nopip') return void res.writeHead(200, { 'content-type': 'text/html' }).end(VIDEO_PAGE(true));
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
});

type Bridge = { invoke: (channel: string, ...args: unknown[]) => Promise<unknown> };
async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  return (await ctx.ui.evaluate(
    async ([c, a]) => (globalThis as unknown as { aether: Bridge }).aether.invoke(c as string, ...(a as unknown[])),
    [channel, args] as const,
  )) as T;
}
type Tab = { id: string; url: string; loading: boolean; muted: boolean; sleeping: boolean; mediaPlaying: boolean };
type Media = { tabId: string; title: string; artist: string | null; artwork: string | null; playing: boolean; volume: number; hasVideo: boolean; canPip: boolean; inPip: boolean; site: string };
const tabs = async () => (await call<{ tabs: Tab[] }>('state:get')).tabs;
const media = async (id: string) => (await call<Media[]>('media:list')).find((m) => m.tabId === id);

async function openLoaded(url: string, activate = true): Promise<string> {
  const id = await call<string>('tab:create', { url, activate });
  await expect.poll(async () => (await tabs()).find((t) => t.id === id)?.loading, { timeout: 15_000 }).toBe(false);
  return id;
}

test('a playing tab shows in the Media Center and its controls act on the page', async () => {
  const id = await openLoaded(`${base}/audio`);
  // Nothing played yet, so nothing is listed and the toolbar button stays hidden.
  expect(await media(id)).toBeUndefined();
  await expect(ctx.ui.getByRole('button', { name: 'Media Center' })).toHaveCount(0);

  await call('media:control', id, 'play');
  await expect.poll(async () => (await tabs()).find((t) => t.id === id)?.mediaPlaying, { timeout: 10_000 }).toBe(true);
  const info = await media(id);
  expect(info).toMatchObject({ title: 'Test track', artist: 'Test artist', playing: true, hasVideo: false, site: '127.0.0.1' });
  // Artwork that is not https is never loaded.
  expect(info?.artwork).toBeNull();

  // A tab that plays is not put to sleep, even when asked.
  await openLoaded('about:blank');
  expect(await call<boolean>('tab:sleep', id)).toBe(false);
  expect((await tabs()).find((t) => t.id === id)?.sleeping).toBe(false);

  await ctx.ui.getByRole('button', { name: 'Media Center' }).click();
  const row = ctx.ui.locator(`[data-testid="media-row"][data-tab="${id}"]`);
  await expect(row.getByTestId('media-title')).toHaveText('Test track');
  await expect(row).toContainText('Test artist · 127.0.0.1');

  await row.getByTestId('media-play').click();
  await expect.poll(async () => (await media(id))?.playing).toBe(false);
  await expect(row.getByRole('button', { name: 'Play' })).toBeVisible();

  await row.getByTestId('media-volume').fill('40');
  await expect.poll(async () => (await media(id))?.volume).toBeCloseTo(0.4, 2);

  await row.getByTestId('media-mute').click();
  await expect.poll(async () => (await tabs()).find((t) => t.id === id)?.muted).toBe(true);
  await row.getByTestId('media-mute').click();
  await expect.poll(async () => (await tabs()).find((t) => t.id === id)?.muted).toBe(false);

  await row.getByRole('button', { name: 'Go to tab' }).click();
  await expect
    .poll(async () => {
      const state = await call<{ activeWorkspaceId: string; activeTabs: Record<string, string | null> }>('state:get');
      return state.activeTabs[state.activeWorkspaceId];
    })
    .toBe(id);

  // Audio has no picture-in-picture button.
  await expect(row.getByTestId('media-pip')).toHaveCount(0);
  await call('tab:close', id);
});

test('picture-in-picture follows what the page allows', async () => {
  const blocked = await openLoaded(`${base}/video-nopip`);
  await call('media:control', blocked, 'play');
  await expect.poll(async () => (await media(blocked))?.playing, { timeout: 10_000 }).toBe(true);
  expect(await media(blocked)).toMatchObject({ hasVideo: true, canPip: false, inPip: false });
  await expect(call('media:control', blocked, 'pip')).rejects.toThrow(/does not allow picture-in-picture/);
  expect((await media(blocked))?.inPip).toBe(false);

  const allowed = await openLoaded(`${base}/video`);
  await call('media:control', allowed, 'play');
  await expect.poll(async () => (await media(allowed))?.playing, { timeout: 10_000 }).toBe(true);
  expect((await media(allowed))?.canPip).toBe(true);
  await call('media:control', allowed, 'pip');
  await expect.poll(async () => (await media(allowed))?.inPip, { timeout: 10_000 }).toBe(true);
  await call('media:control', allowed, 'pip');
  await expect.poll(async () => (await media(allowed))?.inPip, { timeout: 10_000 }).toBe(false);
});

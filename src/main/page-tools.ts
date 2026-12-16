/**
 * Developer Mode helpers. Everything here works through public Electron/Chromium APIs on the
 * tab's own WebContents: scripts run in an isolated world (the page cannot see or tamper with
 * them) and nothing weakens the page's security settings.
 */
import { app, nativeImage, type WebContents } from 'electron';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { A11yIssue, PageInfo } from '@shared/types';
import type { TabManager } from './managers/tab-manager';
import type { SessionManager } from './managers/session-manager';
import { hostOf } from '@shared/url';

const ISOLATED_WORLD = 1001;

async function runIsolated<T>(wc: WebContents, code: string): Promise<T> {
  return (await wc.executeJavaScriptInIsolatedWorld(ISOLATED_WORLD, [{ code }], false)) as T;
}

const PAGE_META_SCRIPT = `(() => {
  const meta = (name) => document.querySelector('meta[name="' + name + '"]')?.getAttribute('content') ?? null;
  const nav = performance.getEntriesByType('navigation')[0];
  const timing = nav ? {
    dns: Math.round(nav.domainLookupEnd - nav.domainLookupStart),
    connect: Math.round(nav.connectEnd - nav.connectStart),
    ttfb: Math.round(nav.responseStart - nav.requestStart),
    domContentLoaded: Math.round(nav.domContentLoadedEventEnd),
    load: Math.round(nav.loadEventEnd),
    transferSize: nav.transferSize,
  } : null;
  return { description: meta('description'), generator: meta('generator'), viewport: meta('viewport'), lang: document.documentElement.lang || null, timing };
})()`;

/** A small set of WCAG-inspired checks that need no third-party library. */
export const A11Y_SCRIPT = `(() => {
  const issues = [];
  const sel = (el) => {
    if (el.id) return '#' + CSS.escape(el.id);
    const parts = [];
    let node = el;
    while (node && node.nodeType === 1 && parts.length < 4) {
      let part = node.tagName.toLowerCase();
      if (node.classList.length) part += '.' + [...node.classList].slice(0, 2).map((c) => CSS.escape(c)).join('.');
      parts.unshift(part);
      node = node.parentElement;
    }
    return parts.join(' > ');
  };
  const push = (rule, severity, message, el) => { if (issues.length < 200) issues.push({ rule, severity, message, selector: el ? sel(el) : 'document' }); };
  if (!document.documentElement.lang) push('html-lang', 'error', 'The <html> element has no lang attribute.', document.documentElement);
  if (!document.title.trim()) push('document-title', 'error', 'The page has no <title>.', null);
  document.querySelectorAll('img').forEach((img) => { if (!img.hasAttribute('alt')) push('image-alt', 'error', 'Image without an alt attribute.', img); });
  const named = (el) => (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.getAttribute('title') || el.textContent || '').trim().length > 0 || el.querySelector('img[alt]:not([alt=""]), svg[aria-label]');
  document.querySelectorAll('button, [role="button"], a[href]').forEach((el) => { if (!named(el)) push(el.tagName === 'A' ? 'link-name' : 'button-name', 'error', 'Interactive element without an accessible name.', el); });
  document.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"]), select, textarea').forEach((el) => {
    const labelled = el.labels?.length || el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.getAttribute('title');
    if (!labelled) push('label', 'error', 'Form field without a label.', el);
  });
  let last = 0;
  document.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach((h) => {
    const level = Number(h.tagName[1]);
    if (last && level > last + 1) push('heading-order', 'warning', 'Heading level skipped (h' + last + ' to h' + level + ').', h);
    last = level;
  });
  if (document.querySelectorAll('h1').length === 0) push('page-has-heading-one', 'warning', 'The page has no <h1>.', null);
  const ids = new Map();
  document.querySelectorAll('[id]').forEach((el) => ids.set(el.id, (ids.get(el.id) || 0) + 1));
  for (const [id, count] of ids) if (count > 1) push('duplicate-id', 'warning', 'The id "' + id + '" is used ' + count + ' times.', document.getElementById(id));
  const lum = (r, g, b) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const parse = (c) => { const m = c.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(',').map((x) => parseFloat(x)); return p.length >= 3 && (p[3] === undefined || p[3] > 0.9) ? p : null; };
  const bgOf = (el) => { let n = el; while (n) { const c = parse(getComputedStyle(n).backgroundColor); if (c) return c; n = n.parentElement; } return [255, 255, 255]; };
  let checked = 0;
  for (const el of document.querySelectorAll('p, span, a, li, td, button, label, h1, h2, h3, h4')) {
    if (checked > 400) break;
    if (!el.childNodes.length || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none') continue;
    checked++;
    const fg = parse(style.color); if (!fg) continue;
    const bg = bgOf(el);
    const l1 = lum(fg[0], fg[1], fg[2]), l2 = lum(bg[0], bg[1], bg[2]);
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    const large = parseFloat(style.fontSize) >= 24 || (parseFloat(style.fontSize) >= 18.66 && Number(style.fontWeight) >= 700);
    if (ratio < (large ? 3 : 4.5)) push('color-contrast', 'warning', 'Low text contrast (' + ratio.toFixed(2) + ':1).', el);
  }
  return issues;
})()`;

export class PageTools {
  private cssKeys = new Map<string, Set<string>>();

  constructor(
    private readonly tabs: TabManager,
    private readonly sessions: SessionManager,
  ) {}

  private wc(tabId: string): WebContents {
    const wc = this.tabs.webContentsOf(tabId);
    if (!wc) throw new Error('The tab is not loaded.');
    return wc;
  }

  async pageInfo(tabId: string): Promise<PageInfo> {
    const wc = this.wc(tabId);
    const tab = this.tabs.model.getTab(tabId);
    const url = wc.getURL();
    let meta: { description: string | null; generator: string | null; viewport: string | null; lang: string | null; timing: Record<string, number> | null } = {
      description: null,
      generator: null,
      viewport: null,
      lang: null,
      timing: null,
    };
    if (/^https?:|^file:/.test(url)) meta = await runIsolated<typeof meta>(wc, PAGE_META_SCRIPT).catch(() => meta);
    const cookies = /^https?:/.test(url) ? await wc.session.cookies.get({ url }).catch(() => []) : [];
    return {
      url,
      title: wc.getTitle(),
      security: tab?.security ?? 'internal',
      certificate: url.startsWith('https://') ? this.sessions.certificateFor(hostOf(url)) : null,
      cookies: cookies.length,
      zoom: wc.getZoomFactor(),
      timing: meta.timing,
      meta: { description: meta.description, generator: meta.generator, lang: meta.lang, viewport: meta.viewport },
    };
  }

  async a11y(tabId: string): Promise<A11yIssue[]> {
    const wc = this.wc(tabId);
    if (!/^https?:|^file:/.test(wc.getURL())) return [];
    return runIsolated<A11yIssue[]>(wc, A11Y_SCRIPT);
  }

  async insertCss(tabId: string, css: string): Promise<string> {
    if (css.length > 500_000) throw new Error('The stylesheet is too large.');
    const key = await this.wc(tabId).insertCSS(css, { cssOrigin: 'author' });
    const set = this.cssKeys.get(tabId) ?? new Set<string>();
    set.add(key);
    this.cssKeys.set(tabId, set);
    return key;
  }

  async removeCss(tabId: string, key: string): Promise<void> {
    if (!this.cssKeys.get(tabId)?.has(key)) return;
    await this.wc(tabId).removeInsertedCSS(key);
    this.cssKeys.get(tabId)?.delete(key);
  }

  emulate(tabId: string, config: { width: number; height: number; scale: number; mobile: boolean } | null): void {
    const wc = this.wc(tabId);
    const tab = this.tabs.model.getTab(tabId);
    if (!config) {
      wc.disableDeviceEmulation();
      if (tab) tab.emulation = null;
      return;
    }
    const width = Math.round(Math.min(4000, Math.max(200, config.width)));
    const height = Math.round(Math.min(4000, Math.max(200, config.height)));
    const scale = Math.min(4, Math.max(1, config.scale));
    wc.enableDeviceEmulation({
      screenPosition: config.mobile ? 'mobile' : 'desktop',
      screenSize: { width, height },
      viewPosition: { x: 0, y: 0 },
      deviceScaleFactor: scale,
      viewSize: { width, height },
      scale: 1,
    });
    if (tab) tab.emulation = { width, height, scale, mobile: config.mobile };
  }

  /** Returns a PNG data URL of the visible area (used by the color picker). */
  async capture(tabId: string): Promise<string | null> {
    const image = await this.wc(tabId).capturePage();
    return image.isEmpty() ? null : image.toDataURL();
  }

  async screenshot(tabId: string, fullPage: boolean): Promise<{ path: string; dataUrl: string } | null> {
    const wc = this.wc(tabId);
    let png: Buffer;
    if (fullPage) {
      png = await this.fullPageScreenshot(wc);
    } else {
      const image = await wc.capturePage();
      if (image.isEmpty()) return null;
      png = image.toPNG();
    }
    const dir = join(app.getPath('pictures'), 'Aether Screenshots');
    await mkdir(dir, { recursive: true });
    const name = `${(hostOf(wc.getURL()) || 'page').replace(/[^a-z0-9.-]/gi, '_')}-${new Date().toISOString().replace(/[:.]/g, '-')}.png`;
    const path = join(dir, name);
    await writeFile(path, png);
    const thumb = nativeImage.createFromBuffer(png);
    return { path, dataUrl: thumb.isEmpty() ? '' : thumb.resize({ width: 480 }).toDataURL() };
  }

  /** Uses the DevTools protocol on the tab itself (the same API Chromium's own screenshot command uses). */
  private async fullPageScreenshot(wc: WebContents): Promise<Buffer> {
    const dbg = wc.debugger;
    const attachedHere = !dbg.isAttached();
    if (attachedHere) dbg.attach('1.3');
    try {
      const metrics = (await dbg.sendCommand('Page.getLayoutMetrics')) as { cssContentSize?: { width: number; height: number }; contentSize: { width: number; height: number } };
      const size = metrics.cssContentSize ?? metrics.contentSize;
      const result = (await dbg.sendCommand('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width: Math.ceil(size.width), height: Math.min(Math.ceil(size.height), 16384), scale: 1 },
      })) as { data: string };
      return Buffer.from(result.data, 'base64');
    } finally {
      if (attachedHere && dbg.isAttached()) dbg.detach();
    }
  }

  /** Reads the visible text of the page. Only called on an explicit user action. */
  async pageText(tabId: string, maxChars: number): Promise<{ title: string; url: string; text: string; truncated: boolean; contentType: string }> {
    const wc = this.wc(tabId);
    const url = wc.getURL();
    if (!/^https?:|^file:/.test(url)) return { title: wc.getTitle(), url, text: '', truncated: false, contentType: '' };
    const result = await runIsolated<{ text: string; contentType: string }>(
      wc,
      `({ text: (document.body ? document.body.innerText : document.documentElement.textContent || ''), contentType: document.contentType })`,
    );
    const text = result.text.replace(/\n{3,}/g, '\n\n').trim();
    return { title: wc.getTitle(), url, text: text.slice(0, maxChars), truncated: text.length > maxChars, contentType: result.contentType };
  }
}

/**
 * Tab Manager: owns one WebContentsView per awake tab and keeps the BrowserModel in sync
 * with what Chromium reports (title, favicon, navigation state, audio, crashes...).
 */
import { EventEmitter } from 'node:events';
import { type BrowserWindow, dialog, WebContentsView, type Input, type WebContents } from 'electron';
import type { CreateTabOptions } from '@shared/ipc';
import type { Rect, TabState, ViewPlacement } from '@shared/types';
import { NEW_TAB_URL, isAllowedTabUrl, normalizeInput } from '@shared/url';
import { type BrowserModel, newTabState } from '../model';
import { PRELOAD_INTERNAL, debugLog } from '../paths';
import type { HistoryManager } from './history-manager';
import type { SessionManager } from './session-manager';
import type { SettingsManager } from './settings-manager';

export interface TabManagerEvents {
  changed: [];
  input: [tabId: string, input: Input, event: Electron.Event];
  'context-menu': [tabId: string, params: Electron.ContextMenuParams];
  'html-fullscreen': [tabId: string, value: boolean];
  navigated: [tabId: string, url: string];
  closed: [tabId: string];
}

const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];
const NET_ABORTED = -3;

export function nextZoom(current: number, direction: 'in' | 'out'): number {
  if (direction === 'in') return ZOOM_STEPS.find((z) => z > current + 0.001) ?? (ZOOM_STEPS[ZOOM_STEPS.length - 1] as number);
  return [...ZOOM_STEPS].reverse().find((z) => z < current - 0.001) ?? (ZOOM_STEPS[0] as number);
}

export function securityOf(url: string): TabState['security'] {
  if (url.startsWith('https://')) return 'secure';
  if (url.startsWith('http://')) {
    return /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?/.test(url) ? 'secure' : 'insecure';
  }
  if (url.startsWith('file://')) return 'file';
  return 'internal';
}

export class TabManager extends EventEmitter<TabManagerEvents> {
  readonly views = new Map<string, WebContentsView>();
  private window: BrowserWindow | null = null;
  private placements = new Map<string, ViewPlacement>();
  private closing = new Set<string>();
  private overlayOpen = false;
  /** History to restore when a sleeping tab wakes up. */
  private pendingHistory = new Map<string, { entries: { url: string; title: string }[]; index: number }>();

  constructor(
    readonly model: BrowserModel,
    private readonly sessions: SessionManager,
    private readonly history: HistoryManager,
    private readonly settings: SettingsManager,
  ) {
    super();
  }

  attachWindow(window: BrowserWindow): void {
    this.window = window;
  }

  setPendingHistory(tabId: string, history: { entries: { url: string; title: string }[]; index: number }): void {
    this.pendingHistory.set(tabId, history);
  }

  private changed(): void {
    this.emit('changed');
  }

  resolveInput(input: string): string {
    const s = this.settings.get().search;
    return normalizeInput(input, s.engine, s.customTemplate);
  }

  // ---------------- lifecycle ----------------

  create(options: CreateTabOptions = {}): TabState {
    const workspaceId =
      options.workspaceId && this.model.workspaces.some((w) => w.id === options.workspaceId)
        ? options.workspaceId
        : this.model.activeWorkspaceId;
    const ws = this.model.workspaces.find((w) => w.id === workspaceId);
    let url = options.url ? this.resolveInput(options.url) : NEW_TAB_URL;
    if (!isAllowedTabUrl(url)) url = NEW_TAB_URL;
    const tab = newTabState({
      workspaceId,
      profileId: ws?.profileId ?? 'default',
      url,
      title: url === NEW_TAB_URL ? 'New Tab' : url,
      pinned: options.pinned ?? false,
      security: securityOf(url),
    });
    this.model.addTab(tab, options.afterTabId);
    if (options.activate !== false) {
      this.activate(tab.id);
    } else {
      // Background tabs start loading right away, like in other browsers.
      this.ensureView(tab);
    }
    this.changed();
    return tab;
  }

  activate(tabId: string): void {
    const tab = this.model.activate(tabId);
    if (!tab) return;
    this.ensureView(tab);
    this.changed();
  }

  /** Creates the WebContentsView for a tab that does not have a live page yet. */
  ensureView(tab: TabState): WebContentsView {
    const existing = this.views.get(tab.id);
    if (existing && !existing.webContents.isDestroyed()) return existing;

    const view = new WebContentsView({
      webPreferences: {
        preload: PRELOAD_INTERNAL,
        session: this.sessions.get(tab.profileId),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        nodeIntegrationInSubFrames: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        webviewTag: false,
        plugins: true, // Chromium's built-in PDF viewer
        spellcheck: true,
        safeDialogs: true,
        backgroundThrottling: true,
        navigateOnDragDrop: false,
        autoplayPolicy: 'document-user-activation-required',
      },
    });
    view.setBackgroundColor('#ffffffff');
    view.setVisible(false);
    this.views.set(tab.id, view);
    this.window?.contentView.addChildView(view);
    this.wire(tab.id, view.webContents);

    tab.sleeping = false;
    tab.crashed = false;
    const pending = this.pendingHistory.get(tab.id);
    this.pendingHistory.delete(tab.id);
    if (pending && pending.entries.length > 0) {
      void view.webContents.navigationHistory
        .restore({ entries: pending.entries, index: Math.min(pending.index, pending.entries.length - 1) })
        .catch(() => undefined);
    } else {
      void view.webContents.loadURL(tab.url).catch(() => undefined);
    }
    if (tab.zoom !== 1) view.webContents.setZoomFactor(tab.zoom);
    this.applyPlacement(tab.id);
    return view;
  }

  private wire(tabId: string, wc: WebContents): void {
    const update = (patch: Partial<TabState>) => {
      const tab = this.model.getTab(tabId);
      if (!tab) return;
      Object.assign(tab, patch);
      this.changed();
    };
    const navState = () => ({
      canGoBack: wc.navigationHistory.canGoBack(),
      canGoForward: wc.navigationHistory.canGoForward(),
    });

    wc.setWindowOpenHandler((details) => {
      if (!isAllowedTabUrl(details.url) || details.url.startsWith('aether://')) return { action: 'deny' };
      // Real popups (OAuth, payment windows) keep window.opener; they get a hardened child window.
      if (details.disposition === 'new-window' && details.features) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 520,
            height: 680,
            autoHideMenuBar: true,
            webPreferences: {
              session: wc.session,
              sandbox: true,
              contextIsolation: true,
              nodeIntegration: false,
              webSecurity: true,
            },
          },
        };
      }
      const tab = this.model.getTab(tabId);
      this.create({
        url: details.url,
        workspaceId: tab?.workspaceId,
        afterTabId: tabId,
        activate: details.disposition !== 'background-tab',
      });
      return { action: 'deny' };
    });

    wc.on('will-navigate', (event, url) => {
      if (!isAllowedTabUrl(url)) event.preventDefault();
      // Web pages may never navigate themselves into privileged internal pages.
      const current = wc.getURL();
      if (url.startsWith('aether://') && current && !current.startsWith('aether://')) event.preventDefault();
    });
    wc.on('will-redirect', (event, url) => {
      if (!isAllowedTabUrl(url) || url.startsWith('aether://')) event.preventDefault();
    });

    wc.on('did-start-loading', () => update({ loading: true }));
    wc.on('did-stop-loading', () => update({ loading: false, ...navState() }));
    wc.on('did-navigate', (_e, url) => {
      update({ url, security: securityOf(url), error: url.startsWith('aether://error') ? this.model.getTab(tabId)?.error ?? null : null, find: null, ...navState() });
      this.history.recordVisit(url, wc.getTitle());
      this.emit('navigated', tabId, url);
    });
    wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
      if (!isMainFrame) return;
      update({ url, ...navState() });
      this.history.recordVisit(url, wc.getTitle());
    });
    wc.on('page-title-updated', (_e, title) => {
      update({ title });
      this.history.updateTitle(wc.getURL(), title);
    });
    wc.on('page-favicon-updated', (_e, favicons) => {
      const icon = favicons.find((f) => /^(https?:|data:image\/)/.test(f)) ?? null;
      update({ favicon: icon });
    });
    wc.on('console-message', (event) => {
      if (event.level === 'warning' || event.level === 'error') debugLog('console', tabId, event.level, event.message);
    });
    wc.on('did-finish-load', () => debugLog('loaded', tabId, wc.getURL()));
    wc.on('did-fail-load', (_e, code, description, url, isMainFrame) => {
      debugLog('fail', tabId, code, description, url, isMainFrame);
      if (!isMainFrame || code === NET_ABORTED) return;
      update({ loading: false, error: { code, description, url }, security: code <= -200 && code > -300 ? 'error' : securityOf(url) });
      const params = new URLSearchParams({ code: String(code), description, url });
      void wc.loadURL(`aether://error/?${params.toString()}`).catch(() => undefined);
    });
    wc.on('render-process-gone', (_e, details) => {
      if (details.reason === 'clean-exit') return;
      update({ crashed: true, loading: false });
    });
    wc.on('unresponsive', () => {
      const win = this.window;
      if (!win) return;
      const tab = this.model.getTab(tabId);
      void dialog
        .showMessageBox(win, {
          type: 'warning',
          message: `"${tab?.title || 'This page'}" is not responding`,
          detail: 'You can wait for it or close the page.',
          buttons: ['Wait', 'Close page'],
          cancelId: 0,
          defaultId: 0,
        })
        .then(({ response }) => {
          if (response === 1) this.forceClose(tabId);
        });
    });
    wc.on('audio-state-changed', (event) => update({ audible: event.audible }));
    wc.on('found-in-page', (_e, result) => {
      if (result.finalUpdate) update({ find: { activeMatchOrdinal: result.activeMatchOrdinal, matches: result.matches } });
    });
    wc.on('enter-html-full-screen', () => {
      update({ htmlFullscreen: true });
      this.emit('html-fullscreen', tabId, true);
    });
    wc.on('leave-html-full-screen', () => {
      update({ htmlFullscreen: false });
      this.emit('html-fullscreen', tabId, false);
    });
    wc.on('zoom-changed', (_e, direction) => this.zoom(tabId, direction === 'in' ? 'in' : 'out'));
    wc.on('context-menu', (_e, params) => this.emit('context-menu', tabId, params));
    wc.on('before-input-event', (event, input) => this.emit('input', tabId, input, event));
    wc.on('focus', () => {
      const split = this.model.splitOf(tabId);
      if (split && split.focusedTabId !== tabId) {
        split.focusedTabId = tabId;
        this.model.activeTabs[split.workspaceId] = tabId;
        this.changed();
      }
    });
    wc.on('will-prevent-unload', (event) => {
      // Only reached when closing or sleeping a page that has a beforeunload handler.
      if (!this.closing.has(tabId)) return; // sleeping: keep the page, it may hold unsaved data
      const win = this.window;
      const choice = win
        ? dialog.showMessageBoxSync(win, {
            type: 'question',
            buttons: ['Leave', 'Stay'],
            defaultId: 1,
            cancelId: 1,
            message: 'Leave site?',
            detail: 'Changes you made may not be saved.',
          })
        : 0;
      if (choice === 0) event.preventDefault();
      else this.closing.delete(tabId);
    });
    wc.once('destroyed', () => this.onDestroyed(tabId));
  }

  private onDestroyed(tabId: string): void {
    const view = this.views.get(tabId);
    this.views.delete(tabId);
    if (view && this.window && !this.window.isDestroyed()) this.window.contentView.removeChildView(view);
    if (this.closing.has(tabId)) {
      this.closing.delete(tabId);
      this.finalizeClose(tabId);
    } else {
      const tab = this.model.getTab(tabId);
      if (tab) {
        tab.sleeping = true;
        tab.loading = false;
        tab.audible = false;
      }
      this.changed();
    }
  }

  private snapshotHistory(tabId: string): { entries: { url: string; title: string }[]; index: number } | null {
    const view = this.views.get(tabId);
    if (view && !view.webContents.isDestroyed()) {
      const entries = view.webContents.navigationHistory
        .getAllEntries()
        .filter((e) => isAllowedTabUrl(e.url))
        .map((e) => ({ url: e.url, title: e.title }));
      return { entries, index: Math.max(0, view.webContents.navigationHistory.getActiveIndex()) };
    }
    return this.pendingHistory.get(tabId) ?? null;
  }

  historyOf(tabId: string): { entries: { url: string; title: string }[]; index: number } | null {
    return this.snapshotHistory(tabId);
  }

  close(tabId: string): void {
    const tab = this.model.getTab(tabId);
    if (!tab) return;
    const view = this.views.get(tabId);
    if (!view || view.webContents.isDestroyed() || tab.crashed) {
      this.finalizeClose(tabId);
      return;
    }
    this.closing.add(tabId);
    // Gives the page a chance to warn about unsaved changes (beforeunload).
    view.webContents.close({ waitForBeforeUnload: true });
  }

  private forceClose(tabId: string): void {
    const view = this.views.get(tabId);
    this.closing.add(tabId);
    if (view && !view.webContents.isDestroyed()) view.webContents.close();
    else this.finalizeClose(tabId);
  }

  private finalizeClose(tabId: string): void {
    const tab = this.model.getTab(tabId);
    if (!tab) return;
    const history = this.snapshotHistory(tabId) ?? undefined;
    this.pendingHistory.delete(tabId);
    const wsId = tab.workspaceId;
    const nextActive = this.model.removeTab(tabId, history);
    this.placements.delete(tabId);
    this.emit('closed', tabId);
    if (nextActive) this.activate(nextActive);
    else if (wsId === this.model.activeWorkspaceId) this.create({ workspaceId: wsId });
    this.changed();
  }

  reopenClosed(): string | null {
    const entry = this.model.popClosed();
    if (!entry) return null;
    const ws = this.model.workspaces.find((w) => w.id === entry.workspaceId);
    const tab = newTabState({
      workspaceId: entry.workspaceId,
      profileId: ws?.profileId ?? 'default',
      url: entry.url,
      title: entry.title,
      pinned: entry.pinned,
      security: securityOf(entry.url),
    });
    this.model.addTab(tab);
    this.model.moveTab(tab.id, entry.index);
    if (entry.groupId && this.model.groups.some((g) => g.id === entry.groupId)) this.model.setGroup(tab.id, entry.groupId);
    if (entry.history.length) this.pendingHistory.set(tab.id, { entries: entry.history, index: entry.historyIndex });
    this.activate(tab.id);
    return tab.id;
  }

  /** Puts a tab to sleep. Refuses when the page is playing audio or warns about unsaved data. */
  sleep(tabId: string): boolean {
    const tab = this.model.getTab(tabId);
    const view = this.views.get(tabId);
    if (!tab || !view || view.webContents.isDestroyed()) return false;
    if (tab.audible || view.webContents.isCurrentlyAudible() || view.webContents.isDevToolsOpened()) return false;
    if (this.model.visibleTabIds().includes(tabId)) return false;
    const history = this.snapshotHistory(tabId);
    if (history) this.pendingHistory.set(tabId, history);
    // waitForBeforeUnload: pages with unsaved changes cancel the close and stay awake.
    view.webContents.close({ waitForBeforeUnload: true });
    return true;
  }

  closeOthers(tabId: string): void {
    const tab = this.model.getTab(tabId);
    if (!tab) return;
    for (const other of this.model.tabsOf(tab.workspaceId)) {
      if (other.id !== tabId && !other.pinned) this.close(other.id);
    }
  }

  duplicate(tabId: string): string | null {
    const tab = this.model.getTab(tabId);
    if (!tab) return null;
    const history = this.snapshotHistory(tabId);
    const copy = newTabState({
      workspaceId: tab.workspaceId,
      profileId: tab.profileId,
      url: tab.url,
      title: tab.title,
      favicon: tab.favicon,
      security: tab.security,
    });
    this.model.addTab(copy, tabId);
    if (history) this.pendingHistory.set(copy.id, history);
    this.activate(copy.id);
    return copy.id;
  }

  // ---------------- navigation ----------------

  webContentsOf(tabId: string): WebContents | null {
    const view = this.views.get(tabId);
    return view && !view.webContents.isDestroyed() ? view.webContents : null;
  }

  navigate(tabId: string | null, input: string, allowInternal = true): void {
    const id = tabId ?? this.model.activeTab()?.id;
    let url = this.resolveInput(input);
    if (!isAllowedTabUrl(url) || (!allowInternal && url.startsWith('aether://'))) url = this.resolveInput(`"${input}"`);
    if (!id) {
      this.create({ url });
      return;
    }
    const tab = this.model.getTab(id);
    if (!tab) return;
    tab.url = url;
    tab.error = null;
    tab.crashed = false;
    const wc = this.webContentsOf(id);
    if (wc) void wc.loadURL(url).catch(() => undefined);
    else {
      this.pendingHistory.delete(id);
      this.ensureView(tab);
    }
    this.changed();
  }

  back(tabId: string): void {
    const wc = this.webContentsOf(tabId);
    if (wc?.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
  }

  forward(tabId: string): void {
    const wc = this.webContentsOf(tabId);
    if (wc?.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
  }

  goToIndex(tabId: string, index: number): void {
    this.webContentsOf(tabId)?.navigationHistory.goToIndex(index);
  }

  reload(tabId: string, ignoreCache: boolean): void {
    const tab = this.model.getTab(tabId);
    if (!tab) return;
    const wc = this.webContentsOf(tabId);
    if (!wc || tab.crashed) {
      // Crashed or sleeping tabs are recreated.
      const view = this.views.get(tabId);
      if (view && !view.webContents.isDestroyed()) {
        this.views.delete(tabId);
        this.window?.contentView.removeChildView(view);
        view.webContents.close();
      }
      tab.crashed = false;
      this.ensureView(tab);
      this.changed();
      return;
    }
    const errorUrl = tab.error?.url;
    if (wc.getURL().startsWith('aether://error') && errorUrl) {
      void wc.loadURL(errorUrl).catch(() => undefined);
      return;
    }
    if (ignoreCache) wc.reloadIgnoringCache();
    else wc.reload();
  }

  stop(tabId: string): void {
    this.webContentsOf(tabId)?.stop();
  }

  zoom(tabId: string, action: 'in' | 'out' | 'reset' | number): void {
    const tab = this.model.getTab(tabId);
    const wc = this.webContentsOf(tabId);
    if (!tab || !wc) return;
    const value =
      typeof action === 'number' ? Math.min(5, Math.max(0.25, action)) : action === 'reset' ? 1 : nextZoom(wc.getZoomFactor(), action);
    wc.setZoomFactor(value);
    tab.zoom = value;
    this.changed();
  }

  setMuted(tabId: string, muted: boolean): void {
    const tab = this.model.getTab(tabId);
    if (!tab) return;
    tab.muted = muted;
    this.webContentsOf(tabId)?.setAudioMuted(muted);
    this.changed();
  }

  find(tabId: string, text: string, options: { forward: boolean; findNext: boolean; matchCase: boolean }): void {
    const wc = this.webContentsOf(tabId);
    if (!wc) return;
    if (!text) {
      wc.stopFindInPage('clearSelection');
      const tab = this.model.getTab(tabId);
      if (tab) tab.find = null;
      this.changed();
      return;
    }
    wc.findInPage(text.slice(0, 500), options);
  }

  stopFind(tabId: string): void {
    this.webContentsOf(tabId)?.stopFindInPage('keepSelection');
    const tab = this.model.getTab(tabId);
    if (tab) tab.find = null;
    this.changed();
  }

  toggleDevTools(tabId: string): void {
    const wc = this.webContentsOf(tabId);
    if (!wc) return;
    if (wc.isDevToolsOpened()) wc.closeDevTools();
    else wc.openDevTools({ mode: 'detach', activate: true });
  }

  // ---------------- layout ----------------

  /** Applies the content rectangles measured by the UI. Views not listed are hidden. */
  layout(placements: ViewPlacement[]): void {
    debugLog('layout', JSON.stringify(placements));
    this.placements = new Map(placements.map((p) => [p.tabId, p]));
    for (const id of this.views.keys()) this.applyPlacement(id);
  }

  setOverlay(open: boolean): void {
    debugLog('overlay', open);
    this.overlayOpen = open;
    for (const id of this.views.keys()) this.applyPlacement(id);
  }

  private applyPlacement(tabId: string): void {
    const view = this.views.get(tabId);
    if (!view) return;
    const placement = this.placements.get(tabId);
    const tab = this.model.getTab(tabId);
    const visible = !!placement && !this.overlayOpen && !!tab && !tab.crashed && placement.bounds.width > 0 && placement.bounds.height > 0;
    if (visible && placement) {
      view.setBounds(roundRect(placement.bounds));
      view.setBorderRadius(Math.max(0, Math.round(placement.radius)));
    }
    view.setVisible(visible);
  }

  focusActive(): void {
    const active = this.model.activeTab();
    if (active) this.webContentsOf(active.id)?.focus();
  }

  destroyAll(): void {
    for (const view of this.views.values()) {
      if (!view.webContents.isDestroyed()) view.webContents.close();
    }
    this.views.clear();
  }
}

function roundRect(r: Rect): Rect {
  return { x: Math.round(r.x), y: Math.round(r.y), width: Math.max(0, Math.round(r.width)), height: Math.max(0, Math.round(r.height)) };
}

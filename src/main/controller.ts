/**
 * Wires every manager together: owns the window, the IPC handlers, keyboard shortcuts,
 * session persistence and the state broadcast to the UI.
 */
import { app, type BrowserWindow, dialog, Menu, nativeTheme, session, shell, type Input, type WebContents } from 'electron';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { extname, join } from 'node:path';
import type { CommandId } from '@shared/commands';
import { COMMAND_IDS, findCommandForInput } from '@shared/commands';
import type { BrowserSnapshot, SpacesExport, SplitMode, SuggestionItem } from '@shared/types';
import { appearanceExportSchema, effectiveKeybindings, settingsSchema, type Settings } from '@shared/settings';
import { UI_MODES, type UiMode } from '@shared/fullscreen';
import { NEW_TAB_URL, buildSearchUrl, hostOf, isAllowedTabUrl, normalizeInput } from '@shared/url';
import { fuzzyMatch } from '@shared/fuzzy';
import { AppDatabase } from './db/database';
import { Broadcaster } from './broadcaster';
import { BrowserModel, DEFAULT_PROFILE, type PersistedState } from './model';
import { HistoryManager } from './managers/history-manager';
import { BookmarkManager } from './managers/bookmark-manager';
import { PermissionStore } from './managers/permission-store';
import { PermissionManager } from './managers/permission-manager';
import { SettingsManager } from './managers/settings-manager';
import { DownloadManager } from './managers/download-manager';
import { SessionManager } from './managers/session-manager';
import { TabManager } from './managers/tab-manager';
import { FullscreenManager } from './managers/fullscreen-manager';
import { PerformanceManager } from './managers/performance-manager';
import { ExtensionManager } from './managers/extension-manager';
import { UpdateManager } from './managers/update-manager';
import { ExtensionPanel } from './managers/extension-panel';
import { applyNativeMaterial, applyTitleBarOverlay, createMainWindow } from './managers/window-manager';
import { AiManager } from './ai/ai-manager';
import { ChatStore } from './ai/chat-store';
import { chatToMarkdown, chatToText, exportFileName, type ChatMessage } from '@shared/ai-chat';
import { PageTools } from './page-tools';
import { IpcRouter, bool, num, oneOf, str, strArray } from './ipc';
import { BOOKMARK_IMPORT_LIMITS, parseBookmarksHtml } from '@shared/bookmark-html';
import { showPageMenu, showTabMenu, type ContextMenuDeps } from './context-menu';
import { buildAppMenu } from './app-menu';
import { installProtocol, wallpaperDir } from './protocol';
import { debugLog } from './paths';
import { TabSetStore } from './tab-set-store';
import { parseSpacesExport } from '@shared/spaces';
import { TAB_TEXT_LIMITS, findInText } from '@shared/tab-search';
import { ReaderManager } from './reader-manager';

const SESSION_KEY = 'session';
const GROUP_COLORS = ['#7c9cff', '#34d399', '#f472b6', '#fbbf24', '#a78bfa', '#22d3ee', '#fb7185'];

/** Commands the main process carries out itself; all others are forwarded to the UI. */
const MAIN_COMMANDS = new Set<CommandId>([
  'tab.new',
  'tab.close',
  'tab.reopen',
  'tab.next',
  'tab.previous',
  'tab.duplicate',
  'tab.pin',
  'tab.mute',
  'tab.select1',
  'tab.select2',
  'tab.select3',
  'tab.select4',
  'tab.select5',
  'tab.select6',
  'tab.select7',
  'tab.select8',
  'tab.selectLast',
  'nav.back',
  'nav.forward',
  'nav.reload',
  'nav.hardReload',
  'nav.stop',
  'nav.home',
  'zoom.in',
  'zoom.out',
  'zoom.reset',
  'devtools.toggle',
  'page.print',
  'page.save',
  'page.viewSource',
  'page.screenshot',
  'bookmark.toggle',
  'bookmarksBar.toggle',
  'history.open',
  'downloads.open',
  'bookmarks.open',
  'settings.open',
  'studio.open',
  'ai.open',
  'reader.toggle',
  'workspace.next',
  'workspace.previous',
  'split.close',
  'fullscreen.window',
  'fullscreen.exit',
  'mode.standard',
  'mode.compact',
  'mode.immersive',
  'mode.pure',
  'mode.custom',
  'ui.reveal',
]);

export class AetherController {
  readonly db: AppDatabase;
  readonly broadcaster = new Broadcaster();
  readonly settings: SettingsManager;
  readonly model = new BrowserModel();
  readonly history: HistoryManager;
  readonly bookmarks: BookmarkManager;
  readonly permissionStore: PermissionStore;
  readonly permissions: PermissionManager;
  readonly downloads: DownloadManager;
  readonly updates: UpdateManager;
  readonly sessions: SessionManager;
  readonly tabs: TabManager;
  readonly fullscreen: FullscreenManager;
  readonly performance: PerformanceManager;
  readonly extensions: ExtensionManager;
  readonly extensionPanel: ExtensionPanel;
  readonly ai: AiManager;
  readonly chats: ChatStore;
  readonly reader: ReaderManager;
  readonly tabSets: TabSetStore;
  /** Hover previews of tabs, in memory only; dropped when the tab closes. */
  private readonly previews = new Map<string, { data: string; at: number }>();
  readonly tools: PageTools;
  window: BrowserWindow | null = null;
  private stateTimer: NodeJS.Timeout | null = null;
  private saveTimer: NodeJS.Timeout | null = null;
  private quitting = false;

  constructor() {
    this.db = new AppDatabase(join(app.getPath('userData'), 'aether.db'));
    this.settings = new SettingsManager(this.db);
    this.history = new HistoryManager(this.db);
    this.bookmarks = new BookmarkManager(this.db);
    this.permissionStore = new PermissionStore(this.db);
    this.permissions = new PermissionManager(this.permissionStore, this.broadcaster, (contents) => this.tabIdOf(contents));
    this.downloads = new DownloadManager(this.db, this.settings, this.broadcaster, () => this.window);
    this.updates = new UpdateManager((status) => this.broadcaster.toAll('update', status));
    this.sessions = new SessionManager(this.settings, this.permissions, this.downloads);
    this.tabs = new TabManager(this.model, this.sessions, this.history, this.settings);
    this.fullscreen = new FullscreenManager(this.settings, this.broadcaster, () => this.model.activeTab()?.url ?? null);
    this.performance = new PerformanceManager(this.tabs, this.downloads, this.settings);
    this.extensions = new ExtensionManager(this.sessions, this.settings);
    this.extensionPanel = new ExtensionPanel({
      window: () => this.window,
      session: () => {
        const ws = this.model.workspaces.find((w) => w.id === this.model.activeWorkspaceId);
        return this.sessions.get(this.model.activeTab()?.profileId ?? ws?.profileId ?? DEFAULT_PROFILE.id);
      },
      extension: (id) => this.extensions.get(id),
      openInTab: (url) => this.tabs.create({ url }),
      closed: () => this.broadcaster.toUi('ext:panelClosed', true),
      focusPage: () => {
        const tabId = this.targetTab();
        if (tabId) this.tabs.webContentsOf(tabId)?.focus();
      },
      input: (input, event) => this.onInput(null, input, event),
    });
    this.ai = new AiManager(this.db, this.settings, this.broadcaster);
    this.chats = new ChatStore(this.db);
    this.reader = new ReaderManager(this.db);
    this.tabSets = new TabSetStore(this.db);
    this.tools = new PageTools(this.tabs, this.sessions);
  }

  // ---------------- startup ----------------

  start(): void {
    // The UI (default session) needs aether://media for custom wallpapers.
    installProtocol(session.defaultSession);
    this.sessions.whenCreated((ses) => void this.extensions.loadInto(ses));
    this.restoreSession();
    this.registerIpc();
    this.wireEvents();
    this.createWindow();
    this.performance.start();
    Menu.setApplicationMenu(process.platform === 'darwin' ? buildAppMenu((id) => this.runCommand(id)) : null);
  }

  private restoreSession(): void {
    const saved = this.db.getJson<PersistedState>(SESSION_KEY);
    const restoreTabs = this.settings.get().startup.restoreSession;
    if (saved) {
      this.model.restore(saved, restoreTabs);
      if (restoreTabs) {
        for (const [tabId, history] of Object.entries(saved.tabHistory ?? {})) {
          if (this.model.getTab(tabId)) this.tabs.setPendingHistory(tabId, history);
        }
      }
    }
  }

  private createWindow(): void {
    const win = createMainWindow(this.db, this.settings.get());
    this.window = win;
    this.broadcaster.setUi(win.webContents);
    this.tabs.attachWindow(win);
    this.fullscreen.attach(win);
    win.webContents.on('before-input-event', (event, input) => this.onInput(null, input, event));
    const refresh = () => this.scheduleState();
    win.on('maximize', refresh);
    win.on('unmaximize', refresh);
    win.on('enter-full-screen', refresh);
    win.on('leave-full-screen', refresh);
    win.on('focus', refresh);
    win.on('blur', refresh);
    win.on('close', () => this.saveSession());
    win.on('closed', () => {
      this.window = null;
    });
    win.webContents.once('did-finish-load', () => {
      // Open the start page when the workspace has no tabs (first run or session not restored).
      if (!this.model.activeTab()) {
        const home = this.settings.get().startup.homepage;
        this.tabs.create({ url: home && isAllowedTabUrl(normalizeInput(home)) ? home : NEW_TAB_URL });
      } else {
        const active = this.model.activeTab();
        if (active) this.tabs.activate(active.id);
      }
      this.sendState();
    });
  }

  private wireEvents(): void {
    this.tabs.on('changed', () => this.scheduleState());
    this.tabs.on('input', (tabId, input, event) => this.onInput(tabId, input, event));
    this.tabs.on('context-menu', (tabId, params) => showPageMenu(this.menuDeps(), tabId, params));
    this.tabs.on('html-fullscreen', () => this.scheduleState());
    this.tabs.on('navigated', (tabId, url) => {
      if (this.model.activeTab()?.id === tabId) this.fullscreen.applySiteMode(url);
    });
    this.tabs.on('closed', (tabId) => {
      this.permissions.cancelForTab(tabId);
      this.previews.delete(tabId);
    });
    this.tabs.on('navigated', (tabId) => this.previews.delete(tabId));
    // The page is still on screen at this moment, so the picture is not empty.
    this.tabs.on('hiding', (tabId) => {
      void this.tools
        .thumbnail(tabId)
        .then((data) => data && this.previews.set(tabId, { data, at: Date.now() }))
        .catch(() => undefined);
    });
    this.settings.on('change', (next, prev) => {
      this.broadcaster.toAll('settings', next);
      if (this.window && next.appearance.nativeMaterial !== prev.appearance.nativeMaterial) applyNativeMaterial(this.window, next);
    });
    nativeTheme.on('updated', () => this.broadcaster.toAll('system:theme', nativeTheme.shouldUseDarkColors));
  }

  private menuDeps(): ContextMenuDeps {
    return {
      tabs: this.tabs,
      settings: this.settings,
      broadcaster: this.broadcaster,
      tools: this.tools,
      window: () => this.window,
      bookmarkToggle: (url, title, tabId) => this.bookmarks.toggle(url, title, this.model.getTab(tabId)?.profileId ?? this.activeProfileId()),
      openReader: (tabId) =>
        void this.openReader(tabId).then((r) => {
          if (!r.ok) this.broadcaster.toUi('notice', { id: randomUUID(), kind: 'info', message: r.reason });
        }),
    };
  }

  // ---------------- state ----------------

  snapshot(): BrowserSnapshot {
    const win = this.window;
    return {
      tabs: this.model.tabs,
      groups: this.model.groups,
      workspaces: this.model.workspaces,
      profiles: this.model.profiles,
      splits: this.model.splits,
      activeWorkspaceId: this.model.activeWorkspaceId,
      activeTabs: this.model.activeTabs,
      closedTabsCount: this.model.closed.length,
      window: {
        platform: process.platform,
        isFullScreen: Boolean(win && !win.isDestroyed() && win.isFullScreen()),
        isMaximized: Boolean(win && !win.isDestroyed() && win.isMaximized()),
        isFocused: Boolean(win && !win.isDestroyed() && win.isFocused()),
        versions: {
          app: app.getVersion(),
          electron: process.versions.electron,
          chrome: process.versions.chrome,
          node: process.versions.node,
        },
      },
    };
  }

  private scheduleState(): void {
    if (!this.stateTimer) this.stateTimer = setTimeout(() => this.sendState(), 16);
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.saveSession(), 1500);
  }

  private sendState(): void {
    if (this.stateTimer) clearTimeout(this.stateTimer);
    this.stateTimer = null;
    this.broadcaster.toAll('state', this.snapshot());
  }

  saveSession(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    try {
      this.db.setJson(SESSION_KEY, this.model.toPersisted((id) => this.tabs.historyOf(id)));
    } catch (error) {
      console.error('[session] save failed', error);
    }
  }

  /** The profile whose data a request may read or change: the requesting tab's, else the active one. */
  profileFor(sender: { kind: string; contents: WebContents }): string {
    if (sender.kind === 'internal') {
      const own = this.model.getTab(this.tabIdOf(sender.contents));
      if (own) return own.profileId;
    }
    return this.activeProfileId();
  }

  /** Finds the tab's article and shows it at aether://reader in the same tab. */
  async openReader(tabId: string): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
    const t = this.model.getTab(tabId);
    if (!t || t.sleeping || t.crashed) return { ok: false, reason: 'Open the page first.' };
    if (!/^https?:/.test(t.url)) return { ok: false, reason: 'Reader mode works on web pages.' };
    let extracted;
    try {
      extracted = await this.tools.article(tabId);
    } catch (error) {
      debugLog('reader', String(error));
      return { ok: false, reason: 'The page could not be read. Try again once it has loaded.' };
    }
    if (extracted.result.error) debugLog('reader', extracted.result.error);
    const article = this.reader.add(t.profileId, extracted.url, extracted.result);
    if (!article) return { ok: false, reason: 'No article was found on this page.' };
    this.tabs.navigate(tabId, `aether://reader/?id=${encodeURIComponent(article.id)}`, true);
    return { ok: true, id: article.id };
  }

  activeProfileId(): string {
    const ws = this.model.workspaces.find((w) => w.id === this.model.activeWorkspaceId);
    return this.model.activeTab()?.profileId ?? ws?.profileId ?? DEFAULT_PROFILE.id;
  }

  tabIdOf(contents: WebContents): string | null {
    for (const [id, view] of this.tabs.views) if (view.webContents === contents) return id;
    return null;
  }

  private targetTab(): string | null {
    const active = this.model.activeTab();
    if (!active) return null;
    const split = this.model.splitOf(active.id);
    return split ? split.focusedTabId : active.id;
  }

  // ---------------- shortcuts ----------------

  /** Tab whose settings page is recording a new shortcut: its keys are not treated as commands. */
  private recordingTabId: string | null = null;

  private onInput(tabId: string | null, input: Input, event: Electron.Event): void {
    if (input.type !== 'keyDown') return;
    debugLog('key', tabId ?? 'ui', input.key, input.code, { control: input.control, meta: input.meta, shift: input.shift, alt: input.alt });
    if (tabId !== null && tabId === this.recordingTabId) return;
    if (input.key === 'Escape' && !input.control && !input.meta && !input.alt && !input.shift) {
      if (this.fullscreen.handleEscape()) event.preventDefault();
      return;
    }
    const settings = this.settings.get();
    const id = findCommandForInput(effectiveKeybindings(settings, process.platform), input, process.platform);
    if (!id) return;
    event.preventDefault();
    this.runCommand(id);
  }

  runCommand(id: CommandId): void {
    if (!MAIN_COMMANDS.has(id)) {
      // The extensions panel opens without taking the keyboard from the page.
      if (id !== 'extensions.panel') this.window?.webContents.focus();
      this.broadcaster.toUi('command', { id });
      return;
    }
    const tabId = this.targetTab();
    const wsTabs = this.model.tabsOf(this.model.activeWorkspaceId);
    const activeIndex = wsTabs.findIndex((t) => t.id === this.model.activeTab()?.id);
    const open = (url: string) => {
      const existing = wsTabs.find((t) => t.url.startsWith(url));
      if (existing) this.tabs.activate(existing.id);
      else this.tabs.create({ url });
    };
    switch (id) {
      case 'tab.new':
        this.tabs.create({});
        this.broadcaster.toUi('command', { id: 'address.focus' });
        this.window?.webContents.focus();
        break;
      case 'tab.close':
        if (tabId) this.tabs.close(tabId);
        break;
      case 'tab.reopen':
        this.tabs.reopenClosed();
        break;
      case 'tab.next':
      case 'tab.previous': {
        if (wsTabs.length < 2) break;
        const delta = id === 'tab.next' ? 1 : -1;
        const next = wsTabs[(activeIndex + delta + wsTabs.length) % wsTabs.length];
        if (next) this.tabs.activate(next.id);
        break;
      }
      case 'tab.selectLast': {
        const last = wsTabs[wsTabs.length - 1];
        if (last) this.tabs.activate(last.id);
        break;
      }
      case 'tab.duplicate':
        if (tabId) this.tabs.duplicate(tabId);
        break;
      case 'tab.pin':
        if (tabId) {
          this.model.setPinned(tabId, !this.model.getTab(tabId)?.pinned);
          this.scheduleState();
        }
        break;
      case 'tab.mute':
        if (tabId) this.tabs.setMuted(tabId, !this.model.getTab(tabId)?.muted);
        break;
      case 'nav.back':
        if (tabId) this.tabs.back(tabId);
        break;
      case 'nav.forward':
        if (tabId) this.tabs.forward(tabId);
        break;
      case 'nav.reload':
      case 'nav.hardReload':
        if (tabId) this.tabs.reload(tabId, id === 'nav.hardReload');
        break;
      case 'nav.stop':
        if (tabId) this.tabs.stop(tabId);
        break;
      case 'nav.home':
        this.tabs.navigate(tabId, this.settings.get().startup.homepage || NEW_TAB_URL);
        break;
      case 'zoom.in':
      case 'zoom.out':
      case 'zoom.reset':
        if (tabId) this.tabs.zoom(tabId, id === 'zoom.in' ? 'in' : id === 'zoom.out' ? 'out' : 'reset');
        break;
      case 'devtools.toggle':
        if (tabId) this.tabs.toggleDevTools(tabId);
        break;
      case 'page.print':
        if (tabId) this.tabs.webContentsOf(tabId)?.print();
        break;
      case 'page.save': {
        const wc = tabId ? this.tabs.webContentsOf(tabId) : null;
        if (wc && /^https?:/.test(wc.getURL())) wc.downloadURL(wc.getURL());
        break;
      }
      case 'page.viewSource': {
        const url = tabId ? this.tabs.webContentsOf(tabId)?.getURL() : null;
        if (url && /^https?:/.test(url)) this.tabs.create({ url: `view-source:${url}`, afterTabId: tabId ?? undefined });
        break;
      }
      case 'page.screenshot':
        if (tabId) void this.screenshot(tabId, false);
        break;
      case 'bookmark.toggle': {
        const wc = tabId ? this.tabs.webContentsOf(tabId) : null;
        if (wc) {
          const added = this.bookmarks.toggle(wc.getURL(), wc.getTitle(), this.model.getTab(tabId)?.profileId ?? this.activeProfileId());
          this.broadcaster.toUi('notice', { id: randomUUID(), kind: 'success', message: added ? 'Bookmark added' : 'Bookmark removed' });
        }
        break;
      }
      case 'bookmarksBar.toggle':
        this.settings.update({ layout: { bookmarksBarVisible: !this.settings.get().layout.bookmarksBarVisible } });
        break;
      case 'history.open':
        open('aether://history/');
        break;
      case 'downloads.open':
        open('aether://downloads/');
        break;
      case 'bookmarks.open':
        open('aether://bookmarks/');
        break;
      case 'settings.open':
        open('aether://settings/');
        break;
      case 'studio.open':
        open('aether://studio/');
        break;
      case 'ai.open':
        open('aether://ai/');
        break;
      case 'reader.toggle': {
        const active = this.model.activeTab();
        if (!active) break;
        if (active.url.startsWith('aether://reader/')) {
          const article = this.reader.get(active.profileId, new URL(active.url).searchParams.get('id') ?? '');
          if (article) this.tabs.navigate(active.id, article.url, false);
          break;
        }
        void this.openReader(active.id).then((r) => {
          if (!r.ok) this.broadcaster.toUi('notice', { id: randomUUID(), kind: 'info', message: r.reason });
        });
        break;
      }
      case 'workspace.next':
      case 'workspace.previous': {
        const list = [...this.model.workspaces].sort((a, b) => a.order - b.order);
        const index = list.findIndex((w) => w.id === this.model.activeWorkspaceId);
        const next = list[(index + (id === 'workspace.next' ? 1 : -1) + list.length) % list.length];
        if (next) this.activateWorkspace(next.id);
        break;
      }
      case 'split.close': {
        const active = this.model.activeTab();
        const split = active ? this.model.splitOf(active.id) : undefined;
        if (split) {
          this.model.removeSplit(split.id);
          this.scheduleState();
        }
        break;
      }
      case 'fullscreen.window':
        this.fullscreen.setWindowFullScreen('toggle');
        break;
      case 'fullscreen.exit':
        this.fullscreen.exitEverything();
        break;
      case 'mode.standard':
      case 'mode.compact':
      case 'mode.immersive':
      case 'mode.pure':
      case 'mode.custom':
        this.setMode(id.slice(5) as UiMode);
        break;
      case 'ui.reveal':
        this.fullscreen.toggleReveal();
        break;
      default: {
        const match = /^tab\.select(\d)$/.exec(id);
        if (match) {
          const tab = wsTabs[Number(match[1]) - 1];
          if (tab) this.tabs.activate(tab.id);
        }
      }
    }
  }

  private setMode(mode: UiMode, presetId?: string): void {
    this.fullscreen.setMode(mode, presetId);
    const active = this.model.activeTab();
    if (active && this.settings.get().fullscreen.rememberPerSite) this.fullscreen.rememberForSite(active.url);
  }

  /** Keeps the workspace's tabs (addresses, titles, pins) as a saved set. */
  private saveTabSet(workspaceId: string, archived: boolean): string {
    const ws = this.model.workspaces.find((w) => w.id === workspaceId);
    if (!ws) throw new Error('Workspace not found.');
    const tabs = this.model
      .tabsOf(workspaceId)
      .filter((t) => t.url !== NEW_TAB_URL)
      .map((t) => ({ url: t.url, title: t.title, pinned: t.pinned }));
    if (!tabs.length && !archived) throw new Error('This workspace has no pages to save.');
    return this.tabSets.add({ profileId: ws.profileId, name: ws.name, icon: ws.icon, color: ws.color, themeId: ws.themeId, tabs, archived });
  }

  /**
   * Opens a saved set as a new workspace in the set's own profile (the default profile if that
   * one was deleted), so its pages get the cookies of the profile they were saved from. An
   * archived set leaves the archive; a saved one stays for next time.
   */
  private restoreTabSet(id: string): string {
    const set = this.tabSets.get(id);
    if (!set) throw new Error('That saved set no longer exists.');
    const profileId = this.model.profiles.some((p) => p.id === set.profileId) ? set.profileId : 'default';
    const ws = this.model.createWorkspace({ name: set.name, icon: set.icon || 'layers', color: set.color || '#7c9cff', profileId, themeId: set.themeId });
    const tabs = set.tabs.length ? set.tabs : [{ url: NEW_TAB_URL, title: 'New Tab', pinned: false }];
    tabs.forEach((t, i) => this.tabs.create({ url: t.url, workspaceId: ws.id, activate: false, pinned: t.pinned }, { title: t.title, sleeping: i > 0 }));
    const first = this.model.tabsOf(ws.id)[0];
    if (first) this.model.activeTabs[ws.id] = first.id;
    this.activateWorkspace(ws.id);
    if (set.archived) this.tabSets.delete(id);
    this.scheduleState();
    return ws.id;
  }

  private exportSpaces(): string {
    const profileName = (id: string) => this.model.profiles.find((p) => p.id === id)?.name ?? 'Default';
    const data: SpacesExport = {
      format: 'aether-spaces',
      version: 1,
      exportedAt: new Date().toISOString(),
      spaces: [
        ...[...this.model.workspaces]
          .sort((a, b) => a.order - b.order)
          .map((w) => ({
            name: w.name,
            icon: w.icon,
            color: w.color,
            themeId: w.themeId,
            profileName: profileName(w.profileId),
            tabs: this.model
              .tabsOf(w.id)
              .filter((t) => t.url !== NEW_TAB_URL)
              .map((t) => ({ url: t.url, title: t.title, pinned: t.pinned })),
            archived: false,
          })),
        ...this.tabSets.list().map((t) => ({ name: t.name, icon: t.icon, color: t.color, themeId: t.themeId, profileName: profileName(t.profileId), tabs: t.tabs, archived: t.archived })),
      ],
    };
    return JSON.stringify(data, null, 2);
  }

  /**
   * Adds the spaces of an export as saved sets (nothing open changes). A set goes to the
   * profile with the same name if there is one, otherwise to the default profile.
   */
  private importSpaces(json: string): number {
    const spaces = parseSpacesExport(json);
    for (const sp of spaces) {
      const profile = this.model.profiles.find((p) => p.name === sp.profileName);
      this.tabSets.add({ profileId: profile?.id ?? 'default', name: sp.name, icon: sp.icon, color: sp.color, themeId: sp.themeId, tabs: sp.tabs, archived: sp.archived });
    }
    return spaces.length;
  }

  private activateWorkspace(id: string): void {
    if (!this.model.workspaces.some((w) => w.id === id)) return;
    this.model.activeWorkspaceId = id;
    const tabId = this.model.activeTabs[id];
    if (tabId) this.tabs.activate(tabId);
    else this.tabs.create({ workspaceId: id });
    this.scheduleState();
  }

  private async screenshot(tabId: string, fullPage: boolean) {
    try {
      const result = await this.tools.screenshot(tabId, fullPage);
      if (result) this.broadcaster.toUi('notice', { id: randomUUID(), kind: 'success', message: `Screenshot saved to ${result.path}` });
      return result;
    } catch (error) {
      this.broadcaster.toUi('notice', { id: randomUUID(), kind: 'error', message: `Screenshot failed: ${error instanceof Error ? error.message : String(error)}` });
      return null;
    }
  }

  // ---------------- omnibox ----------------

  suggest(text: string, profileId = this.activeProfileId()): SuggestionItem[] {
    const query = text.trim();
    if (!query) return [];
    const items: SuggestionItem[] = [];
    const s = this.settings.get().search;
    const resolved = normalizeInput(query, s.engine, s.customTemplate);
    const looksLikeUrl = !resolved.startsWith(buildSearchUrl(query, s.engine, s.customTemplate));
    if (looksLikeUrl) items.push({ kind: 'url', title: resolved, url: resolved });
    items.push({ kind: 'search', title: query, url: buildSearchUrl(query, s.engine, s.customTemplate) });
    const openTabs = this.model.tabs
      .map((t) => ({ t, score: Math.max(fuzzyMatch(query, t.title)?.score ?? -Infinity, fuzzyMatch(query, t.url)?.score ?? -Infinity) }))
      .filter((x) => x.score > -Infinity && x.t.id !== this.model.activeTab()?.id)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);
    for (const { t } of openTabs) items.push({ kind: 'tab', title: t.title, url: t.url, tabId: t.id });
    const lower = query.toLowerCase();
    const marks = this.bookmarks
      .list(profileId)
      .filter((b) => b.type === 'bookmark' && b.url && (b.title.toLowerCase().includes(lower) || b.url.toLowerCase().includes(lower)))
      .slice(0, 3);
    for (const b of marks) items.push({ kind: 'bookmark', title: b.title, url: b.url as string });
    const seen = new Set(items.map((i) => i.url));
    for (const h of this.history.suggest(query, 6, profileId)) {
      if (seen.has(h.url)) continue;
      seen.add(h.url);
      items.push({ kind: 'history', title: h.title || h.url, url: h.url });
    }
    return items.slice(0, 12);
  }

  // ---------------- IPC ----------------

  private registerIpc(): void {
    const router = new IpcRouter(
      (contents) => contents === this.window?.webContents,
      (contents) => this.tabIdOf(contents) !== null,
      (contents) => this.extensionPanel.isPanel(contents),
    );
    const tab = (value: unknown) => str(value, 64);
    /** Internal pages may only act on the tab they are displayed in. */
    const ownTab = (sender: { kind: string; contents: WebContents }, requested: string | null) =>
      sender.kind === 'internal' ? this.tabIdOf(sender.contents) : requested === null ? this.targetTab() : tab(requested);

    router.handle('state:get', () => this.snapshot());
    router.handle('settings:get', () => this.settings.get());
    router.handle('settings:update', (_s, patch) => this.settings.update(patch));
    router.handle('settings:replaceSection', (_s, key, value) => {
      if (!(key in settingsSchema.shape)) throw new Error('Unknown settings section');
      return this.settings.replaceSection(key, value);
    });
    router.handle('settings:reset', (_s, section) => {
      if (section !== undefined && !(section in settingsSchema.shape)) throw new Error('Unknown settings section');
      return this.settings.reset(section);
    });
    router.handle('settings:exportAppearance', () => this.exportAppearance());
    router.handle('settings:importAppearance', (_s, json) => this.importAppearance(str(json, 2_000_000)));
    router.handle('settings:exportToFile', async () => {
      const result = await dialog.showSaveDialog(this.window ?? undefined!, {
        title: 'Export appearance',
        defaultPath: 'aether-theme.json',
        filters: [{ name: 'JSON', extensions: ['json'] }],
      });
      if (result.canceled || !result.filePath) return false;
      await writeFile(result.filePath, this.exportAppearance(), 'utf8');
      return true;
    });
    router.handle('settings:importFromFile', async () => {
      const result = await dialog.showOpenDialog(this.window ?? undefined!, {
        title: 'Import appearance',
        properties: ['openFile'],
        filters: [{ name: 'JSON', extensions: ['json'] }],
      });
      const path = result.filePaths[0];
      if (result.canceled || !path) return null;
      return this.importAppearance(await readFile(path, 'utf8'));
    });
    router.handle('settings:systemDark', () => nativeTheme.shouldUseDarkColors);

    router.handle('tab:create', (sender, options) => {
      const url = options?.url === undefined ? undefined : str(options.url, 32_768);
      // Internal pages cannot open other internal pages except through normal links.
      const created = this.tabs.create({
        url,
        workspaceId: options?.workspaceId === undefined ? undefined : str(options.workspaceId, 64),
        activate: options?.activate === undefined ? true : bool(options.activate),
        afterTabId: sender.kind === 'internal' ? (this.tabIdOf(sender.contents) ?? undefined) : options?.afterTabId,
        pinned: options?.pinned === undefined ? false : bool(options.pinned),
      });
      return created.id;
    });
    router.handle('tab:close', (_s, id) => this.tabs.close(tab(id)));
    router.handle('tab:closeOthers', (_s, id) => this.tabs.closeOthers(tab(id)));
    router.handle('tab:activate', (sender, id) => {
      if (sender.kind === 'internal') {
        // An internal page may switch to an existing tab only in its own workspace (e.g. "recent tabs").
        const own = this.model.getTab(this.tabIdOf(sender.contents));
        const target = this.model.getTab(tab(id));
        if (!own || !target || own.workspaceId !== target.workspaceId) return;
      }
      this.tabs.activate(tab(id));
    });
    router.handle('tab:navigate', (sender, id, input) => {
      const target = ownTab(sender, id);
      this.tabs.navigate(target, str(input, 32_768), true);
      if (sender.kind === 'ui' && target) this.tabs.webContentsOf(target)?.focus();
    });
    router.handle('tab:back', (_s, id) => this.tabs.back(tab(id)));
    router.handle('tab:forward', (_s, id) => this.tabs.forward(tab(id)));
    router.handle('tab:reload', (_s, id, ignoreCache) => this.tabs.reload(tab(id), bool(ignoreCache)));
    router.handle('tab:stop', (_s, id) => this.tabs.stop(tab(id)));
    router.handle('tab:duplicate', (_s, id) => this.tabs.duplicate(tab(id)));
    router.handle('tab:pin', (_s, id, pinned) => {
      this.model.setPinned(tab(id), bool(pinned));
      this.scheduleState();
    });
    router.handle('tab:mute', (_s, id, muted) => this.tabs.setMuted(tab(id), bool(muted)));
    router.handle('tab:move', (_s, id, toIndex, workspaceId) => {
      this.tabs.move(tab(id), num(toIndex, 0, 100_000), workspaceId === undefined ? undefined : str(workspaceId, 64));
    });
    router.handle('tab:reopenClosed', (_s, at) => this.tabs.reopenClosed(at === undefined ? 0 : num(at, 0, 100)));
    router.handle('tabs:recentlyClosed', () =>
      this.model
        .reopenable()
        .slice(0, 10)
        .map((c) => ({ title: c.title.slice(0, 300), url: c.url })),
    );
    router.handle('tab:setGroup', (_s, id, groupId) => {
      this.model.setGroup(tab(id), groupId === null ? null : str(groupId, 64));
      this.scheduleState();
    });
    router.handle('tab:zoom', (_s, id, action) =>
      this.tabs.zoom(tab(id), typeof action === 'number' ? num(action, 0.25, 5) : oneOf(action, ['in', 'out', 'reset'] as const)),
    );
    router.handle('tab:find', (_s, id, text, options) =>
      this.tabs.find(tab(id), str(text, 500), { forward: bool(options.forward), findNext: bool(options.findNext), matchCase: bool(options.matchCase) }),
    );
    router.handle('tab:stopFind', (_s, id) => this.tabs.stopFind(tab(id)));
    router.handle('tab:sleep', (_s, id) => this.tabs.sleep(tab(id)));
    router.handle('tab:devtools', (_s, id) => this.tabs.toggleDevTools(tab(id)));
    router.handle('tab:print', (_s, id) => this.tabs.webContentsOf(tab(id))?.print());
    router.handle('tab:screenshot', (_s, id, fullPage) => this.screenshot(tab(id), bool(fullPage)));
    router.handle('tab:history', (_s, id) => this.tabs.historyOf(tab(id)) ?? { entries: [], index: 0 });
    router.handle('tab:goToIndex', (_s, id, index) => this.tabs.goToIndex(tab(id), num(index, 0, 10_000)));

    router.handle('group:create', (_s, tabIds, name, color) => {
      const group = this.model.createGroup(strArray(tabIds), str(name, 80), color ? str(color, 32) : (GROUP_COLORS[this.model.groups.length % GROUP_COLORS.length] as string));
      this.scheduleState();
      return group?.id ?? '';
    });
    router.handle('group:update', (_s, id, patch) => {
      this.model.updateGroup(str(id, 64), {
        ...(patch.name !== undefined ? { name: str(patch.name, 80) } : {}),
        ...(patch.color !== undefined ? { color: str(patch.color, 32) } : {}),
        ...(patch.collapsed !== undefined ? { collapsed: bool(patch.collapsed) } : {}),
      });
      this.scheduleState();
    });
    router.handle('group:remove', (_s, id, closeTabs) => {
      for (const tabId of this.model.removeGroup(str(id, 64), bool(closeTabs))) this.tabs.close(tabId);
      this.scheduleState();
    });

    router.handle('workspace:create', (_s, data) => {
      const ws = this.model.createWorkspace({
        name: data.name ? str(data.name, 60) : 'Workspace',
        icon: data.icon ? str(data.icon, 40) : 'layers',
        color: data.color ? str(data.color, 32) : '#7c9cff',
        profileId: data.profileId && this.model.profiles.some((p) => p.id === data.profileId) ? data.profileId : 'default',
        themeId: data.themeId ? str(data.themeId, 64) : null,
      });
      this.scheduleState();
      return ws.id;
    });
    router.handle('workspace:update', (_s, id, patch) => {
      const clean: Parameters<BrowserModel['updateWorkspace']>[1] = {};
      if (patch.name !== undefined) clean.name = str(patch.name, 60);
      if (patch.icon !== undefined) clean.icon = str(patch.icon, 40);
      if (patch.color !== undefined) clean.color = str(patch.color, 32);
      if (patch.themeId !== undefined) clean.themeId = patch.themeId === null ? null : str(patch.themeId, 64);
      // The profile select in Settings sent this before, but it was dropped here, so the choice never stuck.
      if (patch.profileId !== undefined) clean.profileId = str(patch.profileId, 64);
      this.model.updateWorkspace(str(id, 64), clean);
      this.scheduleState();
    });
    router.handle('workspace:remove', (_s, id) => {
      if (this.model.workspaces.length <= 1) throw new Error('At least one workspace is required.');
      const closed = this.model.removeWorkspace(str(id, 64));
      for (const tabId of closed) this.tabs.views.get(tabId)?.webContents.close();
      this.activateWorkspace(this.model.activeWorkspaceId);
    });
    router.handle('spaces:list', (_s, query) => this.tabSets.list(str(query ?? '', 200)));
    router.handle('spaces:saveTabs', (_s, id) => this.saveTabSet(str(id, 64), false));
    router.handle('spaces:archive', (_s, id) => {
      const wsId = str(id, 64);
      if (this.model.workspaces.length <= 1) throw new Error('Add another workspace before archiving this one.');
      const setId = this.saveTabSet(wsId, true);
      const closed = this.model.removeWorkspace(wsId);
      for (const tabId of closed) this.tabs.views.get(tabId)?.webContents.close();
      this.activateWorkspace(this.model.activeWorkspaceId);
      return setId;
    });
    router.handle('spaces:restore', (_s, id) => this.restoreTabSet(str(id, 64)));
    router.handle('spaces:rename', (_s, id, name) => this.tabSets.rename(str(id, 64), str(name, 60)));
    router.handle('spaces:delete', (_s, id) => this.tabSets.delete(str(id, 64)));
    router.handle('spaces:export', () => this.exportSpaces());
    router.handle('spaces:exportToFile', async () => {
      const json = this.exportSpaces();
      const result = await dialog.showSaveDialog(this.window ?? undefined!, {
        title: 'Export spaces',
        defaultPath: `aether-spaces-${new Date().toISOString().slice(0, 10)}.json`,
        filters: [{ name: 'JSON', extensions: ['json'] }],
      });
      if (result.canceled || !result.filePath) return false;
      await writeFile(result.filePath, json, 'utf8');
      return true;
    });
    router.handle('spaces:import', (_s, json) => this.importSpaces(str(json, 5_000_000)));
    router.handle('workspace:activate', (_s, id) => this.activateWorkspace(str(id, 64)));
    router.handle('workspace:reorder', (_s, ids) => {
      this.model.reorderWorkspaces(strArray(ids));
      this.scheduleState();
    });

    router.handle('profile:create', (_s, name, color) => {
      const profile = this.model.createProfile(str(name, 60), str(color, 32));
      this.scheduleState();
      return profile.id;
    });
    router.handle('profile:rename', (_s, id, name) => {
      const profile = this.model.profiles.find((p) => p.id === str(id, 64));
      if (profile) profile.name = str(name, 60);
      this.scheduleState();
    });
    router.handle('profile:remove', (_s, id) => {
      const profileId = str(id, 64);
      if (this.model.workspaces.some((w) => w.profileId === profileId)) throw new Error('This profile is still used by a workspace.');
      this.model.removeProfile(profileId);
      this.scheduleState();
    });
    router.handle('profile:clearData', (_s, id, what) =>
      this.sessions.clearData(str(id, 64), strArray(what, 3).map((w) => oneOf(w, ['cookies', 'cache', 'storage'] as const))),
    );

    router.handle('split:create', (_s, tabIds, mode) => {
      const ids = strArray(tabIds, 4, 64);
      const split = this.model.createSplit(ids, oneOf(mode, ['horizontal', 'vertical', 'grid'] as const) as SplitMode);
      if (split) for (const id of split.tabIds) {
        const t = this.model.getTab(id);
        if (t) this.tabs.ensureView(t);
      }
      this.scheduleState();
      return split?.id ?? null;
    });
    router.handle('split:update', (_s, id, patch) => {
      this.model.updateSplit(str(id, 64), {
        ...(patch.mode !== undefined ? { mode: oneOf(patch.mode, ['horizontal', 'vertical', 'grid'] as const) } : {}),
        ...(patch.sizes !== undefined ? { sizes: (patch.sizes as unknown[]).slice(0, 4).map((s) => num(s, 0, 1)) } : {}),
        ...(patch.focusedTabId !== undefined ? { focusedTabId: tab(patch.focusedTabId) } : {}),
        ...(patch.tabIds !== undefined ? { tabIds: strArray(patch.tabIds, 4, 64) } : {}),
      });
      const split = this.model.splits.find((s) => s.id === id);
      if (split) for (const tid of split.tabIds) {
        const t = this.model.getTab(tid);
        if (t) this.tabs.ensureView(t);
      }
      if (patch.focusedTabId) this.tabs.webContentsOf(patch.focusedTabId)?.focus();
      this.scheduleState();
    });
    router.handle('split:remove', (_s, id) => {
      this.model.removeSplit(str(id, 64));
      this.scheduleState();
    });

    router.handle('views:layout', (_s, placements) => {
      if (!Array.isArray(placements) || placements.length > 8) throw new TypeError('Bad layout');
      this.tabs.layout(
        placements.map((p) => ({
          tabId: tab(p.tabId),
          radius: num(p.radius, 0, 64),
          bounds: { x: num(p.bounds.x, -10, 20_000), y: num(p.bounds.y, -10, 20_000), width: num(p.bounds.width, 0, 20_000), height: num(p.bounds.height, 0, 20_000) },
        })),
      );
      this.extensionPanel.raise();
    });
    router.handle('views:overlay', async (_s, open) => {
      let image: string | null = null;
      if (bool(open)) {
        const id = this.targetTab();
        const wc = id ? this.tabs.webContentsOf(id) : null;
        if (wc && this.model.visibleTabIds().length === 1) {
          const shot = await wc.capturePage().catch(() => null);
          if (shot && !shot.isEmpty()) image = shot.toDataURL();
        }
      }
      this.tabs.setOverlay(open);
      this.extensionPanel.setCovered(open);
      if (!open) this.tabs.focusActive();
      return image;
    });

    router.handle('window:minimize', () => this.window?.minimize());
    router.handle('window:toggleMaximize', () => {
      if (!this.window) return;
      if (this.window.isMaximized()) this.window.unmaximize();
      else this.window.maximize();
    });
    router.handle('window:close', () => this.window?.close());
    router.handle('window:setFullScreen', (_s, value) => this.fullscreen.setWindowFullScreen(value === 'toggle' ? 'toggle' : bool(value)));
    router.handle('window:showAppMenu', (_s, x, y) => {
      if (!this.window) return;
      buildAppMenu((id) => this.runCommand(id)).popup({ window: this.window, x: Math.round(num(x, 0, 20_000)), y: Math.round(num(y, 0, 20_000)) });
    });
    router.handle('window:tabMenu', (_s, id) =>
      showTabMenu(this.menuDeps(), tab(id), {
        newGroup: (tabId) => {
          this.model.createGroup([tabId], 'New group', GROUP_COLORS[this.model.groups.length % GROUP_COLORS.length] as string);
          this.scheduleState();
        },
        split: (tabId) => {
          const active = this.model.activeTab();
          if (!active || active.id === tabId) {
            this.broadcaster.toUi('command', { id: 'split.toggle' });
            return;
          }
          this.model.createSplit([active.id, tabId], 'horizontal');
          const t = this.model.getTab(tabId);
          if (t) this.tabs.ensureView(t);
          this.scheduleState();
        },
      }),
    );

    router.handle('shortcuts:recording', (sender, active) => {
      this.recordingTabId = bool(active) ? this.tabIdOf(sender.contents) : null;
    });
    router.handle('command:run', (_s, id) => {
      if (!COMMAND_IDS.includes(id as CommandId)) throw new Error('Unknown command');
      this.runCommand(id as CommandId);
    });
    router.handle('window:setChrome', (_s, visible, dark) => {
      if (this.window) applyTitleBarOverlay(this.window, bool(dark), bool(visible) && !this.window.isFullScreen());
    });

    router.handle('ui:setMode', (_s, mode, presetId) =>
      this.setMode(oneOf(mode, UI_MODES.map((m) => m.id)), presetId === undefined ? undefined : str(presetId, 64)),
    );
    router.handle('ui:reveal', (_s, revealed) => this.fullscreen.setRevealed(bool(revealed)));

    const pf = (sender: { kind: string; contents: WebContents }) => this.profileFor(sender);
    router.handle('omnibox:suggest', (s, text) => this.suggest(str(text, 2048), pf(s)));

    router.handle('history:query', (s, text, limit, offset, range) =>
      this.history.query(str(text, 500), num(limit, 1, 500), num(offset, 0, 1e7), pf(s), {
        from: range?.from == null ? null : num(range.from, 0),
        to: range?.to == null ? null : num(range.to, 0),
      }),
    );
    router.handle('history:recent', (s, limit) => this.history.recent(num(limit, 1, 200), pf(s)));
    router.handle('history:topSites', (s, limit) => this.history.topSites(num(limit, 1, 50), pf(s)));
    router.handle('history:delete', (s, id) => this.history.delete(num(id, 0), pf(s)));
    router.handle('history:clear', (s, since) => this.history.clear(since === null ? null : num(since, 0), pf(s)));

    router.handle('bookmarks:list', (s) => this.bookmarks.list(pf(s)));
    router.handle('bookmarks:add', (s, data) =>
      this.bookmarks.add(
        {
          parentId: data.parentId === null ? null : str(data.parentId, 64),
          title: str(data.title, 500),
          url: data.url === null ? null : str(data.url, 32_768),
          type: oneOf(data.type, ['folder', 'bookmark'] as const),
        },
        pf(s),
      ),
    );
    router.handle('bookmarks:update', (s, id, patch) =>
      this.bookmarks.update(
        str(id, 64),
        {
          ...(patch.title !== undefined ? { title: str(patch.title, 500) } : {}),
          ...(patch.url !== undefined ? { url: patch.url === null ? null : str(patch.url, 32_768) } : {}),
          ...(patch.tags !== undefined ? { tags: strArray(patch.tags, 50, 100) } : {}),
          ...(patch.favorite !== undefined ? { favorite: bool(patch.favorite) } : {}),
        },
        pf(s),
      ),
    );
    router.handle('bookmarks:tags', (s) => this.bookmarks.tags(pf(s)));
    router.handle('bookmarks:duplicates', (s) => this.bookmarks.duplicates(pf(s)));
    router.handle('bookmarks:removeDuplicates', (s) => this.bookmarks.removeDuplicates(pf(s)));
    router.handle('bookmarks:exportHtml', (s) => this.bookmarks.exportHtml(pf(s)));
    router.handle('bookmarks:exportToFile', async (s) => {
      const html = this.bookmarks.exportHtml(pf(s));
      const result = await dialog.showSaveDialog(this.window ?? undefined!, {
        title: 'Export bookmarks',
        defaultPath: `aether-bookmarks-${new Date().toISOString().slice(0, 10)}.html`,
        filters: [{ name: 'HTML', extensions: ['html', 'htm'] }],
      });
      if (result.canceled || !result.filePath) return false;
      await writeFile(result.filePath, html, 'utf8');
      return true;
    });
    router.handle('bookmarks:importHtml', (s, html) => {
      const parsed = parseBookmarksHtml(str(html, BOOKMARK_IMPORT_LIMITS.bytes + 1));
      if (!parsed.items.length) return { added: 0, skipped: parsed.skipped, truncated: parsed.truncated, folderId: null };
      const result = this.bookmarks.importItems(parsed.items, `Imported ${new Date().toLocaleDateString('en-CA')}`, pf(s));
      return { ...result, skipped: parsed.skipped, truncated: parsed.truncated };
    });
    router.handle('bookmarks:remove', (s, id) => this.bookmarks.remove(str(id, 64), pf(s)));
    router.handle('bookmarks:move', (s, id, parentId, position) =>
      this.bookmarks.move(str(id, 64), parentId === null ? null : str(parentId, 64), num(position, 0, 1e6), pf(s)),
    );
    router.handle('bookmarks:findByUrl', (s, url) => this.bookmarks.findByUrl(str(url, 32_768), pf(s)));
    router.handle('bookmarks:toggle', (s, url, title) => this.bookmarks.toggle(str(url, 32_768), str(title, 500), pf(s)));

    router.handle('downloads:list', () => this.downloads.list());
    router.handle('downloads:action', (_s, id, action) =>
      this.downloads.action(str(id, 64), oneOf(action, ['pause', 'resume', 'cancel', 'open', 'openAnyway', 'show', 'remove', 'retry'] as const)),
    );
    router.handle('downloads:clear', () => this.downloads.clearFinished());
    router.handle('downloads:openFolder', () => this.downloads.openFolder());

    router.handle('permissions:respond', (_s, id, decision, remember) =>
      this.permissions.respond(str(id, 64), oneOf(decision, ['allow', 'deny'] as const), bool(remember)),
    );
    router.handle('permissions:list', (s) => this.permissionStore.list(pf(s)));
    router.handle('permissions:set', (s, origin, permission, decision) =>
      this.permissionStore.set(str(origin, 2048), str(permission, 64), oneOf(decision, ['allow', 'deny', 'ask'] as const), pf(s)),
    );
    router.handle('permissions:clear', (s, origin) => this.permissionStore.clear(origin === null ? null : str(origin, 2048), pf(s)));

    router.handle('site:cookies', async (_s, profileId, url) => {
      const cookies = await this.sessions.get(str(profileId, 64)).cookies.get(url ? { url: str(url, 32_768) } : {});
      return cookies.slice(0, 2000).map((c) => ({
        name: c.name,
        domain: c.domain ?? '',
        path: c.path ?? '/',
        secure: Boolean(c.secure),
        httpOnly: Boolean(c.httpOnly),
        expires: c.expirationDate ? Math.round(c.expirationDate * 1000) : null,
      }));
    });
    router.handle('site:clearCookies', async (_s, profileId, url) => {
      const ses = this.sessions.get(str(profileId, 64));
      if (!url) {
        await ses.clearStorageData({ storages: ['cookies'] });
        return;
      }
      const origin = new URL(str(url, 32_768)).origin;
      await ses.clearStorageData({ origin, storages: ['cookies', 'localstorage', 'indexdb', 'cachestorage', 'serviceworkers'] });
    });
    router.handle('site:clearCache', async (_s, profileId) => this.sessions.get(str(profileId, 64)).clearCache());

    router.handle('ai:setKey', (_s, id, key) => this.ai.setKey(str(id, 64), str(key, 4096)));
    router.handle('ai:hasKey', (_s, id) => this.ai.hasKey(str(id, 64)));
    router.handle('ai:removeKey', (_s, id) => this.ai.removeKey(str(id, 64)));
    router.handle('ai:listModels', (_s, id) => this.ai.listModels(str(id, 64)));
    router.handle('ai:chat', (sender, request) => {
      if (!Array.isArray(request.messages) || request.messages.length > 200) throw new TypeError('Bad request');
      const temperature = request.temperature === undefined || request.temperature === null ? null : num(request.temperature, 0, 2);
      this.ai.chat(
        {
          requestId: str(request.requestId, 64),
          providerId: str(request.providerId, 64),
          messages: request.messages.map((m) => ({ role: oneOf(m.role, ['user', 'assistant', 'system'] as const), content: str(m.content, 400_000) })),
          ...(temperature !== null ? { temperature } : {}),
        },
        sender.contents,
      );
    });
    router.handle('ai:cancel', (sender, id) => this.ai.cancel(str(id, 64), sender.contents));
    const chatsChanged = () => this.broadcaster.toAll('chats:changed', true);
    router.handle('chats:list', (sender, query) => {
      const profile = this.profileFor(sender);
      return { chats: this.chats.list(profile, str(query ?? '', 200)), folders: this.chats.folders(profile) };
    });
    router.handle('chats:get', (sender, id) => this.chats.get(this.profileFor(sender), str(id, 64)));
    router.handle('chats:save', (sender, chat) => {
      if (!chat || !Array.isArray(chat.messages) || chat.messages.length > 1000) throw new TypeError('Bad chat');
      const messages: ChatMessage[] = chat.messages.map((m) => ({
        id: str(m.id, 64),
        role: oneOf(m.role, ['user', 'assistant'] as const),
        content: str(m.content, 400_000),
        createdAt: num(m.createdAt, 0),
        ...(m.label ? { label: str(m.label, 300) } : {}),
        ...(m.context ? { context: oneOf(m.context, ['page', 'file'] as const) } : {}),
        ...(m.reasoning ? { reasoning: str(m.reasoning, 400_000) } : {}),
        ...(m.error ? { error: true } : {}),
        ...(m.note ? { note: str(m.note, 500) } : {}),
        ...(m.model ? { model: str(m.model, 200) } : {}),
        ...(m.stats && typeof m.stats === 'object' && JSON.stringify(m.stats).length < 2000 ? { stats: m.stats } : {}),
      }));
      const saved = this.chats.save(this.profileFor(sender), {
        id: str(chat.id, 64),
        mode: str(chat.mode, 64),
        messages,
        ...(chat.title ? { title: str(chat.title, 200) } : {}),
      });
      chatsChanged();
      return saved;
    });
    router.handle('chats:update', (sender, id, patch) => {
      const clean: { title?: string; pinned?: boolean; folderId?: string | null } = {};
      if (patch.title !== undefined) clean.title = str(patch.title, 200);
      if (patch.pinned !== undefined) clean.pinned = bool(patch.pinned);
      if (patch.folderId !== undefined) clean.folderId = patch.folderId === null ? null : str(patch.folderId, 64);
      if (this.chats.update(this.profileFor(sender), str(id, 64), clean)) chatsChanged();
    });
    router.handle('chats:delete', (sender, id) => {
      if (this.chats.remove(this.profileFor(sender), str(id, 64))) chatsChanged();
    });
    router.handle('chats:export', async (sender, id, format) => {
      const kind = oneOf(format, ['md', 'txt'] as const);
      const chat = this.chats.get(this.profileFor(sender), str(id, 64));
      if (!chat) return false;
      const options = {
        title: 'Export chat',
        defaultPath: exportFileName(chat.title, kind),
        filters: [kind === 'md' ? { name: 'Markdown', extensions: ['md'] } : { name: 'Text', extensions: ['txt'] }],
      };
      const result = this.window ? await dialog.showSaveDialog(this.window, options) : await dialog.showSaveDialog(options);
      if (result.canceled || !result.filePath) return false;
      await writeFile(result.filePath, kind === 'md' ? chatToMarkdown(chat) : chatToText(chat), 'utf8');
      return true;
    });
    router.handle('chats:folderCreate', (sender, name) => {
      const id = this.chats.createFolder(this.profileFor(sender), str(name, 200));
      chatsChanged();
      return id;
    });
    router.handle('chats:folderRename', (sender, id, name) => {
      if (this.chats.renameFolder(this.profileFor(sender), str(id, 64), str(name, 200))) chatsChanged();
    });
    router.handle('chats:folderDelete', (sender, id) => {
      if (this.chats.removeFolder(this.profileFor(sender), str(id, 64))) chatsChanged();
    });
    router.handle('ai:pageContent', async (_s, id) => {
      const result = await this.tools.pageText(tab(id), this.settings.get().ai.maxPageCharacters);
      return { title: result.title, url: result.url, text: result.text, truncated: result.truncated };
    });
    router.handle('ai:encryptionAvailable', () => this.ai.encryptionAvailable());
    router.handle('ai:check', (_s, id) => this.ai.check(str(id, 64)));
    router.handle('ai:status', (_s, id) => this.ai.status(str(id, 64)));
    router.handle('ai:watch', (_s, id) => this.ai.watch(id === null ? null : str(id, 64)));
    router.handle('ai:detectLocal', () => this.ai.detectLocal());
    router.handle('ai:metrics', () => this.ai.metrics());

    router.handle('dev:pageInfo', (_s, id) => this.tools.pageInfo(tab(id)));
    router.handle('dev:a11y', (_s, id) => this.tools.a11y(tab(id)));
    router.handle('dev:insertCss', (_s, id, css) => this.tools.insertCss(tab(id), str(css, 500_000)));
    router.handle('dev:removeCss', (_s, id, key) => this.tools.removeCss(tab(id), str(key, 256)));
    router.handle('dev:emulate', (_s, id, config) => {
      this.tools.emulate(
        tab(id),
        config === null
          ? null
          : { width: num(config.width), height: num(config.height), scale: num(config.scale), mobile: bool(config.mobile), fit: config.fit === undefined ? false : bool(config.fit) },
      );
      this.scheduleState();
    });
    router.handle('dev:capture', (_s, id) => this.tools.capture(tab(id)));
    router.handle('dev:palette', (_s, id) => this.tools.palette(tab(id)));
    router.handle('dev:performance', (_s, id) => this.tools.performance(tab(id)));
    router.handle('dev:baseline', (_s, id) => this.tools.baseline(tab(id)));
    router.handle('dev:compare', (_s, id) => this.tools.compare(tab(id)));
    router.handle('dev:console', (_s, id) => this.tabs.consoleEntries(tab(id)));
    router.handle('dev:clearConsole', (_s, id) => this.tabs.clearConsole(tab(id)));
    router.handle('dev:multiView', (_s, id, sizes) => {
      const source = this.model.getTab(tab(id));
      if (!source || !Array.isArray(sizes)) return [];
      const list = sizes.slice(0, 3).map((x: { width: unknown; height: unknown; scale: unknown; mobile: unknown }) => ({ width: num(x.width), height: num(x.height), scale: num(x.scale), mobile: bool(x.mobile) }));
      if (!list.length) return [];
      // The first size goes to the page itself, the others to copies of it in the same profile.
      const created: string[] = [];
      let after = source.id;
      for (let i = 1; i < list.length; i++) {
        const copy = this.tabs.create({ url: source.url, activate: false, afterTabId: after, workspaceId: source.workspaceId });
        created.push(copy.id);
        after = copy.id;
      }
      this.model.createSplit([source.id, ...created], 'horizontal');
      for (const t of [source.id, ...created]) {
        const st = this.model.getTab(t);
        if (st) this.tabs.ensureView(st);
      }
      this.tabs.activate(source.id);
      [source.id, ...created].forEach((t, i) => this.tools.emulate(t, { ...list[i]!, fit: true }));
      this.scheduleState();
      return created;
    });
    router.handle('dev:pageText', async (_s, id) => {
      const result = await this.tools.pageText(tab(id), 2_000_000);
      return { contentType: result.contentType, text: result.text };
    });

    router.handle('tab:preview', async (_s, id) => {
      const tabId = tab(id);
      const t = this.model.getTab(tabId);
      if (!t || t.sleeping || t.crashed) return null;
      const cached = this.previews.get(tabId);
      if (cached && Date.now() - cached.at < 5_000) return `data:image/jpeg;base64,${cached.data}`;
      const fresh = await this.tools.thumbnail(tabId).catch(() => null);
      if (fresh) this.previews.set(tabId, { data: fresh, at: Date.now() });
      const data = fresh ?? cached?.data;
      return data ? `data:image/jpeg;base64,${data}` : null;
    });
    router.handle('tabs:searchText', async (_s, query) => {
      const q = str(query, 200).trim();
      if (q.length < 2) return [];
      // Only pages that are awake: waking sleeping tabs just to search them would load them all.
      const candidates = this.model.tabs.filter((t) => !t.sleeping && !t.crashed && /^https?:/.test(t.url) && this.tabs.views.has(t.id)).slice(0, TAB_TEXT_LIMITS.tabs);
      const results = await Promise.all(
        candidates.map(async (t) => {
          const text = await Promise.race([
            this.tools.searchableText(t.id, TAB_TEXT_LIMITS.chars).catch(() => ''),
            new Promise<string>((resolve) => setTimeout(() => resolve(''), 2_000)),
          ]);
          const hit = findInText(text, q);
          return hit ? { ...hit, tabId: t.id, title: t.title.slice(0, 300), url: t.url } : null;
        }),
      );
      return results.filter((r): r is NonNullable<typeof r> => r !== null).sort((a, b) => b.count - a.count);
    });
    router.handle('media:list', async () => {
      const candidates = this.model.tabs.filter((t) => t.mediaAt !== null && !t.sleeping && !t.crashed).sort((a, b) => (b.mediaAt ?? 0) - (a.mediaAt ?? 0));
      const list = await Promise.all(
        candidates.slice(0, 12).map(async (t) => {
          const info = await this.tools.mediaInfo(t.id).catch(() => null);
          return info ? { ...info, tabId: t.id, site: hostOf(t.url), title: (info.title || t.title).slice(0, 300) } : null;
        }),
      );
      return list.filter((m): m is NonNullable<typeof m> => m !== null);
    });
    router.handle('media:control', async (_s, id, action, value) => {
      const ok = await this.tools.mediaControl(tab(id), oneOf(action, ['play', 'pause', 'pip', 'seek', 'volume'] as const), value === undefined ? 0 : num(value, 0, 1e7));
      if (!ok && action === 'pip') throw new Error('This video does not allow picture-in-picture.');
    });
    router.handle('reader:open', (_s, id) => this.openReader(tab(id)));
    router.handle('reader:get', (s, id) => this.reader.get(pf(s), str(id, 64)));
    router.handle('reader:setSaved', (s, id, saved) => this.reader.setSaved(pf(s), str(id, 64), bool(saved)));
    router.handle('reader:setNotes', (s, id, notes) => this.reader.setNotes(pf(s), str(id, 64), str(notes, 50_000)));
    router.handle('reader:list', (s) => this.reader.list(pf(s)));
    router.handle('reader:delete', (s, id) => this.reader.delete(pf(s), str(id, 64)));
    router.handle('reader:ask', (s, id, action) => {
      const article = this.reader.text(pf(s), str(id, 64));
      if (!article) throw new Error('This article is no longer open.');
      const kind = oneOf(action, ['article-summarize', 'article-key-ideas', 'explain', 'translate-ru', 'translate-en', 'translate-uz', 'ask'] as const);
      this.broadcaster.toUi('context:action', {
        kind: 'ai',
        action: kind,
        text: article.text.slice(0, this.settings.get().ai.maxPageCharacters),
        tabId: this.tabIdOf(s.contents),
        label: `Article “${article.title.slice(0, 80)}” from ${hostOf(article.url)}`,
      });
    });

    router.handle('perf:metrics', () => this.performance.metrics());

    router.handle('ext:list', () => this.extensions.list());
    router.handle('ext:load', () => this.extensions.pickAndLoad(this.window));
    router.handle('ext:remove', (_s, idOrPath) => {
      const key = str(idOrPath, 4096);
      const info = this.extensions.list().find((x) => x.id === key || x.path === key);
      if (info?.id) this.extensionPanel.closeIfShowing(info.id);
      this.extensions.remove(key);
    });
    router.handle('ext:setEnabled', async (_s, path, enabled) => {
      const key = str(path, 4096);
      const id = this.extensions.list().find((x) => x.path === key)?.id;
      if (id && !bool(enabled)) this.extensionPanel.closeIfShowing(id);
      await this.extensions.setEnabled(key, bool(enabled));
    });
    router.handle('ext:setPinned', (_s, path, pinned) => this.extensions.setPinned(str(path, 4096), bool(pinned)));
    router.handle('ext:requestPage', (_s, id, page) => this.extensionPanel.request(str(id, 64), oneOf(page, ['popup', 'options'] as const)));
    router.handle('ext:takePending', () => this.extensionPanel.takePending());
    const rect = (value: unknown) => {
      if (value === null) return null;
      const r = value as { x: unknown; y: unknown; width: unknown; height: unknown };
      if (!r || typeof r !== 'object') throw new TypeError('Expected a rectangle');
      return { x: num(r.x, -10, 20_000), y: num(r.y, -10, 20_000), width: num(r.width, 0, 20_000), height: num(r.height, 0, 20_000) };
    };
    router.handle('ext:panel', (_s, bounds) => this.extensionPanel.setBounds(rect(bounds)));
    router.handle('ext:openPage', (_s, id, page) => this.extensionPanel.openPage(str(id, 64), oneOf(page, ['popup', 'options'] as const)));
    router.handle('ext:pageBounds', (_s, bounds) => this.extensionPanel.setPageRect(rect(bounds)));
    router.handle('ext:closePage', () => this.extensionPanel.closePage());
    router.handle('ext:closePanel', () => this.extensionPanel.requestClose());

    router.handle('media:pickWallpaper', async () => {
      const options: Electron.OpenDialogOptions = {
        title: 'Choose a wallpaper',
        properties: ['openFile'],
        filters: [{ name: 'Images and videos', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'mp4', 'webm'] }],
      };
      const result = this.window ? await dialog.showOpenDialog(this.window, options) : await dialog.showOpenDialog(options);
      const source = result.filePaths[0];
      if (result.canceled || !source) return null;
      const ext = extname(source).toLowerCase();
      const id = `${randomUUID()}${ext}`;
      await mkdir(wallpaperDir(), { recursive: true });
      await copyFile(source, join(wallpaperDir(), id));
      return { id, type: ext === '.mp4' || ext === '.webm' ? ('video' as const) : ('image' as const) };
    });
    router.handle('update:status', () => this.updates.current);
    router.handle('update:check', () => this.updates.check());
    router.handle('update:download', () => this.updates.download());
    router.handle('update:install', () => this.updates.install());
    router.handle('app:info', () => ({
      name: app.getName(),
      version: app.getVersion(),
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      platform: process.platform,
      arch: process.arch,
      userData: app.getPath('userData'),
    }));
  }

  private exportAppearance(): string {
    const s = this.settings.get();
    return JSON.stringify({ format: 'aether-appearance', version: 1, appearance: s.appearance, fullscreen: s.fullscreen }, null, 2);
  }

  private importAppearance(json: string): Settings {
    let raw: unknown;
    try {
      raw = JSON.parse(json);
    } catch {
      throw new Error('This file is not valid JSON.');
    }
    const parsed = appearanceExportSchema.safeParse(raw);
    if (!parsed.success) throw new Error('This file is not an Aether appearance export.');
    this.settings.replaceSection('appearance', parsed.data.appearance);
    if (parsed.data.fullscreen) this.settings.update({ fullscreen: parsed.data.fullscreen });
    return this.settings.get();
  }

  // ---------------- shutdown ----------------

  /** Saves the session and, if the user asked for it, clears browsing data before quitting. */
  async beforeQuit(): Promise<void> {
    if (this.quitting) return;
    this.quitting = true;
    this.saveSession();
    this.performance.stop();
    this.fullscreen.dispose();
    this.extensionPanel.destroy();
    if (this.settings.get().privacy.clearOnExit) {
      this.history.clear(null, null);
      await Promise.all(this.sessions.all().map((ses) => ses.clearStorageData().then(() => ses.clearCache()).catch(() => undefined)));
    }
  }

  dispose(): void {
    this.ai.dispose();
    this.db.close();
  }

  openExternal(url: string): void {
    if (/^https?:|^mailto:/.test(url)) void shell.openExternal(url);
  }

}

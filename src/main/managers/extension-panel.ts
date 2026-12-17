/**
 * The floating extensions panel.
 *
 * Web pages are native views, so nothing drawn in the browser UI's HTML can sit above them.
 * The panel is therefore a native view of its own (aether://extpanel), placed over the page,
 * and an extension's popup or options page is a second native view inside the panel. This
 * lets the panel open in any interface mode, Immersive and Pure included, without leaving
 * full screen and without hiding or freezing the page underneath.
 *
 * Opening the panel does not move keyboard focus. The page keeps focus until the user clicks
 * the panel, and then the page sees an ordinary blur, as it would in any browser. Nothing here
 * changes what a page can learn about focus or visibility.
 */
import { type BrowserWindow, type Input, type Session, type WebContents, WebContentsView } from 'electron';
import type { ExtensionInfo, ExtensionPage, Rect } from '@shared/types';
import { PANEL_URL } from '@shared/url';
import { PRELOAD_INTERNAL, debugLog } from '../paths';

export interface ExtensionPanelDeps {
  window: () => BrowserWindow | null;
  /** Session of the profile the user is looking at. */
  session: () => Session;
  extension: (id: string) => ExtensionInfo | null;
  /** Opens a web link from an extension page in a new tab. */
  openInTab: (url: string) => void;
  /** Tells the browser UI that the panel closed itself. */
  closed: () => void;
  /** Gives keyboard focus back to the page the user was on. */
  focusPage: () => void;
  /** Browser shortcuts typed while the panel has focus. */
  input: (input: Input, event: Electron.Event) => void;
}

const RADIUS = 14;

function round(r: Rect): Rect {
  return { x: Math.round(r.x), y: Math.round(r.y), width: Math.max(0, Math.round(r.width)), height: Math.max(0, Math.round(r.height)) };
}

function validRect(r: Rect | null): r is Rect {
  return !!r && [r.x, r.y, r.width, r.height].every(Number.isFinite) && r.width > 0 && r.height > 0;
}

export class ExtensionPanel {
  private panel: WebContentsView | null = null;
  private panelSession: Session | null = null;
  private panelBounds: Rect | null = null;
  private page: WebContentsView | null = null;
  private pageId: string | null = null;
  /** Where the panel page wants the extension page, relative to the panel. */
  private pageRect: Rect | null = null;
  /** True while a surface of the browser UI (the palette, a menu) covers the page area. */
  private covered = false;
  /** A page asked for by a pinned toolbar button. */
  private pending: { id: string; page: ExtensionPage } | null = null;

  constructor(private readonly deps: ExtensionPanelDeps) {}

  isPanel(contents: WebContents): boolean {
    return !!this.panel && this.panel.webContents === contents;
  }

  get isOpen(): boolean {
    return this.panelBounds !== null;
  }

  /** Called by the browser UI with the panel's place, or null to hide it. */
  setBounds(bounds: Rect | null): void {
    const hadFocus = this.hasFocus();
    this.panelBounds = validRect(bounds) ? round(bounds) : null;
    if (this.panelBounds) this.ensurePanel();
    this.apply();
    // A hidden view keeps focus otherwise; hand it back to the page the user came from.
    if (!this.panelBounds && hadFocus) this.deps.focusPage();
  }

  /** True when the keyboard is in the panel or the extension page inside it. */
  hasFocus(): boolean {
    const panel = this.panel?.webContents;
    const page = this.page?.webContents;
    return (!!panel && !panel.isDestroyed() && panel.isFocused()) || (!!page && !page.isDestroyed() && page.isFocused());
  }

  setCovered(covered: boolean): void {
    this.covered = covered;
    this.apply();
  }

  /** Puts the panel and its page back on top after the page views were rearranged. */
  raise(): void {
    if (this.panelBounds) this.apply();
  }

  openPage(id: string, which: ExtensionPage): void {
    const info = this.deps.extension(id);
    const path = info ? (which === 'popup' ? info.popup : info.options) : null;
    if (!info || !path) throw new Error('This extension has no such page.');
    this.closePage();
    const win = this.deps.window();
    if (!win) return;
    const origin = `chrome-extension://${info.id}/`;
    const view = new WebContentsView({
      webPreferences: {
        session: this.panelSession ?? this.deps.session(),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        nodeIntegrationInSubFrames: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        webviewTag: false,
        safeDialogs: true,
        navigateOnDragDrop: false,
      },
    });
    view.setBackgroundColor('#ffffffff');
    view.setBorderRadius(10);
    view.setVisible(false);
    const wc = view.webContents;
    // An extension page stays on its own extension; web links open as tabs.
    wc.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//.test(url)) this.deps.openInTab(url);
      return { action: 'deny' };
    });
    wc.on('will-navigate', (event, url) => {
      if (url.startsWith(origin)) return;
      event.preventDefault();
      if (/^https?:\/\//.test(url)) this.deps.openInTab(url);
    });
    wc.on('will-attach-webview', (event) => event.preventDefault());
    wc.on('render-process-gone', () => this.closePage());
    wc.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && input.key === 'Escape') {
        event.preventDefault();
        this.closePage();
        return;
      }
      this.deps.input(input, event);
    });
    // Popups close themselves with window.close().
    wc.on('destroyed', () => {
      if (this.page === view) this.closePage();
    });
    win.contentView.addChildView(view);
    this.page = view;
    this.pageId = info.id;
    void wc.loadURL(origin + path).catch((error: unknown) => debugLog('extension page failed', String(error)));
    this.apply();
  }

  /** Where the panel page wants the extension page, in panel coordinates; null hides it. */
  setPageRect(rect: Rect | null): void {
    this.pageRect = validRect(rect) ? round(rect) : null;
    this.apply();
  }

  closePage(): void {
    const view = this.page;
    if (!view) return;
    const pageHadFocus = !view.webContents.isDestroyed() && view.webContents.isFocused();
    this.page = null;
    this.pageId = null;
    this.pageRect = null;
    const win = this.deps.window();
    if (win && !win.isDestroyed()) win.contentView.removeChildView(view);
    if (!view.webContents.isDestroyed()) view.webContents.close();
    const panel = this.panel?.webContents;
    if (panel && !panel.isDestroyed()) panel.send('aether-event:ext:pageClosed', true);
    // If the keyboard was in the extension page, keep it in the panel so Esc keeps working.
    // Focus is never moved when it was somewhere else, such as the page the user is reading.
    if (pageHadFocus && panel && !panel.isDestroyed() && this.panelBounds) panel.focus();
  }

  /**
   * Opens the panel's view (if needed) on an extension page, for a pinned toolbar button.
   * The panel page may still be loading, so the request is also kept until it asks for it.
   */
  request(id: string, which: ExtensionPage): void {
    const info = this.deps.extension(id);
    if (!info || !(which === 'popup' ? info.popup : info.options)) throw new Error('This extension has no such page.');
    this.pending = { id, page: which };
    const panel = this.panel?.webContents;
    if (panel && !panel.isDestroyed() && !panel.isLoading()) panel.send('aether-event:ext:open', this.pending);
  }

  /** The request made before the panel page was ready, handed over once. */
  takePending(): { id: string; page: ExtensionPage } | null {
    const pending = this.pending;
    this.pending = null;
    return pending;
  }

  /** Closes the extension page if it belongs to this extension (it was turned off or removed). */
  closeIfShowing(id: string): void {
    if (this.pageId === id) this.closePage();
  }

  /** The panel asked to close (its close button or Esc). */
  requestClose(): void {
    this.closePage();
    this.setBounds(null);
    this.deps.closed();
  }

  /** The page currently shown, for tests and the panel page's own state. */
  get openExtensionId(): string | null {
    return this.pageId;
  }

  destroy(): void {
    this.closePage();
    const view = this.panel;
    this.panel = null;
    if (view && !view.webContents.isDestroyed()) view.webContents.close();
  }

  private ensurePanel(): void {
    const win = this.deps.window();
    if (!win) return;
    const session = this.deps.session();
    if (this.panel && this.panelSession !== session) this.destroy();
    if (this.panel) return;
    const view = new WebContentsView({
      webPreferences: {
        preload: PRELOAD_INTERNAL,
        session,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        nodeIntegrationInSubFrames: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        webviewTag: false,
        navigateOnDragDrop: false,
      },
    });
    view.setBackgroundColor('#00000000');
    view.setBorderRadius(RADIUS);
    view.setVisible(false);
    const wc = view.webContents;
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('will-navigate', (event) => event.preventDefault());
    wc.on('will-attach-webview', (event) => event.preventDefault());
    wc.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && input.key === 'Escape') {
        event.preventDefault();
        if (this.page) this.closePage();
        else this.requestClose();
        return;
      }
      this.deps.input(input, event);
    });
    win.contentView.addChildView(view);
    this.panel = view;
    this.panelSession = session;
    void wc.loadURL(PANEL_URL).catch(() => undefined);
  }

  private apply(): void {
    const win = this.deps.window();
    const panel = this.panel;
    if (!win || win.isDestroyed() || !panel) return;
    const bounds = this.panelBounds;
    if (!bounds || this.covered) {
      // Hidden, not closed: the palette or a closed panel hides it, and reopening shows it again.
      panel.setVisible(false);
      this.page?.setVisible(false);
      return;
    }
    // Adding a child view again moves it to the top, above tabs created since.
    win.contentView.addChildView(panel);
    panel.setBounds(bounds);
    panel.setVisible(true);
    const page = this.page;
    if (!page) return;
    win.contentView.addChildView(page);
    const rect = this.pageRect;
    if (rect) {
      const x = bounds.x + rect.x;
      const y = bounds.y + rect.y;
      page.setBounds(round({ x, y, width: Math.min(rect.width, bounds.x + bounds.width - x), height: Math.min(rect.height, bounds.y + bounds.height - y) }));
    }
    page.setVisible(!!rect);
  }
}

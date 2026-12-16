/**
 * Fullscreen Manager. Keeps three things apart:
 *  - window fullscreen (OS level),
 *  - page fullscreen (a site called requestFullscreen),
 *  - interface mode (standard / compact / immersive / pure / custom).
 * It also watches the cursor at the screen edges in auto-hide modes, because the page view
 * covers the UI there and the UI itself cannot see the mouse.
 */
import { screen, type BrowserWindow } from 'electron';
import { edgeWatchConfig, isEdgeHit, type UiMode } from '@shared/fullscreen';
import { hostOf } from '@shared/url';
import type { Broadcaster } from '../broadcaster';
import type { SettingsManager } from './settings-manager';

export class FullscreenManager {
  private window: BrowserWindow | null = null;
  private timer: NodeJS.Timeout | null = null;
  private edgeSince = 0;
  private revealed = false;
  /** Interface mode before entering window fullscreen, restored when leaving it. */
  private modeBeforeFullscreen: UiMode | null = null;
  private lastEscape = 0;

  constructor(
    private readonly settings: SettingsManager,
    private readonly broadcaster: Broadcaster,
    /** URL of the active tab, so leaving a hiding mode also updates that site's remembered mode. */
    private readonly activeUrl: () => string | null = () => null,
  ) {
    settings.on('change', (next, prev) => {
      if (next.fullscreen !== prev.fullscreen) this.updateWatcher();
    });
  }

  attach(window: BrowserWindow): void {
    this.window = window;
    window.on('enter-full-screen', () => this.updateWatcher());
    window.on('leave-full-screen', () => {
      const fs = this.settings.get().fullscreen;
      if (fs.restoreOnExit && this.modeBeforeFullscreen) {
        this.setMode(this.modeBeforeFullscreen);
      }
      this.modeBeforeFullscreen = null;
      this.updateWatcher();
    });
    window.on('blur', () => this.setRevealed(false));
    this.updateWatcher();
  }

  get mode(): UiMode {
    return this.settings.get().fullscreen.mode;
  }

  setMode(mode: UiMode, presetId?: string): void {
    const fs = this.settings.get().fullscreen;
    const preset = fs.presets.find((p) => p.id === (presetId ?? fs.activePresetId));
    this.settings.update({ fullscreen: { mode, ...(presetId ? { activePresetId: presetId } : {}) } });
    if (mode === 'custom' && preset?.enterWindowFullscreen) this.setWindowFullScreen(true);
    if (mode === 'pure' && this.window && !this.window.isFullScreen()) this.setWindowFullScreen(true);
    this.setRevealed(false);
    this.updateWatcher();
  }

  /** Remembers the interface mode for a site and switches to it when that site opens. */
  rememberForSite(url: string): void {
    const fs = this.settings.get().fullscreen;
    if (!fs.rememberPerSite) return;
    const host = hostOf(url);
    if (!host) return;
    this.settings.update({ fullscreen: { perSite: { ...fs.perSite, [host]: fs.mode } } });
  }

  applySiteMode(url: string): void {
    const fs = this.settings.get().fullscreen;
    if (!fs.rememberPerSite) return;
    const remembered = fs.perSite[hostOf(url)];
    if (remembered && remembered !== fs.mode && ['standard', 'compact', 'immersive', 'pure', 'custom'].includes(remembered)) {
      this.setMode(remembered as UiMode);
    }
  }

  setWindowFullScreen(value: boolean | 'toggle'): void {
    const win = this.window;
    if (!win) return;
    const next = value === 'toggle' ? !win.isFullScreen() : value;
    if (next && !win.isFullScreen()) this.modeBeforeFullscreen = this.mode;
    win.setFullScreen(next);
  }

  /**
   * The always-available way out: leaves page fullscreen, window fullscreen and any hiding
   * interface mode, and restores the standard interface.
   */
  exitEverything(): void {
    const win = this.window;
    if (!win) return;
    if (win.webContents) win.webContents.send('aether-event:command', { id: 'fullscreen.exit' });
    if (win.isFullScreen()) win.setFullScreen(false);
    this.modeBeforeFullscreen = null;
    if (this.mode !== 'standard') this.setMode('standard');
    // Otherwise the site's remembered mode would hide the interface again on its next navigation.
    const url = this.activeUrl();
    if (url) this.rememberForSite(url);
    this.setRevealed(false);
  }

  /** Double Esc leaves hiding modes without taking the single Esc key away from pages. */
  handleEscape(): boolean {
    const now = Date.now();
    const hidingMode = this.mode === 'immersive' || this.mode === 'pure' || this.mode === 'custom';
    const fullscreen = this.window?.isFullScreen() ?? false;
    if (!hidingMode && !fullscreen) return false;
    if (now - this.lastEscape < 450) {
      this.lastEscape = 0;
      this.exitEverything();
      return true;
    }
    this.lastEscape = now;
    return false;
  }

  setRevealed(value: boolean): void {
    if (this.revealed === value) return;
    this.revealed = value;
    this.broadcaster.toUi('ui:revealed', value);
  }

  toggleReveal(): void {
    this.setRevealed(!this.revealed);
  }

  private updateWatcher(): void {
    const fs = this.settings.get().fullscreen;
    const preset = fs.presets.find((p) => p.id === fs.activePresetId) ?? null;
    const config = edgeWatchConfig(fs.mode, preset, fs.sensitivity, fs.revealDelay);
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (!config.enabled || !this.window) return;
    this.timer = setInterval(() => {
      const win = this.window;
      if (!win || win.isDestroyed() || !win.isVisible() || !win.isFocused()) return;
      const cursor = screen.getCursorScreenPoint();
      const bounds = win.getContentBounds();
      if (isEdgeHit(cursor, bounds, config.edges, config.sensitivity)) {
        if (!this.edgeSince) this.edgeSince = Date.now();
        if (!this.revealed && Date.now() - this.edgeSince >= config.delay) this.setRevealed(true);
      } else {
        this.edgeSince = 0;
      }
    }, 50);
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer);
  }
}

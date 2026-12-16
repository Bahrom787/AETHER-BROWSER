/**
 * Window Manager: creates the main browser window with native-feeling chrome on each
 * platform (traffic lights + vibrancy on macOS, caption buttons with Snap Layouts + Mica or
 * Acrylic on Windows 11) and remembers its position across restarts.
 */
import { app, BrowserWindow, nativeTheme, screen, type Rectangle } from 'electron';
import type { Settings } from '@shared/settings';
import type { AppDatabase } from '../db/database';
import { DEV_SERVER_URL, PRELOAD_UI, RENDERER_DIR, debugLog } from '../paths';
import { join } from 'node:path';

const BOUNDS_KEY = 'window.bounds';
export const TITLEBAR_HEIGHT = 40;

interface SavedBounds {
  bounds: Rectangle;
  maximized: boolean;
}

function visibleOnSomeDisplay(bounds: Rectangle): boolean {
  return screen.getAllDisplays().some((d) => {
    const a = d.workArea;
    return bounds.x < a.x + a.width - 80 && bounds.x + bounds.width > a.x + 80 && bounds.y >= a.y - 10 && bounds.y < a.y + a.height - 80;
  });
}

export function createMainWindow(db: AppDatabase, settings: Settings): BrowserWindow {
  const saved = db.getJson<SavedBounds>(BOUNDS_KEY);
  const display = screen.getPrimaryDisplay().workArea;
  const defaultBounds = {
    width: Math.min(1440, Math.round(display.width * 0.85)),
    height: Math.min(920, Math.round(display.height * 0.88)),
  };
  const bounds = saved && visibleOnSomeDisplay(saved.bounds) ? saved.bounds : defaultBounds;
  const isMac = process.platform === 'darwin';
  const isWin = process.platform === 'win32';
  const material = settings.appearance.nativeMaterial;
  const nativeControls = settings.appearance.windowControls === 'native';

  const win = new BrowserWindow({
    ...bounds,
    minWidth: 560,
    minHeight: 400,
    show: false,
    title: 'Aether Browser',
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    trafficLightPosition: isMac ? { x: 16, y: 14 } : undefined,
    titleBarOverlay:
      !isMac && nativeControls
        ? { color: '#00000000', symbolColor: nativeTheme.shouldUseDarkColors ? '#f4f6fb' : '#0f172a', height: TITLEBAR_HEIGHT }
        : false,
    // Transparent background lets macOS vibrancy and Windows Mica/Acrylic show through the UI.
    backgroundColor: isMac || isWin ? '#00000000' : nativeTheme.shouldUseDarkColors ? '#0b0d12' : '#eef1f7',
    transparent: false,
    vibrancy: isMac && (material === 'auto' || material === 'vibrancy') ? 'under-window' : undefined,
    visualEffectState: isMac ? 'followWindow' : undefined,
    backgroundMaterial: isWin && material !== 'none' && material !== 'vibrancy' ? (material === 'auto' ? 'mica' : material) : undefined,
    roundedCorners: true,
    webPreferences: {
      preload: PRELOAD_UI,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
      devTools: !app.isPackaged,
      backgroundThrottling: false,
    },
  });

  if (saved?.maximized) win.maximize();

  const persist = () => {
    if (win.isDestroyed() || win.isFullScreen() || win.isMinimized()) return;
    db.setJson(BOUNDS_KEY, { bounds: win.isMaximized() ? (saved?.bounds ?? win.getBounds()) : win.getBounds(), maximized: win.isMaximized() });
  };
  let timer: NodeJS.Timeout | null = null;
  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(persist, 500);
  };
  win.on('resize', schedule);
  win.on('move', schedule);
  win.on('close', persist);

  // The UI window must never navigate away or open other windows.
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('console-message', (event) => {
    if (event.level === 'warning' || event.level === 'error') debugLog('ui console', event.level, event.message);
  });

  if (DEV_SERVER_URL) void win.loadURL(DEV_SERVER_URL);
  else void win.loadFile(join(RENDERER_DIR, 'index.html'));

  win.once('ready-to-show', () => win.show());
  return win;
}

/** Applies the native window material chosen in Aether Studio without a restart where possible. */
export function applyNativeMaterial(win: BrowserWindow, settings: Settings): void {
  const material = settings.appearance.nativeMaterial;
  if (process.platform === 'darwin') {
    win.setVibrancy(material === 'none' || material === 'mica' || material === 'acrylic' ? null : 'under-window');
  } else if (process.platform === 'win32') {
    const value = material === 'auto' ? 'mica' : material === 'vibrancy' ? 'none' : material;
    try {
      win.setBackgroundMaterial(value);
    } catch {
      /* Windows 10 does not support materials */
    }
  }
}

export function applyTitleBarOverlay(win: BrowserWindow, dark: boolean, visible: boolean): void {
  if (process.platform === 'darwin') {
    win.setWindowButtonVisibility(visible);
    return;
  }
  try {
    win.setTitleBarOverlay({ color: '#00000000', symbolColor: dark ? '#f4f6fb' : '#0f172a', height: visible ? TITLEBAR_HEIGHT : 0 });
  } catch {
    /* overlay disabled for custom window controls */
  }
}

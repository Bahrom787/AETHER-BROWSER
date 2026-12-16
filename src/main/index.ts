/**
 * Aether Browser main process entry point.
 */
import { app, BrowserWindow, session } from 'electron';
import { registerPrivilegedSchemes } from './protocol';
import { AetherController } from './controller';
import { AppDatabase } from './db/database';
import { join } from 'node:path';

// Must run before the app is ready.
registerPrivilegedSchemes();
app.setName('Aether Browser');
if (process.platform === 'win32') app.setAppUserModelId('app.aether.browser');

// Hardware acceleration is a start-up switch in Chromium, so the setting applies after a restart.
try {
  const db = new AppDatabase(join(app.getPath('userData'), 'aether.db'));
  const settings = db.getJson<{ performance?: { hardwareAcceleration?: boolean } }>('settings');
  db.close();
  if (settings?.performance?.hardwareAcceleration === false) app.disableHardwareAcceleration();
} catch {
  /* first run or unreadable settings: keep the default */
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let controller: AetherController | null = null;

  app.on('second-instance', (_event, argv) => {
    const win = controller?.window;
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
    const url = argv.find((a) => /^https?:\/\//.test(a));
    if (url && controller) controller.tabs.create({ url });
  });

  // Defence in depth for every WebContents the app ever creates.
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (event) => event.preventDefault());
    if (contents.getType() === 'window') {
      // Popup windows opened by sites: keep them inside the web and away from aether://.
      contents.on('will-navigate', (event, url) => {
        if (!/^(https?|about|blob|data):/.test(url) && BrowserWindow.fromWebContents(contents) !== controller?.window) event.preventDefault();
      });
    }
  });

  void app.whenReady().then(() => {
    // The default session only hosts the browser UI: deny every permission request there.
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    controller = new AetherController();
    controller.start();
  });

  let cleaned = false;
  app.on('before-quit', (event) => {
    if (!controller || cleaned) return;
    event.preventDefault();
    void controller.beforeQuit().finally(() => {
      cleaned = true;
      app.quit();
    });
  });

  // Close the database last, after every window has saved its state.
  app.on('will-quit', () => {
    controller?.dispose();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });

  app.on('activate', () => {
    controller?.window?.show();
  });
}

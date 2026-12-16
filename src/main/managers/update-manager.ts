/**
 * Auto-update, built on electron-updater.
 *
 * Nothing happens by itself: Aether never checks, downloads or installs an update
 * unless the user presses the button in About. Installed builds only learn where to
 * look from the app-update.yml file electron-builder writes when a `publish`
 * provider is configured; this repository ships with `publish: null`, so a build
 * made from it reports "not configured" until the maintainers set up a feed and
 * code signing (macOS refuses unsigned updates).
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { app } from 'electron';
import electronUpdater from 'electron-updater';
import type { UpdateStatus } from '@shared/types';

const { autoUpdater } = electronUpdater;

export class UpdateManager {
  private status: UpdateStatus = { state: 'idle' };

  constructor(private readonly onChange: (status: UpdateStatus) => void) {
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.allowPrerelease = false;
    autoUpdater.on('download-progress', (p) => this.set({ state: 'downloading', version: this.status.version, percent: Math.round(p.percent) }));
    autoUpdater.on('update-downloaded', (info) => this.set({ state: 'ready', version: info.version }));
    autoUpdater.on('error', (error) => this.set({ state: 'error', message: error.message }));
  }

  get current(): UpdateStatus {
    return this.status;
  }

  /** Why updates can't run in this build, or null when they can. */
  private unavailableReason(): UpdateStatus | null {
    if (!app.isPackaged) return { state: 'unsupported', message: 'Updates work in installed builds, not in development.' };
    if (!existsSync(join(process.resourcesPath, 'app-update.yml'))) {
      return { state: 'unsupported', message: 'This build has no update feed configured.' };
    }
    return null;
  }

  async check(): Promise<UpdateStatus> {
    const reason = this.unavailableReason();
    if (reason) return this.set(reason);
    this.set({ state: 'checking' });
    try {
      const result = await autoUpdater.checkForUpdates();
      const version = result?.updateInfo.version;
      if (result?.isUpdateAvailable && version) return this.set({ state: 'available', version });
      return this.set({ state: 'none' });
    } catch (error) {
      return this.set({ state: 'error', message: (error as Error).message });
    }
  }

  async download(): Promise<void> {
    if (this.status.state !== 'available') return;
    this.set({ state: 'downloading', version: this.status.version, percent: 0 });
    try {
      await autoUpdater.downloadUpdate();
    } catch (error) {
      this.set({ state: 'error', message: (error as Error).message });
    }
  }

  install(): void {
    if (this.status.state === 'ready') autoUpdater.quitAndInstall(false, true);
  }

  private set(status: UpdateStatus): UpdateStatus {
    this.status = status;
    this.onChange(status);
    return status;
  }
}

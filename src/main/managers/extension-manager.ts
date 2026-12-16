/**
 * Unpacked Chrome extensions, loaded through Electron's own extension support.
 * Electron implements only part of the Chrome extension APIs, so this is not Chrome Web Store
 * compatibility: extensions that rely on unsupported APIs will not work. The list of folders is
 * kept in settings and loaded into every profile session on start.
 */
import { type BrowserWindow, dialog, type Session } from 'electron';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { ExtensionInfo } from '@shared/types';
import type { SessionManager } from './session-manager';
import type { SettingsManager } from './settings-manager';

export class ExtensionManager {
  private loaded = new Map<string, ExtensionInfo>();

  constructor(
    private readonly sessions: SessionManager,
    private readonly settings: SettingsManager,
  ) {}

  /** Loads the saved extensions into a freshly created profile session. */
  async loadInto(ses: Session): Promise<void> {
    for (const path of this.settings.get().extensions.paths) {
      await this.loadPath(ses, path).catch((error: unknown) => console.warn(`[extensions] ${path}:`, error));
    }
  }

  private async loadPath(ses: Session, path: string): Promise<ExtensionInfo> {
    if (!existsSync(join(path, 'manifest.json'))) throw new Error('This folder has no manifest.json.');
    const ext = await ses.extensions.loadExtension(path, { allowFileAccess: false });
    const manifest = ext.manifest as { manifest_version?: number };
    const info: ExtensionInfo = { id: ext.id, name: ext.name, version: ext.version, path: ext.path, manifestVersion: manifest.manifest_version ?? 0 };
    this.loaded.set(ext.id, info);
    return info;
  }

  list(): ExtensionInfo[] {
    return [...this.loaded.values()];
  }

  async pickAndLoad(window: BrowserWindow | null): Promise<ExtensionInfo | null> {
    const options: Electron.OpenDialogOptions = { title: 'Load unpacked extension', properties: ['openDirectory'] };
    const result = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
    const path = result.filePaths[0];
    if (result.canceled || !path) return null;
    let info: ExtensionInfo | null = null;
    for (const ses of this.sessions.all()) info = await this.loadPath(ses, path);
    const paths = this.settings.get().extensions.paths;
    if (!paths.includes(path)) this.settings.update({ extensions: { paths: [...paths, path] } });
    return info;
  }

  remove(id: string): void {
    const info = this.loaded.get(id);
    for (const ses of this.sessions.all()) {
      if (ses.extensions.getExtension(id)) ses.extensions.removeExtension(id);
    }
    this.loaded.delete(id);
    if (info) {
      this.settings.update({ extensions: { paths: this.settings.get().extensions.paths.filter((p) => p !== info.path) } });
    }
  }
}

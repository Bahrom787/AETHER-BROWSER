/**
 * Unpacked Chrome extensions, loaded through Electron's own extension support.
 * Electron implements only part of the Chrome extension APIs, so this is not Chrome Web Store
 * compatibility: extensions that rely on unsupported APIs will not work. The list of folders is
 * kept in settings and loaded into every profile session on start.
 */
import { type BrowserWindow, dialog, nativeImage, type Session } from 'electron';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ExtensionInfo } from '@shared/types';
import { localize, safeExtensionPath, summarizeManifest } from '../extension-manifest';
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
    const messages = readMessages(ext.path, (ext.manifest as { default_locale?: string }).default_locale);
    const summary = summarizeManifest(ext.manifest, messages);
    const info: ExtensionInfo = {
      id: ext.id,
      name: localize(ext.name, messages) || ext.id,
      version: ext.version,
      path: ext.path,
      manifestVersion: summary.manifestVersion,
      description: summary.description,
      popup: summary.popup,
      options: summary.options,
      icon: iconDataUrl(ext.path, summary.icon),
    };
    this.loaded.set(ext.id, info);
    return info;
  }

  list(): ExtensionInfo[] {
    return [...this.loaded.values()];
  }

  get(id: string): ExtensionInfo | null {
    return this.loaded.get(id) ?? null;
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

function readMessages(root: string, locale: string | undefined): Record<string, { message?: string }> | null {
  const folder = safeExtensionPath(locale);
  if (!folder) return null;
  try {
    return JSON.parse(readFileSync(join(root, '_locales', folder, 'messages.json'), 'utf8')) as Record<string, { message?: string }>;
  } catch {
    return null;
  }
}

function iconDataUrl(root: string, icon: string | null): string | null {
  if (!icon) return null;
  const image = nativeImage.createFromPath(join(root, icon));
  return image.isEmpty() ? null : image.resize({ width: 32, height: 32, quality: 'best' }).toDataURL();
}

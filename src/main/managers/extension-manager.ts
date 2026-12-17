/**
 * Unpacked Chrome extensions, loaded through Electron's own extension support.
 * Electron implements only part of the Chrome extension APIs, so this is not Chrome Web Store
 * compatibility: extensions that rely on unsupported APIs will not work. The list of folders is
 * kept in settings and loaded into every profile session on start.
 */
import { type BrowserWindow, dialog, nativeImage, type Session } from 'electron';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { ExtensionInfo } from '@shared/types';
import { localize, safeExtensionPath, summarizeManifest } from '../extension-manifest';
import type { SessionManager } from './session-manager';
import type { SettingsManager } from './settings-manager';

export class ExtensionManager {
  /** Loaded extensions by folder. */
  private loaded = new Map<string, ExtensionInfo>();
  /** Why a folder did not load, by folder. */
  private failures = new Map<string, string>();

  constructor(
    private readonly sessions: SessionManager,
    private readonly settings: SettingsManager,
  ) {}

  private get config() {
    return this.settings.get().extensions;
  }

  /** Loads the saved, enabled extensions into a freshly created profile session. */
  async loadInto(ses: Session): Promise<void> {
    const { paths, disabled } = this.config;
    for (const path of paths) {
      if (disabled.includes(path)) continue;
      await this.loadPath(ses, path).catch((error: unknown) => {
        this.failures.set(path, error instanceof Error ? error.message : String(error));
        console.warn(`[extensions] ${path}:`, error);
      });
    }
  }

  private async loadPath(ses: Session, path: string): Promise<ExtensionInfo> {
    if (!existsSync(join(path, 'manifest.json'))) throw new Error('This folder has no manifest.json.');
    const ext = await ses.extensions.loadExtension(path, { allowFileAccess: false });
    const info = describe(ext.path, ext.manifest, { id: ext.id, name: ext.name, version: ext.version });
    this.failures.delete(path);
    this.loaded.set(path, info);
    return info;
  }

  /**
   * Every saved extension: loaded ones, turned-off ones (read from their manifest on disk,
   * nothing runs) and ones that failed to load, with the reason.
   */
  list(): ExtensionInfo[] {
    const { paths, disabled, pinned } = this.config;
    return paths.map((path) => {
      const loaded = this.loaded.get(path);
      const base = loaded ?? this.fromDisk(path);
      return { ...base, enabled: !disabled.includes(path), pinned: pinned.includes(path), error: disabled.includes(path) ? null : (this.failures.get(path) ?? base.error) };
    });
  }

  private fromDisk(path: string): ExtensionInfo {
    try {
      const manifest = JSON.parse(readFileSync(join(path, 'manifest.json'), 'utf8')) as Record<string, unknown>;
      return describe(path, manifest, { id: '', name: String(manifest['name'] ?? ''), version: String(manifest['version'] ?? '') });
    } catch {
      return { ...describe(path, {}, { id: '', name: basename(path), version: '' }), error: 'The folder or its manifest.json can no longer be read.' };
    }
  }

  get(id: string): ExtensionInfo | null {
    return [...this.loaded.values()].find((x) => x.id === id) ?? null;
  }

  async pickAndLoad(window: BrowserWindow | null): Promise<ExtensionInfo | null> {
    const options: Electron.OpenDialogOptions = { title: 'Load unpacked extension', properties: ['openDirectory'] };
    const result = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
    const path = result.filePaths[0];
    if (result.canceled || !path) return null;
    let info: ExtensionInfo | null = null;
    for (const ses of this.sessions.all()) info = await this.loadPath(ses, path);
    const { paths, disabled } = this.config;
    this.settings.update({ extensions: { paths: paths.includes(path) ? paths : [...paths, path], disabled: disabled.filter((p) => p !== path) } });
    return info;
  }

  /** Turns an extension off (it is unloaded from every profile) or back on. */
  async setEnabled(path: string, enabled: boolean): Promise<void> {
    const { paths, disabled } = this.config;
    if (!paths.includes(path)) throw new Error('That extension is not in the list.');
    if (enabled) {
      this.settings.update({ extensions: { disabled: disabled.filter((p) => p !== path) } });
      try {
        for (const ses of this.sessions.all()) await this.loadPath(ses, path);
      } catch (error) {
        this.failures.set(path, error instanceof Error ? error.message : String(error));
        throw error;
      }
    } else {
      this.unload(path);
      this.settings.update({ extensions: { disabled: [...new Set([...disabled, path])] } });
    }
  }

  setPinned(path: string, pinned: boolean): void {
    const current = this.config.pinned;
    if (!this.config.paths.includes(path)) throw new Error('That extension is not in the list.');
    this.settings.update({ extensions: { pinned: pinned ? [...new Set([...current, path])] : current.filter((p) => p !== path) } });
  }

  /** Removes an extension from Aether (by id when loaded, or by folder). Its files stay on disk. */
  remove(idOrPath: string): void {
    const path = [...this.loaded.entries()].find(([, x]) => x.id === idOrPath)?.[0] ?? idOrPath;
    this.unload(path);
    this.failures.delete(path);
    const { paths, disabled, pinned } = this.config;
    this.settings.update({ extensions: { paths: paths.filter((p) => p !== path), disabled: disabled.filter((p) => p !== path), pinned: pinned.filter((p) => p !== path) } });
  }

  private unload(path: string): void {
    const info = this.loaded.get(path);
    if (!info) return;
    for (const ses of this.sessions.all()) {
      if (ses.extensions.getExtension(info.id)) ses.extensions.removeExtension(info.id);
    }
    this.loaded.delete(path);
  }
}

function describe(path: string, manifest: unknown, ext: { id: string; name: string; version: string }): ExtensionInfo {
  const messages = readMessages(path, (manifest as { default_locale?: string }).default_locale);
  const summary = summarizeManifest(manifest, messages);
  return {
    id: ext.id,
    name: localize(ext.name, messages).slice(0, 120) || basename(path),
    version: ext.version.slice(0, 40),
    path,
    manifestVersion: summary.manifestVersion,
    description: summary.description,
    popup: summary.popup,
    options: summary.options,
    icon: iconDataUrl(path, summary.icon),
    author: summary.author,
    enabled: true,
    pinned: false,
    permissions: summary.permissions,
    hostPermissions: summary.hostPermissions,
    issues: summary.issues,
    error: null,
  };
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

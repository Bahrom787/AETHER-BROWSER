import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { app, dialog, shell, type BrowserWindow, type DownloadItem, type Session, type WebContents } from 'electron';
import type { DownloadInfo } from '@shared/types';
import { isExecutableFile, isInsecureDownload } from '@shared/downloads';
import type { AppDatabase } from '../db/database';
import type { Broadcaster } from '../broadcaster';
import type { SettingsManager } from './settings-manager';

interface Tracked {
  info: DownloadInfo;
  item: DownloadItem | null;
  lastBytes: number;
  lastTime: number;
  sourceWebContentsId: number | null;
  session: Session | null;
}

/** Picks a free file name: "file.zip", "file (1).zip", "file (2).zip"... */
export function uniquePath(dir: string, filename: string, exists: (p: string) => boolean = existsSync): string {
  // Characters that are invalid in file names on Windows, macOS or Linux, plus control characters.
  const safeName =
    Array.from(filename, (ch) => (/[\\/:*?"<>|]/.test(ch) || ch.charCodeAt(0) < 32 ? '_' : ch))
      .join('')
      .slice(0, 200) || 'download';
  const ext = extname(safeName);
  const stem = safeName.slice(0, safeName.length - ext.length);
  let candidate = join(dir, safeName);
  for (let i = 1; exists(candidate) && i < 1000; i++) candidate = join(dir, `${stem} (${i})${ext}`);
  return candidate;
}

export class DownloadManager {
  private downloads = new Map<string, Tracked>();
  private emitTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly db: AppDatabase,
    private readonly settings: SettingsManager,
    private readonly broadcaster: Broadcaster,
    private readonly getWindow: () => BrowserWindow | null,
  ) {
    for (const row of db.all<{ data: string }>('SELECT data FROM downloads ORDER BY started_at DESC LIMIT 200')) {
      try {
        const stored = JSON.parse(row.data) as DownloadInfo;
        // Rows written before these fields existed get them here.
        const info: DownloadInfo = {
          ...stored,
          danger: isExecutableFile(stored.filename) ? 'executable' : null,
          renamedFrom: stored.renamedFrom ?? null,
          insecure: stored.insecure ?? isInsecureDownload(stored.url),
        };
        // A download that was running when the app quit cannot continue in this session.
        if (info.status === 'progressing' || info.status === 'paused') info.status = 'interrupted';
        this.downloads.set(info.id, { info, item: null, lastBytes: 0, lastTime: 0, sourceWebContentsId: null, session: null });
      } catch {
        /* ignore corrupt rows */
      }
    }
  }

  install(session: Session): void {
    session.on('will-download', (_event, item, contents) => this.track(item, contents, session));
  }

  private directory(): string {
    const configured = this.settings.get().downloads.directory;
    return configured && existsSync(configured) ? configured : app.getPath('downloads');
  }

  private track(item: DownloadItem, contents: WebContents | undefined, session: Session): void {
    const id = randomUUID();
    const settings = this.settings.get().downloads;
    if (settings.askWhereToSave) {
      const win = this.getWindow();
      item.setSaveDialogOptions({ defaultPath: join(this.directory(), item.getFilename()) });
      void win; // the dialog is parented automatically by Chromium
    } else {
      item.setSavePath(uniquePath(this.directory(), item.getFilename()));
    }
    const info: DownloadInfo = {
      id,
      url: item.getURL(),
      filename: item.getFilename(),
      savePath: item.getSavePath(),
      mimeType: item.getMimeType(),
      totalBytes: item.getTotalBytes(),
      receivedBytes: 0,
      status: 'progressing',
      startedAt: Date.now(),
      speed: 0,
      canResume: false,
      danger: isExecutableFile(item.getFilename()) ? 'executable' : null,
      renamedFrom: null,
      insecure: isInsecureDownload(item.getURL()),
    };
    if (info.savePath && basename(info.savePath) !== item.getFilename()) info.renamedFrom = item.getFilename();
    const tracked: Tracked = {
      info,
      item,
      lastBytes: 0,
      lastTime: Date.now(),
      sourceWebContentsId: contents?.id ?? null,
      session,
    };
    this.downloads.set(id, tracked);
    this.broadcaster.toUi('download:started', info);

    item.on('updated', (_e, state) => {
      const now = Date.now();
      const received = item.getReceivedBytes();
      const dt = (now - tracked.lastTime) / 1000;
      if (dt >= 0.5) {
        info.speed = Math.max(0, (received - tracked.lastBytes) / dt);
        tracked.lastBytes = received;
        tracked.lastTime = now;
      }
      info.receivedBytes = received;
      info.totalBytes = item.getTotalBytes();
      info.savePath = item.getSavePath() || info.savePath;
      info.filename = info.savePath ? basename(info.savePath) : info.filename;
      if (isExecutableFile(info.filename)) info.danger = 'executable';
      info.status = state === 'interrupted' ? 'interrupted' : item.isPaused() ? 'paused' : 'progressing';
      info.canResume = item.canResume();
      this.scheduleEmit();
    });
    item.once('done', (_e, state) => {
      info.receivedBytes = item.getReceivedBytes();
      info.savePath = item.getSavePath() || info.savePath;
      info.filename = info.savePath ? basename(info.savePath) : info.filename;
      if (isExecutableFile(info.filename)) info.danger = 'executable';
      info.status = state === 'completed' ? 'completed' : state === 'cancelled' ? 'cancelled' : 'interrupted';
      info.speed = 0;
      tracked.item = null;
      this.persist(info);
      this.scheduleEmit(true);
      const win = this.getWindow();
      if (state === 'completed' && process.platform === 'darwin') app.dock?.downloadFinished(info.savePath);
      if (win && !win.isDestroyed()) win.setProgressBar(this.overallProgress());
    });
    this.persist(info);
    this.scheduleEmit();
  }

  private overallProgress(): number {
    const active = [...this.downloads.values()].filter((d) => d.info.status === 'progressing' && d.info.totalBytes > 0);
    if (!active.length) return -1;
    const total = active.reduce((s, d) => s + d.info.totalBytes, 0);
    const received = active.reduce((s, d) => s + d.info.receivedBytes, 0);
    return total ? received / total : -1;
  }

  private persist(info: DownloadInfo): void {
    this.db.run(
      'INSERT INTO downloads (id, data, started_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data',
      info.id,
      JSON.stringify(info),
      info.startedAt,
    );
  }

  private scheduleEmit(immediate = false): void {
    if (immediate) {
      if (this.emitTimer) clearTimeout(this.emitTimer);
      this.emitTimer = null;
      this.emit();
      return;
    }
    if (this.emitTimer) return;
    this.emitTimer = setTimeout(() => {
      this.emitTimer = null;
      this.emit();
    }, 250);
  }

  private emit(): void {
    const list = this.list();
    this.broadcaster.toAll('downloads', list);
    const win = this.getWindow();
    if (win && !win.isDestroyed()) win.setProgressBar(this.overallProgress());
  }

  list(): DownloadInfo[] {
    return [...this.downloads.values()].map((d) => ({ ...d.info })).sort((a, b) => b.startedAt - a.startedAt);
  }

  /** True while a download started by this page is still running (used before putting a tab to sleep). */
  hasActiveDownloadFrom(webContentsId: number): boolean {
    return [...this.downloads.values()].some(
      (d) => d.sourceWebContentsId === webContentsId && (d.info.status === 'progressing' || d.info.status === 'paused'),
    );
  }

  hasActiveDownloads(): boolean {
    return [...this.downloads.values()].some((d) => d.info.status === 'progressing' || d.info.status === 'paused');
  }

  /**
   * `open` refuses files that can run programs; `openAnyway` is what the downloads UI sends after
   * the user confirmed a second time. Neither runs anything the user did not click.
   */
  action(id: string, action: 'pause' | 'resume' | 'cancel' | 'open' | 'openAnyway' | 'show' | 'remove' | 'retry'): void {
    const tracked = this.downloads.get(id);
    if (!tracked) return;
    const { item, info } = tracked;
    switch (action) {
      case 'pause':
        item?.pause();
        break;
      case 'resume':
        if (item?.canResume()) item.resume();
        break;
      case 'cancel':
        item?.cancel();
        break;
      case 'open':
        if (info.danger) throw new Error('This file can run programs. Confirm before opening it.');
        if (info.status === 'completed' && existsSync(info.savePath)) void shell.openPath(info.savePath);
        break;
      case 'openAnyway':
        if (info.status === 'completed' && existsSync(info.savePath)) void shell.openPath(info.savePath);
        break;
      case 'show':
        if (existsSync(info.savePath)) shell.showItemInFolder(info.savePath);
        else void shell.openPath(this.directory());
        break;
      case 'remove':
        if (item) item.cancel();
        this.downloads.delete(id);
        this.db.run('DELETE FROM downloads WHERE id = ?', id);
        break;
      case 'retry':
        if (tracked.session) tracked.session.downloadURL(info.url);
        else this.retrySession?.downloadURL(info.url);
        break;
    }
    this.scheduleEmit(true);
  }

  /** Session used for retries of downloads restored from a previous run. */
  retrySession: Session | null = null;

  clearFinished(): void {
    for (const [id, d] of this.downloads) {
      if (d.info.status !== 'progressing' && d.info.status !== 'paused') {
        this.downloads.delete(id);
        this.db.run('DELETE FROM downloads WHERE id = ?', id);
      }
    }
    this.scheduleEmit(true);
  }

  /** Opens the downloads folder in the system file manager. It runs nothing in it. */
  openFolder(): void {
    void shell.openPath(this.directory());
  }

  async chooseDirectory(): Promise<string | null> {
    const win = this.getWindow();
    const options = { properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[] };
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    return result.canceled ? null : (result.filePaths[0] ?? null);
  }
}

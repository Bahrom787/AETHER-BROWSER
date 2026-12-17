/**
 * Sleeping tabs and process metrics. A tab is only put to sleep when nothing would be lost:
 * it is not visible, not playing audio or video (even muted), not downloading, has no DevTools open, and its page
 * did not refuse to unload (a beforeunload handler keeps it awake).
 */
import { app } from 'electron';
import type { ProcessMetric } from '@shared/types';
import type { Settings } from '@shared/settings';
import type { DownloadManager } from './download-manager';
import type { SettingsManager } from './settings-manager';
import type { TabManager } from './tab-manager';

const MODE_SLEEP_MINUTES: Record<Settings['performance']['mode'], number> = {
  performance: 0,
  balanced: 30,
  eco: 10,
};

export function sleepThresholdMinutes(performance: Settings['performance']): number {
  if (performance.sleepAfterMinutes !== null && performance.sleepAfterMinutes !== undefined) return performance.sleepAfterMinutes;
  return MODE_SLEEP_MINUTES[performance.mode] ?? 30;
}

export interface SleepCandidate {
  id: string;
  lastActiveAt: number;
  visible: boolean;
  audible: boolean;
  /** Video or audio playing, even muted. */
  mediaPlaying?: boolean;
  downloading: boolean;
  devtools: boolean;
  sleeping: boolean;
  pinned: boolean;
}

/** Pure decision used by the timer and by the unit tests. */
export function tabsToSleep(candidates: SleepCandidate[], thresholdMinutes: number, now: number): string[] {
  if (thresholdMinutes <= 0) return [];
  const limit = thresholdMinutes * 60_000;
  return candidates
    .filter((t) => !t.sleeping && !t.visible && !t.audible && !t.mediaPlaying && !t.downloading && !t.devtools && now - t.lastActiveAt >= limit)
    .map((t) => t.id);
}

export class PerformanceManager {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly tabs: TabManager,
    private readonly downloads: DownloadManager,
    private readonly settings: SettingsManager,
  ) {}

  start(): void {
    this.timer = setInterval(() => this.tick(), 60_000);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  tick(now = Date.now()): string[] {
    const threshold = sleepThresholdMinutes(this.settings.get().performance);
    const visible = new Set(this.tabs.model.visibleTabIds());
    const candidates: SleepCandidate[] = this.tabs.model.tabs.map((t) => {
      const wc = this.tabs.webContentsOf(t.id);
      return {
        id: t.id,
        lastActiveAt: t.lastActiveAt,
        visible: visible.has(t.id),
        audible: t.audible || Boolean(wc?.isCurrentlyAudible()),
        mediaPlaying: t.mediaPlaying,
        downloading: wc ? this.downloads.hasActiveDownloadFrom(wc.id) : false,
        devtools: Boolean(wc?.isDevToolsOpened()),
        sleeping: t.sleeping,
        pinned: t.pinned,
      };
    });
    const ids = tabsToSleep(candidates, threshold, now);
    for (const id of ids) this.tabs.sleep(id);
    return ids;
  }

  metrics(): ProcessMetric[] {
    const byPid = new Map<number, { tabId: string; title: string }>();
    for (const tab of this.tabs.model.tabs) {
      const wc = this.tabs.webContentsOf(tab.id);
      if (wc) byPid.set(wc.getOSProcessId(), { tabId: tab.id, title: tab.title });
    }
    return app.getAppMetrics().map((m) => {
      const tab = byPid.get(m.pid);
      return {
        pid: m.pid,
        type: m.type,
        cpu: Math.round(m.cpu.percentCPUUsage * 10) / 10,
        memoryKb: m.memory.workingSetSize,
        tabId: tab?.tabId ?? null,
        title: tab?.title ?? (m.type === 'Browser' ? 'Aether (main process)' : m.name ?? m.serviceName ?? m.type),
      };
    });
  }
}

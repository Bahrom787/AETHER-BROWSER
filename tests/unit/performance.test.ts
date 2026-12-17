import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: { getAppMetrics: () => [] } }));
const { sleepThresholdMinutes, tabsToSleep } = await import('../../src/main/managers/performance-manager');

const tab = (id: string, minutesAgo: number, extra: Partial<Parameters<typeof tabsToSleep>[0][number]> = {}) => ({
  id,
  lastActiveAt: Date.now() - minutesAgo * 60_000,
  visible: false,
  audible: false,
  downloading: false,
  devtools: false,
  sleeping: false,
  pinned: false,
  ...extra,
});

describe('sleeping tabs', () => {
  it('uses the mode default unless the user set a time', () => {
    expect(sleepThresholdMinutes({ mode: 'eco', sleepAfterMinutes: null, hardwareAcceleration: true, heavyEffects: true, pauseBackgroundAnimations: true })).toBe(10);
    expect(sleepThresholdMinutes({ mode: 'eco', sleepAfterMinutes: 45, hardwareAcceleration: true, heavyEffects: true, pauseBackgroundAnimations: true })).toBe(45);
    expect(sleepThresholdMinutes({ mode: 'performance', sleepAfterMinutes: null, hardwareAcceleration: true, heavyEffects: true, pauseBackgroundAnimations: true })).toBe(0);
  });
  it('only sleeps idle background tabs that lose nothing', () => {
    const now = Date.now();
    const ids = tabsToSleep(
      [
        tab('idle', 60),
        tab('recent', 5),
        tab('visible', 60, { visible: true }),
        tab('muted-video', 60, { mediaPlaying: true }),
        tab('music', 60, { audible: true }),
        tab('download', 60, { downloading: true }),
        tab('devtools', 60, { devtools: true }),
        tab('asleep', 60, { sleeping: true }),
      ],
      30,
      now,
    );
    expect(ids).toEqual(['idle']);
  });
  it('never sleeps tabs in performance mode', () => {
    expect(tabsToSleep([tab('idle', 600)], 0, Date.now())).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import { isChannelAllowed } from '../../src/main/ipc';
import { formatTime } from '../../src/shared/media';
import { COMMANDS } from '../../src/shared/commands';

describe('Media Center', () => {
  it('formats playback times', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(65.9)).toBe('1:05');
    expect(formatTime(3725)).toBe('1:02:05');
    expect(formatTime(null)).toBe('--:--');
    expect(formatTime(Number.POSITIVE_INFINITY)).toBe('--:--');
  });

  it('keeps media control to the browser window', () => {
    expect(isChannelAllowed('ui', 'media:list')).toBe(true);
    expect(isChannelAllowed('ui', 'media:control')).toBe(true);
    for (const page of ['reader', 'settings', 'newtab', 'ai']) {
      expect(isChannelAllowed('internal', 'media:control', page)).toBe(false);
      expect(isChannelAllowed('internal', 'media:list', page)).toBe(false);
    }
  });

  it('has a shortcut that no other command uses', () => {
    const cmd = COMMANDS.find((c) => c.id === 'media.panel');
    expect(cmd?.defaultKey).toBe('CmdOrCtrl+Alt+M');
    expect(COMMANDS.filter((c) => c.defaultKey === cmd?.defaultKey)).toHaveLength(1);
  });
});

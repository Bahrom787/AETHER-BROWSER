import { describe, expect, it } from 'vitest';
import { COMMANDS, acceleratorFromInput, defaultKeybindings, findCommandForInput, formatAccelerator, matchesAccelerator, parseAccelerator } from '@shared/commands';

const key = (k: string, mods: Partial<{ control: boolean; meta: boolean; shift: boolean; alt: boolean }> = {}, code?: string) => ({
  key: k,
  code,
  control: false,
  meta: false,
  shift: false,
  alt: false,
  ...mods,
});

describe('commands', () => {
  it('have unique ids', () => {
    expect(new Set(COMMANDS.map((c) => c.id)).size).toBe(COMMANDS.length);
  });
  it('have no clashing default shortcuts', () => {
    for (const platform of ['win32', 'darwin', 'linux']) {
      const used = Object.values(defaultKeybindings(platform)).filter((v): v is string => !!v).map((v) => v.toLowerCase());
      expect(used.length - new Set(used).size, `duplicates on ${platform}`).toBe(0);
    }
  });
  it('use F11 on Windows and Ctrl+Cmd+F on macOS for window fullscreen', () => {
    expect(defaultKeybindings('win32')['fullscreen.window']).toBe('F11');
    expect(defaultKeybindings('darwin')['fullscreen.window']).toBe('Ctrl+Cmd+F');
  });
});

describe('accelerators', () => {
  it('parse CmdOrCtrl per platform', () => {
    expect(parseAccelerator('CmdOrCtrl+K', 'darwin')).toMatchObject({ meta: true, ctrl: false });
    expect(parseAccelerator('CmdOrCtrl+K', 'win32')).toMatchObject({ meta: false, ctrl: true });
  });
  it('match exact modifiers only', () => {
    expect(matchesAccelerator('CmdOrCtrl+K', key('k', { control: true }), 'win32')).toBe(true);
    expect(matchesAccelerator('CmdOrCtrl+K', key('k', { control: true, shift: true }), 'win32')).toBe(false);
    expect(matchesAccelerator('CmdOrCtrl+K', key('k', { meta: true }), 'darwin')).toBe(true);
    expect(matchesAccelerator(null, key('k'), 'win32')).toBe(false);
  });
  it('find the command for a key press', () => {
    const map = defaultKeybindings('win32');
    expect(findCommandForInput(map, key('k', { control: true }), 'win32')).toBe('palette.open');
    expect(findCommandForInput(map, key('t', { control: true }), 'win32')).toBe('tab.new');
    expect(findCommandForInput(map, key('q'), 'win32')).toBeNull();
  });
  it('honour rebinding', () => {
    const map = { ...defaultKeybindings('win32'), 'palette.open': 'Alt+P' };
    expect(findCommandForInput(map, key('k', { control: true }), 'win32')).toBeNull();
    expect(findCommandForInput(map, key('p', { alt: true }, 'KeyP'), 'win32')).toBe('palette.open');
  });
  it('record shortcuts from key presses', () => {
    expect(acceleratorFromInput(key('k', { control: true }, 'KeyK'), 'win32')).toBe('CmdOrCtrl+K');
    expect(acceleratorFromInput(key('k', { meta: true }, 'KeyK'), 'darwin')).toBe('CmdOrCtrl+K');
    expect(acceleratorFromInput(key('Shift', { shift: true }), 'win32')).toBeNull();
    expect(acceleratorFromInput(key('F11', {}, 'F11'), 'win32')).toBe('F11');
  });
  it('format shortcuts for display', () => {
    expect(formatAccelerator('CmdOrCtrl+Shift+T', 'win32')).toBe('Ctrl+Shift+T');
    expect(formatAccelerator('CmdOrCtrl+Shift+T', 'darwin')).toBe('⌘⇧T');
  });
});

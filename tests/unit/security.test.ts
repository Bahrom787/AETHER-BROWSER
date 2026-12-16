import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: { getPath: () => '/tmp', isPackaged: false },
  ipcMain: { handle: vi.fn(), removeHandler: vi.fn() },
  protocol: { registerSchemesAsPrivileged: vi.fn() },
  net: { fetch: vi.fn() },
}));

const { classifySender, isChannelAllowed, str, num, oneOf, strArray } = await import('../../src/main/ipc');
const { safeJoin } = await import('../../src/main/protocol');

describe('IPC sender checks', () => {
  it('accepts the browser UI only from its main frame', () => {
    expect(classifySender('file:///app/index.html', true, true, false)).toEqual({ kind: 'ui', page: null });
    expect(classifySender('file:///app/index.html', false, true, false)).toBeNull();
  });
  it('accepts internal pages only inside tabs', () => {
    expect(classifySender('aether://settings/', true, false, true)).toEqual({ kind: 'internal', page: 'settings' });
    expect(classifySender('aether://settings/', true, false, false)).toBeNull();
  });
  it('rejects websites and unknown pages', () => {
    expect(classifySender('https://evil.example/', true, false, true)).toBeNull();
    expect(classifySender('aether://nope/', true, false, true)).toBeNull();
    expect(classifySender('not a url', true, false, true)).toBeNull();
  });
  it('gives the error and JSON pages no bridge, as they show untrusted text', () => {
    expect(classifySender('aether://error/?url=x', true, false, true)).toBeNull();
    expect(classifySender('aether://json/', true, false, true)).toBeNull();
  });
  it('keeps window and tab control away from internal pages', () => {
    expect(isChannelAllowed('ui', 'window:close')).toBe(true);
    expect(isChannelAllowed('internal', 'window:close')).toBe(false);
    expect(isChannelAllowed('internal', 'tab:close')).toBe(false);
    expect(isChannelAllowed('internal', 'dev:insertCss')).toBe(false);
    expect(isChannelAllowed('internal', 'ai:chat')).toBe(false);
    expect(isChannelAllowed('internal', 'settings:get')).toBe(true);
  });
  it('gives the extensions panel only its own view and a few channels', () => {
    expect(classifySender('aether://extpanel/', true, false, false, true)).toEqual({ kind: 'panel', page: 'extpanel' });
    // The panel page cannot be opened in a tab, and the panel view cannot load another page.
    expect(classifySender('aether://extpanel/', true, false, true, false)).toBeNull();
    expect(classifySender('aether://settings/', true, false, false, true)).toBeNull();
    expect(classifySender('chrome-extension://abc/popup.html', true, false, false, true)).toBeNull();
    expect(isChannelAllowed('panel', 'ext:openPage')).toBe(true);
    expect(isChannelAllowed('panel', 'ext:list')).toBe(true);
    expect(isChannelAllowed('panel', 'settings:update')).toBe(false);
    expect(isChannelAllowed('panel', 'ext:remove')).toBe(false);
    expect(isChannelAllowed('panel', 'ext:panel')).toBe(false);
    expect(isChannelAllowed('panel', 'tab:create')).toBe(false);
    expect(isChannelAllowed('internal', 'ext:openPage')).toBe(false);
    expect(isChannelAllowed('ui', 'ext:openPage')).toBe(false);
  });
});

describe('argument validation', () => {
  it('checks types and limits', () => {
    expect(str('ok')).toBe('ok');
    expect(() => str(5)).toThrow();
    expect(() => str('x'.repeat(10), 5)).toThrow();
    expect(num(3, 0, 5)).toBe(3);
    expect(() => num(Number.NaN)).toThrow();
    expect(num(9, 0, 5)).toBe(5);
    expect(() => num(Number.NaN, 0, 5)).toThrow();
    expect(oneOf('a', ['a', 'b'] as const)).toBe('a');
    expect(() => oneOf('c', ['a', 'b'] as const)).toThrow();
    expect(() => strArray(['a', 1])).toThrow();
  });
});

describe('aether:// file serving', () => {
  it('stays inside its folder', () => {
    expect(safeJoin('/srv/app', 'index.html')).toBe('/srv/app/index.html');
    expect(safeJoin('/srv/app', '../secret')).toBeNull();
    expect(safeJoin('/srv/app', '%2e%2e/%2e%2e/etc/passwd')).toBeNull();
    expect(safeJoin('/srv/app', 'a%00.html')).toBeNull();
    expect(safeJoin('/srv/app', '%E0%A4%A')).toBeNull();
  });
});

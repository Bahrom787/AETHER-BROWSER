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

describe('connection security indicator', () => {
  it('only calls HTTPS secure and keeps plain HTTP to this computer apart', async () => {
    const { securityOf, isLoopbackHost } = await import('../../src/main/managers/tab-manager');
    expect(securityOf('https://example.com/')).toBe('secure');
    expect(securityOf('http://example.com/')).toBe('insecure');
    // Before: anything starting with http://localhost was shown as secure, even look-alikes.
    expect(securityOf('http://localhost.evil.example/')).toBe('insecure');
    expect(securityOf('http://127.0.0.1.nip.io/')).toBe('insecure');
    expect(securityOf('http://localhost:5173/')).toBe('local');
    expect(securityOf('http://127.0.0.1:1234/v1')).toBe('local');
    expect(securityOf('http://[::1]:3000/')).toBe('local');
    expect(securityOf('http://app.localhost/')).toBe('local');
    expect(securityOf('file:///tmp/a.html')).toBe('file');
    expect(securityOf('aether://settings/')).toBe('internal');
    expect(securityOf('about:blank')).toBe('internal');
    expect(securityOf('not a url')).toBe('insecure');
    expect(securityOf('ftp://files.example/')).toBe('insecure');
    expect(isLoopbackHost('127.10.0.1')).toBe(true);
    expect(isLoopbackHost('128.0.0.1')).toBe(false);
  });
  it('keeps the failure state on the error page that explains it', async () => {
    const { securityAfterNavigation } = await import('../../src/main/managers/tab-manager');
    expect(securityAfterNavigation('aether://error/?code=-202', 'error', true)).toBe('error');
    expect(securityAfterNavigation('aether://error/?code=-105', 'insecure', true)).toBe('insecure');
    expect(securityAfterNavigation('https://ok.example/', 'error', false)).toBe('secure');
  });
});

describe('TLS failures', () => {
  it('marks certificate and handshake errors, not ordinary network errors', async () => {
    const { isTlsError } = await import('../../src/main/managers/tab-manager');
    expect(isTlsError(-202)).toBe(true); // ERR_CERT_AUTHORITY_INVALID
    expect(isTlsError(-201)).toBe(true); // ERR_CERT_DATE_INVALID
    expect(isTlsError(-107)).toBe(true); // ERR_SSL_PROTOCOL_ERROR
    expect(isTlsError(-113)).toBe(true); // ERR_SSL_VERSION_OR_CIPHER_MISMATCH
    expect(isTlsError(-105)).toBe(false); // ERR_NAME_NOT_RESOLVED
    expect(isTlsError(-102)).toBe(false); // ERR_CONNECTION_REFUSED
  });
});

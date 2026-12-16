import { describe, expect, it } from 'vitest';
import { localize, safeExtensionPath, summarizeManifest } from '../../src/main/extension-manifest';

describe('extension manifest', () => {
  it('keeps paths inside the extension folder', () => {
    expect(safeExtensionPath('popup.html')).toBe('popup.html');
    expect(safeExtensionPath('/ui/popup.html?x=1#top')).toBe('ui/popup.html');
    expect(safeExtensionPath('../secret.html')).toBeNull();
    expect(safeExtensionPath('ui/../../x.html')).toBeNull();
    expect(safeExtensionPath('https://evil.example/')).toBeNull();
    expect(safeExtensionPath('javascript:alert(1)')).toBeNull();
    expect(safeExtensionPath('ui\\popup.html')).toBeNull();
    expect(safeExtensionPath(42)).toBeNull();
    expect(safeExtensionPath('')).toBeNull();
  });

  it('localizes __MSG_ names', () => {
    const messages = { extName: { message: 'Sample' } };
    expect(localize('__MSG_extName__', messages)).toBe('Sample');
    expect(localize('__MSG_EXTNAME__', messages)).toBe('Sample');
    expect(localize('Plain name', messages)).toBe('Plain name');
  });

  it('finds the popup, options page and icon of MV3 and MV2 extensions', () => {
    expect(
      summarizeManifest({ manifest_version: 3, action: { default_popup: 'popup.html' }, options_ui: { page: 'opts.html' }, icons: { '16': 'i16.png', '48': 'i48.png', '128': 'i128.png' } }, {}),
    ).toMatchObject({ manifestVersion: 3, popup: 'popup.html', options: 'opts.html', icon: 'i48.png' });
    expect(summarizeManifest({ manifest_version: 2, browser_action: { default_popup: 'p.html', default_icon: 'b.png' }, options_page: 'o.html' }, {})).toMatchObject({
      manifestVersion: 2,
      popup: 'p.html',
      options: 'o.html',
      icon: 'b.png',
    });
    expect(summarizeManifest({ manifest_version: 3, action: { default_popup: '../escape.html' } }, {})).toMatchObject({ popup: null, options: null, icon: null });
  });
});

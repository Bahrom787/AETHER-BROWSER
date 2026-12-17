import { describe, expect, it } from 'vitest';
import { appearanceExportSchema, applySettingsPatch, defaultSettings, effectiveKeybindings, parseSettingsLenient, settingsSchema } from '@shared/settings';
import { BUILT_IN_THEMES, cloneTheme, findTheme } from '@shared/themes';

describe('settings', () => {
  it('have valid defaults', () => {
    expect(() => settingsSchema.parse(defaultSettings())).not.toThrow();
  });
  it('apply nested patches without losing other values', () => {
    const s = applySettingsPatch(defaultSettings(), { appearance: { blur: 10 } });
    expect(s.appearance.blur).toBe(10);
    expect(s.appearance.themeId).toBe(defaultSettings().appearance.themeId);
  });
  it('reject invalid values', () => {
    expect(() => applySettingsPatch(defaultSettings(), { appearance: { blur: 999 } })).toThrow();
    expect(() => applySettingsPatch(defaultSettings(), { appearance: { accent: 'url(javascript:1)' } })).toThrow();
  });
  it('recover from a damaged settings file', () => {
    const s = parseSettingsLenient({ appearance: { blur: 'lots' }, search: { engine: 'duckduckgo' } });
    expect(s.search.engine).toBe('duckduckgo');
    expect(s.appearance.blur).toBe(defaultSettings().appearance.blur);
    expect(parseSettingsLenient('nonsense')).toEqual(defaultSettings());
  });
  it('overlay user shortcuts on platform defaults', () => {
    const s = applySettingsPatch(defaultSettings(), { keybindings: { 'palette.open': 'Alt+P', 'tab.new': null } });
    const k = effectiveKeybindings(s, 'win32');
    expect(k['palette.open']).toBe('Alt+P');
    expect(k['tab.new']).toBeNull();
    expect(k['tab.close']).toBe('CmdOrCtrl+W');
  });
  it('validate appearance files', () => {
    const ok = { format: 'aether-appearance', version: 1, appearance: defaultSettings().appearance };
    expect(appearanceExportSchema.safeParse(ok).success).toBe(true);
    expect(appearanceExportSchema.safeParse({ ...ok, format: 'other' }).success).toBe(false);
  });
});

describe('themes', () => {
  it('ship 20 built-in themes with unique ids, keeping the original twelve', () => {
    expect(BUILT_IN_THEMES).toHaveLength(20);
    expect(new Set(BUILT_IN_THEMES.map((t) => t.id)).size).toBe(20);
    const ids = BUILT_IN_THEMES.map((t) => t.id);
    for (const id of ['liquid-glass', 'midnight-black', 'pure-white', 'aurora', 'cyberpunk', 'oled-black', 'macos', 'windows-fluent', 'tokyo-night', 'nord', 'minimal', 'system']) expect(ids).toContain(id);
    for (const id of ['ocean', 'graphite', 'emerald', 'frost', 'sunset', 'monochrome', 'paper', 'liquid-crystal']) expect(ids).toContain(id);
  });
  // Body text meets WCAG AAA (7:1) on the base; accent buttons meet the 3:1 for UI components.
  it('keep text readable on the base colour and on the accent', () => {
    const lum = (hex: string) => {
      const n = hex.replace('#', '');
      const [r, g, b] = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const contrast = (a: string, b: string) => {
      const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
      return (x! + 0.05) / (y! + 0.05);
    };
    const hex = /^#[0-9a-f]{6}$/i;
    for (const t of BUILT_IN_THEMES) {
      for (const side of t.scheme === 'system' ? (['dark', 'light'] as const) : ([t.scheme] as const)) {
        const c = t[side];
        if (hex.test(c.text) && hex.test(c.base)) expect(contrast(c.text, c.base), `${t.id} ${side} text`).toBeGreaterThanOrEqual(7);
        if (hex.test(c.accentText) && hex.test(c.accent)) expect(contrast(c.accentText, c.accent), `${t.id} ${side} accent`).toBeGreaterThanOrEqual(3);
      }
    }
  });
  it('fall back to the default theme', () => {
    expect(findTheme('missing').id).toBe('liquid-glass');
  });
  it('clone into editable themes', () => {
    const copy = cloneTheme(BUILT_IN_THEMES[1]!, 'mine', 'Mine');
    expect(copy.builtIn).toBe(false);
    copy.dark.accent = '#000000';
    expect(BUILT_IN_THEMES[1]!.dark.accent).not.toBe('#000000');
  });
});

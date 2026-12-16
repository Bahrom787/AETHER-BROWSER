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
  it('ship 12 built-in themes with unique ids', () => {
    expect(BUILT_IN_THEMES).toHaveLength(12);
    expect(new Set(BUILT_IN_THEMES.map((t) => t.id)).size).toBe(12);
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

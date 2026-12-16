import { describe, expect, it } from 'vitest';
import { DEFAULT_PRESETS, chromeVisibility, edgeWatchConfig, isEdgeHit, UI_MODES } from '@shared/fullscreen';

describe('interface modes', () => {
  it('offer the five modes', () => {
    expect(UI_MODES.map((m) => m.id)).toEqual(['standard', 'compact', 'immersive', 'pure', 'custom']);
  });
  it('have valid presets with at least one reveal edge', () => {
    for (const p of DEFAULT_PRESETS) expect(p.revealEdges.length).toBeGreaterThan(0);
  });
});

describe('edge reveal', () => {
  it('is off in standard mode', () => {
    expect(edgeWatchConfig('standard', null, 6, 200).enabled).toBe(false);
  });
  it('is on in immersive mode', () => {
    expect(edgeWatchConfig('immersive', null, 6, 200).enabled).toBe(true);
  });
});

const prefs = { sidebarVisible: true, bookmarksBarVisible: true, verticalTabs: false };

describe('chrome visibility', () => {
  it('shows everything in standard mode', () => {
    expect(chromeVisibility('standard', prefs, null, false)).toMatchObject({ tabs: true, addressBar: true, sidebar: true, bookmarksBar: true });
  });
  it('hides panels in immersive and pure mode until revealed', () => {
    for (const mode of ['immersive', 'pure'] as const) {
      expect(chromeVisibility(mode, prefs, null, false)).toMatchObject({ tabs: false, addressBar: false, sidebar: false });
      expect(chromeVisibility(mode, prefs, null, true)).toMatchObject({ tabs: true, addressBar: true });
    }
  });
  it('follows the custom preset', () => {
    const preset = { ...DEFAULT_PRESETS[0]!, autoHide: false, showTabs: false, showAddressBar: true, panelOpacity: 0.7 };
    expect(chromeVisibility('custom', prefs, preset, false)).toMatchObject({ tabs: false, addressBar: true, opacity: 0.7 });
  });
});

describe('edge hit testing', () => {
  const bounds = { x: 100, y: 100, width: 800, height: 600 };
  it('hits the configured edge within the sensitivity', () => {
    expect(isEdgeHit({ x: 400, y: 103 }, bounds, ['top'], 6)).toBe(true);
    expect(isEdgeHit({ x: 400, y: 120 }, bounds, ['top'], 6)).toBe(false);
    expect(isEdgeHit({ x: 102, y: 400 }, bounds, ['top'], 6)).toBe(false);
    expect(isEdgeHit({ x: 102, y: 400 }, bounds, ['left'], 6)).toBe(true);
  });
  it('ignores the cursor on another monitor', () => {
    expect(isEdgeHit({ x: 50, y: 100 }, bounds, ['top', 'left'], 6)).toBe(false);
  });
  it('keeps pure mode free of edge reveal', () => {
    expect(edgeWatchConfig('pure', null, 6, 200).enabled).toBe(false);
  });
});

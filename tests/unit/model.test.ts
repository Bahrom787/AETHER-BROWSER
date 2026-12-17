import { describe, expect, it } from 'vitest';
import { BrowserModel, newTabState, normalizeSizes } from '../../src/main/model';

function setup(count = 3) {
  const model = new BrowserModel();
  const ws = model.activeWorkspaceId;
  const ids = Array.from({ length: count }, (_, i) => model.addTab(newTabState({ workspaceId: ws, profileId: 'default', url: `https://e${i}.com` })).id);
  return { model, ws, ids };
}

describe('tabs', () => {
  it('adds and activates tabs', () => {
    const { model, ids } = setup();
    model.activate(ids[1]!);
    expect(model.activeTab()?.id).toBe(ids[1]);
  });
  it('picks a neighbour when the active tab closes and can reopen it', () => {
    const { model, ids } = setup();
    model.activate(ids[1]!);
    model.removeTab(ids[1]!);
    expect(model.activeTab()).toBeDefined();
    expect(model.activeTab()?.id).not.toBe(ids[1]);
    expect(model.popClosed()?.url).toBe('https://e1.com');
  });
  it('keeps pinned tabs first', () => {
    const { model, ws, ids } = setup();
    model.setPinned(ids[2]!, true);
    expect(model.tabsOf(ws)[0]!.id).toBe(ids[2]);
  });
  it('moves tabs', () => {
    const { model, ws, ids } = setup();
    model.moveTab(ids[0]!, 2);
    expect(model.tabsOf(ws).map((t) => t.id)).toEqual([ids[1], ids[2], ids[0]]);
  });
});

describe('groups and workspaces', () => {
  it('groups tabs and removes empty groups', () => {
    const { model, ids } = setup();
    const group = model.createGroup([ids[0]!, ids[1]!], 'Work', '#ff0000');
    expect(group).not.toBeNull();
    model.removeGroup(group!.id, false);
    expect(model.getTab(ids[0]!)?.groupId ?? null).toBeNull();
  });
  it('keeps tabs separate per workspace', () => {
    const { model, ws } = setup(2);
    const other = model.createWorkspace({ name: 'Second' });
    expect(model.tabsOf(other.id)).toHaveLength(0);
    expect(model.tabsOf(ws)).toHaveLength(2);
  });
});

describe('split view', () => {
  it('creates and removes a split', () => {
    const { model, ids } = setup();
    const split = model.createSplit([ids[0]!, ids[1]!], 'horizontal');
    expect(split).not.toBeNull();
    expect(model.splitOf(ids[0]!)?.id).toBe(split!.id);
    model.removeSplit(split!.id);
    expect(model.splitOf(ids[0]!)).toBeUndefined();
  });
  it('closing a pane leaves the other tab alone', () => {
    const { model, ids } = setup();
    model.createSplit([ids[0]!, ids[1]!], 'horizontal');
    model.removeTab(ids[0]!);
    expect(model.getTab(ids[1]!)).toBeDefined();
    expect(model.splitOf(ids[1]!)).toBeUndefined();
  });
});

describe('persistence', () => {
  it('round-trips through the saved state', () => {
    const { model, ids } = setup();
    model.setPinned(ids[0]!, true);
    const saved = model.toPersisted(() => null);
    const restored = new BrowserModel();
    restored.restore(JSON.parse(JSON.stringify(saved)), true);
    const ws = restored.activeWorkspaceId;
    expect(restored.tabsOf(ws).map((t) => t.url).sort()).toEqual(['https://e0.com', 'https://e1.com', 'https://e2.com']);
    expect(restored.tabsOf(ws)[0]!.pinned).toBe(true);
  });
  it('keeps mute and zoom across a restart and in the closed-tab list', () => {
    const { model, ids } = setup();
    const tab = model.getTab(ids[1]!)!;
    tab.muted = true;
    tab.zoom = 1.25;
    const restored = new BrowserModel();
    restored.restore(JSON.parse(JSON.stringify(model.toPersisted(() => null))), true);
    const back = restored.getTab(ids[1]!)!;
    expect(back.muted).toBe(true);
    expect(back.zoom).toBe(1.25);
    model.removeTab(ids[1]!, { entries: [{ url: 'https://a/', title: 'a' }, { url: 'https://e1.com', title: 'e1' }], index: 1 });
    expect(model.popClosed()).toMatchObject({ muted: true, zoom: 1.25, historyIndex: 1 });
  });
  it('restores each tab with its workspace profile', () => {
    const model = new BrowserModel();
    const work = model.createProfile('Work', '#f00');
    const ws = model.createWorkspace({ name: 'Job', profileId: work.id });
    const tab = model.addTab(newTabState({ workspaceId: ws.id, profileId: work.id, url: 'https://jira.example' }));
    const restored = new BrowserModel();
    restored.restore(JSON.parse(JSON.stringify(model.toPersisted(() => null))), true);
    expect(restored.getTab(tab.id)?.profileId).toBe(work.id);
  });
});

describe('normalizeSizes', () => {
  it('makes shares add up to one', () => {
    const s = normalizeSizes([2, 1, 1], 3);
    expect(s.reduce((a, b) => a + b, 0)).toBeCloseTo(1);
  });
  it('keeps panes from collapsing', () => {
    const s = normalizeSizes([0.99, 0.01], 2);
    expect(Math.min(...s)).toBeGreaterThanOrEqual(0.14);
  });
  it('fills missing and broken values', () => {
    expect(normalizeSizes([Number.NaN], 2)).toEqual([0.5, 0.5]);
    expect(normalizeSizes([0.05, 0.99], 2, true)).toEqual([0.15, 0.85]);
  });
});

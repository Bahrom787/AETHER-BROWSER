/**
 * Pure browser state: workspaces, tabs, groups, split layouts and the closed-tab stack.
 * It knows nothing about Electron, which keeps tab logic easy to test. The TabManager
 * mirrors this state onto real WebContentsViews.
 */
import { randomUUID } from 'node:crypto';
import type { Profile, SplitLayout, SplitMode, TabGroup, TabState, Workspace } from '@shared/types';

export interface ClosedTab {
  url: string;
  title: string;
  workspaceId: string;
  index: number;
  pinned: boolean;
  groupId: string | null;
  history: { url: string; title: string }[];
  historyIndex: number;
  muted?: boolean;
  zoom?: number;
}

export interface PersistedState {
  version: 1;
  workspaces: Workspace[];
  profiles: Profile[];
  groups: TabGroup[];
  tabs: (Pick<TabState, 'id' | 'workspaceId' | 'url' | 'title' | 'favicon' | 'pinned' | 'groupId' | 'zoom' | 'createdAt' | 'lastActiveAt'> &
    Partial<Pick<TabState, 'muted' | 'profileId'>>)[];
  tabHistory: Record<string, { entries: { url: string; title: string }[]; index: number }>;
  splits: SplitLayout[];
  activeWorkspaceId: string;
  activeTabs: Record<string, string | null>;
}

export const DEFAULT_PROFILE: Profile = { id: 'default', name: 'Default', color: '#7c9cff' };

const MAX_CLOSED = 50;

export function newTabState(partial: Partial<TabState> & Pick<TabState, 'workspaceId' | 'profileId' | 'url'>): TabState {
  const now = Date.now();
  return {
    id: randomUUID(),
    title: '',
    favicon: null,
    loading: false,
    canGoBack: false,
    canGoForward: false,
    pinned: false,
    groupId: null,
    muted: false,
    audible: false,
    mediaPlaying: false,
    mediaAt: null,
    sleeping: true,
    crashed: false,
    zoom: 1,
    security: 'internal',
    error: null,
    lastActiveAt: now,
    createdAt: now,
    find: null,
    htmlFullscreen: false,
    emulation: null,
    ...partial,
  };
}

export class BrowserModel {
  workspaces: Workspace[] = [];
  profiles: Profile[] = [DEFAULT_PROFILE];
  /** Tabs in display order. Pinned tabs of a workspace always come first. */
  tabs: TabState[] = [];
  groups: TabGroup[] = [];
  splits: SplitLayout[] = [];
  activeWorkspaceId = '';
  activeTabs: Record<string, string | null> = {};
  closed: ClosedTab[] = [];

  constructor() {
    const ws = this.createWorkspace({ name: 'Personal', icon: 'user', color: '#7c9cff' });
    this.activeWorkspaceId = ws.id;
  }

  // ---------- workspaces ----------
  createWorkspace(data: Partial<Omit<Workspace, 'id' | 'order'>>): Workspace {
    const ws: Workspace = {
      id: randomUUID(),
      name: (data.name ?? 'Workspace').slice(0, 40),
      icon: data.icon ?? 'layers',
      color: data.color ?? '#7c9cff',
      profileId: data.profileId && this.profiles.some((p) => p.id === data.profileId) ? data.profileId : DEFAULT_PROFILE.id,
      themeId: data.themeId ?? null,
      order: this.workspaces.length,
    };
    this.workspaces.push(ws);
    this.activeTabs[ws.id] = null;
    return ws;
  }

  updateWorkspace(id: string, patch: Partial<Omit<Workspace, 'id'>>): void {
    const ws = this.workspaces.find((w) => w.id === id);
    if (!ws) return;
    if (patch.profileId && !this.profiles.some((p) => p.id === patch.profileId)) delete patch.profileId;
    Object.assign(ws, patch);
  }

  /** Removes a workspace. Returns the ids of tabs that were closed with it. */
  removeWorkspace(id: string): string[] {
    if (this.workspaces.length <= 1) return [];
    const closedTabs = this.tabs.filter((t) => t.workspaceId === id).map((t) => t.id);
    this.tabs = this.tabs.filter((t) => t.workspaceId !== id);
    this.groups = this.groups.filter((g) => g.workspaceId !== id);
    this.splits = this.splits.filter((s) => s.workspaceId !== id);
    this.workspaces = this.workspaces.filter((w) => w.id !== id);
    this.workspaces.forEach((w, i) => (w.order = i));
    delete this.activeTabs[id];
    if (this.activeWorkspaceId === id) this.activeWorkspaceId = (this.workspaces[0] as Workspace).id;
    return closedTabs;
  }

  reorderWorkspaces(ids: string[]): void {
    const byId = new Map(this.workspaces.map((w) => [w.id, w]));
    const ordered = ids.map((id) => byId.get(id)).filter((w): w is Workspace => !!w);
    for (const w of this.workspaces) if (!ordered.includes(w)) ordered.push(w);
    ordered.forEach((w, i) => (w.order = i));
    this.workspaces = ordered;
  }

  workspaceOf(tabId: string): Workspace | undefined {
    const tab = this.getTab(tabId);
    return tab ? this.workspaces.find((w) => w.id === tab.workspaceId) : undefined;
  }

  // ---------- profiles ----------
  createProfile(name: string, color: string): Profile {
    const profile: Profile = { id: randomUUID(), name: name.slice(0, 40) || 'Profile', color };
    this.profiles.push(profile);
    return profile;
  }

  removeProfile(id: string): void {
    if (id === DEFAULT_PROFILE.id) return;
    this.profiles = this.profiles.filter((p) => p.id !== id);
    for (const w of this.workspaces) if (w.profileId === id) w.profileId = DEFAULT_PROFILE.id;
  }

  // ---------- tabs ----------
  getTab(id: string | null | undefined): TabState | undefined {
    return id ? this.tabs.find((t) => t.id === id) : undefined;
  }

  tabsOf(workspaceId: string): TabState[] {
    return this.tabs.filter((t) => t.workspaceId === workspaceId);
  }

  activeTab(): TabState | undefined {
    return this.getTab(this.activeTabs[this.activeWorkspaceId]);
  }

  addTab(tab: TabState, afterTabId?: string): TabState {
    const wsTabs = this.tabsOf(tab.workspaceId);
    let insertAt: number;
    const after = afterTabId ? this.getTab(afterTabId) : undefined;
    if (tab.pinned) {
      const lastPinned = [...wsTabs].reverse().find((t) => t.pinned);
      insertAt = lastPinned ? this.tabs.indexOf(lastPinned) + 1 : wsTabs[0] ? this.tabs.indexOf(wsTabs[0]) : this.tabs.length;
    } else if (after && after.workspaceId === tab.workspaceId) {
      insertAt = this.tabs.indexOf(after) + 1;
      if (after.groupId) tab.groupId = after.groupId;
    } else {
      const last = wsTabs[wsTabs.length - 1];
      insertAt = last ? this.tabs.indexOf(last) + 1 : this.tabs.length;
    }
    this.tabs.splice(insertAt, 0, tab);
    return tab;
  }

  activate(tabId: string): TabState | undefined {
    const tab = this.getTab(tabId);
    if (!tab) return undefined;
    this.activeWorkspaceId = tab.workspaceId;
    this.activeTabs[tab.workspaceId] = tab.id;
    tab.lastActiveAt = Date.now();
    const split = this.splitOf(tab.id);
    if (split) split.focusedTabId = tab.id;
    return tab;
  }

  /**
   * Removes a tab, remembers it for "reopen closed tab" and picks the next active tab
   * (the most recently used tab of the same workspace, like most browsers).
   */
  removeTab(tabId: string, history?: { entries: { url: string; title: string }[]; index: number }): string | null {
    const tab = this.getTab(tabId);
    if (!tab) return null;
    const wsTabs = this.tabsOf(tab.workspaceId);
    const indexInWs = wsTabs.indexOf(tab);
    if (!tab.url.startsWith('aether://newtab')) {
      this.closed.push({
        url: tab.url,
        title: tab.title,
        workspaceId: tab.workspaceId,
        index: indexInWs,
        pinned: tab.pinned,
        groupId: tab.groupId,
        history: history?.entries ?? [],
        historyIndex: history?.index ?? 0,
        muted: tab.muted,
        zoom: tab.zoom,
      });
      if (this.closed.length > MAX_CLOSED) this.closed.shift();
    }
    this.tabs = this.tabs.filter((t) => t.id !== tabId);
    this.removeFromSplits(tabId);
    this.cleanupGroups();
    if (this.activeTabs[tab.workspaceId] === tabId) {
      const remaining = this.tabsOf(tab.workspaceId);
      const next =
        [...remaining].sort((a, b) => b.lastActiveAt - a.lastActiveAt)[0] ?? null;
      this.activeTabs[tab.workspaceId] = next?.id ?? null;
    }
    return this.activeTabs[tab.workspaceId] ?? null;
  }

  /** Closed tabs that can still come back (their workspace exists), most recent first. */
  reopenable(): ClosedTab[] {
    return this.closed.filter((c) => this.workspaces.some((w) => w.id === c.workspaceId)).reverse();
  }

  /** Takes the `at`-th most recent reopenable closed tab (0 = the last one closed). */
  popClosed(at = 0): ClosedTab | undefined {
    // Entries whose workspace no longer exists are dropped on the way.
    this.closed = this.closed.filter((c) => this.workspaces.some((w) => w.id === c.workspaceId));
    const index = this.closed.length - 1 - at;
    if (index < 0 || index >= this.closed.length) return undefined;
    return this.closed.splice(index, 1)[0];
  }

  /** Moves a tab to a position within the visible list of its (target) workspace. */
  moveTab(tabId: string, toIndex: number, workspaceId?: string): void {
    const tab = this.getTab(tabId);
    if (!tab) return;
    const targetWs = workspaceId && this.workspaces.some((w) => w.id === workspaceId) ? workspaceId : tab.workspaceId;
    if (targetWs !== tab.workspaceId) {
      this.removeFromSplits(tab.id);
      if (this.activeTabs[tab.workspaceId] === tab.id) {
        const others = this.tabsOf(tab.workspaceId).filter((t) => t.id !== tab.id);
        this.activeTabs[tab.workspaceId] = others[0]?.id ?? null;
      }
      tab.groupId = null;
    }
    this.tabs = this.tabs.filter((t) => t.id !== tabId);
    tab.workspaceId = targetWs;
    const wsTabs = this.tabsOf(targetWs);
    const pinnedCount = wsTabs.filter((t) => t.pinned).length;
    let index = Math.max(0, Math.min(toIndex, wsTabs.length));
    // Keep pinned tabs before unpinned ones.
    index = tab.pinned ? Math.min(index, pinnedCount) : Math.max(index, pinnedCount);
    const anchor = wsTabs[index];
    const globalIndex = anchor ? this.tabs.indexOf(anchor) : wsTabs.length ? this.tabs.indexOf(wsTabs[wsTabs.length - 1] as TabState) + 1 : this.tabs.length;
    this.tabs.splice(globalIndex, 0, tab);
    // A tab dropped between members of a group joins it; dropped outside, it leaves.
    const before = this.tabsOf(targetWs)[index - 1];
    const after = this.tabsOf(targetWs)[index + 1];
    if (before?.groupId && before.groupId === after?.groupId) tab.groupId = before.groupId;
    else if (tab.groupId && before?.groupId !== tab.groupId && after?.groupId !== tab.groupId) tab.groupId = null;
    this.cleanupGroups();
  }

  setPinned(tabId: string, pinned: boolean): void {
    const tab = this.getTab(tabId);
    if (!tab || tab.pinned === pinned) return;
    tab.pinned = pinned;
    if (pinned) tab.groupId = null;
    const wsTabs = this.tabsOf(tab.workspaceId);
    const pinnedCount = wsTabs.filter((t) => t.pinned && t.id !== tabId).length;
    this.moveTab(tabId, pinned ? pinnedCount : pinnedCount);
    this.cleanupGroups();
  }

  // ---------- groups ----------
  createGroup(tabIds: string[], name: string, color: string): TabGroup | null {
    const tabs = tabIds.map((id) => this.getTab(id)).filter((t): t is TabState => !!t && !t.pinned);
    const first = tabs[0];
    if (!first) return null;
    const group: TabGroup = { id: randomUUID(), workspaceId: first.workspaceId, name: name.slice(0, 40), color, collapsed: false };
    this.groups.push(group);
    // Gather group members next to the first one.
    let anchorIndex = this.tabsOf(first.workspaceId).indexOf(first);
    for (const tab of tabs) {
      if (tab.workspaceId !== first.workspaceId) continue;
      tab.groupId = group.id;
      if (tab !== first) this.moveTabRaw(tab, ++anchorIndex);
    }
    return group;
  }

  private moveTabRaw(tab: TabState, indexInWs: number): void {
    this.tabs = this.tabs.filter((t) => t !== tab);
    const wsTabs = this.tabsOf(tab.workspaceId);
    const anchor = wsTabs[indexInWs];
    const at = anchor ? this.tabs.indexOf(anchor) : this.tabs.indexOf(wsTabs[wsTabs.length - 1] as TabState) + 1;
    this.tabs.splice(at, 0, tab);
  }

  setGroup(tabId: string, groupId: string | null): void {
    const tab = this.getTab(tabId);
    if (!tab || tab.pinned) return;
    const group = groupId ? this.groups.find((g) => g.id === groupId && g.workspaceId === tab.workspaceId) : null;
    tab.groupId = group?.id ?? null;
    if (group) {
      const members = this.tabsOf(tab.workspaceId).filter((t) => t.groupId === group.id && t.id !== tab.id);
      const last = members[members.length - 1];
      if (last) this.moveTabRaw(tab, this.tabsOf(tab.workspaceId).indexOf(last) + 1);
    }
    this.cleanupGroups();
  }

  updateGroup(groupId: string, patch: Partial<Omit<TabGroup, 'id' | 'workspaceId'>>): void {
    const group = this.groups.find((g) => g.id === groupId);
    if (group) Object.assign(group, patch);
  }

  /** Ungroups (or returns the tab ids to close when closeTabs is true). */
  removeGroup(groupId: string, closeTabs: boolean): string[] {
    const members = this.tabs.filter((t) => t.groupId === groupId);
    this.groups = this.groups.filter((g) => g.id !== groupId);
    if (closeTabs) return members.map((t) => t.id);
    members.forEach((t) => (t.groupId = null));
    return [];
  }

  private cleanupGroups(): void {
    this.groups = this.groups.filter((g) => this.tabs.some((t) => t.groupId === g.id));
  }

  // ---------- split view ----------
  splitOf(tabId: string): SplitLayout | undefined {
    return this.splits.find((s) => s.tabIds.includes(tabId));
  }

  createSplit(tabIds: string[], mode: SplitMode): SplitLayout | null {
    const unique = [...new Set(tabIds)].map((id) => this.getTab(id)).filter((t): t is TabState => !!t);
    const first = unique[0];
    if (!first) return null;
    const members = unique.filter((t) => t.workspaceId === first.workspaceId).slice(0, 4);
    if (members.length < 2) return null;
    for (const t of members) this.removeFromSplits(t.id);
    const split: SplitLayout = {
      id: randomUUID(),
      workspaceId: first.workspaceId,
      mode: members.length === 4 && mode !== 'grid' ? 'grid' : mode,
      tabIds: members.map((t) => t.id),
      sizes: mode === 'grid' || members.length === 4 ? [0.5, 0.5] : members.map(() => 1 / members.length),
      focusedTabId: first.id,
    };
    this.splits.push(split);
    return split;
  }

  updateSplit(id: string, patch: Partial<Pick<SplitLayout, 'mode' | 'sizes' | 'focusedTabId' | 'tabIds'>>): void {
    const split = this.splits.find((s) => s.id === id);
    if (!split) return;
    if (patch.mode) {
      split.mode = patch.mode;
      split.sizes = patch.mode === 'grid' ? [0.5, 0.5] : split.tabIds.map(() => 1 / split.tabIds.length);
    }
    if (patch.sizes) {
      split.sizes =
        split.mode === 'grid' ? normalizeSizes(patch.sizes, 2, true) : normalizeSizes(patch.sizes, split.tabIds.length);
    }
    if (patch.tabIds) {
      const valid = patch.tabIds.filter((tid) => this.getTab(tid)?.workspaceId === split.workspaceId).slice(0, 4);
      if (valid.length >= 2) {
        split.tabIds = valid;
        if (split.mode !== 'grid') split.sizes = valid.map(() => 1 / valid.length);
      }
    }
    if (patch.focusedTabId && split.tabIds.includes(patch.focusedTabId)) split.focusedTabId = patch.focusedTabId;
  }

  removeSplit(id: string): void {
    this.splits = this.splits.filter((s) => s.id !== id);
  }

  private removeFromSplits(tabId: string): void {
    for (const split of this.splits) {
      if (!split.tabIds.includes(tabId)) continue;
      split.tabIds = split.tabIds.filter((id) => id !== tabId);
      if (split.focusedTabId === tabId) split.focusedTabId = split.tabIds[0] ?? '';
      if (split.mode !== 'grid') split.sizes = split.tabIds.map(() => 1 / Math.max(1, split.tabIds.length));
      if (split.mode === 'grid' && split.tabIds.length < 3) {
        split.mode = 'horizontal';
        split.sizes = split.tabIds.map(() => 1 / Math.max(1, split.tabIds.length));
      }
    }
    this.splits = this.splits.filter((s) => s.tabIds.length >= 2);
  }

  /** Tabs that must be on screen right now: the active tab, or every pane of its split. */
  visibleTabIds(): string[] {
    const active = this.activeTab();
    if (!active) return [];
    const split = this.splitOf(active.id);
    return split ? [...split.tabIds] : [active.id];
  }

  // ---------- persistence ----------
  toPersisted(historyOf: (tabId: string) => { entries: { url: string; title: string }[]; index: number } | null): PersistedState {
    const tabHistory: PersistedState['tabHistory'] = {};
    for (const tab of this.tabs) {
      const h = historyOf(tab.id);
      if (h && h.entries.length) tabHistory[tab.id] = h;
    }
    return {
      version: 1,
      workspaces: this.workspaces,
      profiles: this.profiles,
      groups: this.groups,
      tabs: this.tabs.map((t) => ({
        id: t.id,
        workspaceId: t.workspaceId,
        url: t.url,
        title: t.title,
        favicon: t.favicon,
        pinned: t.pinned,
        groupId: t.groupId,
        zoom: t.zoom,
        muted: t.muted,
        profileId: t.profileId,
        createdAt: t.createdAt,
        lastActiveAt: t.lastActiveAt,
      })),
      tabHistory,
      splits: this.splits,
      activeWorkspaceId: this.activeWorkspaceId,
      activeTabs: this.activeTabs,
    };
  }

  /** Restores state saved by toPersisted. Every restored tab starts asleep (lazy loading). */
  restore(state: PersistedState, keepTabs: boolean): void {
    if (state.version !== 1 || !Array.isArray(state.workspaces) || state.workspaces.length === 0) return;
    this.profiles = state.profiles?.length ? state.profiles : [DEFAULT_PROFILE];
    if (!this.profiles.some((p) => p.id === DEFAULT_PROFILE.id)) this.profiles.unshift(DEFAULT_PROFILE);
    this.workspaces = state.workspaces.map((w, i) => ({ ...w, order: i }));
    const wsIds = new Set(this.workspaces.map((w) => w.id));
    this.activeWorkspaceId = wsIds.has(state.activeWorkspaceId) ? state.activeWorkspaceId : (this.workspaces[0] as Workspace).id;
    this.activeTabs = Object.fromEntries(this.workspaces.map((w) => [w.id, null]));
    if (!keepTabs) {
      this.tabs = [];
      this.groups = [];
      this.splits = [];
      return;
    }
    this.groups = (state.groups ?? []).filter((g) => wsIds.has(g.workspaceId));
    this.tabs = (state.tabs ?? [])
      .filter((t) => wsIds.has(t.workspaceId))
      .map((t) => {
        // A tab always uses its workspace's profile (TabManager.rebindProfile keeps it so).
        const ws = this.workspaces.find((w) => w.id === t.workspaceId) as Workspace;
        return newTabState({ ...t, muted: t.muted === true, profileId: ws.profileId, sleeping: true, security: 'internal' });
      });
    const tabIds = new Set(this.tabs.map((t) => t.id));
    for (const tab of this.tabs) if (tab.groupId && !this.groups.some((g) => g.id === tab.groupId)) tab.groupId = null;
    this.splits = (state.splits ?? []).filter((s) => s.tabIds.every((id) => tabIds.has(id)) && s.tabIds.length >= 2);
    for (const [ws, tabId] of Object.entries(state.activeTabs ?? {})) {
      if (wsIds.has(ws) && tabId && tabIds.has(tabId)) this.activeTabs[ws] = tabId;
    }
    this.cleanupGroups();
  }
}

/**
 * Sanitises pane sizes. For horizontal/vertical splits the sizes are shares that add up to 1.
 * For grids they are two independent fractions: [column split, row split].
 */
export function normalizeSizes(sizes: number[], count: number, independent = false): number[] {
  const clean = sizes.slice(0, count).map((s) => (Number.isFinite(s) ? s : 1 / count));
  while (clean.length < count) clean.push(1 / count);
  if (independent) return clean.map((s) => Math.min(0.85, Math.max(0.15, s)));
  const positive = clean.map((s) => Math.max(0.0001, s));
  const total = positive.reduce((a, b) => a + b, 0);
  const shares = positive.map((s) => s / total);
  // Give every pane at least `min`, taking the difference from the larger panes in proportion.
  const min = Math.min(0.15, 1 / count / 2);
  const fixed = new Set<number>();
  for (let round = 0; round < count; round++) {
    const small = shares.map((s, i) => (!fixed.has(i) && s < min ? i : -1)).filter((i) => i >= 0);
    if (!small.length) break;
    for (const i of small) fixed.add(i);
    const remaining = 1 - fixed.size * min;
    const freeTotal = shares.reduce((a, s, i) => (fixed.has(i) ? a : a + s), 0);
    for (let i = 0; i < count; i++) shares[i] = fixed.has(i) ? min : ((shares[i] as number) / freeTotal) * remaining;
  }
  return shares;
}

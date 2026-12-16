import { useEffect } from 'react';
import type { BrowserSnapshot, SplitLayout, TabState } from '@shared/types';
import { useCore } from '@common/store';
import { pushOverlay } from './store';

export function useSnapshot(): BrowserSnapshot | null {
  return useCore((s) => s.snapshot);
}

export function activeTabOf(snapshot: BrowserSnapshot | null): TabState | null {
  if (!snapshot) return null;
  const id = snapshot.activeTabs[snapshot.activeWorkspaceId];
  return snapshot.tabs.find((t) => t.id === id) ?? null;
}

export function splitOf(snapshot: BrowserSnapshot | null, tabId: string | null | undefined): SplitLayout | null {
  if (!snapshot || !tabId) return null;
  return snapshot.splits.find((s) => s.tabIds.includes(tabId)) ?? null;
}

/** The tab that toolbar actions apply to: the focused pane of a split, or the active tab. */
export function targetTabOf(snapshot: BrowserSnapshot | null): TabState | null {
  const active = activeTabOf(snapshot);
  const split = splitOf(snapshot, active?.id);
  if (split && snapshot) return snapshot.tabs.find((t) => t.id === split.focusedTabId) ?? active;
  return active;
}

export function useTargetTab(): TabState | null {
  return targetTabOf(useSnapshot());
}

export function workspaceTabs(snapshot: BrowserSnapshot | null): TabState[] {
  if (!snapshot) return [];
  return snapshot.tabs.filter((t) => t.workspaceId === snapshot.activeWorkspaceId);
}

/** While `open` is true the page views are hidden so this surface can draw over them. */
export function useOverlay(open: boolean): void {
  useEffect(() => {
    if (!open) return;
    return pushOverlay();
  }, [open]);
}

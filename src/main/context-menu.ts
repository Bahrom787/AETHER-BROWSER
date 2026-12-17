/**
 * Native context menus for web pages and for tabs in the tab strip.
 */
import { type BrowserWindow, clipboard, Menu, type MenuItemConstructorOptions, type WebContents } from 'electron';
import { AI_ACTIONS, type AiAction } from '@shared/ai-actions';
import { buildSearchUrl, SEARCH_ENGINES } from '@shared/url';
import type { Broadcaster } from './broadcaster';
import type { SettingsManager } from './managers/settings-manager';
import type { TabManager } from './managers/tab-manager';
import type { PageTools } from './page-tools';

export interface ContextMenuDeps {
  tabs: TabManager;
  settings: SettingsManager;
  broadcaster: Broadcaster;
  tools: PageTools;
  window: () => BrowserWindow | null;
  bookmarkToggle: (url: string, title: string, tabId: string) => boolean;
  openReader: (tabId: string) => void;
}

function truncate(text: string, max = 28): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export function buildPageMenu(deps: ContextMenuDeps, tabId: string, wc: WebContents, params: Electron.ContextMenuParams): MenuItemConstructorOptions[] {
  const { tabs, settings, broadcaster } = deps;
  const items: MenuItemConstructorOptions[] = [];
  // Opens the assistant with a prompt and the selection or page attached; nothing is sent until the user does.
  const aiMenu = (actions: AiAction[], text: string): MenuItemConstructorOptions => ({
    label: 'AETHER Intelligence',
    submenu: actions.map((a) => ({ label: a.label, click: () => broadcaster.toUi('context:action', { kind: 'ai', action: a.id, text, tabId }) })),
  });
  const sep = (): void => {
    if (items.length && items[items.length - 1]?.type !== 'separator') items.push({ type: 'separator' });
  };
  const tab = tabs.model.getTab(tabId);
  const openInNewTab = (url: string, activate = false) => tabs.create({ url, afterTabId: tabId, workspaceId: tab?.workspaceId, activate });

  if (params.linkURL) {
    items.push(
      { label: 'Open link in new tab', click: () => openInNewTab(params.linkURL) },
      { label: 'Open link in new tab and switch', click: () => openInNewTab(params.linkURL, true) },
      { label: 'Copy link address', click: () => clipboard.writeText(params.linkURL) },
    );
    if (params.linkText) items.push({ label: 'Copy link text', click: () => clipboard.writeText(params.linkText) });
    items.push({ label: 'Save link as…', click: () => wc.downloadURL(params.linkURL) });
  }

  if (params.mediaType === 'image' && params.srcURL) {
    sep();
    items.push(
      { label: 'Open image in new tab', click: () => openInNewTab(params.srcURL) },
      { label: 'Save image as…', click: () => wc.downloadURL(params.srcURL) },
      { label: 'Copy image', click: () => wc.copyImageAt(params.x, params.y) },
      { label: 'Copy image address', click: () => clipboard.writeText(params.srcURL) },
    );
  }
  if ((params.mediaType === 'video' || params.mediaType === 'audio') && params.srcURL && !params.srcURL.startsWith('blob:')) {
    sep();
    items.push(
      { label: `Open ${params.mediaType} in new tab`, click: () => openInNewTab(params.srcURL) },
      { label: `Save ${params.mediaType} as…`, click: () => wc.downloadURL(params.srcURL) },
    );
  }

  if (params.isEditable) {
    sep();
    for (const suggestion of params.dictionarySuggestions.slice(0, 5)) {
      items.push({ label: suggestion, click: () => wc.replaceMisspelling(suggestion) });
    }
    if (params.misspelledWord) {
      items.push({ label: 'Add to dictionary', click: () => wc.session.addWordToSpellCheckerDictionary(params.misspelledWord) });
      sep();
    }
    items.push(
      { label: 'Undo', role: 'undo', enabled: params.editFlags.canUndo },
      { label: 'Redo', role: 'redo', enabled: params.editFlags.canRedo },
      { type: 'separator' },
      { label: 'Cut', role: 'cut', enabled: params.editFlags.canCut },
      { label: 'Copy', role: 'copy', enabled: params.editFlags.canCopy },
      { label: 'Paste', role: 'paste', enabled: params.editFlags.canPaste },
      { label: 'Paste as plain text', role: 'pasteAndMatchStyle', enabled: params.editFlags.canPaste },
      { label: 'Select all', role: 'selectAll' },
    );
  } else if (params.selectionText.trim()) {
    sep();
    const text = params.selectionText.trim();
    const s = settings.get().search;
    const engine = SEARCH_ENGINES.find((e) => e.id === s.engine)?.name ?? 'the web';
    items.push(
      { label: 'Copy', role: 'copy' },
      { label: `Search ${engine} for "${truncate(text)}"`, click: () => openInNewTab(buildSearchUrl(text, s.engine, s.customTemplate), true) },
      { type: 'separator' },
      aiMenu(AI_ACTIONS.filter((a) => !a.page && a.menu !== false), text),
    );
  }

  if (!params.linkURL && params.mediaType === 'none' && !params.isEditable && !params.selectionText.trim()) {
    const url = wc.getURL();
    items.push(
      { label: 'Back', enabled: wc.navigationHistory.canGoBack(), click: () => tabs.back(tabId) },
      { label: 'Forward', enabled: wc.navigationHistory.canGoForward(), click: () => tabs.forward(tabId) },
      { label: 'Reload', click: () => tabs.reload(tabId, false) },
      { type: 'separator' },
      { label: 'Bookmark this page', click: () => deps.bookmarkToggle(url, wc.getTitle(), tabId) },
      { label: 'Open in reader mode', enabled: /^https?:/.test(url), click: () => deps.openReader(tabId) },
      { label: 'Save page as…', click: () => wc.downloadURL(url), enabled: /^https?:/.test(url) },
      { label: 'Print…', click: () => wc.print() },
      { label: 'Take screenshot', click: () => void deps.tools.screenshot(tabId, false).then((r) => r && broadcaster.toUi('notice', { id: `shot-${Date.now()}`, kind: 'success', message: `Screenshot saved to ${r.path}` })) },
      { type: 'separator' },
      { label: 'View page source', enabled: /^https?:/.test(url), click: () => openInNewTab(`view-source:${url}`, true) },
    );
    if (/^(https?|file):/.test(url)) items.push({ type: 'separator' }, aiMenu(AI_ACTIONS.filter((a) => a.page), ''));
  }
  sep();
  items.push({
    label: 'Inspect',
    click: () => {
      wc.inspectElement(params.x, params.y);
      if (!wc.isDevToolsOpened()) wc.openDevTools({ mode: 'detach' });
    },
  });
  return items;
}

export function showPageMenu(deps: ContextMenuDeps, tabId: string, params: Electron.ContextMenuParams): void {
  const wc = deps.tabs.webContentsOf(tabId);
  const win = deps.window();
  if (!wc || !win) return;
  const view = deps.tabs.views.get(tabId);
  const bounds = view?.getBounds() ?? { x: 0, y: 0 };
  Menu.buildFromTemplate(buildPageMenu(deps, tabId, wc, params)).popup({ window: win, x: bounds.x + params.x, y: bounds.y + params.y });
}

export function showTabMenu(deps: ContextMenuDeps, tabId: string, actions: { newGroup: (tabId: string) => void; split: (tabId: string) => void }): void {
  const { tabs } = deps;
  const tab = tabs.model.getTab(tabId);
  const win = deps.window();
  if (!tab || !win) return;
  const groups = tabs.model.groups.filter((g) => g.workspaceId === tab.workspaceId);
  const otherWorkspaces = tabs.model.workspaces.filter((w) => w.id !== tab.workspaceId);
  const template: MenuItemConstructorOptions[] = [
    { label: 'New tab to the right', click: () => tabs.create({ afterTabId: tabId, workspaceId: tab.workspaceId }) },
    { label: 'Reload', click: () => tabs.reload(tabId, false) },
    { label: 'Duplicate', click: () => tabs.duplicate(tabId) },
    { label: tab.pinned ? 'Unpin' : 'Pin', click: () => { tabs.model.setPinned(tabId, !tab.pinned); tabs.emit('changed'); } },
    { label: tab.muted ? 'Unmute site' : 'Mute site', click: () => tabs.setMuted(tabId, !tab.muted) },
    { label: 'Open in split view', click: () => actions.split(tabId) },
    { type: 'separator' },
    {
      label: 'Add to group',
      submenu: [
        { label: 'New group', click: () => actions.newGroup(tabId) },
        ...(groups.length ? [{ type: 'separator' as const }] : []),
        ...groups.map((g) => ({ label: g.name || 'Unnamed group', click: () => { tabs.model.setGroup(tabId, g.id); tabs.emit('changed'); } })),
        ...(tab.groupId ? [{ type: 'separator' as const }, { label: 'Remove from group', click: () => { tabs.model.setGroup(tabId, null); tabs.emit('changed'); } }] : []),
      ],
    },
    {
      label: 'Move to workspace',
      enabled: otherWorkspaces.length > 0,
      submenu: otherWorkspaces.map((w) => ({ label: w.name, click: () => { tabs.move(tabId, Number.MAX_SAFE_INTEGER, w.id); } })),
    },
    { label: 'Put to sleep', enabled: !tab.sleeping, click: () => tabs.sleep(tabId) },
    { type: 'separator' },
    { label: 'Close', click: () => tabs.close(tabId) },
    { label: 'Close other tabs', click: () => tabs.closeOthers(tabId) },
  ];
  Menu.buildFromTemplate(template).popup({ window: win });
}

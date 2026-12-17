/**
 * The IPC contract. Every channel has a single typed signature shared by the main process
 * handlers and the renderer-side client. Preload scripts only forward channels listed here.
 */
import type { AiActionId } from './ai-actions';
import type { AiConnectionStatus, AiDetectedServer, AiErrorCode, AiMetrics, AiRequestStats } from './ai';
import type { Chat, ChatFolder, ChatSave, ChatSummary } from './ai-chat';
import type { CommandId } from './commands';
import type { UiMode } from './fullscreen';
import type { ReaderArticle, ReaderArticleSummary } from './reader';
import type { Settings, SettingsPatch } from './settings';
import type { TabTextMatch } from './tab-search';
import type {
  A11yIssue,
  BookmarkNode,
  BrowserSnapshot,
  DownloadInfo,
  ExtensionInfo,
  ExtensionPage,
  HistoryEntry,
  PageInfo,
  PagePerformance,
  PaletteColor,
  VisualDiff,
  ConsoleEntry,
  MediaAction,
  TabSet,
  MediaInfo,
  PermissionDecision,
  PermissionPrompt,
  PermissionRecord,
  ProcessMetric,
  Rect,
  SplitMode,
  SplitLayout,
  SuggestionItem,
  TabGroup,
  TabId,
  UpdateStatus,
  ViewPlacement,
  Workspace,
  AppNotice,
} from './types';

export interface CreateTabOptions {
  url?: string;
  workspaceId?: string;
  activate?: boolean;
  /** Insert right after this tab. */
  afterTabId?: string;
  pinned?: boolean;
}

export interface AiChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface AiChatRequest {
  requestId: string;
  providerId: string;
  messages: AiChatMessage[];
  /** The mode's temperature; overrides the connection's for this request. */
  temperature?: number | null;
}

export type AiStreamEvent =
  /** Waiting for an earlier request to the same provider to finish. */
  | { requestId: string; type: 'queued'; position: number }
  /** Sent to the server. trimmed counts the oldest messages left out to fit the context. */
  | { requestId: string; type: 'started'; model: string; trimmed?: number }
  | { requestId: string; type: 'delta'; text: string }
  | { requestId: string; type: 'reasoning'; text: string }
  | { requestId: string; type: 'done'; cancelled?: boolean; stats?: AiRequestStats }
  | { requestId: string; type: 'error'; message: string; code?: AiErrorCode; stats?: AiRequestStats };

export interface ScreenshotResult {
  path: string;
  dataUrl: string;
}

/** A page context menu request for the assistant; `text` is the selection ('' for page actions). */
export type ContextAction = { kind: 'ai'; action: AiActionId; text: string; tabId: TabId | null; label?: string };

/** Request/response channels: name -> (args) => result. */
export interface InvokeMap {
  'state:get': () => BrowserSnapshot;
  'settings:get': () => Settings;
  'settings:update': (patch: SettingsPatch) => Settings;
  'settings:replaceSection': <K extends keyof Settings>(key: K, value: Settings[K]) => Settings;
  'settings:reset': (section?: keyof Settings) => Settings;
  'settings:exportAppearance': () => string;
  'settings:importAppearance': (json: string) => Settings;
  'settings:exportToFile': () => boolean;
  'settings:importFromFile': () => Settings | null;
  'settings:systemDark': () => boolean;

  'tab:create': (options: CreateTabOptions) => TabId;
  'tab:close': (tabId: TabId) => void;
  'tab:closeOthers': (tabId: TabId) => void;
  'tab:activate': (tabId: TabId) => void;
  'tab:navigate': (tabId: TabId | null, input: string) => void;
  'tab:back': (tabId: TabId) => void;
  'tab:forward': (tabId: TabId) => void;
  'tab:reload': (tabId: TabId, ignoreCache: boolean) => void;
  'tab:stop': (tabId: TabId) => void;
  'tab:duplicate': (tabId: TabId) => TabId | null;
  'tab:pin': (tabId: TabId, pinned: boolean) => void;
  'tab:mute': (tabId: TabId, muted: boolean) => void;
  'tab:move': (tabId: TabId, toIndex: number, workspaceId?: string) => void;
  'tab:reopenClosed': (at?: number) => TabId | null;
  'tabs:recentlyClosed': () => { title: string; url: string }[];
  'tab:setGroup': (tabId: TabId, groupId: string | null) => void;
  'tab:zoom': (tabId: TabId, action: 'in' | 'out' | 'reset' | number) => void;
  'tab:find': (tabId: TabId, text: string, options: { forward: boolean; findNext: boolean; matchCase: boolean }) => void;
  'tab:stopFind': (tabId: TabId) => void;
  'tab:sleep': (tabId: TabId) => boolean;
  'tab:devtools': (tabId: TabId) => void;
  'tab:print': (tabId: TabId) => void;
  'tab:screenshot': (tabId: TabId, fullPage: boolean) => ScreenshotResult | null;
  'tab:history': (tabId: TabId) => { entries: { url: string; title: string }[]; index: number };
  'tab:goToIndex': (tabId: TabId, index: number) => void;

  'group:create': (tabIds: TabId[], name: string, color: string) => string;
  'group:update': (groupId: string, patch: Partial<Omit<TabGroup, 'id' | 'workspaceId'>>) => void;
  'group:remove': (groupId: string, closeTabs: boolean) => void;

  'workspace:create': (data: Partial<Omit<Workspace, 'id' | 'order'>>) => string;
  'workspace:update': (id: string, patch: Partial<Omit<Workspace, 'id'>>) => void;
  'spaces:list': (query: string) => TabSet[];
  'spaces:saveTabs': (workspaceId: string) => string;
  'spaces:archive': (workspaceId: string) => string;
  'spaces:restore': (setId: string) => string;
  'spaces:rename': (setId: string, name: string) => void;
  'spaces:delete': (setId: string) => void;
  'spaces:export': () => string;
  'spaces:exportToFile': () => boolean;
  'spaces:import': (json: string) => number;
  'workspace:remove': (id: string) => void;
  'workspace:activate': (id: string) => void;
  'workspace:reorder': (ids: string[]) => void;

  'profile:create': (name: string, color: string) => string;
  'profile:rename': (id: string, name: string) => void;
  'profile:remove': (id: string) => void;
  'profile:clearData': (id: string, what: ('cookies' | 'cache' | 'storage')[]) => void;

  'split:create': (tabIds: TabId[], mode: SplitMode) => string | null;
  'split:update': (id: string, patch: Partial<Pick<SplitLayout, 'mode' | 'sizes' | 'focusedTabId' | 'tabIds'>>) => void;
  'split:remove': (id: string) => void;

  'views:layout': (placements: ViewPlacement[]) => void;
  'views:overlay': (open: boolean) => string | null;

  'window:minimize': () => void;
  'window:toggleMaximize': () => void;
  'window:close': () => void;
  'window:setFullScreen': (value: boolean | 'toggle') => void;
  'window:showAppMenu': (x: number, y: number) => void;
  'window:tabMenu': (tabId: TabId) => void;
  /** Shows or hides the native window buttons and matches their colour to the theme. */
  'window:setChrome': (visible: boolean, dark: boolean) => void;
  /** Runs a browser command by id, the same way its keyboard shortcut would. */
  'command:run': (id: CommandId) => void;
  /** The settings page is recording a shortcut: pass its keys through instead of running commands. */
  'shortcuts:recording': (active: boolean) => void;

  'ui:setMode': (mode: UiMode, presetId?: string) => void;
  'ui:reveal': (revealed: boolean) => void;

  'omnibox:suggest': (text: string) => SuggestionItem[];

  'history:query': (text: string, limit: number, offset: number, range?: { from?: number | null; to?: number | null }) => HistoryEntry[];
  'history:recent': (limit: number) => HistoryEntry[];
  'history:topSites': (limit: number) => HistoryEntry[];
  'history:delete': (id: number) => void;
  'history:clear': (sinceMs: number | null) => void;

  'bookmarks:list': () => BookmarkNode[];
  'bookmarks:add': (data: { parentId: string | null; title: string; url: string | null; type: 'folder' | 'bookmark' }) => string;
  'bookmarks:update': (id: string, patch: { title?: string; url?: string | null; tags?: string[]; favorite?: boolean }) => void;
  'bookmarks:tags': () => { tag: string; count: number }[];
  'bookmarks:duplicates': () => BookmarkNode[][];
  'bookmarks:removeDuplicates': () => number;
  'bookmarks:importHtml': (html: string) => { added: number; skipped: number; truncated: boolean; folderId: string | null };
  'bookmarks:exportHtml': () => string;
  'bookmarks:exportToFile': () => boolean;
  'bookmarks:remove': (id: string) => void;
  'bookmarks:move': (id: string, parentId: string | null, position: number) => void;
  'bookmarks:findByUrl': (url: string) => BookmarkNode | null;
  'bookmarks:toggle': (url: string, title: string) => boolean;

  'downloads:list': () => DownloadInfo[];
  'downloads:action': (id: string, action: 'pause' | 'resume' | 'cancel' | 'open' | 'openAnyway' | 'show' | 'remove' | 'retry') => void;
  'downloads:clear': () => void;
  'downloads:openFolder': () => void;

  'permissions:respond': (promptId: string, decision: 'allow' | 'deny', remember: boolean) => void;
  'permissions:list': () => PermissionRecord[];
  'permissions:set': (origin: string, permission: string, decision: PermissionDecision) => void;
  'permissions:clear': (origin: string | null) => void;

  'site:cookies': (profileId: string, url: string | null) => { name: string; domain: string; path: string; secure: boolean; httpOnly: boolean; expires: number | null }[];
  'site:clearCookies': (profileId: string, url: string | null) => void;
  'site:clearCache': (profileId: string) => void;

  'ai:setKey': (providerId: string, key: string) => void;
  'ai:hasKey': (providerId: string) => boolean;
  'ai:removeKey': (providerId: string) => void;
  'ai:listModels': (providerId: string) => string[];
  'ai:chat': (request: AiChatRequest) => void;
  'ai:cancel': (requestId: string) => void;
  'ai:pageContent': (tabId: TabId) => { title: string; url: string; text: string; truncated: boolean };
  'ai:encryptionAvailable': () => boolean;
  'ai:check': (providerId: string) => AiConnectionStatus;
  'ai:status': (providerId: string) => AiConnectionStatus | null;
  'ai:watch': (providerId: string | null) => void;
  'ai:detectLocal': () => AiDetectedServer[];
  'ai:metrics': () => AiMetrics;

  'chats:list': (query: string) => { chats: ChatSummary[]; folders: ChatFolder[] };
  'chats:get': (id: string) => Chat | null;
  'chats:save': (chat: ChatSave) => ChatSummary | null;
  'chats:update': (id: string, patch: { title?: string; pinned?: boolean; folderId?: string | null }) => void;
  'chats:delete': (id: string) => void;
  'chats:export': (id: string, format: 'md' | 'txt') => boolean;
  'chats:folderCreate': (name: string) => string;
  'chats:folderRename': (id: string, name: string) => void;
  'chats:folderDelete': (id: string) => void;

  'dev:pageInfo': (tabId: TabId) => PageInfo;
  'dev:a11y': (tabId: TabId) => A11yIssue[];
  'dev:insertCss': (tabId: TabId, css: string) => string;
  'dev:removeCss': (tabId: TabId, key: string) => void;
  'dev:emulate': (tabId: TabId, config: { width: number; height: number; scale: number; mobile: boolean; fit?: boolean } | null) => void;
  'dev:palette': (tabId: TabId) => PaletteColor[];
  'dev:performance': (tabId: TabId) => PagePerformance | null;
  'dev:baseline': (tabId: TabId) => { dataUrl: string; width: number; height: number } | null;
  'dev:compare': (tabId: TabId) => VisualDiff | null;
  'dev:console': (tabId: TabId) => ConsoleEntry[];
  'dev:clearConsole': (tabId: TabId) => void;
  /** Opens the page beside itself at several screen sizes in split view; returns the new tab ids. */
  'dev:multiView': (tabId: TabId, sizes: { name: string; width: number; height: number; scale: number; mobile: boolean }[]) => TabId[];
  'dev:capture': (tabId: TabId) => string | null;
  'dev:pageText': (tabId: TabId) => { contentType: string; text: string };

  /** Tabs with audio or video in this session, with what is playing. */
  'media:list': () => MediaInfo[];
  'tab:preview': (tabId: TabId) => string | null;
  'tabs:searchText': (query: string) => TabTextMatch[];
  /** Plays, pauses, seeks, sets volume or toggles picture-in-picture on the tab's main player. */
  'media:control': (tabId: TabId, action: MediaAction, value?: number) => void;

  /** Opens the tab's article in reader mode, or says why it cannot. */
  'reader:open': (tabId: TabId) => { ok: true; id: string } | { ok: false; reason: string };
  'reader:get': (id: string) => ReaderArticle | null;
  'reader:setSaved': (id: string, saved: boolean) => ReaderArticle;
  'reader:setNotes': (id: string, notes: string) => void;
  'reader:list': () => ReaderArticleSummary[];
  'reader:delete': (id: string) => void;
  /** Opens the assistant with the article attached and the action's prompt; nothing is sent. */
  'reader:ask': (id: string, action: AiActionId) => void;

  'perf:metrics': () => ProcessMetric[];

  'ext:list': () => ExtensionInfo[];
  'ext:load': () => ExtensionInfo | null;
  'ext:remove': (idOrPath: string) => void;
  /** Turns a listed extension (by folder) off or back on. */
  'ext:setEnabled': (path: string, enabled: boolean) => void;
  /** Shows or hides a toolbar button for a listed extension (by folder). */
  'ext:setPinned': (path: string, pinned: boolean) => void;
  /** Opens the extensions panel on an extension's popup (from a pinned toolbar button). */
  'ext:requestPage': (id: string, page: ExtensionPage) => void;
  /** The page the panel was asked to open before it was ready, once. */
  'ext:takePending': () => { id: string; page: ExtensionPage } | null;
  /** Shows an extension's popup or options page inside the extensions panel. */
  'ext:openPage': (id: string, page: ExtensionPage) => void;
  /** Where the panel's page area is, in UI pixels; null hides the page (panel closed or covered). */
  'ext:pageBounds': (bounds: Rect | null) => void;
  'ext:closePage': () => void;
  /** Places the floating extensions panel over the page (UI pixels), or hides it with null. */
  'ext:panel': (bounds: Rect | null) => void;
  /** Asked by the panel itself (close button, Esc). */
  'ext:closePanel': () => void;

  'media:pickWallpaper': () => { id: string; type: 'image' | 'video' } | null;
  'app:info': () => { name: string; version: string; electron: string; chrome: string; node: string; platform: string; arch: string; userData: string };
  'update:status': () => UpdateStatus;
  'update:check': () => UpdateStatus;
  'update:download': () => void;
  'update:install': () => void;
}

export type InvokeChannel = keyof InvokeMap;

/** Main -> renderer events. */
export interface EventMap {
  state: BrowserSnapshot;
  settings: Settings;
  command: { id: CommandId };
  'ui:revealed': boolean;
  'permission:prompt': PermissionPrompt;
  'permission:resolved': string;
  downloads: DownloadInfo[];
  'download:started': DownloadInfo;
  'ai:stream': AiStreamEvent;
  'ai:status': AiConnectionStatus;
  /** Saved chats or folders changed (in any window or page). */
  'chats:changed': true;
  'context:action': ContextAction;
  'system:theme': boolean;
  notice: AppNotice;
  'devmode:color': { tabId: TabId };
  update: UpdateStatus;
  /** The extensions panel closed itself. */
  'ext:panelClosed': true;
  /** Sent to the extensions panel when the extension page inside it closed. */
  'ext:pageClosed': true;
  /** The panel should open this extension page (a pinned toolbar button was pressed). */
  'ext:open': { id: string; page: ExtensionPage };
}

export type EventChannel = keyof EventMap;

/** Channels the privileged browser UI may call. */
export const UI_CHANNELS: readonly InvokeChannel[] = [
  'state:get',
  'settings:get',
  'settings:update',
  'settings:replaceSection',
  'settings:reset',
  'settings:exportAppearance',
  'settings:importAppearance',
  'settings:exportToFile',
  'settings:importFromFile',
  'settings:systemDark',
  'tab:create',
  'tab:close',
  'tab:closeOthers',
  'tab:activate',
  'tab:navigate',
  'tab:back',
  'tab:forward',
  'tab:reload',
  'tab:stop',
  'tab:duplicate',
  'tab:pin',
  'tab:mute',
  'tab:move',
  'tab:reopenClosed',
  'tabs:recentlyClosed',
  'tab:setGroup',
  'tab:zoom',
  'tab:find',
  'tab:stopFind',
  'tab:sleep',
  'tab:devtools',
  'tab:print',
  'tab:screenshot',
  'tab:history',
  'tab:goToIndex',
  'group:create',
  'group:update',
  'group:remove',
  'workspace:create',
  'workspace:update',
  'workspace:remove',
  'workspace:activate',
  'workspace:reorder',
  'profile:create',
  'profile:rename',
  'profile:remove',
  'profile:clearData',
  'split:create',
  'split:update',
  'split:remove',
  'views:layout',
  'views:overlay',
  'window:minimize',
  'window:toggleMaximize',
  'window:close',
  'window:setFullScreen',
  'window:showAppMenu',
  'window:tabMenu',
  'window:setChrome',
  'command:run',
  'ui:setMode',
  'ui:reveal',
  'omnibox:suggest',
  'history:query',
  'history:recent',
  'history:topSites',
  'history:delete',
  'history:clear',
  'bookmarks:list',
  'bookmarks:add',
  'bookmarks:update',
  'bookmarks:remove',
  'bookmarks:move',
  'bookmarks:findByUrl',
  'bookmarks:toggle',
  'downloads:list',
  'downloads:action',
  'downloads:clear',
  'downloads:openFolder',
  'permissions:respond',
  'permissions:list',
  'permissions:set',
  'permissions:clear',
  'site:cookies',
  'site:clearCookies',
  'site:clearCache',
  'ai:setKey',
  'ai:hasKey',
  'ai:removeKey',
  'ai:listModels',
  'ai:chat',
  'ai:cancel',
  'ai:pageContent',
  'ai:encryptionAvailable',
  'ai:check',
  'ai:status',
  'ai:watch',
  'ai:detectLocal',
  'ai:metrics',
  'chats:list',
  'chats:get',
  'chats:save',
  'chats:update',
  'chats:delete',
  'chats:export',
  'chats:folderCreate',
  'chats:folderRename',
  'chats:folderDelete',
  'dev:pageInfo',
  'dev:a11y',
  'dev:insertCss',
  'dev:removeCss',
  'dev:emulate',
  'dev:capture',
  'dev:pageText',
  'dev:palette',
  'dev:performance',
  'dev:baseline',
  'dev:compare',
  'dev:console',
  'dev:clearConsole',
  'dev:multiView',
  'reader:open',
  'media:list',
  'tab:preview',
  'tabs:searchText',
  'media:control',
  'perf:metrics',
  'ext:list',
  'ext:load',
  'ext:remove',
  'ext:panel',
  'ext:requestPage',
  'media:pickWallpaper',
  'app:info',
];

/** Channels of the floating extensions panel (aether://extpanel in its own view). */
export const PANEL_CHANNELS: readonly InvokeChannel[] = [
  'state:get',
  'settings:get',
  'settings:systemDark',
  'ext:list',
  'ext:load',
  'ext:openPage',
  'ext:pageBounds',
  'ext:closePage',
  'ext:closePanel',
  'ext:takePending',
];

/**
 * Channels available to internal aether:// pages (new tab, settings, history...).
 * They cannot control windows or views and cannot read page contents of other tabs.
 */

export const INTERNAL_CHANNELS: readonly InvokeChannel[] = [
  'state:get',
  'settings:get',
  'settings:update',
  'settings:replaceSection',
  'settings:reset',
  'settings:exportAppearance',
  'settings:importAppearance',
  'settings:exportToFile',
  'settings:importFromFile',
  'settings:systemDark',
  'tab:create',
  'tab:navigate',
  'tab:activate',
  'tab:reopenClosed',
  'tabs:recentlyClosed',
  'workspace:activate',
  'workspace:create',
  'workspace:update',
  'spaces:list',
  'spaces:saveTabs',
  'spaces:archive',
  'spaces:restore',
  'spaces:rename',
  'spaces:delete',
  'spaces:export',
  'spaces:exportToFile',
  'spaces:import',
  'workspace:remove',
  'profile:create',
  'profile:rename',
  'profile:remove',
  'profile:clearData',
  'ui:setMode',
  'shortcuts:recording',
  'omnibox:suggest',
  'history:query',
  'history:recent',
  'history:topSites',
  'history:delete',
  'history:clear',
  'bookmarks:list',
  'bookmarks:add',
  'bookmarks:update',
  'bookmarks:remove',
  'bookmarks:move',
  'bookmarks:tags',
  'bookmarks:duplicates',
  'bookmarks:removeDuplicates',
  'bookmarks:importHtml',
  'bookmarks:exportHtml',
  'bookmarks:exportToFile',
  'downloads:list',
  'downloads:action',
  'downloads:clear',
  'downloads:openFolder',
  'permissions:list',
  'permissions:set',
  'permissions:clear',
  'site:cookies',
  'site:clearCookies',
  'site:clearCache',
  'ai:setKey',
  'ai:hasKey',
  'ai:removeKey',
  'ai:listModels',
  'ai:encryptionAvailable',
  'ai:check',
  'ai:status',
  'ai:watch',
  'ai:detectLocal',
  'ai:metrics',
  'ai:chat',
  'ai:cancel',
  'ai:pageContent',
  'chats:list',
  'chats:get',
  'chats:save',
  'chats:update',
  'chats:delete',
  'chats:export',
  'chats:folderCreate',
  'chats:folderRename',
  'chats:folderDelete',
  'reader:get',
  'reader:setSaved',
  'reader:setNotes',
  'reader:list',
  'reader:delete',
  'reader:ask',
  'perf:metrics',
  'ext:list',
  'ext:load',
  'ext:remove',
  'ext:setEnabled',
  'ext:setPinned',
  'media:pickWallpaper',
  'app:info',
  'update:status',
  'update:check',
  'update:download',
  'update:install',
];

export const UI_EVENTS: readonly EventChannel[] = [
  'state',
  'settings',
  'command',
  'ui:revealed',
  'permission:prompt',
  'permission:resolved',
  'downloads',
  'download:started',
  'ai:stream',
  'ai:status',
  'chats:changed',
  'context:action',
  'system:theme',
  'notice',
  'devmode:color',
  'ext:panelClosed',
];

export const INTERNAL_EVENTS: readonly EventChannel[] = ['state', 'settings', 'downloads', 'system:theme', 'update', 'ai:status', 'ai:stream', 'chats:changed'];

/**
 * Internal-page channels that only some pages may call. Chats, page text and AI requests are
 * for the AI page; saved articles for the reader page; API keys are for the AI page and
 * Settings. Other internal pages get none.
 */
export const PAGE_ONLY_CHANNELS: Partial<Record<InvokeChannel, readonly string[]>> = {
  'ai:chat': ['ai'],
  'ai:cancel': ['ai'],
  'ai:pageContent': ['ai'],
  'chats:list': ['ai'],
  'chats:get': ['ai'],
  'chats:save': ['ai'],
  'chats:update': ['ai'],
  'chats:delete': ['ai'],
  'chats:export': ['ai'],
  'chats:folderCreate': ['ai'],
  'chats:folderRename': ['ai'],
  'chats:folderDelete': ['ai'],
  'tab:reopenClosed': ['newtab'],
  'tabs:recentlyClosed': ['newtab'],
  'workspace:activate': ['newtab', 'settings'],
  'ext:setEnabled': ['extensions'],
  'ext:setPinned': ['extensions'],
  'ext:remove': ['extensions'],
  'ext:load': ['extensions'],
  'spaces:list': ['settings', 'newtab'],
  'spaces:saveTabs': ['settings'],
  'spaces:archive': ['settings'],
  'spaces:restore': ['settings', 'newtab'],
  'spaces:rename': ['settings'],
  'spaces:delete': ['settings'],
  'spaces:export': ['settings'],
  'spaces:exportToFile': ['settings'],
  'spaces:import': ['settings'],
  'bookmarks:duplicates': ['bookmarks'],
  'bookmarks:removeDuplicates': ['bookmarks'],
  'bookmarks:importHtml': ['bookmarks'],
  'bookmarks:exportHtml': ['bookmarks'],
  'bookmarks:exportToFile': ['bookmarks'],
  'reader:get': ['reader'],
  'reader:setSaved': ['reader'],
  'reader:setNotes': ['reader'],
  'reader:list': ['reader'],
  'reader:delete': ['reader'],
  'reader:ask': ['reader'],
  'ai:setKey': ['ai', 'settings'],
  'ai:removeKey': ['ai', 'settings'],
  'ai:hasKey': ['ai', 'settings'],
};

/** Events the extensions panel listens to. */
export const PANEL_EVENTS: readonly EventChannel[] = [...INTERNAL_EVENTS.filter((e) => e !== 'ai:stream' && e !== 'chats:changed'), 'ext:pageClosed', 'ext:open'];

export interface AetherBridge {
  invoke<C extends InvokeChannel>(channel: C, ...args: Parameters<InvokeMap[C]>): Promise<Awaited<ReturnType<InvokeMap[C]>>>;
  on<E extends EventChannel>(event: E, listener: (payload: EventMap[E]) => void): () => void;
  platform: string;
}

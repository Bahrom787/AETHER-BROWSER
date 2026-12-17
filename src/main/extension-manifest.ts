/**
 * Reads the parts of an extension's manifest.json the extensions panel needs. Kept free of
 * Electron so it can be unit-tested.
 */
type Icons = string | Record<string, string> | undefined;

interface Manifest {
  manifest_version?: number;
  name?: string;
  description?: string;
  default_locale?: string;
  icons?: Record<string, string>;
  action?: { default_popup?: string; default_icon?: Icons };
  browser_action?: { default_popup?: string; default_icon?: Icons };
  page_action?: { default_popup?: string; default_icon?: Icons };
  options_ui?: { page?: string };
  options_page?: string;
  author?: string | { email?: string };
  permissions?: unknown[];
  optional_permissions?: unknown[];
  host_permissions?: unknown[];
  content_scripts?: { matches?: unknown[] }[];
  [key: string]: unknown;
}

export interface ManifestSummary {
  manifestVersion: number;
  description: string;
  popup: string | null;
  options: string | null;
  /** Relative path of the best icon, or null. */
  icon: string | null;
  author: string;
  /** API permissions, as the manifest names them. */
  permissions: string[];
  /** Sites the extension can read and change: host permissions and content script matches. */
  hostPermissions: string[];
  /** Parts of the extension that Electron, and so Aether, does not provide. */
  issues: string[];
}

/**
 * What Electron documents as supported (docs/api/extensions.md for Electron 45): the
 * permissions behind chrome.storage, scripting, tabs (partly), webRequest, management and
 * system.storage. unlimitedStorage only lifts the storage quota.
 */
const SUPPORTED_PERMISSIONS = new Set([
  'storage',
  'unlimitedStorage',
  'scripting',
  'tabs',
  'webRequest',
  'webRequestBlocking',
  'management',
  'system.storage',
]);

/** Chrome APIs that Electron 45 does not document at all; extensions that need them break. */
const MISSING_APIS: Record<string, string> = {
  contextMenus: 'right-click menu items',
  notifications: 'notifications',
  sidePanel: 'a side panel',
  identity: 'signing in with Google or other accounts',
  alarms: 'timers that run in the background',
  bookmarks: 'reading or changing bookmarks',
  history: 'reading history',
  downloads: 'managing downloads',
  cookies: 'reading or changing cookies',
  declarativeNetRequest: 'blocking requests with rule lists',
  declarativeNetRequestWithHostAccess: 'blocking requests with rule lists',
  declarativeNetRequestFeedback: 'blocking requests with rule lists',
  proxy: 'proxy settings',
  tabGroups: 'tab groups',
  offscreen: 'offscreen documents',
  debugger: 'the debugger',
  nativeMessaging: 'talking to programs on the computer',
  topSites: 'top sites',
  sessions: 'recently closed tabs',
  privacy: 'privacy settings',
  browsingData: 'clearing browsing data',
  webNavigation: 'navigation events',
  idle: 'idle detection',
  power: 'keeping the computer awake',
  tts: 'text to speech',
  ttsEngine: 'text to speech',
  fontSettings: 'font settings',
  pageCapture: 'saving pages',
  search: 'the search engine',
  geolocation: 'location',
};

const MISSING_KEYS: Record<string, string> = {
  side_panel: 'a side panel',
  chrome_url_overrides: 'replacing the new tab or other browser pages',
  omnibox: 'an address bar keyword',
  commands: 'keyboard shortcuts',
  declarative_net_request: 'blocking requests with rule lists',
  externally_connectable: 'messages from web pages',
};

const strings = (list: unknown): string[] => (Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string').map((x) => x.slice(0, 200)) : []);
const isHostPattern = (p: string) => p === '<all_urls>' || /^(\*|https?|wss?|file|ftp):\/\//.test(p);

/** Lists, in plain words, the parts of an extension that will not work in Aether. */
export function diagnoseManifest(m: Manifest): string[] {
  const issues: string[] = [];
  const version = typeof m.manifest_version === 'number' ? m.manifest_version : 0;
  if (version !== 2 && version !== 3) issues.push('The manifest has no valid manifest_version, so the extension may not load.');
  if (version === 2) issues.push('Manifest V2: Chrome no longer runs these extensions, and newer versions of Electron may stop loading them.');
  const missing = new Set<string>();
  for (const p of [...strings(m.permissions), ...strings(m.optional_permissions)]) if (MISSING_APIS[p]) missing.add(`${p} (${MISSING_APIS[p]})`);
  for (const key of Object.keys(MISSING_KEYS)) if (m[key] !== undefined) missing.add(`${key} (${MISSING_KEYS[key]})`);
  if (missing.size) issues.push(`Not available in Aether: ${[...missing].join(', ')}. The parts of the extension that use these will not work.`);
  const unknown = [...strings(m.permissions), ...strings(m.optional_permissions)].filter((p) => !isHostPattern(p) && !SUPPORTED_PERMISSIONS.has(p) && !MISSING_APIS[p]);
  if (unknown.length) issues.push(`Not documented as supported by Electron: ${[...new Set(unknown)].join(', ')}. These may or may not work.`);
  return issues;
}

/** A path inside the extension folder: relative, no "..", no scheme, no query. */
export function safeExtensionPath(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const path = value.trim().replace(/^\/+/, '').split(/[?#]/)[0] ?? '';
  if (!path || path.length > 512 || /^[a-z][a-z0-9+.-]*:/i.test(path) || path.includes('\\')) return null;
  if (path.split('/').some((part) => part === '..' || part === '')) return null;
  return path;
}

function biggestIcon(icons: Icons): string | null {
  if (!icons) return null;
  if (typeof icons === 'string') return safeExtensionPath(icons);
  const sizes = Object.keys(icons)
    .map(Number)
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => b - a);
  // Prefer the smallest icon that is at least 32px, else the biggest one there is.
  const pick = [...sizes].reverse().find((n) => n >= 32) ?? sizes[0];
  return pick === undefined ? null : safeExtensionPath(icons[String(pick)]);
}

/**
 * Replaces __MSG_name__ placeholders with the default locale's messages, the way Chrome
 * shows an extension's name and description.
 */
export function localize(text: string | undefined, messages: Record<string, { message?: string }> | null): string {
  if (!text) return '';
  if (!messages) return text;
  return text.replace(/__MSG_([A-Za-z0-9_@]+)__/g, (whole, key: string) => {
    const hit = Object.entries(messages).find(([k]) => k.toLowerCase() === key.toLowerCase());
    return hit?.[1].message ?? whole;
  });
}

export function summarizeManifest(raw: unknown, messages: Record<string, { message?: string }> | null = null): ManifestSummary {
  const m = (raw && typeof raw === 'object' ? raw : {}) as Manifest;
  const action = m.action ?? m.browser_action ?? m.page_action;
  return {
    manifestVersion: typeof m.manifest_version === 'number' ? m.manifest_version : 0,
    description: localize(m.description, messages).slice(0, 300),
    popup: safeExtensionPath(action?.default_popup),
    options: safeExtensionPath(m.options_ui?.page ?? m.options_page),
    icon: biggestIcon(m.icons) ?? biggestIcon(action?.default_icon),
    author: typeof m.author === 'string' ? m.author.slice(0, 120) : '',
    permissions: [...new Set(strings(m.permissions).filter((p) => !isHostPattern(p)))],
    hostPermissions: [
      ...new Set([
        ...strings(m.permissions).filter(isHostPattern),
        ...strings(m.host_permissions),
        ...(Array.isArray(m.content_scripts) ? m.content_scripts.flatMap((c) => strings(c?.matches)) : []),
      ]),
    ],
    issues: diagnoseManifest(m),
  };
}

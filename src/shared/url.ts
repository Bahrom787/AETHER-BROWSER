/**
 * Address bar input handling: decides whether the user typed a URL or a search query,
 * and which URL schemes may be opened in a tab at all.
 */

export interface SearchEngine {
  id: string;
  name: string;
  /** "%s" is replaced with the encoded query. */
  template: string;
}

export const SEARCH_ENGINES: SearchEngine[] = [
  { id: 'google', name: 'Google', template: 'https://www.google.com/search?q=%s' },
  { id: 'duckduckgo', name: 'DuckDuckGo', template: 'https://duckduckgo.com/?q=%s' },
  { id: 'bing', name: 'Bing', template: 'https://www.bing.com/search?q=%s' },
  { id: 'brave', name: 'Brave Search', template: 'https://search.brave.com/search?q=%s' },
  { id: 'startpage', name: 'Startpage', template: 'https://www.startpage.com/do/search?q=%s' },
  { id: 'ecosia', name: 'Ecosia', template: 'https://www.ecosia.org/search?q=%s' },
  { id: 'yandex', name: 'Yandex', template: 'https://yandex.ru/search/?text=%s' },
];

/** Schemes a tab is allowed to navigate to. Anything else is refused. */
export const ALLOWED_TAB_SCHEMES = new Set(['http:', 'https:', 'file:', 'aether:', 'about:', 'view-source:', 'chrome:', 'devtools:']);

/** Internal pages served by the aether:// protocol. */
export const INTERNAL_PAGES = [
  'newtab',
  'ai',
  'settings',
  'studio',
  'history',
  'bookmarks',
  'downloads',
  'about',
  'error',
  'json',
  'performance',
  'extensions',
  'reader',
] as const;
export type InternalPage = (typeof INTERNAL_PAGES)[number];

/**
 * The floating extensions panel. It is served like an internal page but never opens in a tab:
 * it lives in its own view above the page and gets its own, smaller set of IPC channels.
 */
export const PANEL_PAGE = 'extpanel';
export const PANEL_URL = `aether://${PANEL_PAGE}/`;
/** Hosts the aether:// protocol serves documents for. */
export const SERVED_PAGES: readonly string[] = [...INTERNAL_PAGES, PANEL_PAGE];

export const NEW_TAB_URL = 'aether://newtab/';

export function buildSearchUrl(query: string, engineId: string, customTemplate?: string | null): string {
  const engine = SEARCH_ENGINES.find((e) => e.id === engineId);
  const template =
    engineId === 'custom' && customTemplate && customTemplate.includes('%s')
      ? customTemplate
      : (engine ?? (SEARCH_ENGINES[0] as SearchEngine)).template;
  return template.replace('%s', encodeURIComponent(query.trim()));
}

const IPV4 = /^(\d{1,3}\.){3}\d{1,3}(:\d+)?(\/.*)?$/;
const LOCALHOST = /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(:\d+)?(\/.*)?$/i;
const HOST_WITH_TLD = /^([a-z0-9-]+\.)+[a-z][a-z0-9-]{1,62}(:\d+)?([/?#].*)?$/i;
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/**
 * Normalises what the user typed into the address bar.
 * Returns a navigable URL: either the input itself (fixed up) or a search URL.
 */
export function normalizeInput(raw: string, engineId = 'google', customTemplate?: string | null): string {
  const input = raw.trim();
  if (!input) return NEW_TAB_URL;

  if (/\s/.test(input) && !HAS_SCHEME.test(input)) {
    return buildSearchUrl(input, engineId, customTemplate);
  }

  if (HAS_SCHEME.test(input)) {
    // "localhost:3000" also matches the scheme regexp, handle it first.
    if (LOCALHOST.test(input)) return `http://${input}`;
    try {
      const url = new URL(input);
      if (url.protocol === 'javascript:' || url.protocol === 'data:' || url.protocol === 'vbscript:') {
        return buildSearchUrl(input, engineId, customTemplate);
      }
      if (url.protocol === 'about:' && input !== 'about:blank') {
        return buildSearchUrl(input, engineId, customTemplate);
      }
      // Host-like input with a port ("example.com:8080") parses with the host as scheme.
      if (!['http:', 'https:', 'file:', 'aether:', 'about:', 'view-source:', 'chrome:', 'mailto:'].includes(url.protocol)) {
        if (HOST_WITH_TLD.test(input)) return `https://${input}`;
        return buildSearchUrl(input, engineId, customTemplate);
      }
      return url.toString();
    } catch {
      return buildSearchUrl(input, engineId, customTemplate);
    }
  }

  if (LOCALHOST.test(input) || IPV4.test(input)) return `http://${input}`;
  if (HOST_WITH_TLD.test(input)) return `https://${input}`;
  return buildSearchUrl(input, engineId, customTemplate);
}

export function isAllowedTabUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (!ALLOWED_TAB_SCHEMES.has(parsed.protocol)) return false;
    if (parsed.protocol === 'about:') return url === 'about:blank';
    if (parsed.protocol === 'aether:') return (INTERNAL_PAGES as readonly string[]).includes(parsed.hostname);
    return true;
  } catch {
    return false;
  }
}

export function isInternalUrl(url: string): boolean {
  return url.startsWith('aether://');
}

export function internalPageOf(url: string): InternalPage | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'aether:') return null;
    return (INTERNAL_PAGES as readonly string[]).includes(parsed.hostname) ? (parsed.hostname as InternalPage) : null;
  } catch {
    return null;
  }
}

/** Origin used for permissions and per-site settings. */
export function originOf(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.origin;
    return null;
  } catch {
    return null;
  }
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** Short text for the address bar when it is not focused. */
export function displayUrl(url: string): string {
  if (url === NEW_TAB_URL || url === 'about:blank') return '';
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'aether:') return `aether://${parsed.hostname}`;
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      const path = parsed.pathname === '/' ? '' : parsed.pathname;
      return `${parsed.hostname.replace(/^www\./, '')}${path}${parsed.search}`;
    }
    return url;
  } catch {
    return url;
  }
}

export function isLocalDevUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.localhost');
  } catch {
    return false;
  }
}

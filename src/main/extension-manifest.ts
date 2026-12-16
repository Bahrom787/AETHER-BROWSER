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
}

export interface ManifestSummary {
  manifestVersion: number;
  description: string;
  popup: string | null;
  options: string | null;
  /** Relative path of the best icon, or null. */
  icon: string | null;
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
  };
}

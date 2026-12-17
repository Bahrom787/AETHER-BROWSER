/**
 * Pure helpers for spaces: workspace templates, the tab list kept in a saved set, and the
 * checks applied to a spaces export before anything from it is stored.
 */
import type { SavedTab, SpacesExport } from './types';

export const TAB_SET_LIMITS = { sets: 500, tabs: 500, importSpaces: 200 } as const;

export interface SpaceTemplate {
  id: string;
  name: string;
  icon: string;
  color: string;
}

/** Starting points for a new workspace; each one is only a name, icon and colour. */
export const SPACE_TEMPLATES: SpaceTemplate[] = [
  { id: 'development', name: 'Development', icon: 'code', color: '#38bdf8' },
  { id: 'study', name: 'Study', icon: 'education', color: '#a78bfa' },
  { id: 'work', name: 'Work', icon: 'briefcase', color: '#7c9cff' },
  { id: 'reading', name: 'Reading', icon: 'book', color: '#fbbf24' },
  { id: 'projects', name: 'Projects', icon: 'rocket', color: '#2dd4bf' },
  { id: 'personal', name: 'Personal', icon: 'user', color: '#f472b6' },
];

/** Keeps web and Aether addresses only, with short titles; drops anything else. */
export function cleanTabs(list: unknown[]): SavedTab[] {
  const out: SavedTab[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const t = raw as Record<string, unknown>;
    if (typeof t['url'] !== 'string') continue;
    let url: URL;
    try {
      url = new URL(t['url']);
    } catch {
      continue;
    }
    if (!['http:', 'https:', 'aether:'].includes(url.protocol)) continue;
    out.push({ url: url.href.slice(0, 32_768), title: typeof t['title'] === 'string' ? t['title'].slice(0, 300) : '', pinned: t['pinned'] === true });
    if (out.length >= TAB_SET_LIMITS.tabs) break;
  }
  return out;
}

export type ImportedSpace = SpacesExport['spaces'][number];

const COLOR = /^#[0-9a-f]{3,8}$/i;

/**
 * Reads a spaces export. Throws for anything that is not one; drops spaces without a usable
 * shape, and keeps only the fields below, so an edited file cannot carry anything else in.
 */
export function parseSpacesExport(json: string): ImportedSpace[] {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error('That file is not an Aether spaces export.');
  }
  const d = data as Partial<SpacesExport> | null;
  if (!d || typeof d !== 'object' || d.format !== 'aether-spaces' || !Array.isArray(d.spaces)) throw new Error('That file is not an Aether spaces export.');
  if (typeof d.version !== 'number' || d.version > 1) throw new Error('This export was made by a newer version of Aether.');
  const out: ImportedSpace[] = [];
  for (const raw of d.spaces.slice(0, TAB_SET_LIMITS.importSpaces)) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as unknown as Record<string, unknown>;
    out.push({
      name: typeof r['name'] === 'string' && r['name'].trim() ? r['name'].trim().slice(0, 60) : 'Imported',
      icon: typeof r['icon'] === 'string' ? r['icon'].slice(0, 40) : 'layers',
      color: typeof r['color'] === 'string' && COLOR.test(r['color']) ? r['color'] : '#7c9cff',
      themeId: typeof r['themeId'] === 'string' ? r['themeId'].slice(0, 64) : null,
      profileName: typeof r['profileName'] === 'string' ? r['profileName'].slice(0, 60) : '',
      tabs: cleanTabs(Array.isArray(r['tabs']) ? r['tabs'] : []),
      archived: r['archived'] === true,
    });
  }
  return out;
}

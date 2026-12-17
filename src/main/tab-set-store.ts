/**
 * Saved tab sets: the tabs of a workspace kept for later, either saved (the workspace stays
 * open) or archived (the workspace was closed). Only addresses, titles and pins are kept;
 * cookies and site data stay in the profile's own Chromium session.
 */
import { randomUUID } from 'node:crypto';
import { TAB_SET_LIMITS, cleanTabs } from '@shared/spaces';
import type { SavedTab, TabSet } from '@shared/types';
import type { AppDatabase } from './db/database';

interface Row {
  id: string;
  profile_id: string;
  name: string;
  icon: string;
  color: string;
  theme_id: string | null;
  tabs: string;
  archived: number;
  created_at: number;
}

function parseTabs(json: string): SavedTab[] {
  try {
    const list = JSON.parse(json) as unknown;
    return Array.isArray(list) ? cleanTabs(list) : [];
  } catch {
    return [];
  }
}

const toSet = (r: Row): TabSet => ({
  id: r.id,
  profileId: r.profile_id,
  name: r.name,
  icon: r.icon,
  color: r.color,
  themeId: r.theme_id,
  tabs: parseTabs(r.tabs),
  archived: r.archived === 1,
  createdAt: r.created_at,
});

export class TabSetStore {
  constructor(private readonly db: AppDatabase) {}

  list(query = ''): TabSet[] {
    const q = query.trim().toLowerCase();
    const all = this.db.all<Row>('SELECT * FROM tab_sets ORDER BY created_at DESC').map(toSet);
    if (!q) return all;
    return all.filter((s) => s.name.toLowerCase().includes(q) || s.tabs.some((t) => `${t.title} ${t.url}`.toLowerCase().includes(q)));
  }

  get(id: string): TabSet | null {
    const row = this.db.get<Row>('SELECT * FROM tab_sets WHERE id = ?', id);
    return row ? toSet(row) : null;
  }

  add(data: Omit<TabSet, 'id' | 'createdAt'>): string {
    const count = this.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM tab_sets')?.n ?? 0;
    if (count >= TAB_SET_LIMITS.sets) throw new Error(`You can keep up to ${TAB_SET_LIMITS.sets} saved sets. Delete some first.`);
    const id = randomUUID();
    this.db.run(
      'INSERT INTO tab_sets (id, profile_id, name, icon, color, theme_id, tabs, archived, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id,
      data.profileId,
      data.name.slice(0, 60) || 'Saved tabs',
      data.icon.slice(0, 40),
      data.color.slice(0, 32),
      data.themeId,
      JSON.stringify(cleanTabs(data.tabs)),
      data.archived ? 1 : 0,
      Date.now(),
    );
    return id;
  }

  rename(id: string, name: string): void {
    this.db.run('UPDATE tab_sets SET name = ? WHERE id = ?', name.slice(0, 60) || 'Saved tabs', id);
  }

  delete(id: string): void {
    this.db.run('DELETE FROM tab_sets WHERE id = ?', id);
  }
}

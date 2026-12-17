import { randomUUID } from 'node:crypto';
import type { BookmarkNode } from '@shared/types';
import type { AppDatabase } from '../db/database';

interface Row {
  id: string;
  parent_id: string | null;
  type: 'folder' | 'bookmark';
  title: string;
  url: string | null;
  position: number;
  created_at: number;
}

const toNode = (r: Row): BookmarkNode => ({
  id: r.id,
  parentId: r.parent_id,
  type: r.type,
  title: r.title,
  url: r.url,
  position: r.position,
  createdAt: r.created_at,
});

export const BOOKMARKS_BAR_ID = 'bar';
export const OTHER_BOOKMARKS_ID = 'other';

const isRoot = (id: string) => id === BOOKMARKS_BAR_ID || id === OTHER_BOOKMARKS_ID;

/**
 * Bookmarks of every profile live in one table. The two root folders are shared names
 * ("Bookmarks bar", "Other bookmarks"); everything inside them belongs to one profile, and
 * each method only sees and changes the profile it is given.
 */
export class BookmarkManager {
  constructor(private readonly db: AppDatabase) {
    this.ensureRoots();
  }

  private ensureRoots(): void {
    const now = Date.now();
    for (const [id, title, position] of [
      [BOOKMARKS_BAR_ID, 'Bookmarks bar', 0],
      [OTHER_BOOKMARKS_ID, 'Other bookmarks', 1],
    ] as const) {
      this.db.run(
        "INSERT OR IGNORE INTO bookmarks (id, parent_id, type, title, url, position, created_at) VALUES (?, NULL, 'folder', ?, NULL, ?, ?)",
        id,
        title,
        position,
        now,
      );
    }
  }

  list(profileId = 'default'): BookmarkNode[] {
    return this.db
      .all<Row>('SELECT * FROM bookmarks WHERE parent_id IS NULL OR profile_id = ? ORDER BY parent_id, position', profileId)
      .map(toNode);
  }

  get(id: string, profileId = 'default'): BookmarkNode | null {
    const row = this.db.get<Row>('SELECT * FROM bookmarks WHERE id = ? AND (parent_id IS NULL OR profile_id = ?)', id, profileId);
    return row ? toNode(row) : null;
  }

  findByUrl(url: string, profileId = 'default'): BookmarkNode | null {
    const row = this.db.get<Row>("SELECT * FROM bookmarks WHERE url = ? AND type = 'bookmark' AND profile_id = ? LIMIT 1", url, profileId);
    return row ? toNode(row) : null;
  }

  add(data: { parentId: string | null; title: string; url: string | null; type: 'folder' | 'bookmark' }, profileId = 'default'): string {
    const parentId = data.parentId ?? OTHER_BOOKMARKS_ID;
    const parent = this.get(parentId, profileId);
    if (!parent || parent.type !== 'folder') throw new Error('Parent folder not found');
    if (data.type === 'bookmark' && !data.url) throw new Error('A bookmark needs a URL');
    const id = randomUUID();
    const position =
      (this.db.get<{ p: number | null }>('SELECT MAX(position) AS p FROM bookmarks WHERE parent_id = ? AND profile_id = ?', parentId, profileId)?.p ??
        -1) + 1;
    this.db.run(
      'INSERT INTO bookmarks (id, profile_id, parent_id, type, title, url, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      id,
      profileId,
      parentId,
      data.type,
      data.title.slice(0, 500) || (data.url ?? 'Untitled'),
      data.type === 'bookmark' ? data.url : null,
      position,
      Date.now(),
    );
    return id;
  }

  update(id: string, patch: { title?: string; url?: string | null }, profileId = 'default'): void {
    const node = this.get(id, profileId);
    if (!node || isRoot(id)) return;
    this.db.run(
      'UPDATE bookmarks SET title = ?, url = ? WHERE id = ?',
      patch.title ?? node.title,
      node.type === 'bookmark' ? (patch.url ?? node.url) : null,
      id,
    );
  }

  remove(id: string, profileId = 'default'): void {
    if (isRoot(id)) throw new Error('Root folders cannot be removed');
    this.db.run('DELETE FROM bookmarks WHERE id = ? AND profile_id = ?', id, profileId);
  }

  private isDescendant(nodeId: string, possibleAncestor: string, profileId: string): boolean {
    let current = this.get(nodeId, profileId);
    while (current?.parentId) {
      if (current.parentId === possibleAncestor) return true;
      current = this.get(current.parentId, profileId);
    }
    return false;
  }

  move(id: string, parentId: string | null, position: number, profileId = 'default'): void {
    const node = this.get(id, profileId);
    const target = parentId ?? OTHER_BOOKMARKS_ID;
    if (!node || node.parentId === null) return;
    const folder = this.get(target, profileId);
    if (!folder || folder.type !== 'folder') throw new Error('Folder not found');
    if (target === id || this.isDescendant(target, id, profileId)) throw new Error('A folder cannot be moved into itself');
    this.db.transaction(() => {
      const siblings = this.db
        .all<Row>('SELECT * FROM bookmarks WHERE parent_id = ? AND id <> ? AND profile_id = ? ORDER BY position', target, id, profileId)
        .map((r) => r.id);
      const index = Math.max(0, Math.min(position, siblings.length));
      siblings.splice(index, 0, id);
      this.db.run('UPDATE bookmarks SET parent_id = ? WHERE id = ?', target, id);
      siblings.forEach((sid, i) => this.db.run('UPDATE bookmarks SET position = ? WHERE id = ?', i, sid));
    });
  }

  /** Adds the page to "Other bookmarks" or removes the existing bookmark. Returns the new state. */
  toggle(url: string, title: string, profileId = 'default'): boolean {
    const existing = this.findByUrl(url, profileId);
    if (existing) {
      this.remove(existing.id, profileId);
      return false;
    }
    this.add({ parentId: OTHER_BOOKMARKS_ID, title, url, type: 'bookmark' }, profileId);
    return true;
  }
}

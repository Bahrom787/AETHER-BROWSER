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

  list(): BookmarkNode[] {
    return this.db.all<Row>('SELECT * FROM bookmarks ORDER BY parent_id, position').map(toNode);
  }

  get(id: string): BookmarkNode | null {
    const row = this.db.get<Row>('SELECT * FROM bookmarks WHERE id = ?', id);
    return row ? toNode(row) : null;
  }

  findByUrl(url: string): BookmarkNode | null {
    const row = this.db.get<Row>("SELECT * FROM bookmarks WHERE url = ? AND type = 'bookmark' LIMIT 1", url);
    return row ? toNode(row) : null;
  }

  add(data: { parentId: string | null; title: string; url: string | null; type: 'folder' | 'bookmark' }): string {
    const parentId = data.parentId ?? OTHER_BOOKMARKS_ID;
    const parent = this.get(parentId);
    if (!parent || parent.type !== 'folder') throw new Error('Parent folder not found');
    if (data.type === 'bookmark' && !data.url) throw new Error('A bookmark needs a URL');
    const id = randomUUID();
    const position =
      (this.db.get<{ p: number | null }>('SELECT MAX(position) AS p FROM bookmarks WHERE parent_id = ?', parentId)?.p ?? -1) + 1;
    this.db.run(
      'INSERT INTO bookmarks (id, parent_id, type, title, url, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      id,
      parentId,
      data.type,
      data.title.slice(0, 500) || (data.url ?? 'Untitled'),
      data.type === 'bookmark' ? data.url : null,
      position,
      Date.now(),
    );
    return id;
  }

  update(id: string, patch: { title?: string; url?: string | null }): void {
    const node = this.get(id);
    if (!node) return;
    this.db.run(
      'UPDATE bookmarks SET title = ?, url = ? WHERE id = ?',
      patch.title ?? node.title,
      node.type === 'bookmark' ? (patch.url ?? node.url) : null,
      id,
    );
  }

  remove(id: string): void {
    if (id === BOOKMARKS_BAR_ID || id === OTHER_BOOKMARKS_ID) throw new Error('Root folders cannot be removed');
    this.db.run('DELETE FROM bookmarks WHERE id = ?', id);
  }

  private isDescendant(nodeId: string, possibleAncestor: string): boolean {
    let current = this.get(nodeId);
    while (current?.parentId) {
      if (current.parentId === possibleAncestor) return true;
      current = this.get(current.parentId);
    }
    return false;
  }

  move(id: string, parentId: string | null, position: number): void {
    const node = this.get(id);
    const target = parentId ?? OTHER_BOOKMARKS_ID;
    if (!node || node.parentId === null) return;
    if (target === id || this.isDescendant(target, id)) throw new Error('A folder cannot be moved into itself');
    this.db.transaction(() => {
      const siblings = this.db
        .all<Row>('SELECT * FROM bookmarks WHERE parent_id = ? AND id <> ? ORDER BY position', target, id)
        .map((r) => r.id);
      const index = Math.max(0, Math.min(position, siblings.length));
      siblings.splice(index, 0, id);
      this.db.run('UPDATE bookmarks SET parent_id = ? WHERE id = ?', target, id);
      siblings.forEach((sid, i) => this.db.run('UPDATE bookmarks SET position = ? WHERE id = ?', i, sid));
    });
  }

  /** Adds the page to "Other bookmarks" or removes the existing bookmark. Returns the new state. */
  toggle(url: string, title: string): boolean {
    const existing = this.findByUrl(url);
    if (existing) {
      this.remove(existing.id);
      return false;
    }
    this.add({ parentId: OTHER_BOOKMARKS_ID, title, url, type: 'bookmark' });
    return true;
  }
}

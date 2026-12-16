import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppDatabase } from '../../src/main/db/database';
import { BookmarkManager, BOOKMARKS_BAR_ID } from '../../src/main/managers/bookmark-manager';
import { HistoryManager } from '../../src/main/managers/history-manager';
import { PermissionStore } from '../../src/main/managers/permission-store';

let db: AppDatabase;
beforeEach(() => {
  db = new AppDatabase(':memory:');
});
afterEach(() => db.close());

describe('history', () => {
  it('records visits and counts repeats', () => {
    const h = new HistoryManager(db);
    h.recordVisit('https://a.com/', 'A', 1000);
    h.recordVisit('https://a.com/', 'A', 2000);
    h.recordVisit('https://b.com/', 'B', 3000);
    expect(h.recent(10).map((e) => e.url)).toEqual(['https://b.com/', 'https://a.com/']);
    expect(h.query('a.com', 10, 0)[0]!.visitCount).toBe(2);
  });
  it('does not record internal pages', () => {
    const h = new HistoryManager(db);
    h.recordVisit('aether://settings/', 'Settings');
    expect(h.recent(10)).toHaveLength(0);
  });
  it('clears a time range', () => {
    const h = new HistoryManager(db);
    h.recordVisit('https://old.com/', 'Old', 1000);
    h.recordVisit('https://new.com/', 'New', Date.now());
    h.clear(Date.now() - 60_000);
    expect(h.recent(10).map((e) => e.url)).toEqual(['https://old.com/']);
    h.clear(null);
    expect(h.recent(10)).toHaveLength(0);
  });
  it('treats search text literally', () => {
    const h = new HistoryManager(db);
    h.recordVisit('https://a.com/', '100% real');
    expect(h.query('%', 10, 0)).toHaveLength(1);
    expect(h.query("' OR 1=1 --", 10, 0)).toHaveLength(0);
  });
});

describe('bookmarks', () => {
  it('adds, finds, moves and removes bookmarks and folders', () => {
    const b = new BookmarkManager(db);
    const folder = b.add({ parentId: BOOKMARKS_BAR_ID, title: 'Docs', url: null, type: 'folder' });
    const bm = b.add({ parentId: folder, title: 'MDN', url: 'https://developer.mozilla.org/', type: 'bookmark' });
    expect(b.findByUrl('https://developer.mozilla.org/')?.id).toBe(bm);
    b.move(bm, BOOKMARKS_BAR_ID, 0);
    expect(b.get(bm)?.parentId).toBe(BOOKMARKS_BAR_ID);
    b.remove(folder);
    expect(b.get(folder)).toBeNull();
    expect(b.get(bm)).not.toBeNull();
  });
  it('removes a folder with its contents', () => {
    const b = new BookmarkManager(db);
    const folder = b.add({ parentId: BOOKMARKS_BAR_ID, title: 'F', url: null, type: 'folder' });
    const inner = b.add({ parentId: folder, title: 'X', url: 'https://x.com/', type: 'bookmark' });
    b.remove(folder);
    expect(b.get(inner)).toBeNull();
  });
  it('toggles the star', () => {
    const b = new BookmarkManager(db);
    expect(b.toggle('https://x.com/', 'X')).toBe(true);
    expect(b.toggle('https://x.com/', 'X')).toBe(false);
  });
  it('refuses to move a folder into itself', () => {
    const b = new BookmarkManager(db);
    const a = b.add({ parentId: BOOKMARKS_BAR_ID, title: 'A', url: null, type: 'folder' });
    const child = b.add({ parentId: a, title: 'B', url: null, type: 'folder' });
    expect(() => b.move(a, child, 0)).toThrow();
  });
});

describe('permissions', () => {
  it('remembers decisions per origin', () => {
    const p = new PermissionStore(db);
    expect(p.get('https://a.com', 'media')).toBe('ask');
    p.set('https://a.com', 'media', 'allow');
    expect(p.get('https://a.com', 'media')).toBe('allow');
    expect(p.get('https://b.com', 'media')).toBe('ask');
    p.clear('https://a.com');
    expect(p.get('https://a.com', 'media')).toBe('ask');
  });
});

describe('database', () => {
  it('ignores writes after closing', () => {
    const local = new AppDatabase(':memory:');
    local.close();
    expect(() => local.setJson('k', 1)).not.toThrow();
  });
});

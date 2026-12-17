import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppDatabase, SCHEMA_VERSION } from '../../src/main/db/database';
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
    h.recordVisit('https://a.com/', 'A', 'default', 1000);
    h.recordVisit('https://a.com/', 'A', 'default', 2000);
    h.recordVisit('https://b.com/', 'B', 'default', 3000);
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
    h.recordVisit('https://old.com/', 'Old', 'default', 1000);
    h.recordVisit('https://new.com/', 'New', 'default', Date.now());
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

describe('profile isolation', () => {
  it('keeps history and address bar suggestions apart', () => {
    const h = new HistoryManager(db);
    h.recordVisit('https://work.example/', 'Work', 'work', 1000);
    h.recordVisit('https://home.example/', 'Home', 'default', 2000);
    expect(h.recent(10, 'default').map((e) => e.url)).toEqual(['https://home.example/']);
    expect(h.recent(10, 'work').map((e) => e.url)).toEqual(['https://work.example/']);
    expect(h.suggest('work', 6, 'default')).toHaveLength(0);
    expect(h.suggest('work', 6, 'work')).toHaveLength(1);
    expect(h.topSites(8, 'default').map((e) => e.url)).toEqual(['https://home.example/']);
  });
  it('lets two profiles visit the same URL separately', () => {
    const h = new HistoryManager(db);
    h.recordVisit('https://same.example/', 'S', 'default', 1000);
    h.recordVisit('https://same.example/', 'S', 'work', 2000);
    h.recordVisit('https://same.example/', 'S', 'work', 3000);
    expect(h.query('same', 10, 0, 'default')[0]?.visitCount).toBe(1);
    expect(h.query('same', 10, 0, 'work')[0]?.visitCount).toBe(2);
  });
  it('clears and deletes only the given profile', () => {
    const h = new HistoryManager(db);
    h.recordVisit('https://a.example/', 'A', 'default', 1000);
    h.recordVisit('https://b.example/', 'B', 'work', 1000);
    const workId = h.recent(1, 'work')[0]!.id;
    h.delete(workId, 'default');
    expect(h.recent(10, 'work')).toHaveLength(1);
    h.clear(null, 'work');
    expect(h.recent(10, 'work')).toHaveLength(0);
    expect(h.recent(10, 'default')).toHaveLength(1);
    h.clear(null, null);
    expect(h.recent(10, 'default')).toHaveLength(0);
  });
  it('filters history by date', () => {
    const h = new HistoryManager(db);
    h.recordVisit('https://a.example/', 'A', 'default', 1000);
    h.recordVisit('https://b.example/', 'B', 'default', 5000);
    expect(h.query('', 10, 0, 'default', { from: 2000, to: 6000 }).map((e) => e.url)).toEqual(['https://b.example/']);
    expect(h.query('example', 10, 0, 'default', { to: 2000 }).map((e) => e.url)).toEqual(['https://a.example/']);
  });
  it('keeps site permissions per profile', () => {
    const p = new PermissionStore(db);
    p.set('https://meet.example', 'media', 'allow', 'work');
    expect(p.get('https://meet.example', 'media', 'work')).toBe('allow');
    expect(p.get('https://meet.example', 'media', 'default')).toBe('ask');
    expect(p.list('default')).toHaveLength(0);
    p.clear(null, 'default');
    expect(p.get('https://meet.example', 'media', 'work')).toBe('allow');
  });
  it('keeps bookmarks per profile under the shared root folders', () => {
    const b = new BookmarkManager(db);
    const work = b.add({ parentId: BOOKMARKS_BAR_ID, title: 'Jira', url: 'https://jira.example/', type: 'bookmark' }, 'work');
    expect(b.findByUrl('https://jira.example/', 'default')).toBeNull();
    expect(b.findByUrl('https://jira.example/', 'work')?.id).toBe(work);
    expect(b.list('default').filter((n) => n.type === 'bookmark')).toHaveLength(0);
    expect(b.list('work').filter((n) => n.type === 'bookmark')).toHaveLength(1);
    // Another profile can neither see, move nor delete it.
    expect(b.get(work, 'default')).toBeNull();
    b.remove(work, 'default');
    b.update(work, { title: 'X' }, 'default');
    expect(b.get(work, 'work')?.title).toBe('Jira');
    expect(b.toggle('https://jira.example/', 'Jira', 'default')).toBe(true);
    expect(b.list('work').filter((n) => n.type === 'bookmark')).toHaveLength(1);
  });
});

describe('schema upgrade from version 1', () => {
  it('keeps existing data, gives it to the default profile and leaves a backup', () => {
    const dir = mkdtempSync(join(tmpdir(), 'aether-db-'));
    const path = join(dir, 'aether.db');
    try {
      // A database exactly as version 0.1.0 created it.
      const old = new DatabaseSync(path);
      old.exec(`CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE history (id INTEGER PRIMARY KEY AUTOINCREMENT, url TEXT NOT NULL UNIQUE, title TEXT NOT NULL DEFAULT '', visit_count INTEGER NOT NULL DEFAULT 1, last_visit INTEGER NOT NULL);
        CREATE INDEX history_last_visit ON history(last_visit DESC);
        CREATE TABLE visits (id INTEGER PRIMARY KEY AUTOINCREMENT, history_id INTEGER NOT NULL REFERENCES history(id) ON DELETE CASCADE, visited_at INTEGER NOT NULL);
        CREATE INDEX visits_time ON visits(visited_at DESC);
        CREATE TABLE bookmarks (id TEXT PRIMARY KEY, parent_id TEXT REFERENCES bookmarks(id) ON DELETE CASCADE, type TEXT NOT NULL CHECK (type IN ('folder', 'bookmark')), title TEXT NOT NULL, url TEXT, position INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
        CREATE TABLE permissions (origin TEXT NOT NULL, permission TEXT NOT NULL, decision TEXT NOT NULL CHECK (decision IN ('allow', 'deny', 'ask')), updated_at INTEGER NOT NULL, PRIMARY KEY (origin, permission));
        CREATE TABLE downloads (id TEXT PRIMARY KEY, data TEXT NOT NULL, started_at INTEGER NOT NULL);
        INSERT INTO kv VALUES ('settings', '{"x":1}');
        INSERT INTO history (url, title, visit_count, last_visit) VALUES ('https://kept.example/', 'Kept', 3, 4000);
        INSERT INTO visits (history_id, visited_at) VALUES (1, 2000), (1, 3000), (1, 4000);
        INSERT INTO bookmarks VALUES ('bar', NULL, 'folder', 'Bookmarks bar', NULL, 0, 1), ('other', NULL, 'folder', 'Other bookmarks', NULL, 1, 1);
        INSERT INTO bookmarks VALUES ('b1', 'bar', 'bookmark', 'Docs', 'https://docs.example/', 0, 2);
        INSERT INTO permissions VALUES ('https://cam.example', 'media:video', 'allow', 5);
        PRAGMA user_version = 1;`);
      old.close();

      const upgraded = new AppDatabase(path);
      expect(upgraded.version).toBe(SCHEMA_VERSION);
      expect(upgraded.backupPath).toBe(`${path}.backup-v1`);
      expect(existsSync(`${path}.backup-v1`)).toBe(true);
      const h = new HistoryManager(upgraded);
      expect(h.recent(10, 'default')).toMatchObject([{ url: 'https://kept.example/', title: 'Kept', visitCount: 3 }]);
      h.clear(3500, 'default');
      expect(h.recent(10, 'default')[0]?.visitCount).toBe(2);
      expect(new BookmarkManager(upgraded).findByUrl('https://docs.example/', 'default')?.parentId).toBe('bar');
      expect(new PermissionStore(upgraded).get('https://cam.example', 'media:video', 'default')).toBe('allow');
      expect(upgraded.getJson('settings')).toEqual({ x: 1 });
      upgraded.close();

      // Opening again does nothing more and does not overwrite the backup.
      const again = new AppDatabase(path);
      expect(again.backupPath).toBeNull();
      again.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it('refuses a database from a newer version instead of changing it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'aether-db-'));
    const path = join(dir, 'aether.db');
    try {
      const future = new DatabaseSync(path);
      future.exec(`PRAGMA user_version = ${SCHEMA_VERSION + 5}`);
      future.close();
      expect(() => new AppDatabase(path)).toThrow(/newer version/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('database', () => {
  it('ignores writes after closing', () => {
    const local = new AppDatabase(':memory:');
    local.close();
    expect(() => local.setJson('k', 1)).not.toThrow();
  });
});

/**
 * Local database on top of Node's built-in SQLite (node:sqlite, bundled with Electron's Node).
 * No native add-on is needed, so the same build works on Windows, macOS, x64 and ARM64.
 */
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

const MIGRATIONS: string[] = [
  `CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS history (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     url TEXT NOT NULL UNIQUE,
     title TEXT NOT NULL DEFAULT '',
     visit_count INTEGER NOT NULL DEFAULT 1,
     last_visit INTEGER NOT NULL
   );
   CREATE INDEX IF NOT EXISTS history_last_visit ON history(last_visit DESC);
   CREATE TABLE IF NOT EXISTS visits (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     history_id INTEGER NOT NULL REFERENCES history(id) ON DELETE CASCADE,
     visited_at INTEGER NOT NULL
   );
   CREATE INDEX IF NOT EXISTS visits_time ON visits(visited_at DESC);
   CREATE TABLE IF NOT EXISTS bookmarks (
     id TEXT PRIMARY KEY,
     parent_id TEXT REFERENCES bookmarks(id) ON DELETE CASCADE,
     type TEXT NOT NULL CHECK (type IN ('folder', 'bookmark')),
     title TEXT NOT NULL,
     url TEXT,
     position INTEGER NOT NULL DEFAULT 0,
     created_at INTEGER NOT NULL
   );
   CREATE INDEX IF NOT EXISTS bookmarks_parent ON bookmarks(parent_id, position);
   CREATE INDEX IF NOT EXISTS bookmarks_url ON bookmarks(url);
   CREATE TABLE IF NOT EXISTS permissions (
     origin TEXT NOT NULL,
     permission TEXT NOT NULL,
     decision TEXT NOT NULL CHECK (decision IN ('allow', 'deny', 'ask')),
     updated_at INTEGER NOT NULL,
     PRIMARY KEY (origin, permission)
   );
   CREATE TABLE IF NOT EXISTS downloads (
     id TEXT PRIMARY KEY,
     data TEXT NOT NULL,
     started_at INTEGER NOT NULL
   );`,
  // v2: profile isolation. History, address-bar suggestions, site permissions and bookmarks
  // belong to one profile. Everything recorded before belonged to no profile in particular;
  // it is kept and given to the default profile, which every older install had.
  `CREATE TABLE history_v2 (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     profile_id TEXT NOT NULL DEFAULT 'default',
     url TEXT NOT NULL,
     title TEXT NOT NULL DEFAULT '',
     visit_count INTEGER NOT NULL DEFAULT 1,
     last_visit INTEGER NOT NULL,
     UNIQUE (profile_id, url)
   );
   INSERT INTO history_v2 (id, profile_id, url, title, visit_count, last_visit)
     SELECT id, 'default', url, title, visit_count, last_visit FROM history;
   CREATE TABLE visits_v2 (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     history_id INTEGER NOT NULL REFERENCES history_v2(id) ON DELETE CASCADE,
     visited_at INTEGER NOT NULL
   );
   INSERT INTO visits_v2 (id, history_id, visited_at) SELECT id, history_id, visited_at FROM visits WHERE history_id IN (SELECT id FROM history_v2);
   DROP TABLE visits;
   DROP TABLE history;
   ALTER TABLE history_v2 RENAME TO history;
   ALTER TABLE visits_v2 RENAME TO visits;
   CREATE INDEX history_profile_last_visit ON history(profile_id, last_visit DESC);
   CREATE INDEX visits_time ON visits(visited_at DESC);
   CREATE INDEX visits_history ON visits(history_id);

   CREATE TABLE permissions_v2 (
     profile_id TEXT NOT NULL DEFAULT 'default',
     origin TEXT NOT NULL,
     permission TEXT NOT NULL,
     decision TEXT NOT NULL CHECK (decision IN ('allow', 'deny', 'ask')),
     updated_at INTEGER NOT NULL,
     PRIMARY KEY (profile_id, origin, permission)
   );
   INSERT INTO permissions_v2 (profile_id, origin, permission, decision, updated_at)
     SELECT 'default', origin, permission, decision, updated_at FROM permissions;
   DROP TABLE permissions;
   ALTER TABLE permissions_v2 RENAME TO permissions;

   ALTER TABLE bookmarks ADD COLUMN profile_id TEXT;
   UPDATE bookmarks SET profile_id = 'default' WHERE parent_id IS NOT NULL;
   CREATE INDEX bookmarks_profile_url ON bookmarks(profile_id, url);`,
  // v3: saved AI chats, per profile.
  `CREATE TABLE ai_folders (
     id TEXT PRIMARY KEY,
     profile_id TEXT NOT NULL,
     name TEXT NOT NULL,
     position INTEGER NOT NULL DEFAULT 0,
     created_at INTEGER NOT NULL
   );
   CREATE TABLE ai_chats (
     id TEXT PRIMARY KEY,
     profile_id TEXT NOT NULL,
     title TEXT NOT NULL,
     folder_id TEXT REFERENCES ai_folders(id) ON DELETE SET NULL,
     pinned INTEGER NOT NULL DEFAULT 0,
     mode TEXT NOT NULL DEFAULT 'general',
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL
   );
   CREATE INDEX ai_chats_profile_updated ON ai_chats(profile_id, updated_at DESC);
   CREATE TABLE ai_messages (
     chat_id TEXT NOT NULL REFERENCES ai_chats(id) ON DELETE CASCADE,
     position INTEGER NOT NULL,
     id TEXT NOT NULL,
     role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
     content TEXT NOT NULL,
     data TEXT NOT NULL DEFAULT '{}',
     created_at INTEGER NOT NULL,
     PRIMARY KEY (chat_id, position)
   );`,
  // v4: articles saved from reader mode for offline reading, per profile.
  `CREATE TABLE reader_articles (
     id TEXT PRIMARY KEY,
     profile_id TEXT NOT NULL,
     url TEXT NOT NULL,
     title TEXT NOT NULL,
     site_name TEXT,
     excerpt TEXT,
     data TEXT NOT NULL,
     notes TEXT NOT NULL DEFAULT '',
     saved_at INTEGER NOT NULL,
     created_at INTEGER NOT NULL
   );
   CREATE INDEX reader_articles_profile ON reader_articles(profile_id, saved_at DESC);
   CREATE INDEX reader_articles_url ON reader_articles(profile_id, url);`,
  // v5: bookmark tags and favorites; saved tab sets (spaces archived or saved for later).
  `ALTER TABLE bookmarks ADD COLUMN tags TEXT NOT NULL DEFAULT '';
   ALTER TABLE bookmarks ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0;
   CREATE TABLE tab_sets (
     id TEXT PRIMARY KEY,
     profile_id TEXT NOT NULL,
     name TEXT NOT NULL,
     icon TEXT NOT NULL DEFAULT '',
     color TEXT NOT NULL DEFAULT '',
     theme_id TEXT,
     tabs TEXT NOT NULL,
     archived INTEGER NOT NULL DEFAULT 0,
     created_at INTEGER NOT NULL
   );
   CREATE INDEX tab_sets_profile ON tab_sets(profile_id, created_at DESC);`,
];

/** Newest schema version this build knows. */
export const SCHEMA_VERSION = MIGRATIONS.length;

export class AppDatabase {
  readonly db: DatabaseSync;
  private closed = false;

  /** Path of the copy made before the last schema upgrade, if one was made. */
  backupPath: string | null = null;

  constructor(private readonly path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000;');
    this.migrate();
    this.db.exec('PRAGMA foreign_keys = ON;');
  }

  get version(): number {
    return Number((this.db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version);
  }

  private migrate(): void {
    const current = this.version;
    if (current > MIGRATIONS.length) {
      // Written by a newer Aether. Do not touch it: an older build could damage it.
      throw new Error(`The profile database is from a newer version of Aether (schema ${current}).`);
    }
    if (current > 0 && current < MIGRATIONS.length && this.path !== ':memory:') {
      // Keep a copy of the data as it was before the upgrade, next to the database.
      const target = `${this.path}.backup-v${current}`;
      try {
        this.db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
        this.backupPath = target;
      } catch {
        /* an existing backup from an earlier attempt is kept as it is */
      }
    }
    // Table rebuilds need foreign keys off (SQLite's documented procedure); they are turned on
    // again after the upgrade and checked before it is committed.
    this.db.exec('PRAGMA foreign_keys = OFF;');
    for (let version = current; version < MIGRATIONS.length; version++) {
      this.db.exec('BEGIN');
      try {
        this.db.exec(MIGRATIONS[version] as string);
        const broken = this.db.prepare('PRAGMA foreign_key_check').all();
        if (broken.length) throw new Error(`Database upgrade left ${broken.length} broken references`);
        this.db.exec(`PRAGMA user_version = ${version + 1}`);
        this.db.exec('COMMIT');
      } catch (error) {
        this.db.exec('ROLLBACK');
        throw error;
      }
    }
  }

  all<T>(sql: string, ...params: SQLInputValue[]): T[] {
    if (this.closed) return [];
    return this.db.prepare(sql).all(...params) as T[];
  }

  get<T>(sql: string, ...params: SQLInputValue[]): T | undefined {
    if (this.closed) return undefined;
    return this.db.prepare(sql).get(...params) as T | undefined;
  }

  run(sql: string, ...params: SQLInputValue[]): { changes: number; lastInsertRowid: number } {
    // Late writes during shutdown (a window saving its size, say) are dropped, not fatal.
    if (this.closed) return { changes: 0, lastInsertRowid: 0 };
    const result = this.db.prepare(sql).run(...params);
    return { changes: Number(result.changes), lastInsertRowid: Number(result.lastInsertRowid) };
  }

  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  getJson<T>(key: string): T | null {
    const row = this.get<{ value: string }>('SELECT value FROM kv WHERE key = ?', key);
    if (!row) return null;
    try {
      return JSON.parse(row.value) as T;
    } catch {
      return null;
    }
  }

  setJson(key: string, value: unknown): void {
    this.run(
      'INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      key,
      JSON.stringify(value),
    );
  }

  get isOpen(): boolean {
    return !this.closed;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.db.close();
  }
}

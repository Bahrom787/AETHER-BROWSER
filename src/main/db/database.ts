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
];

export class AppDatabase {
  readonly db: DatabaseSync;
  private closed = false;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
    this.migrate();
  }

  private migrate(): void {
    const current = Number((this.db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version);
    for (let version = current; version < MIGRATIONS.length; version++) {
      this.db.exec('BEGIN');
      try {
        this.db.exec(MIGRATIONS[version] as string);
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

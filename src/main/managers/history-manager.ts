import type { HistoryEntry } from '@shared/types';
import type { AppDatabase } from '../db/database';

interface Row {
  id: number;
  url: string;
  title: string;
  visit_count: number;
  last_visit: number;
}

const toEntry = (r: Row): HistoryEntry => ({
  id: r.id,
  url: r.url,
  title: r.title,
  visitCount: r.visit_count,
  visitedAt: r.last_visit,
});

/** Records which pages were visited. Internal pages and non-web URLs are never stored. */
export class HistoryManager {
  constructor(private readonly db: AppDatabase) {}

  static isRecordable(url: string): boolean {
    return /^https?:\/\//i.test(url) || /^file:\/\//i.test(url);
  }

  recordVisit(url: string, title: string, at = Date.now()): void {
    if (!HistoryManager.isRecordable(url)) return;
    this.db.transaction(() => {
      const existing = this.db.get<{ id: number }>('SELECT id FROM history WHERE url = ?', url);
      let id: number;
      if (existing) {
        id = existing.id;
        this.db.run(
          'UPDATE history SET visit_count = visit_count + 1, last_visit = ?, title = CASE WHEN ? <> \'\' THEN ? ELSE title END WHERE id = ?',
          at,
          title,
          title,
          id,
        );
      } else {
        id = this.db.run('INSERT INTO history (url, title, visit_count, last_visit) VALUES (?, ?, 1, ?)', url, title, at).lastInsertRowid;
      }
      this.db.run('INSERT INTO visits (history_id, visited_at) VALUES (?, ?)', id, at);
    });
  }

  updateTitle(url: string, title: string): void {
    if (!title || !HistoryManager.isRecordable(url)) return;
    this.db.run('UPDATE history SET title = ? WHERE url = ?', title, url);
  }

  query(text: string, limit = 50, offset = 0): HistoryEntry[] {
    const q = text.trim();
    if (!q) {
      return this.db.all<Row>('SELECT * FROM history ORDER BY last_visit DESC LIMIT ? OFFSET ?', limit, offset).map(toEntry);
    }
    const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    return this.db
      .all<Row>(
        "SELECT * FROM history WHERE url LIKE ? ESCAPE '\\' OR title LIKE ? ESCAPE '\\' ORDER BY visit_count * 2 + (last_visit / 86400000.0) DESC LIMIT ? OFFSET ?",
        like,
        like,
        limit,
        offset,
      )
      .map(toEntry);
  }

  recent(limit = 20): HistoryEntry[] {
    return this.query('', limit, 0);
  }

  topSites(limit = 8): HistoryEntry[] {
    return this.db.all<Row>('SELECT * FROM history ORDER BY visit_count DESC, last_visit DESC LIMIT ?', limit).map(toEntry);
  }

  /** Address bar suggestions: prefix matches on the host first, then anything containing the text. */
  suggest(text: string, limit = 6): HistoryEntry[] {
    const q = text.trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, '');
    if (!q) return [];
    const escaped = q.replace(/[\\%_]/g, (m) => `\\${m}`);
    const rows = this.db.all<Row & { rank: number }>(
      `SELECT *, CASE
          WHEN url LIKE ? ESCAPE '\\' OR url LIKE ? ESCAPE '\\' OR url LIKE ? ESCAPE '\\' THEN 3
          WHEN title LIKE ? ESCAPE '\\' THEN 2
          ELSE 1 END AS rank
       FROM history
       WHERE url LIKE ? ESCAPE '\\' OR title LIKE ? ESCAPE '\\'
       ORDER BY rank DESC, visit_count DESC, last_visit DESC LIMIT ?`,
      `https://${escaped}%`,
      `https://www.${escaped}%`,
      `http://${escaped}%`,
      `${escaped}%`,
      `%${escaped}%`,
      `%${escaped}%`,
      limit,
    );
    return rows.map(toEntry);
  }

  delete(id: number): void {
    this.db.run('DELETE FROM history WHERE id = ?', id);
  }

  /** Clears everything visited since the given time, or all history when null. */
  clear(sinceMs: number | null): void {
    if (sinceMs === null) {
      this.db.transaction(() => {
        this.db.run('DELETE FROM visits');
        this.db.run('DELETE FROM history');
      });
      return;
    }
    this.db.transaction(() => {
      this.db.run('DELETE FROM visits WHERE visited_at >= ?', sinceMs);
      // Entries without any remaining visit disappear; others fall back to their last older visit.
      this.db.run('DELETE FROM history WHERE id NOT IN (SELECT DISTINCT history_id FROM visits)');
      this.db.run(
        'UPDATE history SET last_visit = (SELECT MAX(visited_at) FROM visits WHERE visits.history_id = history.id), visit_count = (SELECT COUNT(*) FROM visits WHERE visits.history_id = history.id)',
      );
    });
  }
}

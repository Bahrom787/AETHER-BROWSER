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

export const DEFAULT_PROFILE_ID = 'default';

/**
 * Records which pages were visited, separately for each profile. Internal pages and non-web
 * URLs are never stored. Every read and write names its profile, so one profile's history
 * never shows up in another's address bar, history page or new tab page.
 */
export class HistoryManager {
  constructor(private readonly db: AppDatabase) {}

  static isRecordable(url: string): boolean {
    return /^https?:\/\//i.test(url) || /^file:\/\//i.test(url);
  }

  recordVisit(url: string, title: string, profileId: string = DEFAULT_PROFILE_ID, at = Date.now()): void {
    if (!HistoryManager.isRecordable(url)) return;
    this.db.transaction(() => {
      const existing = this.db.get<{ id: number }>('SELECT id FROM history WHERE profile_id = ? AND url = ?', profileId, url);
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
        id = this.db.run(
          'INSERT INTO history (profile_id, url, title, visit_count, last_visit) VALUES (?, ?, ?, 1, ?)',
          profileId,
          url,
          title,
          at,
        ).lastInsertRowid;
      }
      this.db.run('INSERT INTO visits (history_id, visited_at) VALUES (?, ?)', id, at);
    });
  }

  updateTitle(url: string, title: string, profileId: string = DEFAULT_PROFILE_ID): void {
    if (!title || !HistoryManager.isRecordable(url)) return;
    this.db.run('UPDATE history SET title = ? WHERE profile_id = ? AND url = ?', title, profileId, url);
  }

  /**
   * Searches a profile's history. Optional time range (inclusive, in ms) filters by the last
   * visit, for the history page's date filter.
   */
  query(
    text: string,
    limit = 50,
    offset = 0,
    profileId: string = DEFAULT_PROFILE_ID,
    range: { from?: number | null; to?: number | null } = {},
  ): HistoryEntry[] {
    const q = text.trim();
    const from = range.from ?? 0;
    const to = range.to ?? Number.MAX_SAFE_INTEGER;
    if (!q) {
      return this.db
        .all<Row>(
          'SELECT * FROM history WHERE profile_id = ? AND last_visit BETWEEN ? AND ? ORDER BY last_visit DESC LIMIT ? OFFSET ?',
          profileId,
          from,
          to,
          limit,
          offset,
        )
        .map(toEntry);
    }
    const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    return this.db
      .all<Row>(
        "SELECT * FROM history WHERE profile_id = ? AND last_visit BETWEEN ? AND ? AND (url LIKE ? ESCAPE '\\' OR title LIKE ? ESCAPE '\\') ORDER BY visit_count * 2 + (last_visit / 86400000.0) DESC LIMIT ? OFFSET ?",
        profileId,
        from,
        to,
        like,
        like,
        limit,
        offset,
      )
      .map(toEntry);
  }

  recent(limit = 20, profileId: string = DEFAULT_PROFILE_ID): HistoryEntry[] {
    return this.query('', limit, 0, profileId);
  }

  topSites(limit = 8, profileId: string = DEFAULT_PROFILE_ID): HistoryEntry[] {
    return this.db
      .all<Row>('SELECT * FROM history WHERE profile_id = ? ORDER BY visit_count DESC, last_visit DESC LIMIT ?', profileId, limit)
      .map(toEntry);
  }

  /** Address bar suggestions: prefix matches on the host first, then anything containing the text. */
  suggest(text: string, limit = 6, profileId: string = DEFAULT_PROFILE_ID): HistoryEntry[] {
    const q = text.trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, '');
    if (!q) return [];
    const escaped = q.replace(/[\\%_]/g, (m) => `\\${m}`);
    const rows = this.db.all<Row & { rank: number }>(
      `SELECT *, CASE
          WHEN url LIKE ? ESCAPE '\\' OR url LIKE ? ESCAPE '\\' OR url LIKE ? ESCAPE '\\' THEN 3
          WHEN title LIKE ? ESCAPE '\\' THEN 2
          ELSE 1 END AS rank
       FROM history
       WHERE profile_id = ? AND (url LIKE ? ESCAPE '\\' OR title LIKE ? ESCAPE '\\')
       ORDER BY rank DESC, visit_count DESC, last_visit DESC LIMIT ?`,
      `https://${escaped}%`,
      `https://www.${escaped}%`,
      `http://${escaped}%`,
      `${escaped}%`,
      profileId,
      `%${escaped}%`,
      `%${escaped}%`,
      limit,
    );
    return rows.map(toEntry);
  }

  delete(id: number, profileId: string = DEFAULT_PROFILE_ID): void {
    this.db.run('DELETE FROM history WHERE id = ? AND profile_id = ?', id, profileId);
  }

  /**
   * Clears a profile's history visited since the given time, or all of it when null.
   * With profileId null every profile is cleared (used by "clear on exit").
   */
  clear(sinceMs: number | null, profileId: string | null = DEFAULT_PROFILE_ID): void {
    const scope = profileId === null ? '' : ' AND profile_id = ?';
    const scopeArgs = profileId === null ? [] : [profileId];
    const since = sinceMs ?? 0;
    this.db.transaction(() => {
      this.db.run(
        `DELETE FROM visits WHERE visited_at >= ? AND history_id IN (SELECT id FROM history WHERE 1 = 1${scope})`,
        since,
        ...scopeArgs,
      );
      // Entries without any remaining visit disappear; others fall back to their last older visit.
      this.db.run(`DELETE FROM history WHERE id NOT IN (SELECT DISTINCT history_id FROM visits)${scope}`, ...scopeArgs);
      this.db.run(
        `UPDATE history SET last_visit = (SELECT MAX(visited_at) FROM visits WHERE visits.history_id = history.id), visit_count = (SELECT COUNT(*) FROM visits WHERE visits.history_id = history.id) WHERE 1 = 1${scope}`,
        ...scopeArgs,
      );
    });
  }

  /** Visits per day for a profile (local midnight keys are made by the caller). */
  visitsBetween(from: number, to: number, profileId: string = DEFAULT_PROFILE_ID): { url: string; title: string; visitedAt: number }[] {
    return this.db.all<{ url: string; title: string; visitedAt: number }>(
      `SELECT h.url AS url, h.title AS title, v.visited_at AS visitedAt FROM visits v JOIN history h ON h.id = v.history_id
       WHERE h.profile_id = ? AND v.visited_at BETWEEN ? AND ? ORDER BY v.visited_at DESC LIMIT 2000`,
      profileId,
      from,
      to,
    );
  }
}

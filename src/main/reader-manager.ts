/**
 * Reader mode. Articles opened in the reader are kept in memory (the last 30); articles the
 * user saves for offline reading go to the profile database with their notes. Every method
 * takes the profile it may read or change.
 */
import { randomUUID } from 'node:crypto';
import {
  READER_LIMITS,
  articleText,
  cleanNodes,
  countWords,
  type ReaderArticle,
  type ReaderArticleSummary,
  type ReaderNode,
} from '@shared/reader';
import type { AppDatabase } from './db/database';
import type { ExtractResult } from './reader-extract';

const MEMORY_LIMIT = 30;

interface Row {
  id: string;
  url: string;
  title: string;
  site_name: string | null;
  excerpt: string | null;
  data: string;
  notes: string;
  saved_at: number;
  created_at: number;
}

const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

export class ReaderManager {
  /** profileId -> id -> article */
  private readonly memory = new Map<string, Map<string, ReaderArticle>>();

  constructor(private readonly db: AppDatabase) {}

  /** Turns an extraction result into an article and keeps it in memory. */
  add(profileId: string, url: string, result: ExtractResult): ReaderArticle | null {
    if (!result.found) return null;
    const { content, headings } = cleanNodes(result.nodes);
    const words = countWords(content);
    if (!words) return null;
    const existing = this.findSaved(profileId, url);
    const article: ReaderArticle = {
      id: existing?.id ?? randomUUID(),
      url,
      title: str(result.title, 500) ?? url,
      byline: str(result.byline, 300),
      siteName: str(result.siteName, 200),
      lang: str(result.lang, 35),
      dir: result.dir === 'rtl' ? 'rtl' : result.dir === 'ltr' ? 'ltr' : null,
      excerpt: str(result.excerpt, 1000),
      publishedTime: str(result.publishedTime, 60),
      content,
      headings,
      words,
      minutes: Math.max(1, Math.round(words / 230)),
      noArchive: !!result.noArchive,
      saved: !!existing,
      savedAt: existing?.savedAt ?? null,
      notes: existing?.notes ?? '',
      createdAt: Date.now(),
    };
    this.remember(profileId, article);
    // A saved copy is refreshed with what the page shows now.
    if (existing && !article.noArchive) this.write(profileId, article);
    return article;
  }

  get(profileId: string, id: string): ReaderArticle | null {
    return this.memory.get(profileId)?.get(id) ?? this.loadSaved(profileId, id);
  }

  /** Plain text for the assistant. */
  text(profileId: string, id: string): { title: string; url: string; text: string } | null {
    const a = this.get(profileId, id);
    return a ? { title: a.title, url: a.url, text: articleText(a.content) } : null;
  }

  setSaved(profileId: string, id: string, saved: boolean): ReaderArticle {
    const article = this.get(profileId, id);
    if (!article) throw new Error('This article is no longer open. Open it in the reader again.');
    if (saved) {
      if (article.noArchive) throw new Error('This site asks browsers not to keep copies of its pages, so it cannot be saved for offline reading.');
      article.saved = true;
      article.savedAt = article.savedAt ?? Date.now();
      this.write(profileId, article);
    } else {
      this.db.run('DELETE FROM reader_articles WHERE profile_id = ? AND id = ?', profileId, id);
      article.saved = false;
      article.savedAt = null;
    }
    this.remember(profileId, article);
    return article;
  }

  setNotes(profileId: string, id: string, notes: string): void {
    const article = this.get(profileId, id);
    if (!article) throw new Error('This article is no longer open.');
    article.notes = notes.slice(0, READER_LIMITS.notes);
    if (article.saved) this.db.run('UPDATE reader_articles SET notes = ? WHERE profile_id = ? AND id = ?', article.notes, profileId, id);
    this.remember(profileId, article);
  }

  list(profileId: string): ReaderArticleSummary[] {
    return this.db
      .all<Row>('SELECT id, url, title, site_name, excerpt, data, notes, saved_at, created_at FROM reader_articles WHERE profile_id = ? ORDER BY saved_at DESC LIMIT 500', profileId)
      .map((r) => {
        let minutes = 1;
        try {
          minutes = (JSON.parse(r.data) as { minutes?: number }).minutes ?? 1;
        } catch {
          /* a damaged row still lists */
        }
        return { id: r.id, url: r.url, title: r.title, siteName: r.site_name, excerpt: r.excerpt, minutes, savedAt: r.saved_at, hasNotes: !!r.notes };
      });
  }

  delete(profileId: string, id: string): void {
    this.db.run('DELETE FROM reader_articles WHERE profile_id = ? AND id = ?', profileId, id);
    const mem = this.memory.get(profileId)?.get(id);
    if (mem) {
      mem.saved = false;
      mem.savedAt = null;
    }
  }

  private remember(profileId: string, article: ReaderArticle): void {
    let map = this.memory.get(profileId);
    if (!map) this.memory.set(profileId, (map = new Map()));
    map.delete(article.id);
    map.set(article.id, article);
    while (map.size > MEMORY_LIMIT) map.delete(map.keys().next().value as string);
  }

  private write(profileId: string, a: ReaderArticle): void {
    const data = JSON.stringify({
      byline: a.byline,
      lang: a.lang,
      dir: a.dir,
      publishedTime: a.publishedTime,
      content: a.content,
      headings: a.headings,
      words: a.words,
      minutes: a.minutes,
    });
    this.db.run(
      `INSERT INTO reader_articles (id, profile_id, url, title, site_name, excerpt, data, notes, saved_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET url = excluded.url, title = excluded.title, site_name = excluded.site_name,
         excerpt = excluded.excerpt, data = excluded.data, notes = excluded.notes`,
      a.id,
      profileId,
      a.url,
      a.title,
      a.siteName,
      a.excerpt,
      data,
      a.notes,
      a.savedAt ?? Date.now(),
      a.createdAt,
    );
  }

  private findSaved(profileId: string, url: string): ReaderArticle | null {
    const row = this.db.get<{ id: string }>('SELECT id FROM reader_articles WHERE profile_id = ? AND url = ? ORDER BY saved_at DESC LIMIT 1', profileId, url);
    return row ? this.loadSaved(profileId, row.id) : null;
  }

  private loadSaved(profileId: string, id: string): ReaderArticle | null {
    const r = this.db.get<Row>('SELECT * FROM reader_articles WHERE profile_id = ? AND id = ?', profileId, id);
    if (!r) return null;
    let data: Record<string, unknown> = {};
    try {
      data = JSON.parse(r.data) as Record<string, unknown>;
    } catch {
      /* shown with no content */
    }
    // Stored content is checked again, as anything read back from disk.
    const { content, headings } = cleanNodes(data.content as ReaderNode[] | undefined);
    return {
      id: r.id,
      url: r.url,
      title: r.title,
      byline: str(data.byline, 300),
      siteName: r.site_name,
      lang: str(data.lang, 35),
      dir: data.dir === 'rtl' ? 'rtl' : data.dir === 'ltr' ? 'ltr' : null,
      excerpt: r.excerpt,
      publishedTime: str(data.publishedTime, 60),
      content,
      headings,
      words: typeof data.words === 'number' ? data.words : countWords(content),
      minutes: typeof data.minutes === 'number' ? data.minutes : 1,
      noArchive: false,
      saved: true,
      savedAt: r.saved_at,
      notes: r.notes,
      createdAt: r.created_at,
    };
  }
}

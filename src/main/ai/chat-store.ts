/**
 * Saved AI chats. Every chat and folder belongs to one profile, and every method only reads
 * or changes the profile it is given. Messages are stored as the chat window has them; the
 * text of a page or file is stored as it was sent (already redacted).
 */
import { randomUUID } from 'node:crypto';
import { MAX_CHAT_MESSAGES, titleFrom, type Chat, type ChatFolder, type ChatMessage, type ChatSave, type ChatSummary } from '@shared/ai-chat';
import type { AppDatabase } from '../db/database';

interface ChatRow {
  id: string;
  title: string;
  folder_id: string | null;
  pinned: number;
  mode: string;
  created_at: number;
  updated_at: number;
  message_count: number;
  match?: string | null;
}

interface MessageRow {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  data: string;
  created_at: number;
}

const toSummary = (r: ChatRow): ChatSummary => ({
  id: r.id,
  title: r.title,
  folderId: r.folder_id,
  pinned: !!r.pinned,
  mode: r.mode,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  messageCount: r.message_count,
  ...(r.match ? { match: r.match } : {}),
});

/** Fields kept in the data column; anything else a caller sends is dropped. */
function dataOf(m: ChatMessage): string {
  const data: Record<string, unknown> = {};
  if (m.label) data.label = m.label;
  if (m.context) data.context = m.context;
  if (m.reasoning) data.reasoning = m.reasoning;
  if (m.error) data.error = true;
  if (m.note) data.note = m.note;
  if (m.stats) data.stats = m.stats;
  if (m.model) data.model = m.model;
  return JSON.stringify(data);
}

function toMessage(r: MessageRow): ChatMessage {
  let data: Partial<ChatMessage> = {};
  try {
    data = JSON.parse(r.data) as Partial<ChatMessage>;
  } catch {
    /* a damaged row still shows its text */
  }
  return { ...data, id: r.id, role: r.role, content: r.content, createdAt: r.created_at };
}

const LIST_SQL = `SELECT c.*, (SELECT COUNT(*) FROM ai_messages m WHERE m.chat_id = c.id) AS message_count FROM ai_chats c`;

/** Escapes % and _ for LIKE ... ESCAPE '\\'. */
const likeTerm = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export class ChatStore {
  constructor(
    private readonly db: AppDatabase,
    private readonly now: () => number = Date.now,
  ) {}

  list(profileId: string, query = ''): ChatSummary[] {
    const q = query.trim();
    if (!q) {
      return this.db.all<ChatRow>(`${LIST_SQL} WHERE c.profile_id = ? ORDER BY c.pinned DESC, c.updated_at DESC LIMIT 1000`, profileId).map(toSummary);
    }
    const term = likeTerm(q);
    return this.db
      .all<ChatRow>(
        `${LIST_SQL} WHERE c.profile_id = ? AND (c.title LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM ai_messages m WHERE m.chat_id = c.id AND m.content LIKE ? ESCAPE '\\' AND m.data NOT LIKE '%"context"%'))
         ORDER BY c.pinned DESC, c.updated_at DESC LIMIT 200`,
        profileId,
        term,
        term,
      )
      .map((r) => {
        const summary = toSummary(r);
        if (r.title.toLowerCase().includes(q.toLowerCase())) return summary;
        const hit = this.db.get<{ content: string }>(
          `SELECT content FROM ai_messages WHERE chat_id = ? AND content LIKE ? ESCAPE '\\' AND data NOT LIKE '%"context"%' ORDER BY position LIMIT 1`,
          r.id,
          term,
        );
        if (!hit) return summary;
        const at = hit.content.toLowerCase().indexOf(q.toLowerCase());
        const start = Math.max(0, at - 40);
        return { ...summary, match: `${start > 0 ? '…' : ''}${hit.content.slice(start, at + q.length + 60).replace(/\s+/g, ' ')}…` };
      });
  }

  get(profileId: string, id: string): Chat | null {
    const row = this.db.get<ChatRow>(`${LIST_SQL} WHERE c.profile_id = ? AND c.id = ?`, profileId, id);
    if (!row) return null;
    const messages = this.db.all<MessageRow>('SELECT id, role, content, data, created_at FROM ai_messages WHERE chat_id = ? ORDER BY position', id).map(toMessage);
    return { ...toSummary(row), messages };
  }

  /** Creates the chat or replaces its messages. Returns null for a chat of another profile. */
  save(profileId: string, chat: ChatSave): ChatSummary | null {
    const now = this.now();
    const messages = chat.messages.slice(-MAX_CHAT_MESSAGES);
    const existing = this.db.get<{ profile_id: string }>('SELECT profile_id FROM ai_chats WHERE id = ?', chat.id);
    if (existing && existing.profile_id !== profileId) return null;
    this.db.transaction(() => {
      if (existing) {
        this.db.run('UPDATE ai_chats SET mode = ?, updated_at = ? WHERE id = ?', chat.mode, now, chat.id);
        this.db.run('DELETE FROM ai_messages WHERE chat_id = ?', chat.id);
      } else {
        const firstQuestion = messages.find((m) => m.role === 'user' && !m.context)?.content ?? '';
        this.db.run(
          'INSERT INTO ai_chats (id, profile_id, title, folder_id, pinned, mode, created_at, updated_at) VALUES (?, ?, ?, NULL, 0, ?, ?, ?)',
          chat.id,
          profileId,
          (chat.title?.trim() || titleFrom(firstQuestion)).slice(0, 200),
          chat.mode,
          now,
          now,
        );
      }
      messages.forEach((m, i) => {
        this.db.run(
          'INSERT INTO ai_messages (chat_id, position, id, role, content, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
          chat.id,
          i,
          m.id,
          m.role,
          m.content,
          dataOf(m),
          m.createdAt || now,
        );
      });
    });
    const row = this.db.get<ChatRow>(`${LIST_SQL} WHERE c.id = ?`, chat.id);
    return row ? toSummary(row) : null;
  }

  update(profileId: string, id: string, patch: { title?: string; pinned?: boolean; folderId?: string | null }): boolean {
    const own = this.db.get<{ id: string }>('SELECT id FROM ai_chats WHERE id = ? AND profile_id = ?', id, profileId);
    if (!own) return false;
    if (patch.title !== undefined) this.db.run('UPDATE ai_chats SET title = ? WHERE id = ?', patch.title.trim().slice(0, 200) || 'Untitled chat', id);
    if (patch.pinned !== undefined) this.db.run('UPDATE ai_chats SET pinned = ? WHERE id = ?', patch.pinned ? 1 : 0, id);
    if (patch.folderId !== undefined) {
      const folder = patch.folderId === null ? null : this.db.get<{ id: string }>('SELECT id FROM ai_folders WHERE id = ? AND profile_id = ?', patch.folderId, profileId);
      this.db.run('UPDATE ai_chats SET folder_id = ? WHERE id = ?', folder ? folder.id : null, id);
    }
    return true;
  }

  remove(profileId: string, id: string): boolean {
    return this.db.run('DELETE FROM ai_chats WHERE id = ? AND profile_id = ?', id, profileId).changes > 0;
  }

  folders(profileId: string): ChatFolder[] {
    return this.db.all<ChatFolder>('SELECT id, name, position FROM ai_folders WHERE profile_id = ? ORDER BY position, created_at', profileId);
  }

  createFolder(profileId: string, name: string): string {
    const id = randomUUID();
    const position = (this.db.get<{ p: number | null }>('SELECT MAX(position) AS p FROM ai_folders WHERE profile_id = ?', profileId)?.p ?? -1) + 1;
    this.db.run('INSERT INTO ai_folders (id, profile_id, name, position, created_at) VALUES (?, ?, ?, ?, ?)', id, profileId, name.trim().slice(0, 80) || 'Folder', position, this.now());
    return id;
  }

  renameFolder(profileId: string, id: string, name: string): boolean {
    return this.db.run('UPDATE ai_folders SET name = ? WHERE id = ? AND profile_id = ?', name.trim().slice(0, 80) || 'Folder', id, profileId).changes > 0;
  }

  /** Removes the folder; its chats stay, outside any folder. */
  removeFolder(profileId: string, id: string): boolean {
    return this.db.run('DELETE FROM ai_folders WHERE id = ? AND profile_id = ?', id, profileId).changes > 0;
  }
}

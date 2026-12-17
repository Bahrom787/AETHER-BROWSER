/** Saved AI chats: what is stored per profile and how a chat is exported. */
import { splitThinking, type AiRequestStats } from './ai';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  /** For context messages (page, file): the text sent to the model, already wrapped and redacted. */
  content: string;
  /** Context messages show this instead of their content. */
  label?: string;
  context?: 'page' | 'file';
  /** Reasoning the server streamed separately from the answer. */
  reasoning?: string;
  error?: boolean;
  note?: string;
  stats?: AiRequestStats;
  model?: string;
  createdAt: number;
}

export interface ChatSummary {
  id: string;
  title: string;
  folderId: string | null;
  pinned: boolean;
  mode: string;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
  /** A short piece of the matching text when the list was searched. */
  match?: string;
}

export interface Chat extends ChatSummary {
  messages: ChatMessage[];
}

export interface ChatFolder {
  id: string;
  name: string;
  position: number;
}

export interface ChatSave {
  id: string;
  mode: string;
  messages: ChatMessage[];
  /** Only used when the chat is new; later titles change by rename. */
  title?: string;
}

export const MAX_CHAT_MESSAGES = 500;

/** A title from the first thing the user asked. */
export function titleFrom(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  if (!line) return 'New chat';
  return line.length > 60 ? `${line.slice(0, 57).trimEnd()}…` : line;
}

const when = (ms: number) => new Date(ms).toISOString().replace('T', ' ').slice(0, 16);

export function chatToMarkdown(chat: Pick<Chat, 'title' | 'createdAt' | 'messages'>): string {
  const out = [`# ${chat.title}`, '', `_Exported from Aether, chat started ${when(chat.createdAt)} UTC._`, ''];
  for (const m of chat.messages) {
    if (m.context) {
      out.push(`> ${m.label ?? 'Attachment'}`, '');
      continue;
    }
    const answer = m.role === 'assistant' ? splitThinking(m.content).answer : m.content;
    out.push(m.role === 'user' ? '## You' : `## Assistant${m.model ? ` (${m.model})` : ''}`, '', answer.trim() || '_(no answer)_', '');
  }
  return `${out.join('\n').trimEnd()}\n`;
}

export function chatToText(chat: Pick<Chat, 'title' | 'createdAt' | 'messages'>): string {
  const out = [chat.title, `Exported from Aether, chat started ${when(chat.createdAt)} UTC.`, ''];
  for (const m of chat.messages) {
    if (m.context) {
      out.push(`[${m.label ?? 'Attachment'}]`, '');
      continue;
    }
    const answer = m.role === 'assistant' ? splitThinking(m.content).answer : m.content;
    out.push(m.role === 'user' ? 'You:' : 'Assistant:', answer.trim() || '(no answer)', '');
  }
  return `${out.join('\n').trimEnd()}\n`;
}

/** File name for an export, without characters that file systems reject. */
export function exportFileName(title: string, format: 'md' | 'txt'): string {
  const printable = [...title].map((c) => (c.charCodeAt(0) < 32 ? ' ' : c)).join('');
  const base = printable.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'chat';
  return `${base}.${format}`;
}

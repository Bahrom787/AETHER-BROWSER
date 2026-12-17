/**
 * What the page context menu can ask the assistant to do. Nothing is sent by itself: the
 * prompt goes into the composer and the selected text or the page is attached with a preview,
 * so the user sees and confirms what will go to the model.
 */
export type AiActionId =
  | 'ask'
  | 'explain'
  | 'explain-code'
  | 'summarize-selection'
  | 'translate-ru'
  | 'translate-en'
  | 'translate-uz'
  | 'page-explain'
  | 'page-summarize'
  | 'page-key-ideas'
  | 'page-notes'
  | 'page-docs'
  | 'article-summarize'
  | 'article-key-ideas'
  | 'dev-diagnose';

export interface AiAction {
  id: AiActionId;
  label: string;
  /** Put in the composer; the user can change it before sending. */
  prompt: string;
  /** Mode to switch to when the chat is still empty. */
  mode: string | null;
  /** Attaches the whole page instead of the selected text. */
  page: boolean;
  /** Shown in the page context menu (Dev Studio's own action is not). */
  menu?: boolean;
}

export const AI_ACTIONS: readonly AiAction[] = [
  { id: 'ask', label: 'Ask about the selection', prompt: '', mode: null, page: false },
  { id: 'explain', label: 'Explain the selection', prompt: 'Explain the selected text in simple words.', mode: null, page: false },
  { id: 'explain-code', label: 'Explain this code', prompt: 'Explain what this code does, step by step, and point out possible bugs.', mode: 'coding', page: false },
  { id: 'summarize-selection', label: 'Summarize the selection', prompt: 'Summarize the selected text.', mode: 'summarize', page: false },
  { id: 'translate-ru', label: 'Translate into Russian', prompt: 'Translate the selected text into Russian.', mode: 'translate-ru', page: false },
  { id: 'translate-en', label: 'Translate into English', prompt: 'Translate the selected text into English.', mode: 'translate-en', page: false },
  { id: 'translate-uz', label: 'Translate into Uzbek', prompt: 'Translate the selected text into Uzbek.', mode: 'translate-uz', page: false },
  { id: 'page-explain', label: 'Explain this page', prompt: 'Explain what this page is about.', mode: null, page: true },
  { id: 'page-summarize', label: 'Summarize this article', prompt: 'Summarize this article.', mode: 'summarize', page: true },
  { id: 'page-key-ideas', label: 'Find the key ideas', prompt: 'List the key ideas of this page.', mode: null, page: true },
  { id: 'page-notes', label: 'Make study notes', prompt: 'Make structured study notes from this page.', mode: 'study', page: true },
  { id: 'article-summarize', label: 'Summarize the article', prompt: 'Summarize this article.', mode: 'summarize', page: false, menu: false },
  { id: 'article-key-ideas', label: 'Key ideas', prompt: 'List the key ideas of this article.', mode: 'summarize', page: false, menu: false },
  {
    id: 'dev-diagnose',
    label: 'Explain with AI',
    prompt: 'Explain these errors or findings, what most likely causes them, and how to fix them.',
    mode: 'coding',
    page: false,
    menu: false,
  },
  { id: 'page-docs', label: 'Analyze this documentation', prompt: 'Analyze this documentation: what it covers, the main APIs or steps, and anything unclear.', mode: 'research', page: true },
];

export function findAiAction(id: string): AiAction | undefined {
  return AI_ACTIONS.find((a) => a.id === id);
}

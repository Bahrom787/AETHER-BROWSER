/**
 * Finding words in the text of open tabs. The text is read only when the user asks for this
 * search, stays in memory for that one search, and is never stored or sent anywhere.
 */
export interface TabTextMatch {
  tabId: string;
  title: string;
  url: string;
  /** Text around the first match, with the match itself in `match`. */
  before: string;
  match: string;
  after: string;
  count: number;
}

export const TAB_TEXT_LIMITS = { tabs: 60, chars: 1_000_000, maxCount: 99, context: 60 } as const;

/** Case-insensitive search that counts matches (up to a cap) and cuts a snippet around the first. */
export function findInText(text: string, query: string, context: number = TAB_TEXT_LIMITS.context): Omit<TabTextMatch, 'tabId' | 'title' | 'url'> | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  const lower = text.toLowerCase();
  const first = lower.indexOf(q);
  if (first < 0) return null;
  let count = 0;
  for (let at = first; at >= 0 && count < TAB_TEXT_LIMITS.maxCount; at = lower.indexOf(q, at + q.length)) count++;
  const squash = (s: string) => s.replace(/\s+/g, ' ');
  const start = Math.max(0, first - context);
  const end = Math.min(text.length, first + q.length + context);
  return {
    before: (start > 0 ? '…' : '') + squash(text.slice(start, first)).trimStart(),
    match: text.slice(first, first + q.length),
    after: squash(text.slice(first + q.length, end)).trimEnd() + (end < text.length ? '…' : ''),
    count,
  };
}

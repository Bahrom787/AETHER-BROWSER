/**
 * Small dependency-free fuzzy matcher used by the command palette and address bar.
 * Characters must appear in order; consecutive runs, word starts and prefixes score higher.
 */

export interface FuzzyResult {
  score: number;
  /** Indexes of matched characters, for highlighting. */
  positions: number[];
}

export function fuzzyMatch(query: string, text: string): FuzzyResult | null {
  const q = query.trim().toLowerCase();
  if (!q) return { score: 0, positions: [] };
  const t = text.toLowerCase();

  const direct = t.indexOf(q);
  if (direct !== -1) {
    const positions = Array.from({ length: q.length }, (_, i) => direct + i);
    const wordStart = direct === 0 || /[\s/._:-]/.test(t[direct - 1] ?? '');
    return { score: 1000 - direct * 2 + (wordStart ? 200 : 0) + (t.length === q.length ? 300 : 0), positions };
  }

  let score = 0;
  let ti = 0;
  let previous = -2;
  const positions: number[] = [];
  for (const ch of q) {
    if (ch === ' ') continue;
    const found = t.indexOf(ch, ti);
    if (found === -1) return null;
    positions.push(found);
    if (found === previous + 1) score += 15;
    if (found === 0 || /[\s/._:-]/.test(t[found - 1] ?? '')) score += 10;
    score -= Math.min(found - ti, 10);
    previous = found;
    ti = found + 1;
  }
  return { score, positions };
}

export function fuzzyFilter<T>(items: T[], query: string, getText: (item: T) => string, limit = 50): T[] {
  if (!query.trim()) return items.slice(0, limit);
  const scored: { item: T; score: number }[] = [];
  for (const item of items) {
    const result = fuzzyMatch(query, getText(item));
    if (result) scored.push({ item, score: result.score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.item);
}

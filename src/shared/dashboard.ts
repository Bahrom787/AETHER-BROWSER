/**
 * Bento grid layout helpers for the new tab dashboard: 12 columns, rows of fixed height.
 * Kept free of DOM code so the placement rules can be unit-tested.
 */
export const GRID_COLUMNS = 12;

export interface GridItem {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export function overlaps(a: GridItem, b: GridItem): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

export function clampItem<T extends GridItem>(item: T): T {
  const w = Math.max(1, Math.min(GRID_COLUMNS, Math.round(item.w)));
  const h = Math.max(1, Math.min(8, Math.round(item.h)));
  const x = Math.max(0, Math.min(GRID_COLUMNS - w, Math.round(item.x)));
  const y = Math.max(0, Math.min(100, Math.round(item.y)));
  return { ...item, x, y, w, h };
}

/**
 * Places `priorityId` exactly where it is and pushes every other item down until nothing
 * overlaps, then pulls items up into free space so the grid stays compact.
 */
export function resolveLayout<T extends GridItem>(items: T[], priorityId: string | null): T[] {
  const clamped = items.map(clampItem);
  const fixed = clamped.find((i) => i.id === priorityId);
  const rest = clamped.filter((i) => i.id !== priorityId).sort((a, b) => a.y - b.y || a.x - b.x);
  const placed: T[] = fixed ? [fixed] : [];
  for (const item of rest) {
    let candidate = { ...item };
    while (placed.some((p) => overlaps(p, candidate))) candidate = { ...candidate, y: candidate.y + 1 };
    placed.push(candidate);
  }
  // Compact upwards, keeping the priority item in place.
  const result = [...placed].sort((a, b) => a.y - b.y || a.x - b.x);
  for (let i = 0; i < result.length; i++) {
    const item = result[i] as T;
    if (item.id === priorityId) continue;
    let y = item.y;
    while (y > 0) {
      const up = { ...item, y: y - 1 };
      if (result.some((o, j) => j !== i && overlaps(o, up))) break;
      y--;
    }
    result[i] = { ...item, y };
  }
  return result;
}

/** First free spot for a new item of the given size. */
export function findFreeSpot(items: GridItem[], w: number, h: number): { x: number; y: number } {
  for (let y = 0; y < 200; y++) {
    for (let x = 0; x <= GRID_COLUMNS - w; x++) {
      const probe = { id: '', x, y, w, h };
      if (!items.some((i) => overlaps(i, probe))) return { x, y };
    }
  }
  return { x: 0, y: items.reduce((m, i) => Math.max(m, i.y + i.h), 0) };
}

import { describe, expect, it } from 'vitest';
import { clampItem, findFreeSpot, overlaps, resolveLayout, type GridItem } from '@shared/dashboard';

const item = (id: string, x: number, y: number, w: number, h: number): GridItem & { id: string } => ({ id, x, y, w, h });
const noOverlaps = (items: GridItem[]) => items.every((a, i) => items.every((b, j) => i === j || !overlaps(a, b)));

describe('dashboard grid', () => {
  it('clamps widgets inside the 12-column grid', () => {
    expect(clampItem(item('a', 10, 0, 6, 2))).toMatchObject({ x: 6, w: 6 });
    expect(clampItem(item('a', -3, -1, 0, 20))).toMatchObject({ x: 0, y: 0, w: 1, h: 8 });
  });
  it('pushes other widgets out of the way of the one being moved', () => {
    const items = [item('a', 0, 0, 6, 2), item('b', 0, 2, 6, 2), item('c', 6, 0, 6, 2)];
    const moved = items.map((i) => (i.id === 'c' ? { ...i, x: 0, y: 0 } : i));
    const out = resolveLayout(moved, 'c');
    expect(noOverlaps(out)).toBe(true);
    expect(out.find((i) => i.id === 'c')).toMatchObject({ x: 0, y: 0 });
  });
  it('compacts gaps upward', () => {
    const out = resolveLayout([item('a', 0, 5, 12, 1)], null);
    expect(out[0]!.y).toBe(0);
  });
  it('finds a free spot for a new widget', () => {
    const spot = findFreeSpot([item('a', 0, 0, 12, 2)], 4, 2);
    expect(spot.y).toBeGreaterThanOrEqual(2);
  });
});

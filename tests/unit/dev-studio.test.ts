import { describe, expect, it, vi } from 'vitest';
import { contrastGrades, contrastRatio, parseColor, toHex, toHsl } from '../../src/shared/color';
import { diffBitmaps } from '../../src/main/visual-diff';

vi.mock('electron', () => ({ nativeImage: {}, app: { getPath: () => '/tmp' } }));
const { fitZoom } = await import('../../src/main/page-tools');

describe('colour helpers', () => {
  it('parses hex and rgb() and rejects anything else', () => {
    expect(parseColor('#fff')).toEqual([255, 255, 255]);
    expect(parseColor('#1F2937')).toEqual([31, 41, 55]);
    expect(parseColor('#11223344')).toEqual([17, 34, 51]);
    expect(parseColor('rgb(10, 20, 30)')).toEqual([10, 20, 30]);
    expect(parseColor('rgba(10 20 30 / 0.5)')).toEqual([10, 20, 30]);
    expect(parseColor('rgb(300, 0, 0)')).toBeNull();
    expect(parseColor('red')).toBeNull();
    expect(parseColor('')).toBeNull();
  });

  it('formats hex and hsl', () => {
    expect(toHex([255, 0, 128])).toBe('#ff0080');
    expect(toHsl([255, 0, 0])).toBe('hsl(0, 100%, 50%)');
    expect(toHsl([128, 128, 128])).toBe('hsl(0, 0%, 50%)');
  });

  it('computes WCAG contrast ratios and grades', () => {
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
    expect(contrastRatio([255, 255, 255], [255, 255, 255])).toBeCloseTo(1, 5);
    // #767676 on white is the classic 4.54:1 grey that just passes AA.
    const grey = contrastGrades([118, 118, 118], [255, 255, 255]);
    expect(grey.ratio).toBeCloseTo(4.54, 2);
    expect(grey).toMatchObject({ aaNormal: true, aaLarge: true, aaaNormal: false, aaaLarge: true });
    const light = contrastGrades([170, 170, 170], [255, 255, 255]);
    expect(light).toMatchObject({ aaNormal: false, aaLarge: false });
  });
});

const bitmap = (width: number, height: number, fill: number) => ({ width, height, data: new Uint8Array(width * height * 4).fill(fill) });

describe('visual comparison', () => {
  it('reports no change for identical images', () => {
    const r = diffBitmaps(bitmap(4, 3, 200), bitmap(4, 3, 200));
    expect(r).toMatchObject({ changedPixels: 0, changedRatio: 0, sizeChanged: false, width: 4, height: 3 });
    expect(r.diff.data.length).toBe(4 * 3 * 4);
  });

  it('counts changed pixels, ignores small noise and marks changes red', () => {
    const before = bitmap(2, 2, 100);
    const after = bitmap(2, 2, 100);
    after.data[0] = 110; // pixel 0: below threshold
    after.data[4 + 1] = 200; // pixel 1: changed
    const r = diffBitmaps(before, after);
    expect(r.changedPixels).toBe(1);
    expect(r.changedRatio).toBe(0.25);
    // BGRA: red is [0, 0, 255, 255]
    expect(Array.from(r.diff.data.slice(4, 8))).toEqual([0, 0, 255, 255]);
  });

  it('compares only the overlap when sizes differ', () => {
    const r = diffBitmaps(bitmap(4, 4, 0), bitmap(3, 5, 0));
    expect(r).toMatchObject({ width: 3, height: 4, sizeChanged: true, changedPixels: 0 });
  });
});

describe('responsive design mode', () => {
  it('shrinks an emulated screen to fit the view, never enlarges it', () => {
    expect(fitZoom(1440, 900, { width: 720, height: 900 })).toBe(0.5);
    expect(fitZoom(390, 844, { width: 800, height: 422 })).toBe(0.5);
    expect(fitZoom(390, 844, { width: 1200, height: 900 })).toBe(1);
    expect(fitZoom(4000, 4000, { width: 100, height: 100 })).toBe(0.1);
    expect(fitZoom(390, 844, undefined)).toBe(1);
  });
});

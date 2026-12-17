/**
 * Pixel comparison for Dev Studio's visual check. Works on raw 4-byte-per-pixel bitmaps
 * (Electron's `toBitmap()` gives BGRA; the comparison does not care about channel order).
 */
export interface Bitmap {
  width: number;
  height: number;
  data: Uint8Array;
}

export interface DiffResult {
  /** Size compared: the overlap of both images. */
  width: number;
  height: number;
  changedPixels: number;
  /** 0..1 of the compared area. */
  changedRatio: number;
  sizeChanged: boolean;
  /** Current image, faded, with changed pixels in red (BGRA). */
  diff: Bitmap;
}

/**
 * A pixel counts as changed when any channel moves by more than `threshold` (0..255), which
 * ignores anti-aliasing noise from font rendering.
 */
export function diffBitmaps(before: Bitmap, after: Bitmap, threshold = 24): DiffResult {
  const width = Math.min(before.width, after.width);
  const height = Math.min(before.height, after.height);
  const out = new Uint8Array(width * height * 4);
  let changed = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = (y * before.width + x) * 4;
      const b = (y * after.width + x) * 4;
      const o = (y * width + x) * 4;
      const moved =
        Math.abs(before.data[a]! - after.data[b]!) > threshold ||
        Math.abs(before.data[a + 1]! - after.data[b + 1]!) > threshold ||
        Math.abs(before.data[a + 2]! - after.data[b + 2]!) > threshold;
      if (moved) {
        changed++;
        out[o] = 0;
        out[o + 1] = 0;
        out[o + 2] = 255;
        out[o + 3] = 255;
      } else {
        // Faded copy of the new image so the red stands out.
        out[o] = 255 - ((255 - after.data[b]!) >> 2);
        out[o + 1] = 255 - ((255 - after.data[b + 1]!) >> 2);
        out[o + 2] = 255 - ((255 - after.data[b + 2]!) >> 2);
        out[o + 3] = 255;
      }
    }
  }
  const area = width * height;
  return {
    width,
    height,
    changedPixels: changed,
    changedRatio: area ? changed / area : 0,
    sizeChanged: before.width !== after.width || before.height !== after.height,
    diff: { width, height, data: out },
  };
}

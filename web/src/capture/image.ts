/** Grey images and the few pixel operations capture needs. */
import { apply, inside, type Mat3, type Quad } from './geometry';

export type Gray = { width: number; height: number; data: Uint8Array };

export const createGray = (width: number, height: number): Gray => ({ width, height, data: new Uint8Array(width * height) });

export function fromRgba(rgba: ArrayLike<number>, width: number, height: number): Gray {
  const out = createGray(width, height);
  for (let i = 0, j = 0; i < out.data.length; i++, j += 4) {
    out.data[i] = (rgba[j]! * 77 + rgba[j + 1]! * 150 + rgba[j + 2]! * 29) >> 8;
  }
  return out;
}

/** The weakest of red, green and blue: high for white paper, lower for tinted surfaces. */
export function whiteness(rgba: ArrayLike<number>, width: number, height: number): Gray {
  const out = createGray(width, height);
  for (let i = 0, j = 0; i < out.data.length; i++, j += 4) out.data[i] = Math.min(rgba[j]!, rgba[j + 1]!, rgba[j + 2]!);
  return out;
}

/** How much bluer than red each pixel is: blue pen stands out, black print doesn't. */
export function blueness(rgba: ArrayLike<number>, width: number, height: number): Gray {
  const out = createGray(width, height);
  for (let i = 0, j = 0; i < out.data.length; i++, j += 4) out.data[i] = Math.max(0, rgba[j + 2]! - rgba[j]!);
  return out;
}

export function toRgba(gray: Gray): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(gray.data.length * 4);
  for (let i = 0, j = 0; i < gray.data.length; i++, j += 4) {
    out[j] = out[j + 1] = out[j + 2] = gray.data[i]!;
    out[j + 3] = 255;
  }
  return out;
}

/** Area-averaging resize (meant for shrinking). */
export function resize(src: Gray, width: number, height: number): Gray {
  const out = createGray(width, height);
  const sx = src.width / width;
  const sy = src.height / height;
  for (let y = 0; y < height; y++) {
    const y0 = Math.floor(y * sy);
    const y1 = Math.max(y0 + 1, Math.min(src.height, Math.floor((y + 1) * sy)));
    for (let x = 0; x < width; x++) {
      const x0 = Math.floor(x * sx);
      const x1 = Math.max(x0 + 1, Math.min(src.width, Math.floor((x + 1) * sx)));
      let sum = 0;
      for (let v = y0; v < y1; v++) for (let u = x0; u < x1; u++) sum += src.data[v * src.width + u]!;
      out.data[y * width + x] = sum / ((y1 - y0) * (x1 - x0));
    }
  }
  return out;
}

/** Shrinks so the longer side is at most `maxSide`. Returns the factor back to the original. */
export function shrink(src: Gray, maxSide: number): { image: Gray; scale: number } {
  const scale = Math.max(1, Math.max(src.width, src.height) / maxSide);
  if (scale === 1) return { image: src, scale };
  return { image: resize(src, Math.round(src.width / scale), Math.round(src.height / scale)), scale };
}

/** Samples `src` through a transform that maps output pixels to source pixels. */
export function warp(src: Gray, toSource: Mat3, width: number, height: number): Gray {
  const out = createGray(width, height);
  const { data, width: w, height: h } = src;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = apply(toSource, x + 0.5, y + 0.5);
      const fx = Math.min(w - 1, Math.max(0, p.x - 0.5));
      const fy = Math.min(h - 1, Math.max(0, p.y - 0.5));
      const x0 = fx | 0;
      const y0 = fy | 0;
      const x1 = Math.min(w - 1, x0 + 1);
      const y1 = Math.min(h - 1, y0 + 1);
      const ax = fx - x0;
      const ay = fy - y0;
      const top = data[y0 * w + x0]! * (1 - ax) + data[y0 * w + x1]! * ax;
      const bottom = data[y1 * w + x0]! * (1 - ax) + data[y1 * w + x1]! * ax;
      out.data[y * width + x] = top * (1 - ay) + bottom * ay + 0.5;
    }
  }
  return out;
}

/**
 * Removes shadows and uneven light: paper becomes white, ink stays dark.
 * The paper brightness around each tile is estimated from it and its neighbours,
 * so a heavy pen mark can't pass itself off as paper.
 */
export function flatten(src: Gray): Gray {
  const tile = Math.max(8, Math.round(src.width / 52));
  const cols = Math.ceil(src.width / tile);
  const rows = Math.ceil(src.height / tile);
  const paper = new Float32Array(cols * rows);
  const histogram = new Uint32Array(256);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      histogram.fill(0);
      let n = 0;
      for (let y = r * tile; y < Math.min(src.height, (r + 1) * tile); y++) {
        for (let x = c * tile; x < Math.min(src.width, (c + 1) * tile); x++) { histogram[src.data[y * src.width + x]!]!++; n++; }
      }
      let v = 255;
      for (let seen = 0; v > 0; v--) { seen += histogram[v]!; if (seen >= n * 0.1) break; }
      paper[r * cols + c] = v;
    }
  }

  const around = (values: Float32Array, pick: (list: number[]) => number) => {
    const out = new Float32Array(values.length);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const list: number[] = [];
        for (let v = Math.max(0, r - 1); v <= Math.min(rows - 1, r + 1); v++) {
          for (let u = Math.max(0, c - 1); u <= Math.min(cols - 1, c + 1); u++) list.push(values[v * cols + u]!);
        }
        out[r * cols + c] = pick(list);
      }
    }
    return out;
  };
  const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length;
  // Widen to the neighbours' brightest, then smooth.
  const level = around(around(paper, (l) => Math.max(...l)), mean);

  const out = createGray(src.width, src.height);
  for (let y = 0; y < src.height; y++) {
    const gy = Math.min(rows - 1, Math.max(0, y / tile - 0.5));
    const r0 = gy | 0;
    const r1 = Math.min(rows - 1, r0 + 1);
    for (let x = 0; x < src.width; x++) {
      const gx = Math.min(cols - 1, Math.max(0, x / tile - 0.5));
      const c0 = gx | 0;
      const c1 = Math.min(cols - 1, c0 + 1);
      const top = level[r0 * cols + c0]! * (1 - (gx - c0)) + level[r0 * cols + c1]! * (gx - c0);
      const bottom = level[r1 * cols + c0]! * (1 - (gx - c0)) + level[r1 * cols + c1]! * (gx - c0);
      const local = Math.max(60, top * (1 - (gy - r0)) + bottom * (gy - r0));
      out.data[y * src.width + x] = Math.min(255, (src.data[y * src.width + x]! * 250) / local);
    }
  }
  return out;
}

/** Otsu's threshold between the dark and bright pixels, and how far apart they are. */
export function otsu(image: Gray): { threshold: number; contrast: number; brightness: number } {
  const histogram = new Uint32Array(256);
  for (const v of image.data) histogram[v]!++;
  const total = image.data.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * histogram[i]!;

  let below = 0;
  let sumBelow = 0;
  let best = { score: 0, threshold: 127, contrast: 0 };
  for (let t = 0; t < 255; t++) {
    below += histogram[t]!;
    sumBelow += t * histogram[t]!;
    if (!below || below === total) continue;
    const gap = (sum - sumBelow) / (total - below) - sumBelow / below;
    const score = below * (total - below) * gap * gap;
    if (score > best.score) best = { score, threshold: t, contrast: gap };
  }
  return { threshold: best.threshold, contrast: best.contrast, brightness: sum / total };
}

/**
 * The form's page can reach past the paper (a shifted print), where the table
 * would look like a thick black stripe. Paints everything off the paper white.
 * `toPhoto` maps pixels of `page` to the picture that `paper` outlines.
 */
export function whitenOffPaper(page: Gray, toPhoto: Mat3, paper: Quad): Gray {
  const { width, height } = page;
  // Pull the outline in a little, so the blurred edge of the sheet goes too.
  const cx = paper.reduce((n, p) => n + p.x, 0) / 4;
  const cy = paper.reduce((n, p) => n + p.y, 0) / 4;
  const sheet = paper.map((p) => ({ x: p.x + (cx - p.x) * 0.012, y: p.y + (cy - p.y) * 0.012 })) as Quad;
  const on = (x: number, y: number) => {
    const p = apply(toPhoto, x, y);
    return inside(sheet, p.x, p.y);
  };
  if (on(0, 0) && on(width, 0) && on(width, height) && on(0, height)) return page;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) if (!on(x + 0.5, y + 0.5)) page.data[y * width + x] = 255;
  }
  return page;
}

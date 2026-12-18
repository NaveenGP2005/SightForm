/**
 * Is this photo the form we know, which way up is it, and exactly where is
 * everything? First a rough comparison of thumbnails, then confirmation by
 * finding many small pieces of the blank form in the photo.
 */
import { apply, homography, multiply, rotateQuad, type Mat3, type Pt, type Quad } from './geometry';
import { flatten, shrink, warp, whitenOffPaper, type Gray } from './image';

const THUMB = { width: 207, height: 292 };
const PATCH = 48;
const SEARCH = 30;
const CRISP_CORNER = 2e6;
const SOFT_CORNER = 2e5;
const ENOUGH_ANCHORS = 24;

export type Anchor = { x: number; y: number; patch: Float32Array; detail: number };
/** How much ink each row and each column holds. */
type Profiles = { rows: Float32Array; cols: Float32Array };
export type Template = { page: Gray; thumb: Float32Array; profiles: Profiles; anchors: Anchor[] };

/** Zero-mean, unit-length, so that a dot product is a correlation. */
function normalise(values: Float32Array): Float32Array {
  let mean = 0;
  for (const v of values) mean += v;
  mean /= values.length;
  let norm = 0;
  for (let i = 0; i < values.length; i++) { values[i]! -= mean; norm += values[i]! * values[i]!; }
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < values.length; i++) values[i]! /= norm;
  return values;
}

const dot = (a: Float32Array, b: Float32Array) => {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i]! * b[i]!;
  return sum;
};

/** Blurred ink amount: tolerant of small misalignment. */
function blurredInk(page: Gray): Float32Array {
  const { width, height, data } = page;
  const out = new Float32Array(data.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let n = 0;
      for (let v = Math.max(0, y - 2); v <= Math.min(height - 1, y + 2); v++) {
        for (let u = Math.max(0, x - 2); u <= Math.min(width - 1, x + 2); u++) { sum += 255 - data[v * width + u]!; n++; }
      }
      out[y * width + x] = sum / n;
    }
  }
  return out;
}

const inkMap = (page: Gray) => normalise(blurredInk(page));

/** Outer share of each side left out, where the table may show past the paper. */
const PROFILE_MARGIN = 0.02;

function profiles(ink: Float32Array): Profiles {
  const { width, height } = THUMB;
  const rows = new Float32Array(height);
  const cols = new Float32Array(width);
  const mx = Math.ceil(width * PROFILE_MARGIN);
  const my = Math.ceil(height * PROFILE_MARGIN);
  for (let y = my; y < height - my; y++) {
    for (let x = mx; x < width - mx; x++) {
      const v = ink[y * width + x]!;
      rows[y] = rows[y]! + v / width;
      cols[x] = cols[x]! + v / height;
    }
  }
  return { rows, cols };
}

/**
 * Printers shrink and shift what they print. Finds the scale and offset that
 * place the form's rows (or columns) of ink on those seen on the paper.
 */
function fitAxis(form: Float32Array, seen: Float32Array): { scale: number; offset: number } {
  const n = form.length;
  const skip = Math.ceil(n * PROFILE_MARGIN);
  const expected = normalise(form.slice(skip, n - skip));
  const sample = new Float32Array(expected.length);
  let best = { scale: 1, offset: 0, score: -Infinity };
  for (let step = -25; step <= 14; step++) {
    const scale = 1 + step * 0.006;
    for (let shift = -Math.round(n * 0.08); shift <= n * 0.08; shift++) {
      const offset = (n / 2) * (1 - scale) + shift;
      for (let i = 0; i < sample.length; i++) {
        const at = scale * (i + skip + 0.5) + offset - 0.5;
        const a = Math.floor(at);
        sample[i] = a < 0 || a >= n - 1 ? 0 : seen[a]! + (seen[a + 1]! - seen[a]!) * (at - a);
      }
      const score = dot(normalise(sample), expected);
      if (score > best.score) best = { scale, offset, score };
    }
  }
  return best;
}

export function cut(image: Gray, x: number, y: number, size = PATCH, step = 1): Float32Array {
  const n = Math.ceil(size / step);
  const out = new Float32Array(n * n);
  for (let v = 0; v < n; v++) {
    for (let u = 0; u < n; u++) out[v * n + u] = image.data[(y + v * step) * image.width + x + u * step]!;
  }
  return out;
}

/** How much fine detail a patch holds; used to judge blur. */
export function sharpness(image: Gray, x: number, y: number, size = PATCH): number {
  const { width, data } = image;
  let sum = 0;
  for (let v = y + 1; v < y + size - 1; v++) {
    for (let u = x + 1; u < x + size - 1; u++) {
      const i = v * width + u;
      const lap = 4 * data[i]! - data[i - 1]! - data[i + 1]! - data[i - width]! - data[i + width]!;
      sum += lap * lap;
    }
  }
  return sum / ((size - 2) * (size - 2));
}

/** Corner-like spots of the blank form that can only line up one way. */
export function findAnchors(page: Gray): Anchor[] {
  const { width, height, data } = page;
  const cols = 6;
  const rows = 9;
  const margin = Math.round(width * 0.03);
  const best = new Map<number, { x: number; y: number; score: number }>();

  for (let y = margin; y + PATCH < height - margin; y += 16) {
    for (let x = margin; x + PATCH < width - margin; x += 16) {
      let xx = 0;
      let yy = 0;
      let xy = 0;
      for (let v = y + 1; v < y + PATCH - 1; v += 2) {
        for (let u = x + 1; u < x + PATCH - 1; u += 2) {
          const i = v * width + u;
          const gx = data[i + 1]! - data[i - 1]!;
          const gy = data[i + width]! - data[i - width]!;
          xx += gx * gx;
          yy += gy * gy;
          xy += gx * gy;
        }
      }
      // Smaller eigenvalue: large only when there are edges in more than one direction.
      const score = (xx + yy - Math.hypot(xx - yy, 2 * xy)) / 2;
      const cell = Math.floor((y / height) * rows) * cols + Math.floor((x / width) * cols);
      if (score > SOFT_CORNER && score > (best.get(cell)?.score ?? 0)) best.set(cell, { x, y, score });
    }
  }
  // A rendered page has crisp corners. A template that is itself a photo (a form
  // read on someone's phone) is softer, and needs the lower bar.
  const crisp = [...best.values()].filter((c) => c.score > CRISP_CORNER);
  return (crisp.length >= ENOUGH_ANCHORS ? crisp : [...best.values()]).map(({ x, y }) => ({
    x, y, patch: normalise(cut(page, x, y)), detail: sharpness(page, x, y),
  }));
}

export function prepareTemplate(page: Gray): Template {
  const half = shrink(page, THUMB.height * 2).image;
  const thumb = flatten(warp(half, scaleTo(half), THUMB.width, THUMB.height));
  const ink = blurredInk(thumb);
  return { page, profiles: profiles(ink), thumb: normalise(ink), anchors: findAnchors(page) };
}

const scaleTo = (image: Gray): Mat3 => [image.width / THUMB.width, 0, 0, 0, image.height / THUMB.height, 0, 0, 0, 1];

export const corners = (width: number, height: number): Quad => [
  { x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height },
];

/**
 * Tries all four ways up. `paper` is the sheet's outline in the photo; the result
 * is where the form's own page lies, which differs if it was printed scaled.
 */
export function findOrientation(photo: Gray, paper: Quad, template: Template): { quad: Quad; score: number } {
  const { image, scale } = shrink(photo, 800);
  const small = paper.map((p) => ({ x: p.x / scale, y: p.y / scale })) as Quad;
  const view = (h: Mat3) => whitenOffPaper(flatten(warp(image, h, THUMB.width, THUMB.height)), h, small);
  let best = { quad: paper, score: -1 };
  for (let k = 0; k < 4; k++) {
    const h = homography(corners(THUMB.width, THUMB.height), rotateQuad(small, k));
    if (!h) continue;
    const seen = profiles(blurredInk(view(h)));
    const x = fitAxis(template.profiles.cols, seen.cols);
    const y = fitAxis(template.profiles.rows, seen.rows);
    for (const placed of [h, multiply(h, [x.scale, 0, x.offset, 0, y.scale, y.offset, 0, 0, 1])]) {
      const score = dot(inkMap(view(placed)), template.thumb);
      if (score <= best.score) continue;
      const quad = corners(THUMB.width, THUMB.height).map((c) => {
        const p = apply(placed, c.x, c.y);
        return { x: p.x * scale, y: p.y * scale };
      }) as Quad;
      best = { quad, score };
    }
  }
  return best;
}

/** Where one anchor's content sits in the roughly straightened page. */
function locate(page: Gray, anchor: Anchor, { search, fine }: Reach): Pt | null {
  // Search coarsely on every second pixel first, then finely around the best spot.
  const n = PATCH / 2;
  const small = new Float32Array(n * n);
  for (let v = 0; v < n; v++) for (let u = 0; u < n; u++) small[v * n + u] = anchor.patch[v * 2 * PATCH + u * 2]!;
  normalise(small);

  let best = { x: 0, y: 0, score: -1 };
  const tryAt = (dx: number, dy: number, patch: Float32Array, step: number) => {
    const x = anchor.x + dx;
    const y = anchor.y + dy;
    if (x < 0 || y < 0 || x + PATCH > page.width || y + PATCH > page.height) return;
    const score = dot(normalise(cut(page, x, y, PATCH, step)), patch);
    if (score > best.score) best = { x: dx, y: dy, score };
  };
  for (let dy = -search; dy <= search; dy += 3) for (let dx = -search; dx <= search; dx += 3) tryAt(dx, dy, small, 2);
  const rough = best;
  best = { x: rough.x, y: rough.y, score: -1 };
  for (let dy = rough.y - fine; dy <= rough.y + fine; dy++) for (let dx = rough.x - fine; dx <= rough.x + fine; dx++) tryAt(dx, dy, anchor.patch, 1);

  return best.score > 0.55 ? { x: anchor.x + best.x, y: anchor.y + best.y } : null;
}

/** Small repeatable random numbers, so the same photo always gives the same answer. */
function random(seed: number) {
  return () => (seed = (seed * 48271) % 2147483647) / 2147483647;
}

export type Alignment = {
  /** Maps template pixels to pixels of the roughly straightened page. */
  correction: Mat3;
  inliers: { anchor: Anchor; at: Pt }[];
  found: number;
};

/** How far from where it should be an anchor is looked for. */
export type Reach = { search: number; fine: number };

/** Fits one transform to the anchors, ignoring the ones that landed wrongly. */
export function align(page: Gray, template: Template, reach: Reach = { search: SEARCH, fine: 3 }): Alignment | null {
  const matches = template.anchors.flatMap((anchor) => {
    const at = locate(page, anchor, reach);
    return at ? [{ anchor, at }] : [];
  });
  if (matches.length < 8) return null;

  const fit = (set: typeof matches) => homography(set.map((m) => m.anchor), set.map((m) => m.at));
  const agreeing = (h: Mat3, limit: number) =>
    matches.filter((m) => {
      const p = apply(h, m.anchor.x, m.anchor.y);
      return Math.hypot(p.x - m.at.x, p.y - m.at.y) < limit;
    });

  const next = random(1234);
  let best: typeof matches = [];
  for (let i = 0; i < 150; i++) {
    const sample = [0, 1, 2, 3].map(() => matches[Math.floor(next() * matches.length)]!);
    if (new Set(sample).size < 4) continue;
    const h = fit(sample);
    if (!h) continue;
    const set = agreeing(h, 8);
    if (set.length > best.length) best = set;
  }
  let correction = best.length >= 8 ? fit(best) : null;
  for (let round = 0; correction && round < 2; round++) {
    best = agreeing(correction, 6);
    correction = best.length >= 8 ? fit(best) : null;
  }
  return correction ? { correction, inliers: best, found: matches.length } : null;
}

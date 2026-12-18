/**
 * The tip of whatever reaches over the form: a finger or an ordinary pen. The
 * frame is compared with what is printed; of the things that come in from off
 * the page, the point farthest from where they came in is the tip.
 */
import { apply, multiply, type Pt } from '../capture/geometry';
import { resize, type Gray } from '../capture/image';
import { FOLLOW, type Placement } from './register';

/** The size the search is done at: about 20 pixels to the centimetre. */
export const SEARCH_SIZE = { width: 414, height: 585 };
/**
 * Of the paper's own brightness, in the weakest colour channel. Skin and pens
 * fall well below this; the soft shadow of a hand or phone stays above.
 */
const DARKER = 0.66;
/** The outer edge of the page is ignored: a small misplacement shows the cloth there. */
const INSET = 0.025;
/** How far something must reach in, and how big it must be, to count. */
const MIN_REACH = 16;
const MIN_AREA = 250;

export type Reference = { light: Uint8Array };

/** Marks where the form has plain paper, so anything dark there is something on top. */
export function prepareReference(page: Gray): Reference {
  const { width, height } = SEARCH_SIZE;
  const small = resize(page, width, height);
  const light = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let lowest = 255;
      for (let v = Math.max(0, y - 2); v <= Math.min(height - 1, y + 2); v++) {
        for (let u = Math.max(0, x - 2); u <= Math.min(width - 1, x + 2); u++) lowest = Math.min(lowest, small.data[v * width + u]!);
      }
      light[y * width + x] = lowest > 195 ? 1 : 0;
    }
  }
  return { light };
}

/** A smoothly varying estimate of how bright bare paper looks: a plane through the light tiles. */
function paperLight(view: Uint8Array, known: Uint8Array): (x: number, y: number) => number {
  const { width, height } = SEARCH_SIZE;
  const tiles: { x: number; y: number; v: number }[] = [];
  const tw = Math.ceil(width / 8);
  const th = Math.ceil(height / 10);
  for (let ty = 0; ty < height; ty += th) {
    for (let tx = 0; tx < width; tx += tw) {
      const values: number[] = [];
      for (let y = ty; y < Math.min(height, ty + th); y += 2) {
        for (let x = tx; x < Math.min(width, tx + tw); x += 2) if (known[y * width + x]) values.push(view[y * width + x]!);
      }
      if (values.length < 30) continue;
      values.sort((a, b) => a - b);
      tiles.push({ x: tx + tw / 2, y: ty + th / 2, v: values[Math.floor(values.length * 0.8)]! });
    }
  }
  const fit = (set: typeof tiles) => {
    // Least squares for v = a + b x + c y.
    const n = set.length || 1;
    const mx = set.reduce((s, t) => s + t.x, 0) / n;
    const my = set.reduce((s, t) => s + t.y, 0) / n;
    const mv = set.reduce((s, t) => s + t.v, 0) / n;
    let xx = 0;
    let yy = 0;
    let xy = 0;
    let xv = 0;
    let yv = 0;
    for (const t of set) {
      const dx = t.x - mx;
      const dy = t.y - my;
      xx += dx * dx;
      yy += dy * dy;
      xy += dx * dy;
      xv += dx * (t.v - mv);
      yv += dy * (t.v - mv);
    }
    const det = xx * yy - xy * xy || 1;
    const b = (xv * yy - yv * xy) / det;
    const c = (yv * xx - xv * xy) / det;
    return (x: number, y: number) => mv + b * (x - mx) + c * (y - my);
  };
  let plane = fit(tiles);
  // Tiles mostly under the hand are darker than the plane: drop them and fit again.
  for (let round = 0; round < 2; round++) {
    const bright = tiles.filter((t) => t.v > plane(t.x, t.y) * 0.85);
    if (bright.length >= 6) plane = fit(bright);
  }
  return plane;
}

/** Grows (`grow`) or shrinks a mask by `radius` pixels. */
function morph(mask: Uint8Array, radius: number, grow: boolean): Uint8Array {
  const { width, height } = SEARCH_SIZE;
  const want = grow ? 1 : 0;
  let current = mask;
  for (let step = 0; step < radius; step++) {
    const out = current.slice();
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        if (current[i] === want) continue;
        if (
          (x > 0 && current[i - 1] === want) || (x < width - 1 && current[i + 1] === want) ||
          (y > 0 && current[i - width] === want) || (y < height - 1 && current[i + width] === want)
        ) out[i] = want;
      }
    }
    current = out;
  }
  return current;
}

/** `white` is the frame's weakest colour channel. The tip is returned in FOLLOW pixels. */
export function findTip(white: Gray, placement: Placement, reference: Reference): Pt | null {
  const { width, height } = SEARCH_SIZE;
  const toFrame = multiply(placement, [FOLLOW.width / width, 0, 0, 0, FOLLOW.height / height, 0, 0, 0, 1]);

  const view = new Uint8Array(width * height);
  const valid = new Uint8Array(width * height);
  const mx = Math.round(width * INSET);
  const my = Math.round(height * INSET);
  for (let y = my; y < height - my; y++) {
    for (let x = mx; x < width - mx; x++) {
      const p = apply(toFrame, x + 0.5, y + 0.5);
      if (p.x < 1 || p.y < 1 || p.x >= white.width - 1 || p.y >= white.height - 1) continue;
      valid[y * width + x] = 1;
      view[y * width + x] = white.data[(p.y | 0) * white.width + (p.x | 0)]!;
    }
  }

  const known = valid.map((v, i) => v & reference.light[i]!);
  const paper = paperLight(view, known);
  const dark = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (valid[i] && view[i]! < Math.max(40, paper(x, y)) * DARKER) dark[i] = 1;
    }
  }
  // Only dark-on-bare-paper is certain. Where print lies underneath, a shape
  // carries on as far as it stays dark and stays close to the certain part.
  let covered = dark.map((v, i) => v & known[i]!);
  for (let step = 0; step < 10; step++) covered = morph(covered, 1, true).map((v, i) => v & dark[i]!);
  // Thin leftovers along printed strokes go; fingers and pens are thicker.
  const solid = morph(morph(covered, 2, false), 2, true);

  // Spread inwards from every place a shape crosses the edge of what we can see.
  const depth = new Int32Array(width * height).fill(-1);
  const queue: number[] = [];
  const outside = (x: number, y: number) => x < 0 || y < 0 || x >= width || y >= height || !valid[y * width + x];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (solid[i] && (outside(x - 1, y) || outside(x + 1, y) || outside(x, y - 1) || outside(x, y + 1))) {
        depth[i] = 0;
        queue.push(i);
      }
    }
  }
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head]!;
    const x = i % width;
    for (const next of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
      if (next < 0 || next >= solid.length || !solid[next] || depth[next] !== -1) continue;
      depth[next] = depth[i]! + 1;
      queue.push(next);
    }
  }
  if (queue.length < MIN_AREA) return null;
  const reach = depth[queue[queue.length - 1]!]!;
  if (reach < MIN_REACH) return null;

  // The farthest few pixels, averaged, hold steadier than the single farthest.
  const end = queue.filter((i) => depth[i]! >= reach - 3);
  const x = end.reduce((sum, i) => sum + (i % width) + 0.5, 0) / end.length;
  const y = end.reduce((sum, i) => sum + Math.floor(i / width) + 0.5, 0) / end.length;
  return { x: (x * FOLLOW.width) / width, y: (y * FOLLOW.height) / height };
}

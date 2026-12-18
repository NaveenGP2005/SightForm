/** Draws a hand, a finger or a pen reaching over a page, with a known tip. */
import type { Pt } from '../src/capture/geometry';
import { createGray, type Gray } from '../src/capture/image';

/** Page pixels to the centimetre (A4 at 1654 wide). */
export const CM = 1654 / 21;

/** Paints a round-ended bar of the given width, multiplying by `keep` (a shadow) or setting `level`. */
function bar(page: Gray, a: Pt, b: Pt, width: number, paint: (v: number) => number, painted: Uint8Array) {
  const r = width / 2;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = dx * dx + dy * dy || 1;
  for (let y = Math.max(0, Math.floor(Math.min(a.y, b.y) - r)); y < Math.min(page.height, Math.max(a.y, b.y) + r); y++) {
    for (let x = Math.max(0, Math.floor(Math.min(a.x, b.x) - r)); x < Math.min(page.width, Math.max(a.x, b.x) + r); x++) {
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / length));
      const i = y * page.width + x;
      if (!painted[i] && Math.hypot(x - a.x - t * dx, y - a.y - t * dy) <= r) {
        page.data[i] = paint(page.data[i]!);
        painted[i] = 1;
      }
    }
  }
}

const copy = (page: Gray): Gray => ({ ...createGray(page.width, page.height), data: page.data.slice() });
const SKIN = 110;
const PEN = 45;

/** A hand coming from below the page, its index finger ending at `tip`. */
export function finger(page: Gray, tip: Pt): Gray {
  const out = copy(page);
  const done = new Uint8Array(out.data.length);
  const knuckle = { x: tip.x + 1.5 * CM, y: tip.y + 5 * CM };
  bar(out, tip, knuckle, 1.7 * CM, () => SKIN, done);
  bar(out, knuckle, { x: knuckle.x + 2 * CM, y: page.height + 8 * CM }, 6.5 * CM, () => SKIN, done);
  return out;
}

/** The same hand holding an ordinary pen whose tip is at `tip`. */
export function pen(page: Gray, tip: Pt): Gray {
  const out = copy(page);
  const done = new Uint8Array(out.data.length);
  const grip = { x: tip.x + 2 * CM, y: tip.y + 2.5 * CM };
  const cone = { x: tip.x + 0.4 * CM, y: tip.y + 0.5 * CM };
  bar(out, tip, cone, 0.45 * CM, () => PEN, done);
  bar(out, cone, grip, 1 * CM, () => PEN, done);
  const knuckle = { x: grip.x + 1 * CM, y: grip.y + 2.5 * CM };
  bar(out, grip, knuckle, 2.2 * CM, () => SKIN, done);
  bar(out, knuckle, { x: knuckle.x + 2 * CM, y: page.height + 8 * CM }, 6.5 * CM, () => SKIN, done);
  return out;
}

/** The soft shadow of a hand: everything under it is a fifth darker. */
export function shadow(page: Gray, tip: Pt): Gray {
  const out = copy(page);
  bar(out, tip, { x: tip.x + 3 * CM, y: page.height + 8 * CM }, 6 * CM, (v) => v * 0.8, new Uint8Array(out.data.length));
  return out;
}

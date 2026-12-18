/**
 * Where is the form in this video frame? Found once from the whole sheet, then
 * followed by its printed details, which still works with a hand over part of it.
 */
import { apply, homography, multiply, type Mat3 } from '../capture/geometry';
import { flatten, resize, warp, whitenOffPaper, type Gray } from '../capture/image';
import { align, corners, findOrientation, type Template } from '../capture/match';
import { findPaper, MIN_ROUGH_SCORE } from '../capture/pipeline';

/** The size the form is followed at: half the size it was straightened to. */
export const FOLLOW = { width: 827, height: 1170 };
/** Enough matching details to trust the position. */
const FOUND = 14;
const STILL_THERE = 8;
/** Between frames the page barely moves, so following looks close by, at fewer details. */
const NEAR = { search: 18, fine: 2 };
const FOLLOWED = 26;

/** An even spread of the template's details. */
const some = (template: Template): Template => {
  const step = Math.max(1, template.anchors.length / FOLLOWED);
  return { ...template, anchors: template.anchors.filter((_, i) => Math.floor(i / step) !== Math.floor((i - 1) / step)) };
};

/** Maps pixels of the form (at FOLLOW size) to pixels of the frame. */
export type Placement = Mat3;

/** Needs the whole sheet in view. */
export function acquire(grey: Gray, white: Gray, template: Template): Placement | null {
  const outline = findPaper(white);
  if (!outline) return null;
  const { quad, score } = findOrientation(grey, outline, template);
  if (score < MIN_ROUGH_SCORE) return null;
  const { width, height } = FOLLOW;
  const rough = homography(corners(width, height), quad);
  if (!rough) return null;
  const aligned = align(whitenOffPaper(flatten(warp(grey, rough, width, height)), rough, outline), template);
  return aligned && aligned.inliers.length >= FOUND ? multiply(rough, aligned.correction) : null;
}

/** The size the overall drift between two frames is measured at. */
const COARSE = { width: 207, height: 292 };
/** The furthest drift looked for, in coarse pixels: about 2.5 cm. */
const DRIFT = 24;

/** How sharply brightness changes: print is full of edges, while a hand or pen has few. */
function edges(page: Gray): Uint8Array {
  const { width, height, data } = resize(page, COARSE.width, COARSE.height);
  const out = new Uint8Array(width * height);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      out[i] = Math.min(120, Math.abs(data[i + 1]! - data[i - 1]!) + Math.abs(data[i + width]! - data[i - width]!));
    }
  }
  return out;
}

const printed = new WeakMap<Template, Uint8Array>();

/** How far the content of `view` sits from where the template has it, in FOLLOW pixels. */
function drift(view: Gray, template: Template): { x: number; y: number } {
  let form = printed.get(template);
  if (!form) printed.set(template, (form = edges(template.page)));
  const seen = edges(view);
  const { width, height } = COARSE;
  let best = { x: 0, y: 0, score: -1 };
  const tryAt = (dx: number, dy: number) => {
    let sum = 0;
    for (let y = DRIFT; y < height - DRIFT; y += 2) {
      for (let x = DRIFT; x < width - DRIFT; x += 2) sum += form![y * width + x]! * seen[(y + dy) * width + x + dx]!;
    }
    if (sum > best.score) best = { x: dx, y: dy, score: sum };
  };
  for (let dy = -DRIFT; dy <= DRIFT; dy += 2) for (let dx = -DRIFT; dx <= DRIFT; dx += 2) tryAt(dx, dy);
  const rough = best;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (Math.abs(rough.x + dx) <= DRIFT && Math.abs(rough.y + dy) <= DRIFT) tryAt(rough.x + dx, rough.y + dy);
  return { x: (best.x * view.width) / width, y: (best.y * view.height) / height };
}

/** Starts from where the form was in the last frame. */
export function follow(grey: Gray, template: Template, previous: Placement): Placement | null {
  const { width, height } = FOLLOW;
  const see = (placement: Placement) => flatten(warp(grey, placement, width, height));
  let view = see(previous);
  // Take out the overall movement of the phone first.
  const moved = drift(view, template);
  let start = previous;
  if (Math.hypot(moved.x, moved.y) > 3) {
    start = multiply(previous, [1, 0, moved.x, 0, 1, moved.y, 0, 0, 1]);
    view = see(start);
  }
  const aligned = align(view, some(template), NEAR);
  if (!aligned || aligned.inliers.length < STILL_THERE) return null;
  const next = multiply(start, aligned.correction);
  // A sheet doesn't leap: a sudden large move means a wrong match.
  const jump = Math.max(
    ...corners(width, height).map((c) => {
      const a = apply(previous, c.x, c.y);
      const b = apply(next, c.x, c.y);
      return Math.hypot(a.x - b.x, a.y - b.y);
    }),
  );
  return jump < Math.max(grey.width, grey.height) * 0.15 ? next : null;
}

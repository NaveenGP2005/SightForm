/**
 * Is there any handwriting on this copy of the form? Compares the straightened
 * page with the blank template. When in doubt it says "written": a filled page
 * must never be uploaded.
 */
import type { Blueprint, Box } from '../types';
import type { Gray } from './image';

/** Darker than this (after removing shadows) counts as ink. */
const INK = 175;
const PRINT = 215;

export type BoxReport = { id: string; ink: number; limit: number; dx: number; dy: number };
export type BlankReport = {
  blank: boolean;
  /** Fields with writing in them. */
  written: string[];
  /** Ink found outside the fields that the form doesn't print. */
  extraInk: number;
  boxes: BoxReport[];
};

/** Pixels within `radius` of anything printed on the template. */
function printedMask(template: Gray, radius: number): Uint8Array {
  const { width, height, data } = template;
  const wide = new Uint8Array(data.length);
  const out = new Uint8Array(data.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[y * width + x]! >= PRINT) continue;
      for (let u = Math.max(0, x - radius); u <= Math.min(width - 1, x + radius); u++) wide[y * width + u] = 1;
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!wide[y * width + x]) continue;
      for (let v = Math.max(0, y - radius); v <= Math.min(height - 1, y + radius); v++) out[v * width + x] = 1;
    }
  }
  return out;
}

/** Total size of the ink marks in an area, ignoring specks of noise. */
export function markSize(
  width: number,
  left: number, top: number, right: number, bottom: number,
  isInk: (x: number, y: number) => boolean,
  minPixels: number,
  minLength: number,
): number {
  const seen = new Uint8Array(Math.max(0, right - left) * Math.max(0, bottom - top));
  const w = right - left;
  const stack: number[] = [];
  let total = 0;
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      if (seen[(y - top) * w + (x - left)] || !isInk(x, y)) continue;
      let size = 0;
      let x0 = x, x1 = x, y0 = y, y1 = y;
      stack.push(y * width + x);
      seen[(y - top) * w + (x - left)] = 1;
      while (stack.length) {
        const i = stack.pop()!;
        const px = i % width;
        const py = (i - px) / width;
        size++;
        x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
        for (let v = Math.max(top, py - 1); v <= Math.min(bottom - 1, py + 1); v++) {
          for (let u = Math.max(left, px - 1); u <= Math.min(right - 1, px + 1); u++) {
            const k = (v - top) * w + (u - left);
            if (!seen[k] && isInk(u, v)) { seen[k] = 1; stack.push(v * width + u); }
          }
        }
      }
      if (size >= minPixels && Math.max(x1 - x0, y1 - y0) >= minLength) total += size;
    }
  }
  return total;
}

const pixels = (box: Box, page: Gray) => ({
  left: Math.round(box.x * page.width),
  top: Math.round(box.y * page.height),
  right: Math.round((box.x + box.w) * page.width),
  bottom: Math.round((box.y + box.h) * page.height),
});

type Area = { left: number; top: number; right: number; bottom: number };

/** How far the printed border in this area has drifted in the photo (paper is never quite flat). */
function localOffset(page: Gray, template: Gray, area: Area, fixedDx?: number): { dx: number; dy: number } {
  const { left, top, right, bottom } = area;
  const border: number[] = [];
  for (let y = Math.max(0, top - 6); y < Math.min(template.height, bottom + 6); y += 2) {
    for (let x = Math.max(0, left - 6); x < Math.min(template.width, right + 6); x += 2) {
      if (template.data[y * template.width + x]! < 140) border.push(x, y);
    }
  }
  let best = { dx: fixedDx ?? 0, dy: 0, score: -Infinity };
  for (let dy = -10; dy <= 10; dy++) {
    for (let dx = fixedDx ?? -10; dx <= (fixedDx ?? 10); dx++) {
      let score = 0;
      for (let i = 0; i < border.length; i += 2) {
        const x = border[i]! + dx;
        const y = border[i + 1]! + dy;
        if (x >= 0 && y >= 0 && x < page.width && y < page.height) score += 255 - page.data[y * page.width + x]!;
      }
      // Prefer not moving when the evidence is equal.
      score -= (Math.abs(dx) + Math.abs(dy)) * 0.5;
      if (score > best.score) best = { dx, dy, score };
    }
  }
  return { dx: best.dx, dy: best.dy };
}

/**
 * A long border bows when the paper curls, so its vertical drift is measured in
 * short segments and interpolated between them.
 */
function driftAlong(page: Gray, template: Gray, area: Area, dx: number): (x: number) => number {
  const count = Math.max(1, Math.round((area.right - area.left) / 180));
  const width = (area.right - area.left) / count;
  const dys = Array.from({ length: count }, (_, i) =>
    localOffset(page, template, {
      ...area,
      left: Math.round(area.left + i * width),
      right: Math.round(area.left + (i + 1) * width),
    }, dx).dy);
  return (x) => {
    const at = Math.min(count - 1, Math.max(0, (x - area.left) / width - 0.5));
    const i = Math.floor(at);
    return Math.round(dys[i]! + (dys[Math.min(count - 1, i + 1)]! - dys[i]!) * (at - i));
  };
}

/** The outer strip that is not checked for writing. */
const edge = (width: number, height: number) => ({ x: Math.round(width * 0.03), y: Math.round(height * 0.025) });

/**
 * Replaces the unchecked outer strip with the blank form's own, so a kept image
 * holds only what was checked. At the top and bottom the join is moved into a gap
 * between printed lines, so that no line of print is cut in half.
 */
export function clearEdges(page: Gray, template: Gray): Gray {
  const { width, height } = page;
  const { x: mx, y: my } = edge(width, height);
  const unprinted = (y: number) => template.data.subarray(y * width, (y + 1) * width).every((v) => v >= PRINT);
  const gap = (y: number) => {
    for (let v = y - 8; v <= y + 8; v++) if (v >= 0 && v < height && !unprinted(v)) return false;
    return true;
  };
  let top = my;
  while (top < height / 4 && !gap(top)) top++;
  let bottom = height - my;
  while (bottom > (height * 3) / 4 && !gap(bottom)) bottom--;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (x < mx || x >= width - mx || y < top || y >= bottom) page.data[i] = template.data[i]!;
    }
  }
  return page;
}

/** `page` is the straightened, shadow-free photo at the template's size. */
export function checkBlank(page: Gray, template: Gray, blueprint: Blueprint): BlankReport {
  const { width, height } = template;
  const nearPrint = printedMask(template, 4);
  const boxes: BoxReport[] = [];

  for (const field of blueprint.fields) {
    const area = pixels(field.box, template);
    const { left, top, right, bottom } = area;
    const { dx, dy } = localOffset(page, template, area);
    const drift = driftAlong(page, template, area, dx);
    // Stay inside the printed border.
    const inset = Math.max(6, Math.round((bottom - top) * 0.1));
    const ink = markSize(
      width,
      left + inset, top + inset, right - inset, bottom - inset,
      (x, y) => {
        const px = x + dx;
        const py = y + drift(x);
        return px >= 0 && py >= 0 && px < width && py < height &&
          page.data[py * width + px]! < INK && !nearPrint[y * width + x];
      },
      25, 8,
    );
    const limit = field.kind === 'checkbox' ? 60 : 130;
    boxes.push({ id: field.id, ink, limit, dx, dy });
  }

  // Anywhere else on the page: notes in the margin, the date line, and so on.
  const printed = printedMask(template, 12);
  const { x: marginX, y: marginY } = edge(width, height);
  const extraInk = markSize(
    width,
    marginX, marginY, width - marginX, height - marginY,
    (x, y) => page.data[y * width + x]! < INK && !printed[y * width + x],
    120, 18,
  );

  const written = boxes.filter((b) => b.ink >= b.limit).map((b) => b.id);
  return { blank: written.length === 0 && extraInk < 400, written, extraInk, boxes };
}

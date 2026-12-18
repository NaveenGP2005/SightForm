/** Makes synthetic "phone photos" of a page on a dark cloth, with known answers. */
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { apply, homography, type Pt, type Quad } from '../src/capture/geometry';
import { createGray, fromRgba, resize, type Gray } from '../src/capture/image';
import { corners } from '../src/capture/match';
import type { Blueprint } from '../src/types';

export function loadForm(): Gray {
  const png = PNG.sync.read(readFileSync(new URL('../public/sample/form.png', import.meta.url)));
  return fromRgba(png.data, png.width, png.height);
}

export function toPng(image: Gray): Buffer {
  const png = new PNG({ width: image.width, height: image.height });
  image.data.forEach((v, i) => png.data.set([v, v, v, 255], i * 4));
  return PNG.sync.write(png);
}

export function random(seed: number) {
  return () => (seed = (seed * 48271) % 2147483647) / 2147483647;
}

export type Stroke = { points: Pt[]; thickness: number; level: number };

/** A scribble that looks like a few handwritten characters starting at (x, y). */
export function handwriting(x: number, y: number, letters: number, seed: number, level = 70, thickness = 4): Stroke[] {
  const next = random(seed);
  return Array.from({ length: letters }, (_, i) => ({
    points: Array.from({ length: 6 }, (_, k) => ({
      x: x + i * 30 + (k / 5) * 20 + next() * 6,
      y: y + (next() - 0.5) * 34,
    })),
    thickness,
    level,
  }));
}

export function write(page: Gray, strokes: Stroke[]): Gray {
  const out = { ...page, data: page.data.slice() };
  for (const { points, thickness, level } of strokes) {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!;
      const b = points[i]!;
      const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y)) || 1;
      for (let s = 0; s <= steps; s++) {
        const cx = a.x + ((b.x - a.x) * s) / steps;
        const cy = a.y + ((b.y - a.y) * s) / steps;
        const r = thickness / 2;
        for (let v = Math.floor(cy - r); v <= cy + r; v++) {
          for (let u = Math.floor(cx - r); u <= cx + r; u++) {
            if (u >= 0 && v >= 0 && u < out.width && v < out.height && Math.hypot(u - cx, v - cy) <= r) {
              out.data[v * out.width + u] = Math.min(out.data[v * out.width + u]!, level);
            }
          }
        }
      }
    }
  }
  return out;
}

export type SceneOptions = {
  width?: number;
  height?: number;
  /** Paper corners as fractions of the photo: top-left of the PAGE first. */
  quad?: [number, number][];
  cloth?: number;
  /** A striped, flowered bedsheet instead of a plain cloth. */
  patterned?: boolean;
  /** Brightness of white paper. */
  paper?: number;
  /** 0 = even light; 0.4 = strong shadow across the page. */
  shade?: number;
  noise?: number;
  blur?: number;
  /** Paper curl: how many page pixels the content bends. */
  curl?: number;
  seed?: number;
};

/** Cream and black stripes with a fine weave: some stripes as bright as shaded paper. */
function bedsheet(x: number, y: number): number {
  const along = x + y * 0.6;
  const band = ((along % 150) + 150) % 150;
  if (band < 55) return 38;
  return Math.floor((x - y) / 7) % 3 === 0 ? 105 : 165;
}

export const STRAIGHT: [number, number][] = [[0.11, 0.09], [0.89, 0.09], [0.89, 0.91], [0.11, 0.91]];

export function photograph(page: Gray, options: SceneOptions = {}): Gray {
  const {
    width = 1500, height = 2000, quad = STRAIGHT, cloth = 40, paper = 220,
    shade = 0.15, noise = 6, blur = 1, curl = 0, seed = 7, patterned = false,
  } = options;
  const next = random(seed);
  const target = quad.map(([x, y]) => ({ x: x * width, y: y * height })) as Quad;
  const toPage = homography(target, corners(page.width, page.height))!;
  const sharp = createGray(width, height);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = apply(toPage, x + 0.5, y + 0.5);
      let v = patterned ? bedsheet(x, y) : cloth;
      if (p.x >= 0 && p.y >= 0 && p.x < page.width && p.y < page.height) {
        const u = Math.min(page.width - 1, Math.max(0, Math.round(p.x + curl * Math.sin((p.y / page.height) * Math.PI * 2) - 0.5)));
        const w = Math.min(page.height - 1, Math.max(0, Math.round(p.y + curl * Math.sin((p.x / page.width) * Math.PI) - 0.5)));
        v = (page.data[w * page.width + u]! / 255) * paper;
      }
      const light = 1 - shade * (x / width) * (y / height) * 2;
      sharp.data[y * width + x] = Math.max(0, Math.min(255, v * Math.max(0.3, light) + (next() - 0.5) * 2 * noise));
    }
  }

  let out = sharp;
  for (let pass = 0; pass < blur; pass++) {
    const soft = createGray(width, height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let sum = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            sum += out.data[Math.min(height - 1, Math.max(0, y + dy)) * width + Math.min(width - 1, Math.max(0, x + dx))]!;
          }
        }
        soft.data[y * width + x] = sum / 9;
      }
    }
    out = soft;
  }
  return out;
}

export const boxOf = (blueprint: Blueprint, id: string) => {
  const { box } = blueprint.fields.find((f) => f.id === id)!;
  const { widthPx: w, heightPx: h } = blueprint.page;
  return { x: box.x * w, y: box.y * h, w: box.w * w, h: box.h * h };
};

/** The form as a printer might put it on the paper: scaled and off-centre. */
export function printed(page: Gray, scale: number, dx: number, dy: number): Gray {
  const small = resize(page, Math.round(page.width * scale), Math.round(page.height * scale));
  const out = createGray(page.width, page.height);
  out.data.fill(255);
  const left = Math.round((page.width - small.width) / 2) + dx;
  const top = Math.round((page.height - small.height) / 2) + dy;
  for (let y = 0; y < small.height; y++) {
    for (let x = 0; x < small.width; x++) {
      const u = x + left;
      const v = y + top;
      if (u >= 0 && v >= 0 && u < out.width && v < out.height) out.data[v * out.width + u] = small.data[y * small.width + x]!;
    }
  }
  return out;
}

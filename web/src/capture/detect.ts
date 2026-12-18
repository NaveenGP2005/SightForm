/** Finds a sheet of paper (bright) on a dark surface. */
import { orderCorners, polygonArea, type Pt, type Quad } from './geometry';
import { otsu, type Gray } from './image';

export type Sides = { left: boolean; right: boolean; top: boolean; bottom: boolean };

export type Page = {
  /** Null when only part of the paper can be seen. */
  quad: Quad | null;
  centre: Pt;
  /** Share of the picture covered by the paper. */
  area: number;
  touches: Sides;
};

export type Detection = {
  brightness: number;
  page: Page | null;
  /** Which settings found the whole page; try them first on the next frame. */
  variant?: number;
};

/** Marks the largest connected region of `mask` (4-neighbours). */
function largestRegion(mask: Uint8Array, width: number, height: number): { region: Uint8Array; size: number } {
  const seen = new Uint8Array(mask.length);
  const stack = new Int32Array(mask.length);
  let best: number[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue;
    const members: number[] = [];
    let top = 0;
    stack[top++] = start;
    seen[start] = 1;
    while (top) {
      const i = stack[--top]!;
      members.push(i);
      const x = i % width;
      for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
        if (j >= 0 && j < width * height && mask[j] && !seen[j]) { seen[j] = 1; stack[top++] = j; }
      }
    }
    if (members.length > best.length) best = members;
  }
  const region = new Uint8Array(mask.length);
  for (const i of best) region[i] = 1;
  return { region, size: best.length };
}

/** Fills in everything enclosed by the region (printed boxes, text). */
function fillHoles(region: Uint8Array, width: number, height: number): Uint8Array {
  const outside = new Uint8Array(region.length);
  const stack = new Int32Array(region.length);
  let top = 0;
  const push = (i: number) => { if (!region[i] && !outside[i]) { outside[i] = 1; stack[top++] = i; } };
  for (let x = 0; x < width; x++) { push(x); push((height - 1) * width + x); }
  for (let y = 0; y < height; y++) { push(y * width); push(y * width + width - 1); }
  while (top) {
    const i = stack[--top]!;
    const x = i % width;
    if (x > 0) push(i - 1);
    if (x < width - 1) push(i + 1);
    if (i >= width) push(i - width);
    if (i < region.length - width) push(i + width);
  }
  return outside.map((o) => (o ? 0 : 1));
}

function convexHull(points: Pt[]): Pt[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list: Pt[]) => {
    const out: Pt[] = [];
    for (const p of list) {
      while (out.length > 1 && cross(out[out.length - 2]!, out[out.length - 1]!, p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

/** Drops the least important hull vertex until four corners remain. */
function toQuad(hull: Pt[]): Quad | null {
  if (hull.length < 4) return null;
  const points = [...hull];
  while (points.length > 4) {
    let drop = 0;
    let smallest = Infinity;
    for (let i = 0; i < points.length; i++) {
      const loss = polygonArea([points[(i + points.length - 1) % points.length]!, points[i]!, points[(i + 1) % points.length]!]);
      if (loss < smallest) { smallest = loss; drop = i; }
    }
    points.splice(drop, 1);
  }
  return orderCorners(points);
}

/** Moves each corner to where straight lines fitted along the paper's edges cross. */
function sharpenCorners(quad: Quad, outline: Pt[]): Quad {
  const lines = quad.map((a, i) => {
    const b = quad[(i + 1) % 4]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const ux = (b.x - a.x) / length;
    const uy = (b.y - a.y) / length;
    const near = outline.filter((p) => {
      const along = ((p.x - a.x) * ux + (p.y - a.y) * uy) / length;
      const off = Math.abs((p.x - a.x) * uy - (p.y - a.y) * ux);
      return along > 0.08 && along < 0.92 && off < 4;
    });
    if (near.length < 10) return null;
    const mx = near.reduce((n, p) => n + p.x, 0) / near.length;
    const my = near.reduce((n, p) => n + p.y, 0) / near.length;
    let xx = 0;
    let yy = 0;
    let xy = 0;
    for (const p of near) {
      xx += (p.x - mx) ** 2;
      yy += (p.y - my) ** 2;
      xy += (p.x - mx) * (p.y - my);
    }
    const angle = Math.atan2(2 * xy, xx - yy) / 2;
    return { x: mx, y: my, dx: Math.cos(angle), dy: Math.sin(angle) };
  });

  return quad.map((corner, i) => {
    const a = lines[(i + 3) % 4];
    const b = lines[i];
    if (!a || !b) return corner;
    const cross = a.dx * b.dy - a.dy * b.dx;
    if (Math.abs(cross) < 0.2) return corner;
    const t = ((b.x - a.x) * b.dy - (b.y - a.y) * b.dx) / cross;
    const p = { x: a.x + a.dx * t, y: a.y + a.dy * t };
    return Math.hypot(p.x - corner.x, p.y - corner.y) < 10 ? p : corner;
  }) as Quad;
}

/** Keeps a pixel only if everything (or, to grow back, anything) within `r` of it is set. */
function morph(mask: Uint8Array, width: number, height: number, r: number, all: boolean): Uint8Array {
  const pass = (src: Uint8Array, lines: number, length: number, step: number, stride: number) => {
    const out = new Uint8Array(src.length);
    for (let line = 0; line < lines; line++) {
      const base = line * stride;
      let set = 0;
      for (let i = 0; i <= Math.min(r, length - 1); i++) set += src[base + i * step]!;
      for (let i = 0; i < length; i++) {
        const size = Math.min(length - 1, i + r) - Math.max(0, i - r) + 1;
        out[base + i * step] = (all ? set === size : set > 0) ? 1 : 0;
        if (i + r + 1 < length) set += src[base + (i + r + 1) * step]!;
        if (i - r >= 0) set -= src[base + (i - r) * step]!;
      }
    }
    return out;
  };
  return pass(pass(mask, height, width, 1, width), width, height, width, 1);
}

/** Is the inside brighter than the outside along all four sides, as at a paper's edge? */
function hasEdges(image: Gray, quad: Quad): boolean {
  const { width, height, data } = image;
  const offset = Math.max(3, Math.round(Math.max(width, height) / 100));
  const at = (x: number, y: number) =>
    data[Math.min(height - 1, Math.max(0, Math.round(y))) * width + Math.min(width - 1, Math.max(0, Math.round(x)))]!;
  const cx = quad.reduce((n, p) => n + p.x, 0) / 4;
  const cy = quad.reduce((n, p) => n + p.y, 0) / 4;
  let total = 0;
  for (let i = 0; i < 4; i++) {
    const a = quad[i]!;
    const b = quad[(i + 1) % 4]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    let nx = -(b.y - a.y) / length;
    let ny = (b.x - a.x) / length;
    if (nx * (cx - a.x) + ny * (cy - a.y) < 0) { nx = -nx; ny = -ny; }
    let good = 0;
    for (let k = 0; k < 20; k++) {
      const t = 0.07 + (k * 0.86) / 19;
      const x = a.x + (b.x - a.x) * t;
      const y = a.y + (b.y - a.y) * t;
      if (at(x + nx * offset, y + ny * offset) - at(x - nx * offset, y - ny * offset) > 12) good++;
    }
    if (good < 11) return false;
    total += good;
  }
  return total >= 60;
}

/** How sharply brightness changes at each pixel. */
function edgeStrength({ width, height, data }: Gray): Uint8Array {
  const out = new Uint8Array(data.length);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      out[i] = Math.max(Math.abs(data[i + 1]! - data[i - 1]!), Math.abs(data[i + width]! - data[i - width]!));
    }
  }
  return out;
}

/**
 * The paper as seen with one brightness threshold. Edges sharper than `barrier`
 * separate it from surroundings of similar brightness; `radius` trims thin parts.
 */
function regionAt(image: Gray, edges: Uint8Array, threshold: number, radius: number, barrier: number): Page | null {
  const { width, height, data } = image;
  let mask: Uint8Array = data.map((v, i) => (v > threshold && edges[i]! < barrier ? 1 : 0));
  if (radius) mask = morph(mask, width, height, radius, true);
  const largest = largestRegion(mask, width, height);
  if (largest.size < data.length * 0.05) return null;
  let { region } = largest;
  // Grow back what the edges and the trimming took off the rim.
  const rim = radius + (barrier < NO_EDGE ? 2 : 0);
  if (rim) {
    const grown = morph(region, width, height, rim, false);
    region = grown.map((v, i) => (v && data[i]! > threshold ? 1 : 0));
  }
  const filled = fillHoles(region, width, height);
  let area = 0;
  let sumX = 0;
  let sumY = 0;
  const edge: Pt[] = [];
  const counts = { left: 0, right: 0, top: 0, bottom: 0 };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (!filled[i]) continue;
      area++;
      sumX += x;
      sumY += y;
      if (x < 2) counts.left++;
      if (x >= width - 2) counts.right++;
      if (y < 2) counts.top++;
      if (y >= height - 2) counts.bottom++;
      // Points exactly on the outline, between a paper pixel and whatever is beside it.
      if (x === 0 || !filled[i - 1]) edge.push({ x, y: y + 0.5 });
      if (x === width - 1 || !filled[i + 1]) edge.push({ x: x + 1, y: y + 0.5 });
      if (y === 0 || !filled[i - width]) edge.push({ x: x + 0.5, y });
      if (y === height - 1 || !filled[i + width]) edge.push({ x: x + 0.5, y: y + 1 });
    }
  }

  // More than a few percent of a side covered means the paper runs off it.
  const touches: Sides = {
    left: counts.left > height * 2 * 0.03,
    right: counts.right > height * 2 * 0.03,
    top: counts.top > width * 2 * 0.03,
    bottom: counts.bottom > width * 2 * 0.03,
  };
  const cut = touches.left || touches.right || touches.top || touches.bottom;

  let quad: Quad | null = null;
  if (!cut) {
    const rough = toQuad(convexHull(edge));
    quad = rough && sharpenCorners(rough, edge);
    // A whole sheet is very close to a four-sided shape with real edges; other bright things aren't.
    const fit = quad ? area / polygonArea(quad) : 0;
    if (!quad || fit < 0.93 || fit > 1.07 || !hasEdges(image, quad)) return null;
  }

  return { quad, centre: { x: sumX / area / width, y: sumY / area / height }, area: area / data.length, touches };
}

/** An edge at least this sharp separates the paper from what is next to it. */
const EDGE = 22;
/** No edge is this sharp: brightness alone decides. */
const NO_EDGE = 256;

/**
 * Ways of separating paper from its surroundings, likeliest first:
 * [share of the usual threshold, thickness to trim as a share of the picture, edge barrier].
 * Edges cope with a patterned cloth; a lower threshold with a shadow across the page.
 */
const VARIANTS: [number, number, number][] = [
  [1, 0, EDGE],
  [0.8, 0.006, EDGE],
  [1, 0, NO_EDGE],
  [1.15, 0.006, EDGE],
  [0.6, 0.006, EDGE],
  [0.6, 0, NO_EDGE],
  [1, 0.014, EDGE],
];
/** For paper that is only partly in view: trim the pattern of the cloth first. */
const PARTIAL = [6, 0, 2];

/**
 * `image` should show how white each pixel is (see `whiteness`). With `preferred`,
 * the settings that worked on the last frame are tried alone first.
 */
export function detectPage(image: Gray, preferred?: number): Detection {
  const { threshold, contrast, brightness } = otsu(image);
  if (contrast < 25) return { brightness, page: null };
  const edges = edgeStrength(image);
  const side = Math.max(image.width, image.height);
  const look = (i: number) => {
    const [level, trim, barrier] = VARIANTS[i]!;
    return regionAt(image, edges, threshold * level, Math.round(trim * side), barrier);
  };

  if (preferred !== undefined) {
    const page = look(preferred);
    if (page?.quad) return { brightness, page, variant: preferred };
  }

  // The largest clean four-sided result wins.
  let best: { page: Page; variant: number } | undefined;
  for (let i = 0; i < VARIANTS.length; i++) {
    const page = look(i);
    if (page?.quad && page.area > (best?.page.area ?? 0) * 1.02) best = { page, variant: i };
  }
  if (best) return { brightness, ...best };

  // No whole page: report which way the visible part runs off.
  for (const i of PARTIAL) {
    const page = look(i);
    if (page) return { brightness, page };
  }
  return { brightness, page: null };
}

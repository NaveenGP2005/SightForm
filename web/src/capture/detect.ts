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

export type Detection = { brightness: number; page: Page | null };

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

/** The paper as seen with one particular brightness threshold. */
function regionAt(image: Gray, threshold: number): Page | null {
  const { width, height, data } = image;
  const mask = data.map((v) => (v > threshold ? 1 : 0));
  const { region, size } = largestRegion(mask, width, height);
  if (size < data.length * 0.06) return null;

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
    // A whole sheet is very close to a four-sided shape; other bright things aren't.
    const fit = quad ? area / polygonArea(quad) : 0;
    if (fit < 0.93 || fit > 1.07) return null;
  }

  return { quad, centre: { x: sumX / area / width, y: sumY / area / height }, area: area / data.length, touches };
}

export function detectPage(image: Gray): Detection {
  const { threshold, contrast, brightness } = otsu(image);
  if (contrast < 40) return { brightness, page: null };

  // A shadow can make part of the paper darker than the rest, so lower thresholds
  // are tried too. The largest clean four-sided result wins.
  const seen = [1, 0.75, 0.55].map((factor) => regionAt(image, threshold * factor));
  const whole = seen.filter((p): p is Page => !!p?.quad).sort((a, b) => b.area - a.area);
  return { brightness, page: whole[0] ?? seen[0] ?? null };
}

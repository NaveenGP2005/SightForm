/** Points, four-corner shapes and perspective transforms (homographies). */
export type Pt = { x: number; y: number };
/** Corners clockwise from the top-left. */
export type Quad = [Pt, Pt, Pt, Pt];
/** Row-major 3x3 matrix. */
export type Mat3 = number[];

export const distance = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

export function polygonArea(points: Pt[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

/** Puts four points in top-left, top-right, bottom-right, bottom-left order. */
export function orderCorners(points: Pt[]): Quad {
  const cx = points.reduce((n, p) => n + p.x, 0) / points.length;
  const cy = points.reduce((n, p) => n + p.y, 0) / points.length;
  const around = [...points].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  let first = 0;
  for (let i = 1; i < 4; i++) if (around[i]!.x + around[i]!.y < around[first]!.x + around[first]!.y) first = i;
  return rotateQuad(around as Quad, first);
}

/** Re-labels which corner counts as top-left (a quarter turn per step). */
export const rotateQuad = (q: Quad, k: number): Quad => [q[k % 4]!, q[(k + 1) % 4]!, q[(k + 2) % 4]!, q[(k + 3) % 4]!];

/** Is the point inside a convex shape whose corners run in order? */
export function inside(quad: Quad, x: number, y: number): boolean {
  let side = 0;
  for (let i = 0; i < 4; i++) {
    const a = quad[i]!;
    const b = quad[(i + 1) % 4]!;
    const cross = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
    if (cross * side < 0) return false;
    if (cross) side = cross;
  }
  return true;
}

export function apply(h: Mat3, x: number, y: number): Pt {
  const w = h[6]! * x + h[7]! * y + h[8]!;
  return { x: (h[0]! * x + h[1]! * y + h[2]!) / w, y: (h[3]! * x + h[4]! * y + h[5]!) / w };
}

export function multiply(a: Mat3, b: Mat3): Mat3 {
  const out = new Array<number>(9);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) out[r * 3 + c] = a[r * 3]! * b[c]! + a[r * 3 + 1]! * b[3 + c]! + a[r * 3 + 2]! * b[6 + c]!;
  }
  return out;
}

function solve(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r]![col]!) > Math.abs(m[pivot]![col]!)) pivot = r;
    if (Math.abs(m[pivot]![col]!) < 1e-10) return null;
    [m[col], m[pivot]] = [m[pivot]!, m[col]!];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = m[r]![col]! / m[col]![col]!;
      for (let c = col; c <= n; c++) m[r]![c]! -= f * m[col]![c]!;
    }
  }
  return m.map((row, i) => row[n]! / row[i]!);
}

// Centres and scales points so the equations stay well behaved.
function normaliser(points: Pt[]) {
  const cx = points.reduce((n, p) => n + p.x, 0) / points.length;
  const cy = points.reduce((n, p) => n + p.y, 0) / points.length;
  const mean = points.reduce((n, p) => n + Math.hypot(p.x - cx, p.y - cy), 0) / points.length || 1;
  const s = Math.SQRT2 / mean;
  return {
    forward: [s, 0, -s * cx, 0, s, -s * cy, 0, 0, 1],
    inverse: [1 / s, 0, cx, 0, 1 / s, cy, 0, 0, 1],
  };
}

/** The transform taking `from[i]` to `to[i]`; least squares when there are more than four pairs. */
export function homography(from: Pt[], to: Pt[]): Mat3 | null {
  if (from.length < 4 || from.length !== to.length) return null;
  const a = normaliser(from);
  const b = normaliser(to);
  const ata = Array.from({ length: 8 }, () => new Array<number>(8).fill(0));
  const atb = new Array<number>(8).fill(0);
  const add = (row: number[], value: number) => {
    for (let i = 0; i < 8; i++) {
      for (let j = 0; j < 8; j++) ata[i]![j]! += row[i]! * row[j]!;
      atb[i]! += row[i]! * value;
    }
  };
  for (let i = 0; i < from.length; i++) {
    const p = apply(a.forward, from[i]!.x, from[i]!.y);
    const q = apply(b.forward, to[i]!.x, to[i]!.y);
    add([p.x, p.y, 1, 0, 0, 0, -q.x * p.x, -q.x * p.y], q.x);
    add([0, 0, 0, p.x, p.y, 1, -q.y * p.x, -q.y * p.y], q.y);
  }
  const h = solve(ata, atb);
  return h && multiply(b.inverse, multiply([...h, 1], a.forward));
}

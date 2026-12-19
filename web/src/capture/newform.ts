/**
 * A form the app has never seen: which way up is it, what is its fingerprint,
 * and can we tell that nobody has written on it? There is no blank copy to
 * compare with, so the writing check is weaker than for a known form (blank.ts):
 * it finds writing inside boxes, above short lines and in blue pen. It can miss
 * black writing elsewhere, which is why the person is also asked, and why the
 * backend deletes a page in which Textract finds handwriting.
 */
import { markSize } from './blank';
import { resize, type Gray } from './image';

/** Darker than this (after removing shadows) counts as ink. */
const INK = 175;
const RULE = 190;
/** Logos, stamps and form numbers live in this top share of a page; answers don't. */
const HEADER = 0.085;

/**
 * How crisp the print is, whatever its contrast: the share of change between
 * neighbouring pixels that happens abruptly. Falls as a picture blurs.
 */
export function crispness(page: Gray): number {
  const { width, height, data } = page;
  let abrupt = 0;
  let change = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const gx = data[i + 1]! - data[i - 1]!;
      const gy = data[i + width]! - data[i - width]!;
      const g = gx * gx + gy * gy;
      if (g < 1600) continue;
      const lap = 4 * data[i]! - data[i - 1]! - data[i + 1]! - data[i - width]! - data[i + width]!;
      abrupt += lap * lap;
      change += g;
    }
  }
  return change ? abrupt / change : 0;
}

/**
 * Printed English text has more capitals and tall letters than letters that
 * hang below, so in upright text the bottoms of letters line up better than the
 * tops. Positive means upright.
 */
export function uprightScore(page: Gray): number {
  const { width, height, data } = page;
  const seen = new Uint8Array(data.length);
  const letters: { x: number; top: number; bottom: number }[] = [];
  const stack: number[] = [];
  const small = width / 1654;

  for (let start = 0; start < data.length; start++) {
    if (seen[start] || data[start]! >= INK) continue;
    let x0 = width, x1 = 0, y0 = height, y1 = 0;
    stack.push(start);
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % width;
      const y = (i - x) / width;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (const j of [i - 1, i + 1, i - width, i + width]) {
        if (j >= 0 && j < data.length && !seen[j] && data[j]! < INK) { seen[j] = 1; stack.push(j); }
      }
    }
    const h = y1 - y0 + 1;
    const w = x1 - x0 + 1;
    if (h >= 12 * small && h <= 70 * small && w >= 3 * small && w <= 70 * small) {
      letters.push({ x: x0, top: y0, bottom: y1 });
    }
  }

  // Letters whose middles are close together belong to one line of text.
  letters.sort((a, b) => a.top + a.bottom - (b.top + b.bottom));
  let score = 0;
  let line: typeof letters = [];
  const finish = () => {
    if (line.length >= 6) {
      const aligned = (values: number[]) =>
        Math.max(...values.map((v) => values.filter((u) => Math.abs(u - v) <= 2).length)) / values.length;
      score += (aligned(line.map((l) => l.bottom)) - aligned(line.map((l) => l.top))) * line.length;
    }
    line = [];
  };
  for (const letter of letters) {
    const last = line.at(-1);
    if (last && (letter.top + letter.bottom - last.top - last.bottom) / 2 > 10 * small) finish();
    line.push(letter);
  }
  finish();
  return score;
}

const GRID = 16;
/** A cell of the grid counts as printed above this share of ink. */
const CELL_INK = 0.035;

/**
 * 256 bits saying where the print is. Measured over the printed area only, so a
 * printer that shrinks or shifts the form gives the same fingerprint.
 */
export function pageSignature(page: Gray): string {
  const { width, height, data } = page;
  const mx = Math.round(width * 0.03);
  const my = Math.round(height * 0.025);
  const rows = new Uint32Array(height);
  const cols = new Uint32Array(width);
  for (let y = my; y < height - my; y++) {
    for (let x = mx; x < width - mx; x++) {
      if (data[y * width + x]! < INK) { rows[y]!++; cols[x]!++; }
    }
  }
  // Ignore specks: a row or column counts once a short stroke's worth is inked.
  const first = (a: Uint32Array) => Math.max(0, a.findIndex((n) => n >= 6));
  const last = (a: Uint32Array) => {
    for (let i = a.length - 1; i >= 0; i--) if (a[i]! >= 6) return i;
    return a.length - 1;
  };
  const left = first(cols);
  const top = first(rows);
  const w = Math.max(GRID, last(cols) - left + 1);
  const h = Math.max(GRID, last(rows) - top + 1);

  let hex = '';
  let nibble = 0;
  for (let cell = 0; cell < GRID * GRID; cell++) {
    const cx = cell % GRID;
    const cy = Math.floor(cell / GRID);
    let ink = 0;
    let n = 0;
    for (let y = top + Math.floor((cy * h) / GRID); y < top + Math.floor(((cy + 1) * h) / GRID) && y < height; y++) {
      for (let x = left + Math.floor((cx * w) / GRID); x < left + Math.floor(((cx + 1) * w) / GRID) && x < width; x++) {
        if (data[y * width + x]! < INK) ink++;
        n++;
      }
    }
    nibble = (nibble << 1) | (ink > n * CELL_INK ? 1 : 0);
    if (cell % 4 === 3) { hex += nibble.toString(16); nibble = 0; }
  }
  return hex;
}

/** Long straight dark runs, horizontal or vertical: the form's ruled lines. */
export function ruledLines(page: Gray, length: number, shade = RULE): { flat: Uint8Array; upright: Uint8Array } {
  const { width, height, data } = page;
  const dark = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && data[y * width + x]! < shade;
  const flat = new Uint8Array(data.length);
  const upright = new Uint8Array(data.length);
  const scan = (outer: number, inner: number, at: (o: number, i: number) => boolean, mark: (o: number, i: number) => void) => {
    for (let o = 0; o < outer; o++) {
      let from = 0;
      for (let i = 0; i <= inner; i++) {
        if (i < inner && at(o, i)) continue;
        if (i - from >= length) for (let k = from; k < i; k++) mark(o, k);
        from = i + 1;
      }
    }
  };
  // A pixel of slack on either side lets a very slightly tilted line stay whole.
  scan(height, width, (y, x) => dark(x, y - 1) || dark(x, y) || dark(x, y + 1), (y, x) => { if (dark(x, y)) flat[y * width + x] = 1; });
  scan(width, height, (x, y) => dark(x - 1, y) || dark(x, y) || dark(x + 1, y), (x, y) => { if (dark(x, y)) upright[y * width + x] = 1; });
  return { flat, upright };
}

export type Region = { left: number; top: number; right: number; bottom: number; pixels: number };

/** Connected areas of pixels where `open` is true. */
export function regions(width: number, height: number, open: (i: number) => boolean): Region[] {
  const seen = new Uint8Array(width * height);
  const out: Region[] = [];
  const stack: number[] = [];
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || !open(start)) continue;
    const r = { left: width, top: height, right: 0, bottom: 0, pixels: 0 };
    stack.push(start);
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % width;
      const y = (i - x) / width;
      r.pixels++;
      r.left = Math.min(r.left, x); r.right = Math.max(r.right, x + 1);
      r.top = Math.min(r.top, y); r.bottom = Math.max(r.bottom, y + 1);
      const step = (j: number) => { if (!seen[j] && open(j)) { seen[j] = 1; stack.push(j); } };
      if (x > 0) step(i - 1);
      if (x < width - 1) step(i + 1);
      if (y > 0) step(i - width);
      if (y < height - 1) step(i + width);
    }
    out.push(r);
  }
  return out;
}

export type NewReport = {
  blank: boolean;
  /** Enclosed boxes found, and how many of them hold ink. */
  boxes: number;
  inkedBoxes: number;
  inkedLines: number;
  /** Size of the marks in blue pen. */
  blue: number;
};

/**
 * `page` is straightened and shadow-free. `blueness` is the same page showing how
 * much bluer than red each pixel of the photo was.
 */
export function checkNewBlank(page: Gray, blueness?: Gray): NewReport {
  const { width, height, data } = page;
  const scale = width / 1654;
  const { flat, upright } = ruledLines(page, Math.round(40 * scale));

  // Widen the lines a little so that corners close.
  const wall = new Uint8Array(data.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!flat[y * width + x] && !upright[y * width + x]) continue;
      for (let v = Math.max(0, y - 2); v <= Math.min(height - 1, y + 2); v++) {
        for (let u = Math.max(0, x - 2); u <= Math.min(width - 1, x + 2); u++) wall[v * width + u] = 1;
      }
    }
  }

  const boxes = regions(width, height, (i) => !wall[i]).filter((r) => {
    const w = r.right - r.left;
    const h = r.bottom - r.top;
    return w >= 25 * scale && h >= 25 * scale && w <= width * 0.92 && h <= height * 0.4 && r.pixels >= w * h * 0.7 &&
      r.bottom > height * HEADER;
  });

  const ink = (x: number, y: number) => data[y * width + x]! < INK && !wall[y * width + x];
  const inkedBoxes = boxes.filter((r) => {
    const size = (r.right - r.left) * (r.bottom - r.top);
    const limit = size < 8000 * scale * scale ? 60 : 130;
    return markSize(width, r.left + 3, r.top + 3, r.right - 3, r.bottom - 3, ink, 25, 8) >= limit;
  }).length;

  /** How much of the page's width is ruled at about this height, even if in pieces. */
  const ruledAcross = (from: number, to: number) => {
    let columns = 0;
    for (let x = 0; x < width; x++) {
      for (let y = Math.max(0, from); y < Math.min(height, to); y++) {
        if (flat[y * width + x]) { columns++; break; }
      }
    }
    return columns;
  };

  // Short lines to write on, such as "Date: ______".
  const inkedLines = regions(width, height, (i) => flat[i] === 1).filter((line) => {
    const long = line.right - line.left;
    if (long < 120 * scale || long > width * 0.6 || line.bottom - line.top > 8 || line.top <= height * HEADER) return false;
    const onBox = boxes.some(
      (b) => line.left < b.right + 8 && line.right > b.left - 8 && line.top < b.bottom + 8 && line.bottom > b.top - 8,
    );
    // A heading's underline that broke into pieces is not a line to write on.
    if (onBox || ruledAcross(line.top - 6, line.bottom + 6) > width * 0.75) return false;
    const top = Math.max(0, line.top - Math.round(45 * scale));
    return markSize(width, line.left + 4, top, line.right - 4, line.top - 4, ink, 25, 8) >= 130;
  }).length;

  const blue = blueness
    ? markSize(width, 0, 0, width, height, (x, y) => blueness.data[y * width + x]! > 35 && data[y * width + x]! < 210, 40, 10)
    : 0;

  return { blank: inkedBoxes === 0 && inkedLines === 0 && blue < 150, boxes: boxes.length, inkedBoxes, inkedLines, blue };
}

/** Paints the outer strip white: it is not checked for writing, so it is not sent. */
export function clearBorder(page: Gray): Gray {
  const { width, height, data } = page;
  const mx = Math.round(width * 0.03);
  const my = Math.round(height * 0.025);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x < mx || x >= width - mx || y < my || y >= height - my) data[y * width + x] = 255;
    }
  }
  return page;
}

/** Half size, for the orientation test. */
export const forOrientation = (page: Gray) => resize(page, Math.round(page.width / 2), Math.round(page.height / 2));

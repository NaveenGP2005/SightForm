/** Draws the app icons (a page, its filled lines and a tick):  npx tsx scripts/make-icons.ts */
import { mkdirSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

const NAVY = [11, 18, 32];
const WHITE = [245, 247, 250];
const YELLOW = [255, 209, 71];
const out = new URL('../public/icons/', import.meta.url);
mkdirSync(out, { recursive: true });

/** Distance from p to the segment a–b, in icon units (0..1). */
function near(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const t = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
  return Math.hypot(px - ax - t * (bx - ax), py - ay - t * (by - ay));
}

/** Everything sits inside the middle 80%, so a round or squircle mask cuts nothing. */
function colour(x: number, y: number) {
  if (near(x, y, 0.47, 0.64, 0.56, 0.73) < 0.035 || near(x, y, 0.56, 0.73, 0.75, 0.52) < 0.035) return YELLOW;
  if (x < 0.28 || x > 0.72 || y < 0.19 || y > 0.81) return NAVY;
  const line = [0.3, 0.4, 0.5].some((at) => Math.abs(y - at) < 0.022 && x > 0.35 && x < (at === 0.5 ? 0.55 : 0.65));
  return line ? NAVY : WHITE;
}

for (const size of [192, 512]) {
  const png = new PNG({ width: size, height: size });
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Four samples a pixel keeps the edges smooth.
      const sum = [0, 0, 0];
      for (const [dx, dy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
        colour((x + dx!) / size, (y + dy!) / size).forEach((v, c) => (sum[c]! += v / 4));
      }
      png.data.set([...sum.map(Math.round), 255], (y * size + x) * 4);
    }
  }
  writeFileSync(new URL(`icon-${size}.png`, out), PNG.sync.write(png));
}
console.log('public/icons written');

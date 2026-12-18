import { afterEach, describe, expect, it } from 'vitest';
import { apply, homography, orderCorners, type Pt } from '../src/capture/geometry';
import { detectPage } from '../src/capture/detect';
import { createGray, resize, shrink, type Gray } from '../src/capture/image';
import { prepareTemplate } from '../src/capture/match';
import { processPhoto } from '../src/capture/pipeline';
import { sample } from './helpers';
import { boxOf, handwriting, loadForm, photograph, random, STRAIGHT, write, type SceneOptions } from './scenes';

const form = loadForm();
const blueprint = sample();
const template = prepareTemplate(form);
const run = (page: Gray, options?: SceneOptions) => processPhoto(photograph(page, options), template, blueprint);

// These tests compute without pausing; let the test runner's messages through between them.
afterEach(() => new Promise<void>((done) => setImmediate(done)));

/** Everyday variations: tilt, turn, light, noise, curl. */
const SCENES: [string, SceneOptions][] = [
  ['straight', {}],
  ['tilted', { quad: [[0.14, 0.07], [0.87, 0.11], [0.93, 0.9], [0.06, 0.88]], seed: 11 }],
  ['turned a little', { quad: [[0.18, 0.07], [0.91, 0.13], [0.82, 0.93], [0.09, 0.87]], seed: 12 }],
  ['dim winter room', { cloth: 22, paper: 120, noise: 8, seed: 13 }],
  ['shadow across it', { shade: 0.45, seed: 14 }],
  ['curled paper', { curl: 7, seed: 15 }],
  ['farther away', { quad: [[0.2, 0.19], [0.8, 0.2], [0.79, 0.82], [0.21, 0.81]], seed: 16 }],
];

describe('geometry', () => {
  it('maps four corners exactly and orders them from the top-left', () => {
    const from: Pt[] = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 200 }, { x: 0, y: 200 }];
    const to: Pt[] = [{ x: 10, y: 20 }, { x: 180, y: 30 }, { x: 200, y: 390 }, { x: 5, y: 370 }];
    const h = homography(from, to)!;
    from.forEach((p, i) => {
      expect(apply(h, p.x, p.y).x).toBeCloseTo(to[i]!.x, 6);
      expect(apply(h, p.x, p.y).y).toBeCloseTo(to[i]!.y, 6);
    });
    expect(orderCorners([to[2]!, to[0]!, to[3]!, to[1]!])).toEqual(to);
  });
});

describe('finding the page', () => {
  it('locates the corners to within a few pixels', () => {
    for (const [name, options] of SCENES) {
      const photo = photograph(form, options);
      const { image, scale } = shrink(photo, 640);
      const quad = detectPage(image).page?.quad;
      expect(quad, name).toBeTruthy();
      (options.quad ?? STRAIGHT).forEach(([x, y], i) => {
        expect(Math.hypot(quad![i]!.x * scale - x * 1500, quad![i]!.y * scale - y * 2000), `${name} corner ${i}`).toBeLessThan(14);
      });
    }
  }, 60_000);

  it('says which side the paper is running off', () => {
    const off = (dx: number, dy: number) => {
      const quad = STRAIGHT.map(([x, y]) => [x + dx, y + dy] as [number, number]);
      return detectPage(shrink(photograph(form, { quad }), 320).image).page!;
    };
    expect(off(-0.3, 0)).toMatchObject({ quad: null, touches: { left: true, right: false, top: false, bottom: false } });
    expect(off(0.3, 0).touches).toMatchObject({ right: true, left: false });
    expect(off(0, -0.3).touches).toMatchObject({ top: true, bottom: false });
    expect(off(0, 0.3).touches).toMatchObject({ bottom: true, top: false });
  }, 30_000);

  it('finds nothing on an empty table or in the dark', () => {
    const empty = createGray(300, 400);
    const next = random(3);
    empty.data.forEach((_, i) => { empty.data[i] = 35 + next() * 12; });
    expect(detectPage(empty).page).toBeNull();
    expect(detectPage(createGray(300, 400)).page).toBeNull();
  });
});

describe('the kept image', () => {
  it('takes the bottom line and the outer strip from the blank form, with nothing else in them', () => {
    const rows = (image: Gray, from: number, to: number) => Buffer.from(image.data.subarray(from * image.width, to * image.width));
    const footer = 2262; // just above the last printed line, which spans rows 2266-2287
    const page = run(form).page!;
    expect(rows(page, footer, form.height).equals(rows(form, footer, form.height))).toBe(true);
    const noted = run(write(form, handwriting(30, 20, 1, 3))).page!;
    expect(rows(noted, 0, 40).equals(rows(form, 0, 40))).toBe(true);
  }, 60_000);
});

describe('on a patterned bedsheet', () => {
  const bed: SceneOptions = { patterned: true, shade: 0.35, seed: 41 };

  it('finds the whole page, not the stripes around it', () => {
    for (const quad of [STRAIGHT, SCENES[1]![1].quad!]) {
      const { image, scale } = shrink(photograph(form, { ...bed, quad }), 320);
      const found = detectPage(image).page?.quad;
      expect(found).toBeTruthy();
      quad.forEach(([x, y], i) => {
        expect(Math.hypot(found![i]!.x * scale - x * 1500, found![i]!.y * scale - y * 2000), `corner ${i}`).toBeLessThan(16);
      });
    }
  }, 30_000);

  it('accepts a blank copy and refuses a written one', () => {
    expect(run(form, bed).status).toBe('blank');
    const box = boxOf(blueprint, 'name');
    expect(run(write(form, handwriting(box.x + 40, box.y + box.h / 2, 6, 5)), bed).status).toBe('written');
  }, 60_000);

  it('still says which way to move when part of the page is out of view', () => {
    const quad = STRAIGHT.map(([x, y]) => [x - 0.3, y] as [number, number]);
    const page = detectPage(shrink(photograph(form, { ...bed, quad }), 320).image).page!;
    expect(page.quad).toBeNull();
    expect(page.touches.left).toBe(true);
    expect(page.touches.right).toBe(false);
  }, 30_000);
});

describe('a blank copy is accepted', () => {
  it.each(SCENES)('%s', (_name, options) => {
    const result = run(form, options);
    expect(result.report, JSON.stringify(result)).toBeDefined();
    expect({ status: result.status, written: result.report!.written, extra: result.report!.extraInk })
      .toMatchObject({ status: 'blank', written: [] });
  }, 30_000);

  it.each([90, 180, 270])('held the other way round: %i degrees', (turn) => {
    const shift = turn / 90;
    // Same outline in the photo, but the page's top-left starts at a different corner.
    const outline: [number, number][] = turn === 180 ? STRAIGHT : [[0.06, 0.22], [0.94, 0.22], [0.94, 0.78], [0.06, 0.78]];
    const quad = outline.map((_, i) => outline[(i + shift) % 4]!);
    const result = run(form, { quad, seed: 20 + turn });
    expect(result.status).toBe('blank');
  }, 30_000);
});

/** The form as a printer might put it on the paper: scaled and off-centre. */
function printed(page: Gray, scale: number, dx: number, dy: number): Gray {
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

describe('printers that shrink or shift the page', () => {
  const box = boxOf(blueprint, 'name');
  const filled = write(form, handwriting(box.x + 40, box.y + box.h / 2, 6, 5));

  it.each([
    [0.97, 0, 0], [0.94, 0, 0], [0.9, 0, 0], [1, 40, 30], [1, -40, -30], [0.95, -35, 45],
  ])('printed at %f, moved by %i, %i', (scale, dx, dy) => {
    expect(run(printed(form, scale, dx, dy)).status).toBe('blank');
    const result = run(printed(filled, scale, dx, dy));
    expect(result.status).toBe('written');
    expect(result.report!.written).toContain('name');
  }, 60_000);
});

describe('a written copy is refused', () => {
  const written = (id: string, letters: number, seed: number, level = 70, thickness = 4) => {
    const box = boxOf(blueprint, id);
    return write(form, handwriting(box.x + 40, box.y + box.h / 2, letters, seed, level, thickness));
  };

  it.each([
    ['name', 8], ['ppo', 6], ['aadhaar', 12], ['dob', 5], ['address', 10], ['mobile', 2],
  ])('writing in %s', (id, letters) => {
    const result = run(written(id, letters, id.length + letters), SCENES[1]![1]);
    expect(result.status).toBe('written');
    expect(result.report!.written).toContain(id);
  }, 30_000);

  it.each(['decl_alive', 'health_shield'])('a tick in %s', (id) => {
    const box = boxOf(blueprint, id);
    const tick = write(form, [{ level: 60, thickness: 5, points: [
      { x: box.x + 10, y: box.y + 30 }, { x: box.x + 24, y: box.y + 44 }, { x: box.x + 48, y: box.y + 12 },
    ] }]);
    const result = run(tick, SCENES[4]![1]);
    expect(result.report!.written).toContain(id);
  }, 30_000);

  it('a single short word in faint blue ink, on curled paper in a dim room', () => {
    const result = run(written('name', 3, 5, 130, 3), { cloth: 25, paper: 140, curl: 5, noise: 7, seed: 31 });
    expect(result.status).toBe('written');
  }, 30_000);

  it('a note in the margin, outside every box', () => {
    const result = run(write(form, handwriting(600, 1850, 9, 4)), SCENES[0]![1]);
    expect(result.status).toBe('written');
    expect(result.report!.extraInk).toBeGreaterThanOrEqual(400);
  }, 30_000);

  it('a signature', () => {
    const box = boxOf(blueprint, 'signature');
    const result = run(write(form, handwriting(box.x + 80, box.y + 90, 9, 8)), SCENES[2]![1]);
    expect(result.report!.written).toContain('signature');
  }, 30_000);
});

describe('refusing to guess', () => {
  it('does not recognise a different page', () => {
    const other = createGray(form.width, form.height);
    other.data.fill(255);
    const next = random(99);
    const marks = Array.from({ length: 160 }, (_, i) => handwriting(100 + next() * 1100, 120 + next() * 2000, 9, i + 1, 30, 6)).flat();
    expect(['unknown_form', 'blurry']).toContain(run(write(other, marks)).status);
  }, 30_000);

  it('does not accept a badly blurred photo', () => {
    expect(['blurry', 'unknown_form']).toContain(run(form, { blur: 9 }).status);
  }, 60_000);

  it('reports when there is no whole page', () => {
    const quad = STRAIGHT.map(([x, y]) => [x + 0.4, y] as [number, number]);
    expect(run(form, { quad }).status).toBe('no_page');
  }, 30_000);
});

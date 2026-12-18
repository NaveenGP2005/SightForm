/** A form there is no template for: orientation, fingerprint and the writing check. */
import { afterEach, describe, expect, it } from 'vitest';
import { distance, MAX_DISTANCE } from '../../functions/shared/api';
import { createGray, type Gray } from '../src/capture/image';
import { prepareTemplate } from '../src/capture/match';
import { crispness, pageSignature } from '../src/capture/newform';
import { processNewPhoto, processPhoto } from '../src/capture/pipeline';
import { sample } from './helpers';
import { boxOf, handwriting, loadForm, photograph, printed, write, type SceneOptions } from './scenes';

const form = loadForm();
const blueprint = sample();
const ideal = pageSignature(form);
const run = (page: Gray, options?: SceneOptions) => processNewPhoto(photograph(page, options));
const seen = (page: Gray, options?: SceneOptions) => {
  const result = run(page, options);
  if (!('report' in result)) throw new Error(result.status);
  return result;
};

afterEach(() => new Promise<void>((done) => setImmediate(done)));

const SCENES: [string, SceneOptions][] = [
  ['straight', {}],
  ['tilted', { quad: [[0.14, 0.07], [0.87, 0.11], [0.93, 0.9], [0.06, 0.88]], seed: 11 }],
  ['turned a little', { quad: [[0.18, 0.07], [0.91, 0.13], [0.82, 0.93], [0.09, 0.87]], seed: 12 }],
  ['dim winter room', { cloth: 22, paper: 120, noise: 8, seed: 13 }],
  ['shadow across it', { shade: 0.45, seed: 14 }],
  ['curled paper', { curl: 7, seed: 15 }],
  ['farther away', { quad: [[0.2, 0.19], [0.8, 0.2], [0.79, 0.82], [0.21, 0.81]], seed: 16 }],
  ['patterned bedsheet', { patterned: true, seed: 17 }],
  ['upside down', { quad: [[0.89, 0.91], [0.11, 0.91], [0.11, 0.09], [0.89, 0.09]] }],
  ['sideways', { width: 2000, height: 1500, quad: [[0.91, 0.11], [0.91, 0.89], [0.09, 0.89], [0.09, 0.11]] }],
];

describe('a blank page of an unknown form', () => {
  it.each(SCENES)('%s: accepted, right way up, same fingerprint', (_, options) => {
    const result = seen(form, options);
    expect(result.status).toBe('blank');
    expect(distance(result.signature, ideal)).toBeLessThanOrEqual(MAX_DISTANCE);
  });

  it.each([[0.94, 0, 0], [0.9, 0, 0], [1, 40, 30]])('printed at %f, moved by %i, %i: same fingerprint', (scale, dx, dy) => {
    expect(distance(seen(printed(form, scale, dx, dy)).signature, ideal)).toBeLessThanOrEqual(MAX_DISTANCE);
  });

  it('gives a different layout a different fingerprint', () => {
    const band = Math.floor(form.height / 8);
    const other = createGray(form.width, form.height);
    other.data.fill(255);
    [0, 1, 4, 5, 2, 3, 6, 7].forEach((from, to) =>
      other.data.set(form.data.subarray(from * band * form.width, (from + 1) * band * form.width), to * band * form.width));
    expect(distance(pageSignature(other), ideal)).toBeGreaterThan(MAX_DISTANCE);
  });
});

describe('writing on an unknown form', () => {
  const tick = (id: string) => {
    const b = boxOf(blueprint, id);
    return [{ points: [{ x: b.x + 8, y: b.y + 30 }, { x: b.x + 24, y: b.y + 46 }, { x: b.x + 50, y: b.y + 10 }], thickness: 5, level: 60 }];
  };
  const text = (id: string, letters: number, level?: number) => {
    const b = boxOf(blueprint, id);
    return handwriting(b.x + 30, b.y + b.h / 2, letters, 5, level, level ? 3 : 4);
  };

  it.each([
    ['a name', text('name', 4)],
    ['an Aadhaar number', text('aadhaar', 4)],
    ['an address', text('address', 4)],
    ['a signature', text('signature', 9)],
    ['three faint letters', text('name', 3, 140)],
    ['a tick', tick('decl_alive')],
    ['a tick on the insurance box', tick('health_shield')],
    ['a date on the line', handwriting(230, form.height - 190, 6, 9)],
  ])('sees %s', (_, strokes) => {
    expect(seen(write(form, strokes), { seed: 21 }).status).toBe('written');
  });

  it('sees blue pen anywhere, even away from boxes and lines', () => {
    const photo = photograph(form, {});
    const blueness = createGray(photo.width, photo.height);
    // A blue scribble in the right margin: dark in grey, bluer than red.
    const stroke = handwriting(1180, 1700, 6, 4);
    const marked = write(createGray(photo.width, photo.height), []);
    marked.data.fill(255);
    const ink = write(marked, stroke);
    ink.data.forEach((v, i) => { if (v < 255) { photo.data[i] = 80; blueness.data[i] = 90; } });
    const result = processNewPhoto(photo, photo, blueness);
    expect(result.status).toBe('written');
  });
});

describe('a form read from someone\'s photo', () => {
  it('is recognised in other photos, and writing on it is still seen', () => {
    // A photographed page is softer than a rendered one, and is the template for every later user.
    const first = seen(form, { blur: 1, seed: 40 });
    const template = prepareTemplate(first.page);
    const again = (page: Gray, seed: number) =>
      processPhoto(photograph(page, { seed, shade: 0.3, quad: [[0.14, 0.07], [0.87, 0.11], [0.93, 0.9], [0.06, 0.88]] }), template, blueprint);
    const b = boxOf(blueprint, 'name');

    expect(again(form, 41).status).toBe('blank');
    const written = again(write(form, handwriting(b.x + 40, b.y + b.h / 2, 6, 5)), 42);
    expect(written.status).toBe('written');
    expect(written.report!.written).toEqual(['name']);
  }, 30_000);
});

describe('a bad picture', () => {
  it('asks again when blurred', () => expect(run(form, { blur: 7 }).status).toBe('blurry'));
  it('asks again when there is no page', () => expect(processNewPhoto(createGray(600, 800)).status).toBe('no_page'));
  it('scores a blurred page lower', () => {
    expect(crispness(photograph(form, { blur: 3 }))).toBeLessThan(crispness(photograph(form, { blur: 0 })));
  });
});

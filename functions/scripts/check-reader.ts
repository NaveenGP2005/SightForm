/**
 * Reads the sample form with real Rekognition, both the clean page and simulated
 * phone photos of it, and compares with where the boxes really are:
 *   npm run check-reader            (uses the current AWS profile; costs under 5 cents)
 *   npm run check-reader -- record  also saves what was read, for the tests
 */
import { readFileSync, writeFileSync } from 'node:fs';
import jpeg from 'jpeg-js';
import { processNewPhoto } from '../../web/src/capture/pipeline';
import { toRgba, type Gray } from '../../web/src/capture/image';
import type { Blueprint, Box } from '../../web/src/types';
import { loadForm, photograph, type SceneOptions } from '../../web/tests/scenes';
import { decode, rekognition } from '../blueprint/rekognition';
import { findBoxes, readLines, toBlocks } from '../shared/reader';
import { readLayout } from '../shared/textract';

const truth = JSON.parse(readFileSync(new URL('../../web/public/sample/blueprint.json', import.meta.url), 'utf8')) as Blueprint;
const form = loadForm();

const scenes: [string, SceneOptions | null][] = [
  ['clean page', null],
  ['straight', {}],
  ['tilted', { quad: [[0.14, 0.07], [0.87, 0.11], [0.93, 0.9], [0.06, 0.88]], seed: 11 }],
  ['dim room', { paper: 150, noise: 10, seed: 3 }],
  ['shadow', { shade: 0.35, seed: 5 }],
  ['curled', { curl: 5, seed: 9 }],
  ['farther', { quad: [[0.2, 0.18], [0.8, 0.18], [0.8, 0.82], [0.2, 0.82]], seed: 13 }],
];

const iou = (a: Box, b: Box) => {
  const w = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const h = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return (w * h) / (a.w * a.h + b.w * b.h - w * h);
};

/** What the phone would upload from this photo. */
function upload(options: SceneOptions | null): Gray {
  if (!options) return form;
  const result = processNewPhoto(photograph(form, options));
  if (result.status !== 'blank') throw new Error(`phone says ${result.status}`);
  const { width, height } = result.page;
  return decode(jpeg.encode({ data: Buffer.from(toRgba(result.page).buffer), width, height }, 92).data);
}

const ocr = rekognition();
let failed = 0;
for (const [name, options] of scenes) {
  try {
    const page = upload(options);
    const lines = await readLines(page, ocr);
    const boxes = findBoxes(page);
    const layout = readLayout(toBlocks(page, lines, boxes));
    if (name === 'clean page' && process.argv.includes('record')) {
      writeFileSync(new URL('../tests/fixtures/sample-lines.json', import.meta.url), JSON.stringify(lines, null, 1));
    }
    const problems: string[] = [];
    const used = new Set<string>();
    for (const field of truth.fields) {
      // Straightened photos shift by a few pixels, so overlap is judged generously.
      const best = [...layout.fields].sort((a, b) => iou(b.box, field.box) - iou(a.box, field.box))[0];
      if (!best || iou(best.box, field.box) < 0.45) { problems.push(`missing ${field.id}`); continue; }
      used.add(best.id);
      const kind = field.kind === 'checkbox' || field.kind === 'signature' ? field.kind : 'blank';
      if (best.kind !== kind) problems.push(`${field.id} is ${best.kind}`);
      const wantLow = field.ocrConfidence < 85;
      if (best.confidence < 85 !== wantLow) problems.push(`${field.id} confidence ${best.confidence}`);
    }
    for (const extra of layout.fields.filter((f) => !used.has(f.id))) problems.push(`extra ${extra.id}`);
    if (problems.length) failed++;
    console.log(`${name}: ${layout.fields.length} fields, title "${layout.title}"`);
    console.log(`  ${problems.join('; ') || 'all correct'}`);
    if (name === 'straight') for (const f of layout.fields) console.log(`    ${f.confidence} ${f.kind} | ${f.label}`);
  } catch (error) {
    failed++;
    console.log(`${name}: FAILED ${String(error).slice(0, 200)}`);
  }
}
process.exitCode = failed ? 1 : 0;

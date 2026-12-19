/**
 * The Rekognition reader, on what Rekognition really read from the sample page
 * (tests/fixtures, saved by `npm run check-reader -- record`).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Blueprint, Box } from '../../web/src/types';
import { loadForm } from '../../web/tests/scenes';
import { findBoxes, readLines, tidy, toBlocks, type Line } from '../shared/reader';
import { readLayout } from '../shared/textract';

const truth = JSON.parse(readFileSync(new URL('../../web/public/sample/blueprint.json', import.meta.url), 'utf8')) as Blueprint;
const lines = JSON.parse(readFileSync(new URL('./fixtures/sample-lines.json', import.meta.url), 'utf8')) as Line[];
const form = loadForm();
const layout = readLayout(toBlocks(form, lines, findBoxes(form)));

const iou = (a: Box, b: Box) => {
  const w = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const h = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return (w * h) / (a.w * a.h + b.w * b.h - w * h);
};
const at = (id: string) => {
  const box = truth.fields.find((f) => f.id === id)!.box;
  return layout.fields.find((f) => iou(f.box, box) > 0.6);
};

describe('reading the sample form', () => {
  it('finds every field, and nothing else', () => {
    expect(layout.title).toBe(truth.formTitle);
    expect(layout.fields).toHaveLength(truth.fields.length);
    for (const field of truth.fields.filter((f) => f.ocrConfidence >= 85)) {
      const found = at(field.id);
      expect(found, field.id).toBeDefined();
      expect(found!.kind, field.id).toBe(field.kind === 'checkbox' || field.kind === 'signature' ? field.kind : 'blank');
      expect(found!.confidence, field.id).toBeGreaterThanOrEqual(85);
    }
  });

  it('is unsure of the faint label, so that Cedar will refuse it', () => {
    const faint = layout.fields.find((f) => /passbook/i.test(f.label))!;
    expect(faint.confidence).toBeLessThan(85);
  });

  it('keeps the whole of a sentence that wraps', () => {
    expect(at('health_shield')!.label).toMatch(/Winter Health Shield.*1,499.*account\. \(Optional\)$/);
  });
});

describe('reading a page in strips', () => {
  const line = (text: string, confidence: number, y: number, w = 0.3): Line => ({ text, confidence, box: { x: 0.1, y, w, h: 0.1 }, words: [] });
  const page = { width: 100, height: 600, data: new Uint8Array(60_000).fill(255) };

  it('lists a line seen by two strips once, keeping the asterisk either saw', async () => {
    let strip = 0;
    const read = await readLines(page, async () => {
      strip++;
      // Strips 0 and 1 overlap between 40 and 160 of 600.
      if (strip === 1) return [line('Name', 99, 60 / 160)];
      if (strip === 2) return [line('Name *', 90, 20 / 220), line('..-', 20, 0.5)];
      return [];
    });
    expect(read.map((l) => l.text)).toEqual(['Name *']);
    expect(read[0]!.confidence).toBe(99);
  });

  it('mends what is often misread', () => {
    expect(tidy('Cover, $1,499 a year')).toBe('Cover, ₹1,499 a year');
    expect(tidy('Mobile number* #')).toBe('Mobile number *');
    expect(tidy('| declare that | am alive')).toBe('I declare that I am alive');
    expect(tidy('PPO number (12 digits) * *')).toBe('PPO number (12 digits) *');
  });
});

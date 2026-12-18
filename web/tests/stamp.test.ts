import { describe, expect, it } from 'vitest';
import { layoutMarks, type Measure } from '../src/stamp/layout';
import { field, sample } from './helpers';

const measure: Measure = (t, px) => t.length * px * 0.55;
const page = { widthPx: 1654, heightPx: 2339 };

describe('stamp layout', () => {
  it('keeps every answer inside its box, even a very long one', () => {
    const bp = sample();
    const long = 'Flat 4, Second Floor, Lake View Apartments, Temple Road, Vidyaranyapuram, Mysuru, Karnataka 570008';
    for (const address of ['12 Lake View Road', long, long.repeat(3), 'x'.repeat(400)]) {
      for (const mark of layoutMarks(bp.fields, { address }, bp.page, measure)) {
        if (mark.type !== 'text') continue;
        const box = bp.fields.find((f) => f.id === mark.fieldId)!.box;
        expect(mark.x).toBeGreaterThanOrEqual(box.x * page.widthPx);
        expect(mark.x + measure(mark.text, mark.fontPx)).toBeLessThanOrEqual((box.x + box.w) * page.widthPx + 1);
        expect(mark.y).toBeLessThanOrEqual((box.y + box.h) * page.heightPx);
        expect(mark.y - mark.fontPx * 0.9).toBeGreaterThanOrEqual(box.y * page.heightPx);
      }
    }
  });

  it('ticks only the boxes it was given and never draws on a signature', () => {
    const fields = [field({ id: 'a', kind: 'checkbox' }), field({ id: 'b', kind: 'checkbox' }), field({ id: 's', kind: 'signature' })];
    const marks = layoutMarks(fields, { a: '✓', s: 'forged' }, page, measure);
    expect(marks.map((m) => [m.type, m.fieldId])).toEqual([['tick', 'a']]);
  });
});

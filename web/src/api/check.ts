/** A blueprint from the network is checked before the app acts on it. */
import type { Blueprint, Box } from '../types';

const KINDS = ['text', 'date', 'checkbox', 'number', 'signature'];

function need(ok: boolean, what: string): void {
  if (!ok) throw new Error(`Bad blueprint: ${what}`);
}
const object = (v: unknown): Record<string, unknown> => {
  need(typeof v === 'object' && v !== null, 'not an object');
  return v as Record<string, unknown>;
};
const text = (v: unknown) => typeof v === 'string' && v.length < 2000;
const box = (v: unknown) => {
  const b = object(v) as unknown as Box;
  need([b.x, b.y, b.w, b.h].every((n) => typeof n === 'number' && n >= 0 && n <= 1), 'box outside the page');
};

export function checkBlueprint(value: unknown): Blueprint {
  const b = object(value);
  const page = object(b.page);
  need(text(b.layoutId) && text(b.formTitle), 'no title');
  need(Number(page.widthPx) > 0 && Number(page.heightPx) > 0, 'no page size');
  need(b.auditStatus === 'ok' || b.auditStatus === 'failed', 'no audit status');
  need(Array.isArray(b.fields) && b.fields.length > 0 && b.fields.length <= 200, 'no fields');
  need(Array.isArray(b.clauses) && Array.isArray(b.signatureBoxes), 'no clauses');

  for (const raw of b.fields as unknown[]) {
    const f = object(raw);
    need(text(f.id) && text(f.labelEn) && KINDS.includes(f.kind as string), 'field');
    need(['required', 'optional', 'trapFlag'].every((k) => typeof f[k] === 'boolean'), 'field flags');
    need(typeof f.ocrConfidence === 'number', 'confidence');
    need(text(object(f.questions)['en-IN']), 'question');
    box(f.box);
    box(f.labelBox);
  }
  for (const raw of b.clauses as unknown[]) {
    const c = object(raw);
    need(typeof c.trap === 'boolean' && Array.isArray(c.linkedFieldIds), 'clause');
    need(text(object(c.explanation)['en-IN']), 'explanation');
    box(c.box);
  }
  for (const s of b.signatureBoxes as unknown[]) box(s);
  return value as Blueprint;
}

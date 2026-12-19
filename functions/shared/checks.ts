/** Everything a model says is checked before it reaches a blueprint. */
import type { Clause, Field, PiiCategory } from '../../web/src/types';
import type { Found } from './textract';

const PII: PiiCategory[] = ['name', 'dob', 'aadhaar', 'pan', 'phone', 'address', 'bank', 'medical', 'other'];
const KINDS = ['text', 'date', 'number'] as const;
const TRAPS = ['paid_addon', 'liability_waiver', 'data_sharing', 'auto_renewal', 'other'] as const;
export const SKIP_SENTENCE = 'Say SKIP to leave it unticked.';
const MAX_WORDS = 25;

export type Question = {
  id: string;
  kind: (typeof KINDS)[number];
  piiCategory: PiiCategory;
  required: boolean;
  labelEn: string;
  questions: Field['questions'];
};

const object = (v: unknown, what: string): Record<string, unknown> => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error(`${what} must be an object`);
  return v as Record<string, unknown>;
};
const list = (v: unknown, what: string): unknown[] => {
  if (!Array.isArray(v)) throw new Error(`${what} must be a list`);
  return v;
};
const text = (v: unknown, what: string, max = 300): string => {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new Error(`${what} must be short, non-empty text`);
  return v.trim();
};
/** Hindi may be left out: the app speaks English, which then stands in. */
const hindi = (v: unknown, english: string, what: string) => (v === undefined || v === null || v === '' ? english : text(v, what));
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], what: string): T => {
  if (!allowed.includes(v as T)) throw new Error(`${what} must be one of ${allowed.join(', ')}`);
  return v as T;
};

/** `{ "fields": [...] }` with exactly one entry per field asked about. */
export function checkQuestions(value: unknown, fields: Found[]): Question[] {
  const items = list(object(value, 'answer').fields, 'fields').map((raw) => object(raw, 'field'));
  return fields.map((field) => {
    const item = items.find((i) => i.id === field.id);
    if (!item) throw new Error(`no entry for field ${field.id}`);
    const asked = text(item.questionEn, `${field.id}.questionEn`);
    return {
      id: field.id,
      kind: oneOf(item.kind, KINDS, `${field.id}.kind`),
      piiCategory: oneOf(item.piiCategory, PII, `${field.id}.piiCategory`),
      required: item.required === true,
      // Left empty when unusable: the printed label then names the field.
      labelEn: typeof item.labelEn === 'string' && item.labelEn.trim().length <= 60 ? item.labelEn.trim() : '',
      questions: { 'en-IN': asked, 'hi-IN': hindi(item.questionHi, asked, `${field.id}.questionHi`) },
    };
  });
}

/** `{ "clauses": [...] }` from the trap audit. */
export function checkClauses(value: unknown, fields: Found[]): Clause[] {
  const boxes = new Map(fields.filter((f) => f.kind === 'checkbox').map((f) => [f.id, f]));
  return list(object(value, 'answer').clauses, 'clauses').map((raw, i) => {
    const item = object(raw, 'clause');
    const linked = list(item.linkedFieldIds, 'linkedFieldIds').map((id) => text(id, 'linkedFieldIds'));
    const first = boxes.get(linked[0] ?? '');
    if (!first || linked.some((id) => !boxes.has(id))) throw new Error('linkedFieldIds must name tick boxes from the list');
    const trap = item.trap === true;
    const printed = linked.map((id) => boxes.get(id)!.label).join(' ');

    let costInr: number | undefined;
    if (item.costInr !== null && item.costInr !== undefined) {
      // Never invent a price: the amount has to be printed on the form.
      if (typeof item.costInr !== 'number' || !printed.replace(/,/g, '').includes(String(item.costInr))) {
        throw new Error('costInr must be an amount printed next to the box, or null');
      }
      costInr = item.costInr;
    }

    const english = text(item.explanationEn, 'explanationEn');
    if (trap && (english.split(/\s+/).length > MAX_WORDS || !english.endsWith(SKIP_SENTENCE))) {
      throw new Error(`explanationEn must be at most ${MAX_WORDS} words and end with "${SKIP_SENTENCE}"`);
    }
    return {
      id: `clause_${i + 1}`,
      text: printed,
      box: first.labelBox,
      linkedFieldIds: linked,
      trap,
      ...(trap ? { trapType: oneOf(item.trapType, TRAPS, 'trapType') } : {}),
      ...(costInr === undefined ? {} : { costInr }),
      explanation: { 'en-IN': english, 'hi-IN': hindi(item.explanationHi, english, 'explanationHi') },
      required: item.required === true,
    };
  });
}

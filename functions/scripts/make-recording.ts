/**
 * Writes the stored answers for the sample form, in the services' own formats.
 * They are BUILT FROM THE SAMPLE'S LAYOUT, not recorded from AWS. Replace them
 * with real responses once the account works.
 */
import { readFile, writeFile } from 'node:fs/promises';
import type { Blueprint, Box, Field } from '../../web/src/types';
import { readLayout, type Block } from '../shared/textract';

const sample = JSON.parse(await readFile(new URL('../../web/public/sample/blueprint.json', import.meta.url), 'utf8')) as Blueprint;

const blocks: Block[] = [];
let next = 0;
const add = (block: Omit<Block, 'Id'>): string => {
  const Id = `b${++next}`;
  blocks.push({ Id, ...block });
  return Id;
};
const geometry = (b: Box) => ({ BoundingBox: { Left: b.x, Top: b.y, Width: b.w, Height: b.h } });
const child = (Ids: string[]) => ({ Type: 'CHILD', Ids });
const words = (text: string, box: Box) =>
  text.split(' ').map((t) => add({ BlockType: 'WORD', Text: t, TextType: 'PRINTED', Confidence: 99, Geometry: geometry(box) }));
const line = (text: string, box: Box) =>
  add({ BlockType: 'LINE', Text: text, Confidence: 99, Geometry: geometry(box), Relationships: [child(words(text, box))] });

/** The words printed next to the box on the sample page. */
const printed = (field: Field): string => {
  const clause = sample.clauses.find((c) => c.linkedFieldIds.includes(field.id));
  if (clause) return clause.text;
  if (field.kind === 'signature') return 'Signature or thumb impression of pensioner';
  const length = field.validation?.length;
  const note = field.id === 'ppo' && length ? ` (${length} digits)` : field.id === 'email' ? ' (optional)' : '';
  return `${field.labelEn}${note}${field.required ? ' *' : ''}`;
};

const titleBox = { x: 0.06, y: 0.09, w: 0.8, h: 0.025 };
const titleLine = line(sample.formTitle, titleBox);
add({ BlockType: 'LAYOUT_TITLE', Confidence: 99, Geometry: geometry(titleBox), Relationships: [child([titleLine])] });

for (const field of sample.fields) {
  const label = printed(field);
  line(label, field.labelBox);
  const Confidence = field.ocrConfidence;
  const selection = field.kind === 'checkbox'
    ? [add({ BlockType: 'SELECTION_ELEMENT', SelectionStatus: 'NOT_SELECTED', Confidence, Geometry: geometry(field.box) })]
    : [];
  const value = add({
    BlockType: 'KEY_VALUE_SET', EntityTypes: ['VALUE'], Confidence, Geometry: geometry(field.box),
    ...(selection.length ? { Relationships: [child(selection)] } : {}),
  });
  add({
    BlockType: 'KEY_VALUE_SET', EntityTypes: ['KEY'], Confidence, Geometry: geometry(field.labelBox),
    Relationships: [{ Type: 'VALUE', Ids: [value] }, child(words(label, field.labelBox))],
  });
}

// Pair each field the reader finds with the sample field whose box it has.
const layout = readLayout(blocks);
const original = (box: Box) => sample.fields.find((f) => Math.abs(f.box.x - box.x) < 1e-4 && Math.abs(f.box.y - box.y) < 1e-4)!;

const fields = layout.fields.map((found) => {
  const f = original(found.box);
  return {
    id: found.id, labelEn: f.labelEn, kind: f.kind === 'date' || f.kind === 'number' ? f.kind : 'text',
    piiCategory: f.piiCategory ?? 'other', required: f.required,
    questionEn: f.questions['en-IN'], questionHi: f.questions['hi-IN'],
  };
});
const clauses = layout.fields.filter((f) => f.kind === 'checkbox').map((found) => {
  const f = original(found.box);
  const clause = sample.clauses.find((c) => c.linkedFieldIds.includes(f.id));
  return {
    linkedFieldIds: [found.id], trap: clause?.trap ?? false, trapType: clause?.trapType ?? null,
    required: f.required, costInr: clause?.costInr ?? null,
    explanationEn: clause?.explanation['en-IN'] ?? f.questions['en-IN'],
    explanationHi: clause?.explanation['hi-IN'] ?? f.questions['hi-IN'],
  };
});

const out = (name: string, value: unknown) =>
  writeFile(new URL(`../recorded/sample/${name}.json`, import.meta.url), JSON.stringify(value, null, 1) + '\n');
await out('textract', { Note: 'Built from the sample layout, not recorded from AWS', Signature: sample.templateSignature, Blocks: blocks });
await out('questions', { fields });
await out('audit', { clauses });
console.log(`Wrote ${blocks.length} blocks, ${fields.length} questions, ${clauses.length} clauses.`);

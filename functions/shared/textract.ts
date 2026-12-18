/**
 * Reads an Amazon Textract AnalyzeDocument response (FORMS, SIGNATURES, LAYOUT)
 * into the things a form is made of. Only geometry and printed text are used.
 */
import type { Box } from '../../web/src/types';

export type Block = {
  Id: string;
  BlockType: string;
  Text?: string;
  TextType?: 'PRINTED' | 'HANDWRITING';
  Confidence?: number;
  EntityTypes?: string[];
  SelectionStatus?: 'SELECTED' | 'NOT_SELECTED';
  Geometry?: { BoundingBox: { Left: number; Top: number; Width: number; Height: number } };
  Relationships?: { Type: string; Ids: string[] }[];
};

export type Found = {
  id: string;
  label: string;
  kind: 'blank' | 'checkbox' | 'signature';
  box: Box;
  labelBox: Box;
  confidence: number;
};

export type Layout = { title: string; lines: { text: string; box: Box }[]; fields: Found[] };

const round = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 1e5) / 1e5;
const boxOf = (b: Block): Box => {
  const g = b.Geometry!.BoundingBox;
  return { x: round(g.Left), y: round(g.Top), w: round(g.Width), h: round(g.Height) };
};

const slug = (label: string) =>
  label.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'field';

/** Handwritten words mean the page was not blank. */
export const hasHandwriting = (blocks: Block[]): boolean =>
  blocks.some((b) => b.BlockType === 'WORD' && b.TextType === 'HANDWRITING' && (b.Confidence ?? 0) >= 50);

export function readLayout(blocks: Block[]): Layout {
  const byId = new Map(blocks.map((b) => [b.Id, b]));
  const related = (b: Block, type: string): Block[] =>
    (b.Relationships ?? []).filter((r) => r.Type === type).flatMap((r) => r.Ids.flatMap((id) => byId.get(id) ?? []));
  const textOf = (b: Block) =>
    related(b, 'CHILD').map((c) => c.Text ?? '').filter(Boolean).join(' ').trim();

  const lines = blocks.filter((b) => b.BlockType === 'LINE' && b.Text).map((b) => ({ text: b.Text!, box: boxOf(b) }));
  const titleBlock = blocks.find((b) => b.BlockType === 'LAYOUT_TITLE');
  const title = (titleBlock && textOf(titleBlock)) || lines[0]?.text || 'Form';

  const fields: Omit<Found, 'id'>[] = [];
  const usedBoxes = new Set<string>();
  for (const key of blocks) {
    if (key.BlockType !== 'KEY_VALUE_SET' || !key.EntityTypes?.includes('KEY')) continue;
    const label = textOf(key);
    const value = related(key, 'VALUE')[0];
    if (!label || !value) continue;
    const selection = related(value, 'CHILD').find((c) => c.BlockType === 'SELECTION_ELEMENT');
    if (selection) usedBoxes.add(selection.Id);
    const target = selection ?? value;
    fields.push({
      label,
      kind: selection ? 'checkbox' : /signature|thumb impression/i.test(label) ? 'signature' : 'blank',
      box: boxOf(target),
      labelBox: boxOf(key),
      confidence: Math.floor(Math.min(key.Confidence ?? 0, target.Confidence ?? 0)),
    });
  }

  // Tick boxes Textract found but did not pair with a label: take the line beside them.
  for (const element of blocks) {
    if (element.BlockType !== 'SELECTION_ELEMENT' || usedBoxes.has(element.Id)) continue;
    const box = boxOf(element);
    const middle = box.y + box.h / 2;
    const beside = lines
      .filter((l) => l.box.x >= box.x + box.w * 0.5 && Math.abs(l.box.y + l.box.h / 2 - middle) < Math.max(box.h, l.box.h))
      .sort((a, b) => a.box.x - b.box.x)[0];
    if (!beside) continue;
    fields.push({ label: beside.text, kind: 'checkbox', box, labelBox: beside.box, confidence: Math.floor(element.Confidence ?? 0) });
  }

  // Reading order: top to bottom, then left to right.
  fields.sort((a, b) => (Math.abs(a.box.y - b.box.y) > 0.012 ? a.box.y - b.box.y : a.box.x - b.box.x));
  const seen = new Map<string, number>();
  return {
    title,
    lines,
    fields: fields.map((f) => {
      const base = slug(f.label);
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      return { id: n > 1 ? `${base}_${n}` : base, ...f };
    }),
  };
}

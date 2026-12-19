/**
 * Reads a blank, straightened page without Textract: Rekognition supplies the
 * words, and the phone's own line finder supplies the boxes. The result is in
 * Textract's block format, so everything after it is unchanged.
 *
 * Rekognition cannot tell handwriting from print, so nothing here can.
 */
import { regions, ruledLines } from '../../web/src/capture/newform';
import type { Gray } from '../../web/src/capture/image';
import type { Box } from '../../web/src/types';
import type { Block } from './textract';

/** A line of text as the recogniser reports it, in shares of the page. */
export type Word = { text: string; confidence: number };
export type Line = { text: string; confidence: number; box: Box; words: Word[] };
/** Reads the lines in one picture; boxes are shares of that picture. */
export type Ocr = (picture: Gray) => Promise<Line[]>;

/** Rekognition reads at most 100 words per picture, so a page goes in strips. */
const STRIPS = 6;
const OVERLAP = 60;
/** Lines the recogniser itself doubts this much are noise from ruled lines. */
const NOISE = 50;
/** A clear print has pixels at least this dark. */
const FAINT = 150;
/** Cedar refuses anything under 85, and says why. */
const FAINT_CONFIDENCE = 60;
/** Grey levels below which a pixel belongs to a ruled line: normal, then faint. */
const SHADES = [190, 236];

const right = (b: Box) => b.x + b.w;
const bottom = (b: Box) => b.y + b.h;
const middle = (b: Box) => b.y + b.h / 2;
const union = (boxes: Box[]): Box => {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map(right)) - x, h: Math.max(...boxes.map(bottom)) - y };
};
const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(right(a), right(b)) - Math.max(a.x, b.x)) * Math.max(0, Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y));
const inside = (b: Box, outer: Box) => {
  const x = b.x + b.w / 2;
  return x > outer.x && x < right(outer) && middle(b) > outer.y && middle(b) < bottom(outer);
};

/** How letters and marks really read. */
export function tidy(text: string): string {
  return text
    .replace(/\$(?=\s?\d)/g, '₹') // no Indian form prices things in dollars
    .replace(/(^|\s)\|(?=\s[a-z])/g, '$1I') // a lone capital I read as a bar
    .replace(/\*[\s*#]*$/, '*') // a stray mark read beside the asterisk
    .replace(/\s*\*$/, ' *')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The lines of a whole page, read strip by strip, each once. */
export async function readLines(page: Gray, ocr: Ocr): Promise<Line[]> {
  const step = page.height / STRIPS;
  const strips = Array.from({ length: STRIPS }, (_, i) => {
    const top = Math.max(0, Math.floor(i * step - OVERLAP));
    const end = Math.min(page.height, Math.ceil((i + 1) * step + OVERLAP));
    return { top, height: end - top, data: page.data.subarray(top * page.width, end * page.width) };
  });
  const read = await Promise.all(
    strips.map(async (s) =>
      (await ocr({ width: page.width, height: s.height, data: s.data })).map((line) => ({
        ...line,
        box: { x: line.box.x, y: (s.top + line.box.y * s.height) / page.height, w: line.box.w, h: (line.box.h * s.height) / page.height },
      })),
    ),
  );
  const kept: Line[] = [];
  // Longest and surest first, so that a line cut by a strip's edge loses.
  const all = read.flat().filter((l) => l.confidence >= NOISE);
  all.sort((a, b) => b.box.w - a.box.w || b.confidence - a.confidence);
  for (const line of all) {
    const same = kept.find((k) => overlap(k.box, line.box) > 0.5 * Math.min(k.box.w * k.box.h, line.box.w * line.box.h));
    if (!same) {
      kept.push({ ...line, text: tidy(line.text) });
      continue;
    }
    // The asterisk marks a required field and is easily missed: one sighting counts.
    if (line.text.includes('*') && !same.text.includes('*')) same.text = `${same.text} *`;
    if (line.confidence > same.confidence && line.box.w > same.box.w * 0.95) {
      same.confidence = line.confidence;
      same.words = line.words;
    }
  }
  return kept.sort((a, b) => (Math.abs(a.box.y - b.box.y) > 0.008 ? a.box.y - b.box.y : a.box.x - b.box.x));
}

type Rect = Box & { faint: boolean };

/** Enclosed rectangles: the places to write in or tick. */
export function findBoxes(page: Gray): Rect[] {
  const { width, height } = page;
  const scale = width / 1654;
  const found: Rect[] = [];
  SHADES.forEach((shade, pass) => {
    const { flat, upright } = ruledLines(page, Math.round(36 * scale), shade);
    for (const r of regions(width, height, (i) => !flat[i] && !upright[i])) {
      const w = r.right - r.left;
      const h = r.bottom - r.top;
      if (w < 25 * scale || h < 25 * scale || w > width * 0.92 || h > height * 0.2 || r.pixels < w * h * 0.9) continue;
      const box = { x: r.left / width, y: r.top / height, w: w / width, h: h / height, faint: pass > 0 };
      if (!found.some((f) => overlap(f, box) > 0.5 * box.w * box.h)) found.push(box);
    }
  });
  return found;
}

/** Whether even the darkest pixels in a line of print are pale. */
function isFaint(page: Gray, box: Box): boolean {
  const values: number[] = [];
  for (let y = Math.floor(box.y * page.height); y < Math.min(page.height, Math.ceil(bottom(box) * page.height)); y++) {
    for (let x = Math.floor(box.x * page.width); x < Math.min(page.width, Math.ceil(right(box) * page.width)); x++) {
      values.push(page.data[y * page.width + x]!);
    }
  }
  values.sort((a, b) => a - b);
  return (values[Math.floor(values.length * 0.03)] ?? 255) > FAINT;
}

/**
 * How sure the reading of a label is: the typical word, ignoring asterisks and
 * punctuation, which the recogniser scores low though nothing hangs on them.
 */
function sureness(lines: Line[]): number {
  const scores = lines
    .flatMap((l) => l.words)
    .filter((w) => /[\p{L}\p{N}]{2,}/u.test(w.text))
    .map((w) => w.confidence)
    .sort((a, b) => a - b);
  if (!scores.length) return Math.min(...lines.map((l) => l.confidence));
  return scores[Math.floor(scores.length / 2)]!;
}

type Item = { kind: 'blank' | 'checkbox' | 'signature'; box: Box; lines: Line[]; faint: boolean };

/**
 * A label printed so faintly that its box was lost. It is still listed, so that
 * the person hears it exists and is told why it cannot be filled.
 */
function orphans(page: Gray, lines: Line[], items: Item[]): Item[] {
  const used = new Set(items.flatMap((i) => i.lines));
  const columns = items.filter((i) => i.kind === 'blank').map((i) => i.lines[0]!.box.x);
  return lines
    .filter((l) => !used.has(l) && columns.some((x) => Math.abs(x - l.box.x) < 0.015) && isFaint(page, l.box))
    .map((l) => ({ kind: 'blank', box: { x: right(l.box) + 0.02, y: l.box.y, w: 0.2, h: l.box.h }, lines: [l], faint: true }));
}

/** Pairs each box with the words printed for it. A box with no words is left out. */
export function pair(lines: Line[], boxes: Rect[], page: { width: number; height: number }): Item[] {
  // A rectangle with print inside it is a stamp or a heading, not a blank.
  const empty = boxes.filter((b) => !lines.some((l) => inside(l.box, b)));
  const square = (b: Box) => {
    const w = b.w * page.width;
    const h = b.h * page.height;
    return Math.max(w, h) <= page.width * 0.06 && w / h > 0.7 && w / h < 1.4;
  };
  const items: Item[] = [];
  for (const b of empty) {
    const sameRow = (l: Line) => middle(l.box) > b.y - b.h * 0.2 && middle(l.box) < bottom(b) + b.h * 0.2;
    if (square(b)) {
      const first = lines.filter((l) => l.box.x >= right(b) - 0.005 && sameRow(l)).sort((a, c) => a.box.x - c.box.x)[0];
      if (!first) continue;
      const text = [first];
      // A long sentence wraps: take the lines directly below that start in line with it.
      for (const next of lines) {
        const last = text.at(-1)!;
        const below = next.box.y > last.box.y + last.box.h * 0.5 && next.box.y - bottom(last.box) < last.box.h;
        const beside = empty.some((o) => o !== b && square(o) && middle(next.box) > o.y && middle(next.box) < bottom(o));
        if (below && Math.abs(next.box.x - first.box.x) < 0.02 && !beside) text.push(next);
      }
      items.push({ kind: 'checkbox', box: b, lines: text, faint: b.faint });
      continue;
    }
    const caption = lines.find(
      (l) => /signature|thumb impression/i.test(l.text) && l.box.y >= bottom(b) - 0.01 && l.box.y - bottom(b) < 0.04 &&
        l.box.x < right(b) && right(l.box) > b.x,
    );
    if (caption) {
      items.push({ kind: 'signature', box: b, lines: [caption], faint: b.faint });
      continue;
    }
    let text = lines.filter((l) => right(l.box) <= b.x + 0.01 && sameRow(l));
    if (!text.length) {
      const above = lines.filter(
        (l) => bottom(l.box) <= b.y + 0.004 && b.y - bottom(l.box) < l.box.h * 1.5 && l.box.x < right(b) && right(l.box) > b.x &&
          Math.abs(l.box.x - b.x) < 0.03,
      );
      text = above.slice(-1);
    }
    if (!text.length) continue;
    items.push({ kind: /signature|thumb impression/i.test(text.map((l) => l.text).join(' ')) ? 'signature' : 'blank', box: b, lines: text, faint: b.faint });
  }
  return items;
}

/** The form's own title: the lowest of the largest print above the first box. */
function titleOf(lines: Line[], items: Item[]): Line | undefined {
  const top = Math.min(0.35, ...items.map((i) => i.box.y));
  const above = lines.filter((l) => bottom(l.box) < top);
  const tallest = Math.max(0, ...above.map((l) => l.box.h));
  return above.filter((l) => l.box.h >= tallest * 0.85).at(-1) ?? lines[0];
}

const geometry = (b: Box) => ({ BoundingBox: { Left: b.x, Top: b.y, Width: b.w, Height: b.h } });

/** Lines and boxes, written the way Textract would report them. */
export function toBlocks(page: Gray, lines: Line[], boxes: Rect[]): Block[] {
  const blocks: Block[] = [];
  let next = 0;
  const add = (block: Omit<Block, 'Id'>): string => {
    const Id = `r${++next}`;
    blocks.push({ Id, ...block });
    return Id;
  };
  const child = (Ids: string[]) => ({ Type: 'CHILD', Ids });
  const words = (text: string, box: Box, confidence: number) =>
    text.split(' ').map((t) => add({ BlockType: 'WORD', Text: t, TextType: 'PRINTED', Confidence: confidence, Geometry: geometry(box) }));
  const lineIds = new Map(
    lines.map((l) => [l, add({ BlockType: 'LINE', Text: l.text, Confidence: l.confidence, Geometry: geometry(l.box), Relationships: [child(words(l.text, l.box, l.confidence))] })]),
  );

  const paired = pair(lines, boxes, page);
  const items = [...paired, ...orphans(page, lines, paired)];
  const title = titleOf(lines, paired);
  if (title) add({ BlockType: 'LAYOUT_TITLE', Confidence: title.confidence, Geometry: geometry(title.box), Relationships: [child([lineIds.get(title)!])] });

  for (const item of items) {
    const label = item.lines.map((l) => l.text).join(' ');
    const labelBox = union(item.lines.map((l) => l.box));
    const faint = item.faint || item.lines.every((l) => isFaint(page, l.box));
    const confidence = faint ? Math.min(FAINT_CONFIDENCE, sureness(item.lines)) : sureness(item.lines);
    const selection =
      item.kind === 'checkbox' ? add({ BlockType: 'SELECTION_ELEMENT', SelectionStatus: 'NOT_SELECTED', Confidence: confidence, Geometry: geometry(item.box) }) : null;
    const value = add({
      BlockType: 'KEY_VALUE_SET', EntityTypes: ['VALUE'], Confidence: confidence, Geometry: geometry(item.box),
      ...(selection ? { Relationships: [child([selection])] } : {}),
    });
    add({
      BlockType: 'KEY_VALUE_SET', EntityTypes: ['KEY'], Confidence: confidence, Geometry: geometry(labelBox),
      Relationships: [{ Type: 'VALUE', Ids: [value] }, child(words(label, labelBox, confidence))],
    });
  }
  return blocks;
}

export async function readPage(page: Gray, ocr: Ocr): Promise<Block[]> {
  return toBlocks(page, await readLines(page, ocr), findBoxes(page));
}

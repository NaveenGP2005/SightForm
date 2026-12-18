import type { Box, Field } from '../types';

export type Measure = (text: string, fontPx: number) => number;

export type Mark =
  | { type: 'text'; fieldId: string; text: string; x: number; y: number; fontPx: number }
  | { type: 'tick'; fieldId: string; box: Box };

const MIN_FONT = 14;

/** Break a long value into at most `maxLines` lines that fit `width`. */
function wrap(text: string, width: number, fontPx: number, maxLines: number, measure: Measure): string[] | null {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (measure(next, fontPx) <= width) { line = next; continue; }
    if (!line || measure(word, fontPx) > width) return null;
    lines.push(line);
    line = word;
  }
  if (line) lines.push(line);
  return lines.length <= maxLines ? lines : null;
}

/**
 * Decide what to draw, in pixels on the page. Pure so it can be tested.
 * Signature fields are never drawn, whatever the values say.
 */
export function layoutMarks(
  fields: Field[],
  values: Record<string, string>,
  page: { widthPx: number; heightPx: number },
  measure: Measure,
): Mark[] {
  const marks: Mark[] = [];
  for (const field of fields) {
    const value = values[field.id];
    if (value === undefined || field.kind === 'signature') continue;
    const box = {
      x: field.box.x * page.widthPx,
      y: field.box.y * page.heightPx,
      w: field.box.w * page.widthPx,
      h: field.box.h * page.heightPx,
    };
    if (field.kind === 'checkbox') {
      marks.push({ type: 'tick', fieldId: field.id, box });
      continue;
    }

    const pad = box.h * 0.12;
    const width = box.w - 2 * pad;
    // Try one line first, then two, shrinking the font until it fits.
    let placed: { lines: string[]; fontPx: number } | null = null;
    for (const maxLines of [1, 2]) {
      let fontPx = Math.floor((box.h * 0.66) / (maxLines === 1 ? 1 : 1.6));
      while (fontPx >= MIN_FONT && !placed) {
        const lines = wrap(value, width, fontPx, maxLines, measure);
        if (lines) placed = { lines, fontPx };
        else fontPx -= 1;
      }
      if (placed) break;
    }
    // Still too long: keep it inside the box by shrinking below the minimum.
    placed ??= { lines: [value], fontPx: Math.max(1, Math.floor((MIN_FONT * width) / measure(value, MIN_FONT))) };

    const lineHeight = placed.fontPx * 1.15;
    const top = box.y + (box.h - lineHeight * placed.lines.length) / 2;
    placed.lines.forEach((text, i) => {
      marks.push({
        type: 'text', fieldId: field.id, text, fontPx: placed.fontPx,
        x: box.x + pad,
        y: top + lineHeight * i + placed.fontPx * 0.9, // baseline
      });
    });
  }
  return marks;
}

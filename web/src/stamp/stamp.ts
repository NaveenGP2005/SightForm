import { PDFDocument } from 'pdf-lib';
import type { Blueprint } from '../types';
import { layoutMarks, type Mark } from './layout';

const FONT = (px: number) => `600 ${px}px Arial, 'Noto Sans', 'Noto Sans Devanagari', sans-serif`;
const INK = '#0b2a8a';

/**
 * Draw the answers onto the page image. The browser draws the text, so any
 * script (₹, Hindi) comes out right without shipping fonts.
 */
export async function renderPage(
  blueprint: Blueprint,
  image: Blob,
  values: Record<string, string>,
): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(image);
  const canvas = document.createElement('canvas');
  canvas.width = blueprint.page.widthPx;
  canvas.height = blueprint.page.heightPx;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  const marks = layoutMarks(blueprint.fields, values, blueprint.page, (text, px) => {
    ctx.font = FONT(px);
    return ctx.measureText(text).width;
  });
  for (const mark of marks) draw(ctx, mark, blueprint);
  return canvas;
}

function draw(ctx: CanvasRenderingContext2D, mark: Mark, { page }: Blueprint) {
  if (mark.type === 'text') {
    ctx.font = FONT(mark.fontPx);
    ctx.fillStyle = INK;
    ctx.fillText(mark.text, mark.x, mark.y);
    return;
  }
  const { x, y, w, h } = mark.box;
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(4, page.widthPx * 0.004);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x + w * 0.2, y + h * 0.55);
  ctx.lineTo(x + w * 0.43, y + h * 0.77);
  ctx.lineTo(x + w * 0.82, y + h * 0.24);
  ctx.stroke();
}

/** Wrap the filled page in an A4 PDF, entirely on the device. */
export async function toPdf(canvas: HTMLCanvasElement): Promise<Blob> {
  const jpeg = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not render the page'))), 'image/jpeg', 0.92),
  );
  const pdf = await PDFDocument.create();
  const sheet = pdf.addPage([595.28, 841.89]);
  const image = await pdf.embedJpg(await jpeg.arrayBuffer());
  sheet.drawImage(image, { x: 0, y: 0, width: 595.28, height: 841.89 });
  return new Blob([new Uint8Array(await pdf.save())], { type: 'application/pdf' });
}

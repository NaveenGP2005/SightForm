/** All image work happens here, off the main thread and with the network locked. */
import { createGuard } from '../seal/guard';
import type { Blueprint } from '../types';
import { detectPage } from './detect';
import { assess } from './framing';
import type { Quad } from './geometry';
import { fromRgba, toRgba, whiteness, type Gray } from './image';
import { prepareTemplate, type Template } from './match';
import { processPhoto } from './pipeline';
import type { FromCapture, ToCapture } from './protocol';

// Camera pictures are only ever processed, so the lock is on from the start.
createGuard(self).seal();

let blueprint: Blueprint;
let template: Template;
let previous: Quad | null = null;
let variant: number | undefined; // the page finder's settings that last worked
const reply = (message: FromCapture) => self.postMessage(message);

function readPixels(bitmap: ImageBitmap): ImageData {
  const { width, height } = bitmap;
  const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return ctx.getImageData(0, 0, width, height);
}

function toBlob(page: Gray): Promise<Blob> {
  const canvas = new OffscreenCanvas(page.width, page.height);
  canvas.getContext('2d')!.putImageData(new ImageData(toRgba(page), page.width, page.height), 0, 0);
  return canvas.convertToBlob({ type: 'image/png' });
}

self.onmessage = async ({ data }: MessageEvent<ToCapture>) => {
  try {
    if (data.type === 'load') {
      blueprint = data.blueprint;
      const form = readPixels(await createImageBitmap(data.form));
      template = prepareTemplate(fromRgba(form.data, form.width, form.height));
      reply({ type: 'ready', id: data.id });
    }
    if (data.type === 'frame') {
      const { width, height } = data.frame;
      const detection = detectPage(whiteness(new Uint8ClampedArray(data.frame.data), width, height), variant);
      variant = detection.variant ?? variant;
      const assessment = assess(detection, previous, data.frame);
      previous = detection.page?.quad ?? null;
      reply({ type: 'assessment', id: data.id, assessment });
    }
    if (data.type === 'photo') {
      previous = null;
      const { data: rgba, width, height } = readPixels(data.photo);
      const { page, ...result } = processPhoto(
        fromRgba(rgba, width, height), template, blueprint, whiteness(rgba, width, height),
      );
      // A page with writing on it is not kept.
      const image = result.status === 'blank' && page ? await toBlob(page) : undefined;
      reply({ type: 'outcome', id: data.id, outcome: { ...result, image } });
    }
  } catch (error) {
    reply({ type: 'error', id: data.id, message: String(error) });
  }
};

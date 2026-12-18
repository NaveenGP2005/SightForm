/** All image work happens here, off the main thread and with the network locked. */
import { createGuard } from '../seal/guard';
import type { Blueprint } from '../types';
import { detectPage } from './detect';
import { assess } from './framing';
import type { Quad } from './geometry';
import { fromRgba, toRgba, type Gray } from './image';
import { prepareTemplate, type Template } from './match';
import { processPhoto } from './pipeline';
import type { FromCapture, ToCapture } from './protocol';

// Camera pictures are only ever processed, so the lock is on from the start.
createGuard(self).seal();

let blueprint: Blueprint;
let template: Template;
let previous: Quad | null = null;
const reply = (message: FromCapture) => self.postMessage(message);

function toGray(bitmap: ImageBitmap): Gray {
  const { width, height } = bitmap;
  const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return fromRgba(ctx.getImageData(0, 0, width, height).data, width, height);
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
      template = prepareTemplate(toGray(await createImageBitmap(data.form)));
      reply({ type: 'ready', id: data.id });
    }
    if (data.type === 'frame') {
      const { width, height } = data.frame;
      const detection = detectPage(fromRgba(new Uint8ClampedArray(data.frame.data), width, height));
      const assessment = assess(detection, previous, data.frame);
      previous = detection.page?.quad ?? null;
      reply({ type: 'assessment', id: data.id, assessment });
    }
    if (data.type === 'photo') {
      previous = null;
      const { page, ...result } = processPhoto(toGray(data.photo), template, blueprint);
      // A page with writing on it is not kept.
      const image = result.status === 'blank' && page ? await toBlob(page) : undefined;
      reply({ type: 'outcome', id: data.id, outcome: { ...result, image } });
    }
  } catch (error) {
    reply({ type: 'error', id: data.id, message: String(error) });
  }
};

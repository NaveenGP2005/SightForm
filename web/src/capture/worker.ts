/** All image work happens here, off the main thread and with the network locked. */
import { createGuard } from '../seal/guard';
import { detectPage } from './detect';
import { assess } from './framing';
import type { Quad } from './geometry';
import { blueness, fromRgba, toRgba, whiteness, type Gray } from './image';
import { prepareTemplate, type Template } from './match';
import { processNewPhoto, processPhoto, type CaptureResult } from './pipeline';
import type { FromCapture, KnownForm, ScanOutcome, ToCapture } from './protocol';

// Camera pictures are only ever processed, so the lock is on from the start.
createGuard(self).seal();

type Ready = KnownForm & { template: Template };
type Photo = { grey: Gray; white: Gray; blue: Gray };

let forms: Ready[] = [];
let last: Photo | undefined; // held only until the worker is closed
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

function toBlob(page: Gray, type: 'image/png' | 'image/jpeg'): Promise<Blob> {
  const canvas = new OffscreenCanvas(page.width, page.height);
  canvas.getContext('2d')!.putImageData(new ImageData(toRgba(page), page.width, page.height), 0, 0);
  return canvas.convertToBlob({ type, quality: 0.9 });
}

async function prepare(form: KnownForm): Promise<Ready> {
  const { data, width, height } = readPixels(await createImageBitmap(form.image));
  return { ...form, template: prepareTemplate(fromRgba(data, width, height)) };
}

/** A page with writing on it is not kept. */
async function outcomeFor(result: CaptureResult, form: Ready): Promise<ScanOutcome> {
  const { page, ...rest } = result;
  return {
    ...rest,
    form: { layoutId: form.blueprint.layoutId, source: form.source },
    image: result.status === 'blank' && page ? await toBlob(page, 'image/png') : undefined,
  };
}

const compare = (photo: Photo, form: Ready) => processPhoto(photo.grey, form.template, form.blueprint, photo.white);

async function look(photo: Photo): Promise<ScanOutcome> {
  let best: CaptureResult = { status: 'unknown_form', score: 0, anchors: 0, sharp: 0, ms: 0 };
  let known: ScanOutcome | undefined;
  for (const form of forms) {
    const result = compare(photo, form);
    if (result.status === 'unknown_form') { best = result; continue; }
    if (result.status === 'no_page') return result;
    known = await outcomeFor(result, form);
    break;
  }
  // A cached form needs nothing more; a written or blurred page goes no further.
  if (known && (known.status !== 'blank' || known.form!.source === 'cache')) return known;

  const unseen = processNewPhoto(photo.grey, photo.white, photo.blue);
  if (!('page' in unseen)) return known ?? { ...best, status: unseen.status, sharp: unseen.sharp };
  // The writing check for a known form is stronger than the one for a new page.
  const blank = known ? true : unseen.status === 'blank';
  const fresh = {
    signature: unseen.signature,
    blank,
    image: blank ? await toBlob(unseen.page, 'image/jpeg') : undefined,
  };
  return known ? { ...known, fresh } : { ...best, status: 'new_form', sharp: unseen.sharp, fresh };
}

self.onmessage = async ({ data }: MessageEvent<ToCapture>) => {
  try {
    if (data.type === 'load') {
      forms = await Promise.all(data.forms.map(prepare));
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
      last = { grey: fromRgba(rgba, width, height), white: whiteness(rgba, width, height), blue: blueness(rgba, width, height) };
      reply({ type: 'outcome', id: data.id, outcome: await look(last) });
    }
    if (data.type === 'adopt') {
      if (!last) throw new Error('No photo to compare');
      const form = await prepare(data.form);
      reply({ type: 'outcome', id: data.id, outcome: await outcomeFor(compare(last, form), form) });
    }
  } catch (error) {
    reply({ type: 'error', id: data.id, message: String(error) });
  }
};

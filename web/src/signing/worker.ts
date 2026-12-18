/** Camera frames are looked at here and thrown away, with the network locked. */
import { createGuard } from '../seal/guard';
import { fromRgba, whiteness } from '../capture/image';
import type { Box } from '../types';
import type { Frame } from '../capture/protocol';
import { createSigner, type SignView } from './sign';

createGuard(self).seal();

/** A form as printed, and where it is signed. */
export type SignForm = { page: Blob; box: Box };
export type ToSigner =
  | { type: 'hello'; id: number }
  | { type: 'load'; id: number; forms: SignForm[] }
  | { type: 'frame'; id: number; frame: Frame };
export type FromSigner =
  | { type: 'ready'; id: number }
  | { type: 'view'; id: number; view: SignView }
  | { type: 'error'; id: number; message: string };

let signer: ReturnType<typeof createSigner> | undefined;
const reply = (message: FromSigner) => self.postMessage(message);

async function grey(page: Blob) {
  const bitmap = await createImageBitmap(page);
  const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0);
  const { data, width, height } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
  bitmap.close();
  return fromRgba(data, width, height);
}

self.onmessage = async ({ data }: MessageEvent<ToSigner>) => {
  try {
    if (data.type === 'frame') {
      const { width, height, data: buffer } = data.frame;
      const rgba = new Uint8ClampedArray(buffer);
      reply({ type: 'view', id: data.id, view: signer!(fromRgba(rgba, width, height), whiteness(rgba, width, height)) });
      return;
    }
    if (data.type === 'load') {
      signer = createSigner(await Promise.all(data.forms.map(async ({ page, box }) => ({ page: await grey(page), box }))));
    }
    reply({ type: 'ready', id: data.id });
  } catch (error) {
    reply({ type: 'error', id: data.id, message: String(error) });
  }
};

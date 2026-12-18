import type { Page } from '@playwright/test';

/**
 * Replaces speech output with a recorder, so tests can assert what was said
 * without playing sound. It offers one "on-device" voice.
 */
export async function recordSpeech(page: Page) {
  await page.addInitScript(() => {
    const said: string[] = [];
    Object.assign(window, { __said: said });
    class Utterance {
      voice: unknown; lang = ''; rate = 1; onend?: () => void; onerror?: () => void;
      constructor(public text: string) {}
    }
    Object.assign(window, { SpeechSynthesisUtterance: Utterance });
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        getVoices: () => [{ name: 'Test voice', lang: 'en-IN', localService: true, default: true }],
        speak: (u: Utterance) => { said.push(u.text); setTimeout(() => u.onend?.(), 30); },
        cancel: () => {},
        addEventListener: () => {},
      },
    });
  });
}

/** Blue ink pixels inside each field's box on the preview canvas. */
export function inkPerField(page: Page) {
  return page.evaluate(async () => {
    const blueprint = await (await caches.match('/sample/blueprint.json'))!.json();
    const canvas = document.querySelector('canvas')!;
    const ctx = canvas.getContext('2d')!;
    const out: Record<string, number> = {};
    for (const field of blueprint.fields) {
      const { x, y, w, h } = field.box;
      const data = ctx.getImageData(x * canvas.width, y * canvas.height, w * canvas.width, h * canvas.height).data;
      let ink = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i + 2]! > data[i]! + 50) ink++;
      out[field.id] = ink;
    }
    return out;
  });
}

/** A camera that shows whatever picture the test puts in front of it. */
export async function fakeCamera(page: Page) {
  await page.addInitScript(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1920;
    const ctx = canvas.getContext('2d')!;
    let picture: ImageBitmap | undefined;
    const paint = () => {
      ctx.fillStyle = '#282828';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (picture) ctx.drawImage(picture, 0, 0);
    };
    setInterval(paint, 50); // a canvas stream only sends frames when repainted
    Object.assign(window, {
      __show: async (png: string) => {
        const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
        picture = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        paint();
      },
    });
    navigator.mediaDevices.getUserMedia = async () => {
      paint();
      return canvas.captureStream(20);
    };
  });
}

export const showPicture = (page: Page, png: string) =>
  page.evaluate((data) => (window as unknown as { __show(p: string): Promise<void> }).__show(data), png);

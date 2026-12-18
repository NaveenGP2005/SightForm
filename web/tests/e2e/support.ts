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

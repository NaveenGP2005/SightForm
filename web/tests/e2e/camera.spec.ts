import { expect, test, type Page } from '@playwright/test';
import { startServer } from '../../scripts/serve';
import { HAPPY_ANSWERS, sample } from '../helpers';
import { boxOf, handwriting, loadForm, photograph, toPng, write, type SceneOptions } from '../scenes';
import { inkPerField, recordSpeech } from './support';

let server: Awaited<ReturnType<typeof startServer>>;
test.beforeAll(async () => { server = await startServer('dist', 4303); });
test.afterAll(async () => { await server.close(); });
test.describe.configure({ mode: 'default' });

const form = loadForm();
const HELD_WELL: [number, number][] = [[0.07, 0.16], [0.93, 0.165], [0.925, 0.84], [0.075, 0.835]];
const scene = (page = form, options: SceneOptions = {}) =>
  toPng(photograph(page, { width: 1080, height: 1920, quad: HELD_WELL, blur: 0, ...options })).toString('base64');

const nameBox = boxOf(sample(), 'name');
const filledIn = write(form, handwriting(nameBox.x + 40, nameBox.y + nameBox.h / 2, 8, 3));

/** A camera that shows whatever picture the test puts in front of it. */
async function fakeCamera(page: Page) {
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

const show = (page: Page, png: string) =>
  page.evaluate((data) => (window as unknown as { __show(p: string): Promise<void> }).__show(data), png);
const said = (page: Page) => page.evaluate(() => (window as unknown as { __said: string[] }).__said.join(' | '));

test('guides the phone over the page, then accepts a blank copy and refuses a written one', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await recordSpeech(page);
  await fakeCamera(page);
  await page.goto(`${server.url}/?capturetest`);

  // The page is half out of the picture on the left.
  await show(page, scene(form, { quad: HELD_WELL.map(([x, y]) => [x - 0.4, y]) }));
  await page.getByRole('button', { name: 'Start scanning' }).click();
  await expect.poll(() => said(page)).toContain('Move left.');

  await show(page, scene(form));
  await expect(page.getByTestId('result')).toHaveText(['blank']);
  await expect(page.getByRole('img', { name: 'Straightened page' })).toBeVisible();
  await page.screenshot({ path: 'test-results/capture-blank.png', fullPage: true });

  await show(page, scene(filledIn));
  await page.getByRole('button', { name: 'Scan again' }).click();
  await expect(page.getByTestId('result')).toHaveText(['blank', 'written']);
  expect(await said(page)).toContain('I will not upload it.');
  await expect(page.locator('.attempts')).toContainText('name');
  await expect(page.getByRole('img', { name: 'Straightened page' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('scans a paper form offline, fills it on the captured page and sends nothing', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await recordSpeech(page);
  await fakeCamera(page);
  await page.goto(`${server.url}/?typed`);
  // A tilted, shadowed, written-on copy first.
  await show(page, scene(filledIn, { shade: 0.3 }));
  await page.getByRole('button', { name: 'Scan my paper form' }).click();
  await expect(page.getByRole('button', { name: 'Scan again' })).toBeVisible();
  await expect.poll(() => said(page)).toContain('tap the middle of the screen to scan again');

  await show(page, scene(form, { shade: 0.3, quad: [[0.1, 0.15], [0.92, 0.19], [0.88, 0.85], [0.06, 0.81]] }));
  const input = page.getByLabel('Type your answer');
  await page.getByRole('button', { name: 'Scan again' }).click();
  await expect(input).toBeEnabled({ timeout: 30_000 });
  const sealedAt = server.requests.length;
  await context.setOffline(true);

  for (const [i, answer] of HAPPY_ANSWERS.entries()) {
    await expect(page.locator(`main[data-turn="${i + 1}"]`)).toBeVisible();
    await expect(input).toBeEnabled();
    await page.waitForTimeout(350);
    await input.fill(answer);
    await input.press('Enter');
  }

  await expect(page.getByRole('button', { name: 'Save filled PDF' })).toBeVisible();
  await expect.poll(async () => (await inkPerField(page)).name).toBeGreaterThan(50);
  const ink = await inkPerField(page);
  expect(ink.health_shield).toBe(0);
  expect(ink.signature).toBe(0);
  await page.locator('canvas').screenshot({ path: 'test-results/filled-from-camera.png' });
  await context.setOffline(false);
  expect(server.requests.slice(sealedAt)).toEqual([]);
  expect(errors).toEqual([]);
});

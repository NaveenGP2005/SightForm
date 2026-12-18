/** Sharing the filled form, and being guided to where it is signed. */
import { expect, test, type Page } from '@playwright/test';
import { startServer } from '../../scripts/serve';
import { S } from '../../src/interview/strings';
import { signingSpot } from '../../src/signing/sign';
import { finger, CM } from '../hands';
import { HAPPY_ANSWERS, sample } from '../helpers';
import { loadForm, photograph, toPng } from '../scenes';
import { fakeCamera, recordSpeech, showPicture } from './support';

let server: Awaited<ReturnType<typeof startServer>>;
test.beforeAll(async () => { server = await startServer('dist', 4306); });
test.afterAll(async () => { await server.close(); });
test.describe.configure({ mode: 'serial' });

const form = loadForm();
const spot = signingSpot(sample().signatureBoxes[0]!);
const at = (right: number, down: number) => ({ x: spot.x * form.width + right * CM, y: spot.y * form.height + down * CM });
const HELD_WELL: [number, number][] = [[0.07, 0.16], [0.93, 0.165], [0.925, 0.84], [0.075, 0.835]];
const frame = (page = form) => toPng(photograph(page, { width: 1080, height: 1920, quad: HELD_WELL, blur: 0 })).toString('base64');

const said = (page: Page) => page.evaluate(() => (window as unknown as { __said: string[] }).__said.join(' '));
const hears = (page: Page, text: string | RegExp) =>
  typeof text === 'string'
    ? expect.poll(() => said(page), { timeout: 60_000 }).toContain(text)
    : expect.poll(() => said(page), { timeout: 60_000 }).toMatch(text);

/** Shows the page, then a finger far from the box, then on it. */
async function guided(page: Page) {
  await showPicture(page, frame());
  await hears(page, S.sign.found);
  await showPicture(page, frame(finger(form, at(-6, -8))));
  await hears(page, /centimetres right, and \d+ centimetres towards you/);
  await showPicture(page, frame(finger(form, at(0, 0))));
  await hears(page, S.sign.arrived);
}

test('after filling: shares the file, and guides a finger to the box with the network sealed', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await recordSpeech(page);
  await fakeCamera(page);
  await page.addInitScript(() => {
    Object.assign(navigator, {
      canShare: () => true,
      share: async ({ files }: { files: File[] }) => {
        Object.assign(window, { __shared: files.map((f) => [f.name, f.type, f.size]) });
      },
    });
  });
  await page.goto(server.url);
  await page.getByRole('button', { name: 'Try it by typing' }).click();
  const input = page.getByLabel('Type your answer');
  await expect(input).toBeEnabled();
  const sealedAt = server.requests.length;
  for (const [i, answer] of HAPPY_ANSWERS.entries()) {
    await expect(page.locator(`main[data-turn="${i + 1}"]`)).toBeVisible();
    await expect(input).toBeEnabled();
    await page.waitForTimeout(350);
    await input.fill(answer);
    await input.press('Enter');
  }

  await page.getByRole('button', { name: 'Share it' }).click();
  const shared = await page.evaluate(() => (window as unknown as { __shared: [string, string, number][] }).__shared);
  expect(shared).toHaveLength(1);
  expect(shared[0]!.slice(0, 2)).toEqual(['filled-form.pdf', 'application/pdf']);
  expect(shared[0]![2]).toBeGreaterThan(20_000);
  await hears(page, S.share.warning);

  await page.getByRole('button', { name: 'Help me sign' }).click();
  await guided(page);
  await expect(page.getByText('Requests since sealed: 0')).toBeVisible();
  // Chrome may re-check the app's own service worker file (a GET with no body,
  // made by the browser itself); nothing else may arrive.
  expect(server.requests.slice(sealedAt).filter((r) => !(r.method === 'GET' && r.path === '/sw.js'))).toEqual([]);

  await page.getByRole('button', { name: 'I am done signing' }).click();
  await expect(page.getByRole('button', { name: 'Save filled PDF' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('later: guides a form printed earlier, from the start screen', async ({ page }) => {
  await recordSpeech(page);
  await fakeCamera(page);
  await page.goto(server.url);
  await page.getByRole('button', { name: 'Help me sign a printed form' }).click();
  await guided(page);
  await page.getByRole('button', { name: 'I am done signing' }).click();
  await expect(page.getByRole('button', { name: 'Scan my paper form' })).toBeVisible();
});

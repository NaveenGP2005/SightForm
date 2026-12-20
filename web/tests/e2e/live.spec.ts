/**
 * Checks the deployed site in real Chrome:
 *   LIVE_URL=https://... npm run e2e -- live.spec.ts
 */
import { expect, test, type Page } from '@playwright/test';
import { HAPPY_ANSWERS } from '../helpers';
import { loadForm, photograph, toPng } from '../scenes';
import { fakeCamera, inkPerField, recordSpeech, showPicture } from './support';

const LIVE = process.env.LIVE_URL ?? '';
test.skip(!LIVE, 'set LIVE_URL to check a deployed site');

test('the live site loads the speech model and listens', async ({ page }) => {
  await recordSpeech(page);
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => new AudioContext().createMediaStreamDestination().stream;
  });
  await page.goto(LIVE);
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  await page.getByRole('button', { name: 'Try the sample form with voice' }).click();
  await expect(page.locator('p.status', { hasText: 'Listening' })).toBeVisible({ timeout: 200_000 });
});

test('the live site fills the sample form with the network off', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await recordSpeech(page);
  await page.goto(LIVE);
  await page.getByRole('button', { name: 'Try it by typing' }).click();
  const input = page.getByLabel('Type your answer');
  await expect(input).toBeEnabled({ timeout: 120_000 });
  await context.setOffline(true);

  for (const [i, answer] of HAPPY_ANSWERS.entries()) {
    await expect(page.locator(`main[data-turn="${i + 1}"]`)).toBeVisible();
    await expect(input).toBeEnabled();
    await page.waitForTimeout(350);
    await input.fill(answer);
    await input.press('Enter');
  }

  await expect(page.getByRole('button', { name: 'Save filled PDF' })).toBeVisible();
  await expect(page.locator('.seal')).toContainText('Requests since sealed: 0');
  await expect.poll(async () => (await inkPerField(page)).name).toBeGreaterThan(50);
  expect((await inkPerField(page)).health_shield).toBe(0);
  expect(errors).toEqual([]);
});

/*
 * The two below upload the blank sample page. LIVE_SCAN=1 has it read (minutes);
 * after `npm run review -- <layoutId>`, LIVE_SECOND=1 checks another phone gets it.
 */
const HELD_WELL: [number, number][] = [[0.07, 0.16], [0.93, 0.165], [0.925, 0.84], [0.075, 0.835]];

async function scan(page: Page) {
  const calls: string[] = [];
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname;
    if (path.startsWith('/api/')) calls.push(`${r.method()} ${path.replace(/form-\w+/, 'ID').replace(/jobs\/.+/, 'jobs')}`);
  });
  await recordSpeech(page);
  await fakeCamera(page);
  await page.goto(`${LIVE}/?typed`);
  await showPicture(page, toPng(photograph(loadForm(), { width: 1080, height: 1920, quad: HELD_WELL, blur: 0 })).toString('base64'));
  await page.getByRole('button', { name: 'Scan my paper form' }).click();
  return calls;
}

test('a new scan is read on AWS, and filled', async ({ page }) => {
  test.skip(!process.env.LIVE_SCAN, 'set LIVE_SCAN=1');
  test.setTimeout(12 * 60_000);
  const calls = await scan(page);
  const yes = page.getByRole('button', { name: 'Yes, send it' });
  await expect(yes).toBeVisible({ timeout: 90_000 });
  await page.waitForTimeout(350); // the app ignores taps faster than anyone could have heard the question
  await yes.click();
  const started = Date.now();
  const input = page.getByLabel('Type your answer');
  await expect(input).toBeEnabled({ timeout: 10 * 60_000 });
  console.log(`read in ${Math.round((Date.now() - started) / 1000)}s`);

  for (const [i, answer] of HAPPY_ANSWERS.entries()) {
    await expect(page.getByRole('button', { name: 'Skip' })).toBeEnabled();
    const turn = Number(await page.locator('main').getAttribute('data-turn'));
    console.log(`  ${(await page.locator('.prompt').textContent())?.slice(0, 110)}`);
    await page.waitForTimeout(350);
    await input.fill(answer);
    await input.press('Enter');
    if (i < HAPPY_ANSWERS.length - 1) await expect(page.locator(`main:not([data-turn="${turn}"])`)).toBeVisible();
  }
  await expect(page.getByRole('button', { name: 'Save filled PDF' })).toBeVisible();
  await expect.poll(async () => (await inkPerField(page)).name).toBeGreaterThan(50);
  expect((await inkPerField(page)).health_shield).toBe(0);
  expect(calls.filter((c) => c === 'POST /api/blueprint/compile')).toHaveLength(1);
  await page.locator('canvas').screenshot({ path: 'test-results/filled-live.png' });
});

test('a second phone gets the form without uploading anything', async ({ page }) => {
  test.skip(!process.env.LIVE_SECOND, 'set LIVE_SECOND=1');
  const calls = await scan(page);
  await expect(page.getByLabel('Type your answer')).toBeEnabled({ timeout: 90_000 });
  expect(calls.slice(0, 2)).toEqual(['POST /api/blueprint/match', 'GET /api/blueprint/ID/image']);
  expect(calls).not.toContain('POST /api/blueprint/compile');
});

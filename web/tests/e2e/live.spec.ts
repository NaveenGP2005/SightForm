/**
 * Checks the deployed site in real Chrome:
 *   LIVE_URL=https://... npm run e2e -- live.spec.ts
 */
import { expect, test } from '@playwright/test';
import { HAPPY_ANSWERS } from '../helpers';
import { inkPerField, recordSpeech } from './support';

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

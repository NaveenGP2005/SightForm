import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { startServer } from '../../scripts/serve';
import { HAPPY_ANSWERS } from '../helpers';
import { inkPerField, recordSpeech } from './support';

let server: Awaited<ReturnType<typeof startServer>>;
test.beforeAll(async () => { server = await startServer('dist', 4301); });
test.afterAll(async () => { await server.close(); });

test('fills the sample form offline and sends nothing after sealing', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await recordSpeech(page);
  await page.goto(server.url);
  await page.getByRole('button', { name: 'Try it by typing' }).click();

  const input = page.getByLabel('Type your answer');
  await expect(input).toBeEnabled();
  const sealedAt = server.requests.length;
  await context.setOffline(true);

  for (const [i, answer] of HAPPY_ANSWERS.entries()) {
    await expect(page.locator(`main[data-turn="${i + 1}"]`)).toBeVisible();
    await expect(input).toBeEnabled();
    await page.waitForTimeout(350); // the app ignores impossibly fast answers
    // The insurance question, with its warning: kept for a visual check.
    if (i === HAPPY_ANSWERS.length - 1) await page.screenshot({ path: 'test-results/warning.png' });
    await input.fill(answer);
    await input.press('Enter');
  }

  await expect(page.getByRole('button', { name: 'Save filled PDF' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Sealed' })).toContainText('Requests since sealed: 0');
  await expect(page.locator('.log li.deny', { hasText: 'Winter Health Shield' })).toBeVisible();

  const said = await page.evaluate(() => (window as unknown as { __said: string[] }).__said.join(' '));
  expect(said).toContain('1,499 rupees a year');

  await expect.poll(async () => (await inkPerField(page)).name).toBeGreaterThan(50);
  const ink = await inkPerField(page);
  expect(ink.health_shield).toBe(0);
  expect(ink.signature).toBe(0);
  expect(ink.passbook).toBe(0);
  expect(ink.sms).toBe(0);
  expect(ink.decl_alive).toBeGreaterThan(10);
  expect(ink.aadhaar).toBeGreaterThan(50);

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save filled PDF' }).click();
  const file = await (await download).path();
  expect(readFileSync(file).subarray(0, 5).toString()).toBe('%PDF-');
  await (await download).saveAs('test-results/filled.pdf');
  await page.locator('canvas').screenshot({ path: 'test-results/filled.png' });

  // Nothing reached the server after the seal, even though it was running.
  await context.setOffline(false);
  expect(server.requests.slice(sealedAt)).toEqual([]);

  // Both locks hold when something does try.
  const blocked = await page.evaluate(async () => {
    const attempt = async (run: () => unknown) => {
      try { await run(); return false; } catch { return true; }
    };
    const image = await new Promise<boolean>((done) => {
      const img = new Image();
      img.onload = () => done(false);
      img.onerror = () => done(true);
      img.src = '/leak.png?aadhaar=000000000000'; // bypasses the page guard; the service worker must stop it
    });
    return [await attempt(() => fetch('/x')), await attempt(() => new WebSocket('ws://localhost:4301')), image];
  });
  expect(blocked).toEqual([true, true, true]);
  expect(server.requests.slice(sealedAt)).toEqual([]);
  await expect(page.locator('.seal')).not.toContainText('sealed: 0');

  // A whole new form can be started with the network off.
  await context.setOffline(true);
  await page.reload();
  // A fresh load lifts the old seal, so a later load can pick up a new version.
  await expect.poll(() => page.evaluate(async () => !(await caches.match('/__sealed')))).toBe(true);
  await page.getByRole('button', { name: 'Try it by typing' }).click();
  await expect(page.locator('main[data-turn="1"]')).toBeVisible();
  expect(errors).toEqual([]);
});

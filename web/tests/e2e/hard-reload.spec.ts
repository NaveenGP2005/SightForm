import { expect, test } from '@playwright/test';
import { startServer } from '../../scripts/serve';
import { recordSpeech } from './support';

test('starts normally after a hard refresh', async ({ page, context }) => {
  const server = await startServer('dist', 4304);
  await recordSpeech(page);
  await page.goto(server.url);
  await page.getByRole('button', { name: 'Try it by typing' }).click();
  await expect(page.locator('main[data-turn="1"]')).toBeVisible();

  // Ctrl+Shift+R: the page loads without the offline worker in control of it.
  const session = await context.newCDPSession(page);
  const loaded = page.waitForEvent('load');
  await session.send('Page.reload', { ignoreCache: true });
  await loaded;
  expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull();

  await page.getByRole('button', { name: 'Try it by typing' }).click();
  await expect(page.locator('main[data-turn="1"]')).toBeVisible();
  await server.close();
});

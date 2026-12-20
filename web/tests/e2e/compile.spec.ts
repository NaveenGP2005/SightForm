/**
 * A form nobody has read yet, through the real backend (with recorded AWS
 * answers): ask, upload the empty page, fill it, and never upload it again.
 */
import { expect, test, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../../scripts/serve';
import { createGray } from '../../src/capture/image';
import { HAPPY_ANSWERS } from '../helpers';
import { loadForm, photograph, toPng } from '../scenes';
import { fakeCamera, inkPerField, recordSpeech, showPicture } from './support';

const BACKEND = 'http://127.0.0.1:4390';
let server: Awaited<ReturnType<typeof startServer>>;
let backend: ChildProcess;
let data: string;

test.beforeAll(async () => {
  data = mkdtempSync(join(tmpdir(), 'sightform-e2e-'));
  backend = spawn(process.execPath, ['--import', 'tsx', 'blueprint/local.ts'], {
    cwd: fileURLToPath(new URL('../../../functions/', import.meta.url)),
    env: { ...process.env, PORT: '4390', DATA_DIR: data },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise<void>((ready) => backend.stdout!.once('data', () => ready()));
  server = await startServer('dist', 4305, BACKEND);
});
test.afterAll(async () => {
  await server.close();
  backend.kill();
  rmSync(data, { recursive: true, force: true });
});
test.describe.configure({ mode: 'serial' });

const form = loadForm();
const HELD_WELL: [number, number][] = [[0.07, 0.16], [0.93, 0.165], [0.925, 0.84], [0.075, 0.835]];
const scene = (page = form) => toPng(photograph(page, { width: 1080, height: 1920, quad: HELD_WELL, blur: 0 })).toString('base64');

/** The page mirrored: the same kind of print in a layout no one has seen. */
function otherForm() {
  const out = createGray(form.width, form.height);
  for (let y = 0; y < form.height; y++) {
    for (let x = 0; x < form.width; x++) out.data[y * form.width + x] = form.data[y * form.width + form.width - 1 - x]!;
  }
  return out;
}

async function scan(page: Page, picture: string) {
  await recordSpeech(page);
  await fakeCamera(page);
  await page.goto(`${server.url}/?typed`);
  await showPicture(page, picture);
  await page.getByRole('button', { name: 'Scan my paper form' }).click();
}
const apiCalls = (from: number) => server.requests.slice(from).filter((r) => r.path.startsWith('/api/'));
const consent = (page: Page) => page.getByRole('button', { name: 'Yes, send it' });

async function fill(page: Page) {
  const input = page.getByLabel('Type your answer');
  await expect(input).toBeEnabled({ timeout: 30_000 });
  const sealedAt = server.requests.length;
  for (const [i, answer] of HAPPY_ANSWERS.entries()) {
    await expect(page.getByRole('button', { name: 'Skip' })).toBeEnabled();
    const turn = Number(await page.locator('main').getAttribute('data-turn'));
    await page.waitForTimeout(350);
    await input.fill(answer);
    await input.press('Enter');
    if (i < HAPPY_ANSWERS.length - 1) await expect(page.locator(`main:not([data-turn="${turn}"])`)).toBeVisible();
  }
  await expect(page.getByRole('button', { name: 'Save filled PDF' })).toBeVisible();
  await expect.poll(async () => (await inkPerField(page)).name).toBeGreaterThan(50);
  expect((await inkPerField(page)).health_shield).toBe(0);
  expect(server.requests.slice(sealedAt)).toEqual([]);
}

test('asks, sends the empty page once, and fills what comes back', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const from = server.requests.length;
  await scan(page, scene());

  await expect(consent(page)).toBeVisible({ timeout: 60_000 });
  // Nothing but the fingerprint has gone out before the yes.
  expect(apiCalls(from)).toEqual([{ method: 'POST', path: '/api/blueprint/match' }]);
  await page.waitForTimeout(350);
  await consent(page).click();
  await fill(page);
  expect(apiCalls(from).filter((r) => r.path === '/api/blueprint/compile')).toHaveLength(1);

  // The same phone again: the form is cached, so nothing at all is asked of the backend.
  const again = server.requests.length;
  // Twice: the first tap only warns that the answers will be erased.
  await page.getByRole('button', { name: 'Start again' }).click();
  await page.getByRole('button', { name: /start again/i }).click();
  await expect(page.getByRole('button', { name: 'Scan my paper form' })).toBeVisible(); // the page reloads
  await showPicture(page, scene());
  await page.getByRole('button', { name: 'Scan my paper form' }).click();
  await expect(page.getByLabel('Type your answer')).toBeEnabled({ timeout: 30_000 });
  expect(apiCalls(again)).toEqual([]);
  expect(errors).toEqual([]);
});

test('a second phone gets the form without uploading anything', async ({ page }) => {
  const from = server.requests.length;
  await scan(page, scene());
  await expect(page.getByLabel('Type your answer')).toBeEnabled({ timeout: 60_000 });
  expect(apiCalls(from).map((r) => `${r.method} ${r.path.replace(/form-\w+/, 'ID')}`))
    .toEqual(['POST /api/blueprint/match', 'GET /api/blueprint/ID/image']);
});

test('sends nothing more after a no, and says why a page it cannot read is refused', async ({ page }) => {
  const from = server.requests.length;
  await scan(page, scene(otherForm()));
  await expect(consent(page)).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(350);
  await page.getByRole('button', { name: 'No', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Nothing was sent.');
  expect(apiCalls(from).map((r) => r.path)).toEqual(['/api/blueprint/match']);

  // With a yes it is sent; the stored answers know only the sample, so it is turned away.
  await page.getByRole('button', { name: 'Scan again' }).click();
  await expect(consent(page)).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(350);
  await consent(page).click();
  await expect(page.getByRole('alert')).toContainText('could not find anything to fill in', { timeout: 30_000 });
});

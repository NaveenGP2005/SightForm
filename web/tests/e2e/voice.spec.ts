/**
 * Runs the whole form by voice: synthetic speech is fed into the microphone and
 * recognised by the real on-device model. Synthetic voices are clearer than
 * real ones, so this checks the pipeline, not accuracy for real people.
 */
import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { startServer } from '../../scripts/serve';
import { inkPerField, recordSpeech } from './support';

const AUDIO = fileURLToPath(new URL('./.audio/', import.meta.url));
let server: Awaited<ReturnType<typeof startServer>>;

test.beforeAll(async () => {
  execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
    fileURLToPath(new URL('./make-audio.ps1', import.meta.url)), '-OutDir', AUDIO]);
  server = await startServer('dist', 4302);
});
test.afterAll(async () => { await server.close(); });

/** A microphone that "hears" whatever the test plays. */
async function fakeMicrophone(page: Page) {
  await page.addInitScript(() => {
    let ctx: AudioContext;
    let out: MediaStreamAudioDestinationNode;
    navigator.mediaDevices.getUserMedia = async () => {
      ctx = new AudioContext();
      out = ctx.createMediaStreamDestination();
      return out.stream;
    };
    Object.assign(window, {
      __play: async (base64: string) => {
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        const source = ctx.createBufferSource();
        source.buffer = await ctx.decodeAudioData(bytes.buffer);
        source.connect(out);
        source.start();
      },
    });
  });
}

/** Which recording answers the question currently on screen. */
function reply(prompt: string): string {
  if (/first four digits/.test(prompt)) return 'aadhaar1';
  if (/next four digits/.test(prompt)) return 'aadhaar2';
  if (/last four digits/.test(prompt)) return 'aadhaar3';
  if (/Is that right/.test(prompt)) return 'yes';
  const rules: [RegExp, string][] = [
    [/full name|catch the name/i, 'name'],
    [/payment order|I need 12 digits/i, 'ppo'],
    [/bank account/i, 'account'],
    [/date of birth|day, month and year/i, 'dob'],
    [/mobile|I need 10 digits/i, 'mobile'],
    [/email/i, 'skip'], // before "address": the email question says "email address"
    [/address/i, 'address'],
    [/The form says/, 'yes'],
    [/SMS/, 'no'],
    [/Health Shield/, 'skip'],
  ];
  const found = rules.find(([pattern]) => pattern.test(prompt));
  if (!found) throw new Error(`No recording for: ${prompt}`);
  return found[1];
}

// One worker for this file, so the recordings are generated once.
test.describe.configure({ mode: 'default' });

test('the speech test screen recognises and scores a line', async ({ page }) => {
  await fakeMicrophone(page);
  await page.goto(`${server.url}/?speechtest`);
  await page.locator('select').selectOption('whisper-tiny.en');
  await page.getByRole('button', { name: 'Load' }).click();
  await page.getByRole('button', { name: /Record/ }).click({ timeout: 120_000 });
  await expect(page.locator('p.status')).toContainText('Speak now');
  await page.evaluate((b) => (window as unknown as { __play(b: string): Promise<void> }).__play(b),
    readFileSync(`${AUDIO}aadhaar1.wav`).toString('base64'));
  await expect(page.locator('ul.log li')).toContainText('4 7 1 9 →');
  await expect(page.getByText(/whisper-tiny\.en · \d\/1 correct · average \d+ ms/)).toBeVisible();
  await expect(page.getByText('multi-thread on')).toBeVisible();
});

test('a name that was heard wrong is spelled with words', async ({ page }) => {
  await recordSpeech(page);
  await fakeMicrophone(page);
  await page.goto(server.url);
  await page.getByRole('button', { name: 'Try the sample form with voice' }).click();
  const listening = page.locator('p.status', { hasText: 'Listening' });
  await expect(listening).toBeVisible({ timeout: 120_000 });

  /** Waits for a question, checks it, and answers with a recording. */
  let turn = 0;
  const answer = async (question: RegExp, clip: string) => {
    await expect(page.locator(`main:not([data-turn="${turn}"]) p.status`, { hasText: 'Listening' })).toBeVisible();
    turn = Number(await page.locator('main').getAttribute('data-turn'));
    await expect(page.locator('.prompt')).toContainText(question);
    await page.waitForTimeout(250);
    await page.evaluate((b) => (window as unknown as { __play(b: string): Promise<void> }).__play(b),
      readFileSync(`${AUDIO}${clip}.wav`).toString('base64'));
  };

  await answer(/full name/, 'name');
  await answer(/Spelled .*Is that right/, 'no');
  await answer(/Spell your first name/, 'spellfirst');
  await answer(/spell your surname/, 'spelllast');
  await answer(/Naveen Patil\. Spelled N, A, V, E, E, N, then P, A, T, I, L/, 'yes');
  await expect(page.locator(`main:not([data-turn="${turn}"]) .prompt`)).not.toContainText(/name/i);
});

test('fills the sample form by voice with the network off', async ({ page, context }) => {
  await recordSpeech(page);
  await fakeMicrophone(page);
  await page.goto(server.url);
  await page.getByRole('button', { name: 'Try the sample form with voice' }).click();

  const save = page.getByRole('button', { name: 'Save filled PDF' });
  const listening = page.locator('p.status', { hasText: 'Listening' });
  await expect(listening).toBeVisible({ timeout: 120_000 });
  const sealedAt = server.requests.length;
  await context.setOffline(true);

  const transcript: string[] = [];
  let turn = 0;
  for (let i = 0; i < 45; i++) {
    await expect(save.or(page.locator(`main:not([data-turn="${turn}"]) p.status`, { hasText: 'Listening' }))).toBeVisible();
    if (await save.isVisible()) break;
    turn = Number(await page.locator('main').getAttribute('data-turn'));
    const prompt = (await page.locator('.prompt').textContent())!;
    const clip = reply(prompt);
    await page.waitForTimeout(250);
    const started = Date.now();
    await page.evaluate((b) => (window as unknown as { __play(b: string): Promise<void> }).__play(b),
      readFileSync(`${AUDIO}${clip}.wav`).toString('base64'));
    await expect(page.locator(`main:not([data-turn="${turn}"])`).or(save)).toBeVisible();
    // Must not wait: the line is cleared as soon as the app moves to the next field.
    const heard = (await page.locator('.heard').allTextContents()).join('');
    transcript.push(`${clip.padEnd(9)} ${((Date.now() - started) / 1000).toFixed(1)}s  ${heard}  <- ${prompt.slice(0, 70)}`);
  }
  console.log(transcript.join('\n'));

  await expect(save).toBeVisible();
  await expect(page.locator('.seal')).toContainText('Requests since sealed: 0');
  await expect.poll(async () => (await inkPerField(page)).decl_alive).toBeGreaterThan(10);
  const ink = await inkPerField(page);
  await page.locator('canvas').screenshot({ path: 'test-results/filled-by-voice.png' });
  expect(ink.health_shield).toBe(0);
  expect(ink.signature).toBe(0);
  for (const id of ['name', 'ppo', 'account', 'aadhaar', 'dob', 'mobile', 'address']) expect(ink[id], id).toBeGreaterThan(50);
  expect(server.requests.slice(sealedAt)).toEqual([]);
});

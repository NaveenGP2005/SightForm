import { describe, expect, it } from 'vitest';
import type { Detection, Page, Sides } from '../src/capture/detect';
import { assess, createGuide, GOOD_FRAMES_NEEDED, type Assessment } from '../src/capture/framing';
import type { Quad } from '../src/capture/geometry';
import type { ScanOutcome } from '../src/capture/protocol';
import { HINT_AFTER_MS, runScan, type ScanIO } from '../src/capture/scan';
import { S } from '../src/interview/strings';

const size = { width: 180, height: 320 };
const none: Sides = { left: false, right: false, top: false, bottom: false };
const rect = (x = 20, y = 60, w = 140, h = 200): Quad => [
  { x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h },
];
const see = (over: Partial<Page> = {}, brightness = 120): Detection => ({
  brightness,
  page: { quad: rect(), centre: { x: 0.5, y: 0.5 }, area: 0.49, touches: none, ...over },
});
const cue = (detection: Detection, previous: Quad | null = rect()) => assess(detection, previous, size).cue;

describe('directions', () => {
  it('moves the phone towards paper that runs off the picture', () => {
    const off = (side: keyof Sides) => cue(see({ quad: null, touches: { ...none, [side]: true } }));
    expect([off('left'), off('right'), off('top'), off('bottom')]).toEqual(['left', 'right', 'forward', 'back']);
    expect(cue(see({ quad: null, touches: { ...none, left: true, right: true } }))).toBe('raise');
  });

  it('centres, then comes closer, then levels, then turns', () => {
    expect(cue(see({ centre: { x: 0.2, y: 0.5 } }))).toBe('left');
    expect(cue(see({ centre: { x: 0.8, y: 0.5 } }))).toBe('right');
    expect(cue(see({ centre: { x: 0.5, y: 0.2 } }))).toBe('forward');
    expect(cue(see({ centre: { x: 0.5, y: 0.8 } }))).toBe('back');
    expect(cue(see({ area: 0.15 }))).toBe('lower');
    const skewed: Quad = [{ x: 60, y: 60 }, { x: 120, y: 60 }, { x: 160, y: 260 }, { x: 20, y: 260 }];
    expect(cue(see({ quad: skewed }), skewed)).toBe('level');
  });

  it('asks to turn the way that straightens the page', () => {
    const turned = (degrees: number): Quad => {
      const a = (degrees * Math.PI) / 180;
      return rect().map((p) => ({
        x: 90 + (p.x - 90) * Math.cos(a) - (p.y - 160) * Math.sin(a),
        y: 160 + (p.x - 90) * Math.sin(a) + (p.y - 160) * Math.cos(a),
      })) as Quad;
    };
    expect(cue(see({ quad: turned(35) }), turned(35))).toBe('twist_right');
    expect(cue(see({ quad: turned(-35) }), turned(-35))).toBe('twist_left');
    // A quarter turn is fine: the app works out which way up the page is.
    expect(cue(see({ quad: turned(90) }), turned(90))).toBe('ready');
  });

  it('waits for a steady hand, and says when it is dark', () => {
    expect(cue(see(), rect(40))).toBe('still');
    expect(cue(see(), null)).toBe('still');
    expect(cue(see())).toBe('ready');
    expect(cue({ brightness: 12, page: null })).toBe('dark');
    expect(cue({ brightness: 90, page: null })).toBe('search');
  });
});

const ready: Assessment = { cue: 'ready', pan: 0, closeness: 1, quality: 1 };
const left: Assessment = { cue: 'left', pan: -1, closeness: 0.5, quality: 0.2 };

describe('the guide', () => {
  it('captures only after enough good frames in a row', () => {
    const guide = createGuide();
    for (let i = 0; i < GOOD_FRAMES_NEEDED - 1; i++) expect(guide(ready, i * 60).capture).toBe(false);
    expect(guide(left, 600).capture).toBe(false); // the run starts again
    for (let i = 0; i < GOOD_FRAMES_NEEDED - 1; i++) expect(guide(ready, 700 + i * 60).capture).toBe(false);
    expect(guide(ready, 2000).capture).toBe(true);
  });

  it('speaks at a calm pace and beeps faster as things improve', () => {
    const guide = createGuide();
    expect(guide(left, 0).say).toBe('left');
    expect(guide(left, 1500).say).toBeNull();
    expect(guide(left, 3100).say).toBe('left');
    expect(guide(ready, 4500).say).toBe('still');
    expect(createGuide()(ready, 0).tone.everyMs).toBeLessThan(createGuide()(left, 0).tone.everyMs);
    expect(createGuide()(left, 0).tone.pan).toBe(-1);
  });
});

const outcome = (status: ScanOutcome['status']): ScanOutcome => ({ status, score: 1, anchors: 30, sharp: 0.1, ms: 1 });

function fake(results: ScanOutcome['status'][], frames: (n: number) => Assessment = () => ready) {
  let clock = 0;
  let count = 0;
  const said: string[] = [];
  const photos: boolean[] = [];
  const tones: unknown[] = [];
  const controller = new AbortController();
  const io: ScanIO = {
    say: async (text) => { said.push(text); },
    show: () => {},
    frame: () => ({ width: 1, height: 1, data: new ArrayBuffer(4) }),
    assess: async () => frames(count++),
    still: async (usePhoto) => { photos.push(usePhoto); return {} as ImageBitmap; },
    process: async () => outcome(results.shift() ?? 'blank'),
    tone: (t) => tones.push(t),
    shutter: () => {},
    takeNow: () => false,
    wait: async (ms) => { clock += ms; if (clock > 120_000) controller.abort(); },
    now: () => clock,
  };
  return { io, said, photos, tones, controller, run: () => runScan(io, controller.signal, 'Begin.') };
}

describe('the capture conversation', () => {
  it('guides, captures and accepts a blank page', async () => {
    const t = fake(['blank'], (n) => (n < 30 ? left : ready));
    expect((await t.run())?.status).toBe('blank');
    expect(t.said[0]).toBe('Begin.');
    expect(t.said).toContain(S.scan.cue.left);
    expect(t.said.at(-1)).toBe(S.scan.blank);
    expect(t.tones.at(-1)).toBeNull(); // the beeping has stopped
  });

  it('tries again after a bad photo, switching to the video picture', async () => {
    const t = fake(['blurry', 'no_page', 'blank']);
    expect((await t.run())?.status).toBe('blank');
    expect(t.said).toEqual(expect.arrayContaining([S.scan.blurry, S.scan.noPage]));
    expect(t.photos).toEqual([true, false, true]);
  });

  it('refuses a written page and stops', async () => {
    const t = fake(['written']);
    expect((await t.run())?.status).toBe('written');
    expect(t.said.at(-1)).toBe(S.scan.written);
    expect(t.photos).toHaveLength(1);
  });

  it('takes the picture when the user taps, even if the framing is poor', async () => {
    const t = fake(['blank'], () => left);
    let taps = 0;
    t.io.takeNow = () => ++taps === 5;
    expect((await t.run())?.status).toBe('blank');
  });

  it('mentions tapping when framing takes long, and stops when aborted', async () => {
    const t = fake([], () => left);
    expect(await t.run()).toBeNull();
    expect(t.said.filter((s) => s === S.scan.tapHint)).toHaveLength(1);
    expect(HINT_AFTER_MS).toBeLessThan(45_000);
    expect(t.photos).toHaveLength(0);
  });
});

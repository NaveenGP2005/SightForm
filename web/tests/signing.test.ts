/** Finding a fingertip or pen tip over the form, and saying which way to move it. */
import { describe, expect, it } from 'vitest';
import { apply } from '../src/capture/geometry';
import { resize, type Gray } from '../src/capture/image';
import { prepareTemplate } from '../src/capture/match';
import { S } from '../src/interview/strings';
import { acquire, follow, FOLLOW } from '../src/signing/register';
import { runSigning } from '../src/signing/run';
import { createSigner, signingSpot, type SignView } from '../src/signing/sign';
import { finger, pen, shadow, CM } from './hands';
import { sample } from './helpers';
import { boxOf, handwriting, loadForm, photograph, printed, write, type SceneOptions } from './scenes';

const box = sample().signatureBoxes[0]!;
const name = boxOf(sample(), 'name');
const form = loadForm();
/** The form as the app fills it, with a typed answer. */
const filled = write(form, handwriting(name.x + 40, name.y + name.h / 2, 8, 5, 60, 5));
const spot = signingSpot(box);
const target = { x: spot.x * form.width, y: spot.y * form.height };

const CORNERS: [number, number][] = [[0.08, 0.14], [0.92, 0.15], [0.93, 0.83], [0.07, 0.82]];
/** A video frame: 720 wide, so a centimetre is about 29 pixels. */
const view = (dx = 0, dy = 0): SceneOptions => ({
  width: 720, height: 1280, blur: 0, quad: CORNERS.map(([x, y]) => [x + dx / 720, y + dy / 1280] as [number, number]),
});

const see = (look: ReturnType<typeof createSigner>, page: Gray, options = view()) => {
  const frame = photograph(page, options);
  return look(frame, frame);
};

describe.each([
  ['the page as saved', filled],
  ['a printout shrunk to fit', printed(filled, 0.95, 8, 12)],
])('on %s', (_, paper) => {
  it.each([['a finger', finger], ['an ordinary pen', pen]] as const)('finds %s to within a centimetre', (_name, draw) => {
    const look = createSigner([{ page: filled, box }]);
    expect(see(look, paper).state).toBe('no_tip');
    // Where the tip is, in centimetres right of and below the signing spot.
    for (const [right, down] of [[-6, -8], [3, -2], [0, 0]] as const) {
      const got = see(look, draw(paper, { x: target.x + right * CM, y: target.y + down * CM }));
      if (got.state !== 'tip') throw new Error(`no tip: ${got.state}`);
      expect(Math.abs(got.right - -right)).toBeLessThan(1);
      expect(Math.abs(got.down - -down)).toBeLessThan(1);
      expect(got.inside).toBe(right === 0);
    }
  }, 60_000);
});

describe('what is not a tip', () => {
  it('ignores the soft shadow of a hand, and the answers on the page', () => {
    const look = createSigner([{ page: form, box }]); // the blank form is the reference
    expect(see(look, filled).state).toBe('no_tip');
    expect(see(look, shadow(filled, target)).state).toBe('no_tip');
  }, 60_000);

  it('asks for the whole page before anything else', () => {
    const look = createSigner([{ page: form, box }]);
    expect(see(look, form, view(500, 0)).state).toBe('finding');
  }, 60_000);
});

describe('following the page', () => {
  it('keeps its place while the phone drifts and a hand covers part of the page', () => {
    const template = prepareTemplate(resize(form, FOLLOW.width, FOLLOW.height));
    const bare = (dx: number, dy: number) => photograph(form, view(dx, dy));
    const start = acquire(bare(0, 0), bare(0, 0), template)!;
    const hand = finger(form, target);
    for (const moved of [8, 25, 40]) {
      const found = follow(photograph(hand, view(moved, moved / 2)), template, start)!;
      expect(found).toBeTruthy();
      const truth = acquire(bare(moved, moved / 2), bare(moved, moved / 2), template)!;
      const a = apply(found, 500, 900);
      const b = apply(truth, 500, 900);
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(8);
    }
  }, 60_000);
});

describe('what is said', () => {
  async function talk(views: SignView[]) {
    const said: string[] = [];
    const tones: (number | null)[] = [];
    const done = new AbortController();
    let clock = 0;
    let i = 0;
    await runSigning(
      {
        say: async (text) => void said.push(text),
        show: () => {},
        frame: () => ({ width: 1, height: 1, data: new ArrayBuffer(4) }),
        look: async () => views[i++]!,
        tone: (tone) => tones.push(tone ? tone.everyMs : null),
        wait: async () => {
          clock += 3000;
          if (i >= views.length) done.abort();
        },
        now: () => clock,
      },
      done.signal,
    );
    return { said, tones };
  }
  const tip = (right: number, down: number, inside = false): SignView => ({ state: 'tip', right, down, inside });

  it('leads from finding the page to the signature box', async () => {
    const { said, tones } = await talk([
      { state: 'finding', cue: 'left' },
      { state: 'no_tip' },
      tip(6, 8), tip(6, 8), tip(6, 8),
      tip(0, 0, true), tip(0, 0, true), tip(0, 0, true), tip(0, 0, true), tip(0, 0, true),
    ]);
    expect(said.slice(0, 3)).toEqual([S.sign.intro, S.scan.cue.left, S.sign.found]);
    expect(said).toContain('6 centimetres right, and 8 centimetres towards you');
    expect(said).toContain(S.sign.arrived);
    expect(said.filter((s) => s === S.sign.arrived)).toHaveLength(1);
    expect(tones.at(-2)).toBe(120); // the quick steady beep of "you are there"
  });

  it('says when the page is lost', async () => {
    const { said } = await talk([{ state: 'no_tip' }, { state: 'finding', cue: 'search' }]);
    expect(said.at(-1)).toBe(S.sign.lost);
  });

  it('words a move', () => {
    expect(S.sign.move(-1.2, 0)).toBe('1 centimetre left');
    expect(S.sign.move(0.2, -3.4)).toBe('3 centimetres away from you');
    expect(S.sign.move(0.6, 0)).toBe('1 centimetre right');
  });
});

/** Choosing what to do with a good photo, and the phone's memory of forms. */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { compileForm, formAudio, matchForm } from '../src/api/blueprint';
import { withRecordings } from '../src/audio/recorded';
import { checkBlueprint } from '../src/api/check';
import type { KnownForm, ScanOutcome } from '../src/capture/protocol';
import { resolveForm, type ResolveIO } from '../src/forms/resolve';
import { KEEP, savedForms, saveForm } from '../src/forms/store';
import { S } from '../src/interview/strings';
import type { Blueprint } from '../src/types';
import { sample } from './helpers';

const blueprint = sample();
const compiled: Blueprint = { ...sample(), layoutId: 'form-000000000001' };
const page = new Blob(['page'], { type: 'image/png' });
const empty = new Blob(['empty'], { type: 'image/jpeg' });
const builtin: KnownForm = { blueprint, image: page, source: 'builtin' };
const base = { score: 1, anchors: 30, sharp: 0.1, ms: 1 };
const sig = 'ab'.repeat(32);
const recognised = (source: 'cache' | 'builtin'): ScanOutcome => ({
  ...base, status: 'blank', image: page, form: { layoutId: blueprint.layoutId, source },
  ...(source === 'builtin' ? { fresh: { signature: sig, blank: true, image: empty } } : {}),
});
const unseen = (blank = true): ScanOutcome => ({ ...base, status: 'new_form', fresh: { signature: sig, blank, image: blank ? empty : undefined } });

function fake(over: Partial<ResolveIO> = {}) {
  const calls: string[] = [];
  const io: ResolveIO = {
    match: async () => { calls.push('match'); return { kind: 'miss' }; },
    formImage: async () => { calls.push('image'); return page; },
    compile: async () => { calls.push('compile'); return { kind: 'done', blueprint: compiled }; },
    adopt: async () => { calls.push('adopt'); return { ...base, status: 'blank', image: page }; },
    confirmSend: async () => { calls.push('ask'); return true; },
    say: async () => {},
    remember: async () => { calls.push('remember'); },
    ...over,
  };
  return { io, calls };
}
const resolve = async (outcome: ScanOutcome, over: Partial<ResolveIO> = {}) => {
  const t = fake(over);
  return { result: await resolveForm(outcome, [builtin], t.io), calls: t.calls };
};

describe('what happens with a photo', () => {
  it('uses a form the phone has cached without touching the network', async () => {
    const t = await resolve(recognised('cache'));
    expect(t.result).toEqual({ blueprint, page });
    expect(t.calls).toEqual([]);
  });

  it('asks before sending a new page, then reads it', async () => {
    const t = await resolve(unseen());
    expect(t.calls).toEqual(['match', 'ask', 'compile', 'adopt', 'remember']);
    expect(t.result).toEqual({ blueprint: compiled, page });
  });

  it('uses what the backend already read, and uploads nothing', async () => {
    const match = async () => ({ kind: 'hit' as const, layoutId: compiled.layoutId, blueprint: compiled });
    const t = await resolve(unseen(), { match });
    expect(t.calls).toEqual(['image', 'adopt', 'remember']);
    expect(t.result).toEqual({ blueprint: compiled, page });
  });

  it('reads the page as new when the backend\'s form only looks alike', async () => {
    let adopted = 0;
    const t = await resolve(unseen(), {
      match: async () => ({ kind: 'hit', layoutId: compiled.layoutId, blueprint: compiled }),
      adopt: async () => ({ ...base, status: adopted++ ? 'blank' : 'unknown_form', image: page }),
    });
    expect(t.calls).toEqual(['image', 'ask', 'compile', 'remember']);
  });

  it('sends nothing without a yes', async () => {
    const t = await resolve(unseen(), { confirmSend: async () => false });
    expect(t.result).toEqual({ refused: S.scan.notSent });
    expect(t.calls).toEqual(['match']);
  });

  it('never offers to send a page with marks on it', async () => {
    const t = await resolve(unseen(false));
    expect(t.result).toEqual({ refused: S.scan.marks });
    expect(t.calls).toEqual(['match']);
  });

  it('stops at a written page before anything else', async () => {
    const t = await resolve({ ...base, status: 'written' });
    expect(t.result).toEqual({ refused: S.scan.written });
    expect(t.calls).toEqual([]);
  });

  it('refuses when the fetched blank form shows writing on this copy', async () => {
    const t = await resolve(unseen(), {
      match: async () => ({ kind: 'hit', layoutId: compiled.layoutId, blueprint: compiled }),
      adopt: async () => ({ ...base, status: 'written' }),
    });
    expect(t.result).toEqual({ refused: S.scan.written });
    expect(t.calls).toEqual(['image']);
  });

  it.each([
    ['there is no connection', { match: async () => ({ kind: 'unavailable' as const }) }],
    ['the person says no', { confirmSend: async () => false }],
    ['reading the page fails', { compile: async () => ({ kind: 'failed' as const, reason: 'error' as const }) }],
  ])('still fills the built-in sample when %s', async (_, over) => {
    const said: string[] = [];
    const t = await resolve(recognised('builtin'), { ...over, say: async (text) => { said.push(text); } });
    expect(t.result).toEqual({ blueprint, page });
    // Never silently: the person is told the backend did not read this form.
    expect(said.at(-1)).toContain(S.scan.usingKnown);
  });

  it('reports handwriting found by the backend', async () => {
    const t = await resolve(recognised('builtin'), { compile: async () => ({ kind: 'failed', reason: 'written' }) });
    expect(t.result).toEqual({ refused: S.scan.serverWritten });
  });
});

describe('forms kept on the phone', () => {
  it(`keeps the latest ${KEEP}, newest first`, async () => {
    for (let i = 1; i <= KEEP + 2; i++) await saveForm({ blueprint: { ...blueprint, layoutId: `f${i}` }, image: page }, i);
    const saved = await savedForms();
    expect(saved.map((f) => f.blueprint.layoutId)).toEqual(['f5', 'f4', 'f3']);
    expect(await saved[0]!.image.text()).toBe('page');
    expect(saved[0]!.image.type).toBe('image/png');
  });

  it('keeps the recordings with the form', async () => {
    const sound = new Blob(['mp3'], { type: 'audio/mpeg' });
    await saveForm({ blueprint: compiled, image: page, audio: [['What is your name?', sound]] }, 99);
    const [text, back] = (await savedForms())[0]!.audio![0]!;
    expect(text).toBe('What is your name?');
    expect([await back.text(), back.type]).toEqual(['mp3', 'audio/mpeg']);
  });
});

describe('the network calls', () => {
  afterEach(() => vi.unstubAllGlobals());
  const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

  it('send only the fingerprint and the empty page', async () => {
    const sent: [string, RequestInit | undefined][] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      sent.push([url, init]);
      if (url.endsWith('/match')) return answer(404, { error: 'unknown form' });
      if (url.endsWith('/compile')) return answer(202, { jobId: 'j1' });
      return answer(200, { status: 'done', layoutId: compiled.layoutId, blueprint: compiled });
    });
    expect(await matchForm(sig)).toEqual({ kind: 'miss' });
    expect((await compileForm(empty, sig)).kind).toBe('done');
    expect(sent.map(([url]) => url)).toEqual(['/api/blueprint/match', '/api/blueprint/compile', '/api/blueprint/jobs/j1']);
    expect(JSON.parse(sent[0]![1]!.body as string)).toEqual({ templateSignature: sig });
    expect([...(sent[1]![1]!.body as FormData).keys()].sort()).toEqual(['image', 'templateSignature']);
  }, 10_000);

  it('keep waiting when the connection drops while the form is being read', async () => {
    let polls = 0;
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.endsWith('/compile')) return answer(202, { jobId: 'j1' });
      if (++polls === 1) throw new TypeError('connection lost');
      return answer(200, { status: 'done', layoutId: compiled.layoutId, blueprint: compiled });
    });
    expect((await compileForm(empty, sig)).kind).toBe('done');
    expect(polls).toBe(2);
  }, 10_000);

  it.each([
    ['there is no backend', async () => new Response('', { status: 502 })],
    ['the address is something else', async () => new Response('Not found', { status: 404 })],
    ['the network is down', async () => { throw new TypeError('offline'); }],
    ['the blueprint is broken', async () => answer(200, { layoutId: 'x', blueprint: { fields: [] } })],
  ])('report "unavailable" when %s', async (_, respond) => {
    vi.stubGlobal('fetch', respond);
    expect(await matchForm(sig)).toEqual({ kind: 'unavailable' });
  });
});

describe('a blueprint from the network', () => {
  it('is accepted when whole and rejected when not', () => {
    expect(checkBlueprint(sample())).toBeTruthy();
    const bad = sample();
    bad.fields[0]!.box.x = 4;
    expect(() => checkBlueprint(bad)).toThrow('outside');
    expect(() => checkBlueprint({ ...sample(), fields: [] })).toThrow('no fields');
    expect(() => checkBlueprint({ ...sample(), auditStatus: 'maybe' })).toThrow('audit');
  });
});

describe('recorded sentences', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('are fetched only from the backend\'s own recording paths', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url);
      return new Response('mp3', { headers: { 'content-type': 'audio/mpeg' } });
    });
    const form = sample();
    form.fields[0]!.audio = { 'en-IN': 'form-000000000001/audio/full_name' };
    form.fields[1]!.audio = { 'en-IN': 'https://elsewhere.example/x.mp3' };
    const got = await formAudio(form);
    expect(asked).toEqual(['/api/blueprint/form-000000000001/audio/full_name']);
    expect(got.map(([text]) => text)).toEqual([form.fields[0]!.questions['en-IN']]);
  });

  it('are played, and everything else is left to the phone\'s voice', async () => {
    const spoken: string[] = [];
    let played = 0;
    let fail = false;
    const device = { voiceName: 'x', stop: () => {}, speak: async (text: string) => void spoken.push(text) };
    const speaker = withRecordings(device, () => new Map([['Question?', new Blob(['mp3'])]]), () => {
      const player = {
        onended: null as (() => void) | null,
        onerror: null as (() => void) | null,
        pause: () => {},
        play: async () => {
          if (fail) throw new Error('not allowed');
          played++;
          setTimeout(() => player.onended?.());
        },
      };
      return player;
    });

    await speaker.speak('Question?');
    await speaker.speak('I heard Asha.');
    expect([played, spoken]).toEqual([1, ['I heard Asha.']]);
    // A recording that cannot be played is still said.
    fail = true;
    await speaker.speak('Question?');
    expect(spoken).toEqual(['I heard Asha.', 'Question?']);
  });
});

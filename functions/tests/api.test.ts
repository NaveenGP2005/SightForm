import { readFileSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Blueprint } from '../../web/src/types';
import { compile } from '../blueprint/compile';
import { fileStore } from '../blueprint/file-store';
import { imageSize } from '../blueprint/image';
import { startBackend } from '../blueprint/local';
import type { Deps } from '../blueprint/ports';
import { recorded } from '../blueprint/recorded';
import { distance, type Job } from '../shared/api';
import { handle, runJob } from '../blueprint/handler';
import { checkClauses, SKIP_SENTENCE } from '../shared/checks';
import { readLayout } from '../shared/textract';

/** The sample page's fingerprint, as the phone computes it. */
const SIGNATURE = (JSON.parse(readFileSync(new URL('../../web/public/sample/blueprint.json', import.meta.url), 'utf8')) as Blueprint)
  .templateSignature;
const near = SIGNATURE.slice(0, 60) + [...SIGNATURE.slice(60)].map((c) => (parseInt(c, 16) ^ 1).toString(16)).join('');
const far = [...SIGNATURE].map((c) => (parseInt(c, 16) ^ 15).toString(16)).join('');

let dir: string;
let backend: Awaited<ReturnType<typeof startBackend>>;
let png: Uint8Array;
let sample: Blueprint;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sightform-'));
  backend = await startBackend(dir, 0);
  png = await readFile(new URL('../../web/public/sample/form.png', import.meta.url));
  sample = JSON.parse(await readFile(new URL('../../web/public/sample/blueprint.json', import.meta.url), 'utf8')) as Blueprint;
});
afterAll(async () => {
  await backend.close();
  await rm(dir, { recursive: true, force: true });
});

const post = (path: string, body: FormData | string) => fetch(backend.url + path, { method: 'POST', body });
const upload = (image: Uint8Array, signature: string, extra: Record<string, string> = {}) => {
  const form = new FormData();
  form.set('image', new Blob([new Uint8Array(image)]), 'page.png');
  form.set('templateSignature', signature);
  for (const [k, v] of Object.entries(extra)) form.set(k, v);
  return post('/blueprint/compile', form);
};
async function finished(jobId: string): Promise<Job> {
  for (let i = 0; i < 100; i++) {
    const job = (await (await fetch(`${backend.url}/blueprint/jobs/${jobId}`)).json()) as Job;
    if (job.status !== 'running') return job;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('job never finished');
}

describe('a page the reader could not check for handwriting', () => {
  it('reaches no other phone until someone has looked at it', async () => {
    const store = await fileStore(await mkdtemp(join(tmpdir(), 'sightform-held-')));
    const deps: Deps = { store, ...recorded(), holdForReview: true, startJob: async () => {}, now: () => new Date() };
    await store.saveImage('job-1', png);
    await runJob('job-1', SIGNATURE, deps);
    const done = (await store.job('job-1')) as Extract<Job, { status: 'done' }>;
    expect(done.status).toBe('done'); // the phone that sent it gets its form

    const get = (path: string) => handle({ method: 'GET', path, contentType: '', body: new Uint8Array() }, deps);
    const match = () =>
      handle({ method: 'POST', path: '/blueprint/match', contentType: 'application/json', body: Buffer.from(JSON.stringify({ templateSignature: SIGNATURE })) }, deps);
    expect((await match()).status).toBe(404);
    expect((await get(`/blueprint/${done.layoutId}/image`)).status).toBe(404);

    await store.release(done.layoutId);
    expect((await match()).status).toBe(200);
    expect((await get(`/blueprint/${done.layoutId}/image`)).status).toBe(200);
  });
});

describe('compile over HTTP with recorded results', () => {
  it('misses, compiles, then hits for the next phone', async () => {
    expect((await post('/blueprint/match', JSON.stringify({ templateSignature: SIGNATURE }))).status).toBe(404);

    const started = await upload(png, SIGNATURE);
    expect(started.status).toBe(202);
    const job = await finished(((await started.json()) as { jobId: string }).jobId);
    if (job.status !== 'done') throw new Error(`job ${job.status}`);
    const bp = job.blueprint;

    expect(bp.formTitle).toBe(sample.formTitle);
    expect(bp.page).toEqual({ widthPx: 1654, heightPx: 2339 });
    expect(bp.auditStatus).toBe('ok');
    expect(bp.fields.length).toBe(sample.fields.length);
    for (const want of sample.fields) {
      const got = bp.fields.find((f) => Math.abs(f.box.x - want.box.x) < 1e-4 && Math.abs(f.box.y - want.box.y) < 1e-4);
      expect(got, want.id).toMatchObject({ kind: want.kind, required: want.required, ocrConfidence: want.ocrConfidence });
      expect(got!.trapFlag, want.id).toBe(want.trapFlag);
      expect(got!.validation?.length, want.id).toBe(want.validation?.length);
    }
    expect(bp.clauses.filter((c) => c.trap)).toMatchObject([{ costInr: 1499, trapType: 'paid_addon' }]);
    expect(bp.signatureBoxes).toHaveLength(1);

    const hit = await post('/blueprint/match', JSON.stringify({ templateSignature: near }));
    expect(((await hit.json()) as { layoutId: string }).layoutId).toBe(bp.layoutId);
    expect((await post('/blueprint/match', JSON.stringify({ templateSignature: far }))).status).toBe(404);

    const image = await fetch(`${backend.url}/blueprint/${bp.layoutId}/image`);
    expect(image.headers.get('content-type')).toBe('image/png');
    expect((await image.arrayBuffer()).byteLength).toBe(png.length);
    // The upload itself is gone; only the blank template is kept.
    expect(await readdir(join(dir, 'images'))).toEqual([bp.layoutId]);
  });

  it('accepts nothing but the two expected fields', async () => {
    expect((await upload(png, SIGNATURE, { name: 'Shanta Devi' })).status).toBe(400);
    expect((await post('/blueprint/match', JSON.stringify({ templateSignature: SIGNATURE, name: 'x' }))).status).toBe(400);
    expect((await post('/blueprint/match', 'not json')).status).toBe(400);
    expect((await upload(png, 'short')).status).toBe(400);
    expect((await upload(new TextEncoder().encode('hello'), SIGNATURE)).status).toBe(415);
    expect((await upload(new Uint8Array(5 * 1024 * 1024 + 8192), SIGNATURE)).status).toBe(413);
    expect((await fetch(`${backend.url}/blueprint/jobs/nope`)).status).toBe(404);
    expect((await post('/anything', 'x')).status).toBe(404);
  });
});

describe('when something is wrong', () => {
  const deps = async (over: Partial<Deps>): Promise<Deps> => ({
    store: await fileStore(join(dir, 'other')), ...recorded(), startJob: async () => {}, now: () => new Date(0), ...over,
  });

  it('refuses a page with handwriting', async () => {
    const analyze: Deps['analyze'] = async (image, signature) => [
      ...(await recorded().analyze(image, signature)),
      { Id: 'hw', BlockType: 'WORD', Text: 'Shanta', TextType: 'HANDWRITING', Confidence: 91 },
    ];
    await expect(compile(png, SIGNATURE, await deps({ analyze }))).rejects.toThrow('written');
  });

  it('retries a bad answer once, then forbids ticking', async () => {
    let calls = 0;
    const auditor = { complete: async () => { calls++; return 'I think it is fine.'; } };
    const bp = await compile(png, SIGNATURE, await deps({ auditor }));
    expect(calls).toBe(2);
    expect(bp.auditStatus).toBe('failed');
    expect(bp.clauses).toEqual([]);
  });

  it('does not accept an audit that skips a tick box', async () => {
    const auditor = { complete: async () => '{"clauses": []}' };
    expect((await compile(png, SIGNATURE, await deps({ auditor }))).auditStatus).toBe('failed');
  });

  it('will not give another form the sample answers', async () => {
    await expect(compile(png, far, await deps({}))).rejects.toThrow('no_fields');
  });

  it('gives up when the questions cannot be written', async () => {
    const writer = { complete: async () => '{}' };
    await expect(compile(png, SIGNATURE, await deps({ writer }))).rejects.toThrow('questions');
  });
});

describe('recordings of the form (Polly)', () => {
  const get = (path: string, d: Deps) => handle({ method: 'GET', path, contentType: '', body: new Uint8Array() }, d);

  it('records each question and trap warning, and serves them', async () => {
    const spoken: string[] = [];
    const store = await fileStore(join(dir, 'voice'));
    const d: Deps = {
      store, ...recorded(), startJob: async () => {}, now: () => new Date(0),
      voice: async (text) => {
        spoken.push(text);
        if (spoken.length === 2) throw new Error('throttled');
        return new TextEncoder().encode(`mp3:${spoken.length}`);
      },
    };
    await store.saveImage('job-1', png);
    await runJob('job-1', SIGNATURE, d);
    const job = (await store.job('job-1')) as Extract<Job, { status: 'done' }>;
    const { fields, clauses } = job.blueprint;
    const trap = clauses.find((c) => c.trap)!;

    // Only the form's own sentences were ever spoken.
    const own = [...fields.map((f) => f.questions['en-IN']), ...clauses.map((c) => c.explanation['en-IN'])];
    expect(spoken.every((text) => own.includes(text))).toBe(true);
    expect(fields[0]!.audio).toEqual({ 'en-IN': `${job.layoutId}/audio/${fields[0]!.id}` });
    expect(fields[1]!.audio).toBeUndefined(); // the failed one is left to the phone
    expect(fields.find((f) => f.kind === 'signature')?.audio).toBeUndefined();
    expect(trap.audio?.['en-IN']).toBe(`${job.layoutId}/audio/warn-${trap.id}`);

    const sound = await get(`/blueprint/${fields[0]!.audio!['en-IN']}`, d);
    expect([sound.status, sound.contentType]).toEqual([200, 'audio/mpeg']);
    expect((await get(`/blueprint/${job.layoutId}/audio/nothing`, d)).status).toBe(404);
    expect((await get(`/blueprint/${job.layoutId}/audio/../image`, d)).status).toBe(404);
  });
});

describe('checks on the trap audit', async () => {
  const layout = readLayout(await recorded().analyze(new Uint8Array(), SIGNATURE));
  const box = layout.fields.find((f) => f.label.includes('1,499'))!;
  const clause = (over: object) => ({ clauses: [{
    linkedFieldIds: [box.id], trap: true, trapType: 'paid_addon', costInr: 1499, required: false,
    explanationEn: `Optional insurance. ${SKIP_SENTENCE}`, explanationHi: 'बीमा', ...over,
  }] });

  it('accepts a printed cost', () => expect(checkClauses(clause({}), layout.fields)[0]!.costInr).toBe(1499));
  it.each([
    ['an invented cost', { costInr: 999 }],
    ['a box that does not exist', { linkedFieldIds: ['nope'] }],
    ['a warning without the way out', { explanationEn: 'Optional insurance.' }],
    ['a long warning', { explanationEn: `${'word '.repeat(30)}${SKIP_SENTENCE}` }],
    ['an unknown trap type', { trapType: 'scary' }],
  ])('rejects %s', (_, over) => expect(() => checkClauses(clause(over), layout.fields)).toThrow());
});

describe('small parts', () => {
  it('counts differing bits', () => {
    expect(distance(SIGNATURE, SIGNATURE)).toBe(0);
    expect(distance('0'.repeat(64), 'f'.repeat(64))).toBe(256);
  });
  it('reads the size of a JPEG', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0, 0, 0xff, 0xc0, 0x00, 0x11, 8, 0x09, 0x23, 0x06, 0x76, 3, 0, 0]);
    expect(imageSize(jpeg)).toEqual({ type: 'image/jpeg', width: 1654, height: 2339 });
  });
});

/** One request in, one response out. The local server and Lambda both call this. */
import { randomUUID } from 'node:crypto';
import { distance, MAX_DISTANCE, MAX_IMAGE_BYTES, SIGNATURE, type Found, type Job } from '../shared/api';
import { compile, Refused } from './compile';
import { imageSize } from './image';
import type { Deps } from './ports';
import { addVoice } from './voice';

export type Request = { method: string; path: string; contentType: string; body: Uint8Array };
export type Response = { status: number; contentType: string; body: string | Uint8Array };

const json = (status: number, value: unknown): Response => ({ status, contentType: 'application/json', body: JSON.stringify(value) });
const refuse = (status: number, error: string) => json(status, { error });

/** The closest cached layout within `within` bits. */
async function cached(signature: string, deps: Deps, within = MAX_DISTANCE): Promise<Found | null> {
  let best: { layoutId: string; bits: number } | null = null;
  for (const { layoutId, templateSignature } of await deps.store.layouts()) {
    const bits = distance(signature, templateSignature);
    if (bits <= within && (!best || bits < best.bits) && !(await deps.store.isHeld(layoutId))) best = { layoutId, bits };
  }
  const blueprint = best && (await deps.store.blueprint(best.layoutId));
  return blueprint ? { layoutId: blueprint.layoutId, blueprint } : null;
}

async function match(request: Request, deps: Deps): Promise<Response> {
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(request.body));
  } catch {
    return refuse(400, 'body must be JSON');
  }
  const signature = (body as { templateSignature?: unknown } | null)?.templateSignature;
  // Exactly one field: nothing else can be sent here.
  if (typeof signature !== 'string' || !SIGNATURE.test(signature) || Object.keys(body as object).length !== 1) {
    return refuse(400, 'send only templateSignature');
  }
  const found = await cached(signature, deps);
  return found ? json(200, found) : refuse(404, 'unknown form');
}

async function startCompile(request: Request, deps: Deps): Promise<Response> {
  if (request.body.length > MAX_IMAGE_BYTES + 4096) return refuse(413, 'image too large');
  let form: FormData;
  try {
    const bytes = new Uint8Array(request.body);
    form = await new globalThis.Response(bytes, { headers: { 'content-type': request.contentType } }).formData();
  } catch {
    return refuse(400, 'body must be multipart');
  }
  const signature = form.get('templateSignature');
  const file = form.get('image');
  const names = [...form.keys()].sort().join();
  if (names !== 'image,templateSignature' || typeof signature !== 'string' || !SIGNATURE.test(signature) || !(file instanceof Blob)) {
    return refuse(400, 'send only image and templateSignature');
  }
  if (file.size > MAX_IMAGE_BYTES) return refuse(413, 'image too large');
  const image = new Uint8Array(await file.arrayBuffer());
  if (!imageSize(image)) return refuse(415, 'image must be PNG or JPEG');

  if (deps.allowCompile && !(await deps.allowCompile())) return refuse(429, 'daily limit reached');

  const jobId = randomUUID();
  await deps.store.saveImage(jobId, image);
  await deps.store.saveJob(jobId, { status: 'running' });
  await deps.startJob(jobId, signature);
  return json(202, { jobId });
}

/** The slow part: runs after the request that started it has returned. */
export async function runJob(jobId: string, templateSignature: string, deps: Deps): Promise<void> {
  let job: Job;
  try {
    const image = await deps.store.image(jobId);
    if (!image) throw new Error('image is gone');
    // Someone else may have compiled this very page in the meantime. A merely
    // similar one is not reused: the phone asks for a compile when it doesn't fit.
    let found = await cached(templateSignature, deps, 0);
    if (!found) {
      const blueprint = await compile(image, templateSignature, deps);
      await addVoice(blueprint, deps);
      // Held before it is saved: there is no moment when others can get it.
      if (deps.holdForReview) await deps.store.hold(blueprint.layoutId);
      await deps.store.saveImage(blueprint.layoutId, image);
      await deps.store.saveBlueprint(blueprint);
      found = { layoutId: blueprint.layoutId, blueprint };
    }
    job = { status: 'done', ...found };
  } catch (error) {
    const reason = error instanceof Refused ? error.reason : 'error';
    if (reason === 'error') console.error('compile failed:', String(error));
    job = { status: 'failed', reason };
  }
  // The upload goes, whatever happened.
  await deps.store.deleteImage(jobId);
  await deps.store.saveJob(jobId, job);
}

export async function handle(request: Request, deps: Deps): Promise<Response> {
  const { method, path } = request;
  if (method === 'POST' && path === '/blueprint/match') return match(request, deps);
  if (method === 'POST' && path === '/blueprint/compile') return startCompile(request, deps);

  const jobId = /^\/blueprint\/jobs\/([0-9a-f-]{36})$/.exec(path)?.[1];
  if (method === 'GET' && jobId) {
    const job = await deps.store.job(jobId);
    return job ? json(200, job) : refuse(404, 'no such job');
  }
  const layoutId = /^\/blueprint\/(form-[0-9a-f]{12})\/image$/.exec(path)?.[1];
  if (method === 'GET' && layoutId) {
    const image = (await deps.store.isHeld(layoutId)) ? null : await deps.store.image(layoutId);
    return image ? { status: 200, contentType: imageSize(image)!.type, body: image } : refuse(404, 'no such form');
  }
  const audio = /^\/blueprint\/(form-[0-9a-f]{12})\/audio\/([a-z0-9_-]{1,80})$/.exec(path);
  if (method === 'GET' && audio) {
    const sound = await deps.store.image(`${audio[1]}_${audio[2]}.mp3`);
    return sound ? { status: 200, contentType: 'audio/mpeg', body: sound } : refuse(404, 'no such recording');
  }
  return refuse(404, 'no such route');
}

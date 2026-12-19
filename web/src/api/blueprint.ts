/**
 * The only calls that leave the device (CLAUDE.md §4.2): a fingerprint of a
 * layout, and the picture of an empty page. Nothing a person says or types can
 * be passed to these functions' requests.
 */
import type { Job } from '../../../functions/shared/api';
import type { Blueprint } from '../types';
import { checkBlueprint } from './check';

const BASE = '/api/blueprint';

export type MatchResult =
  | { kind: 'hit'; layoutId: string; blueprint: Blueprint }
  | { kind: 'miss' }
  /** No backend, or no connection. */
  | { kind: 'unavailable' };

export type CompileResult =
  | { kind: 'done'; blueprint: Blueprint }
  | { kind: 'failed'; reason: 'written' | 'no_fields' | 'error' };

export async function matchForm(templateSignature: string): Promise<MatchResult> {
  try {
    const response = await fetch(`${BASE}/match`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ templateSignature }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await response.json()) as { layoutId?: string; blueprint?: unknown; error?: string };
    if (response.ok && body.layoutId) {
      return { kind: 'hit', layoutId: body.layoutId, blueprint: checkBlueprint(body.blueprint) };
    }
    return response.status === 404 && body.error === 'unknown form' ? { kind: 'miss' } : { kind: 'unavailable' };
  } catch {
    return { kind: 'unavailable' };
  }
}

export async function formImage(layoutId: string): Promise<Blob> {
  const response = await fetch(`${BASE}/${encodeURIComponent(layoutId)}/image`);
  if (!response.ok) throw new Error(`No page for this form (${response.status})`);
  return response.blob();
}

const POLL_MS = 1500;
/** A small model on a small server needs several minutes for a whole form. */
const GIVE_UP_MS = 15 * 60_000;

/** Uploads the empty page and waits while the backend reads it. */
export async function compileForm(image: Blob, templateSignature: string): Promise<CompileResult> {
  try {
    const body = new FormData();
    body.set('image', image, 'blank-page.jpg');
    body.set('templateSignature', templateSignature);
    const started = await fetch(`${BASE}/compile`, { method: 'POST', body });
    if (!started.ok) return { kind: 'failed', reason: 'error' };
    const { jobId } = (await started.json()) as { jobId: string };

    for (const until = Date.now() + GIVE_UP_MS; Date.now() < until; ) {
      await new Promise((done) => setTimeout(done, POLL_MS));
      // The wait is minutes long: one dropped connection must not lose the form.
      let job: Job;
      try {
        const response = await fetch(`${BASE}/jobs/${encodeURIComponent(jobId)}`, { signal: AbortSignal.timeout(20_000) });
        if (!response.ok) continue;
        job = (await response.json()) as Job;
      } catch {
        continue;
      }
      if (job.status === 'done') return { kind: 'done', blueprint: checkBlueprint(job.blueprint) };
      if (job.status === 'failed') return { kind: 'failed', reason: job.reason };
    }
    return { kind: 'failed', reason: 'error' };
  } catch {
    return { kind: 'failed', reason: 'error' };
  }
}

const RECORDING = /^form-[0-9a-f]{12}\/audio\/[a-z0-9_-]{1,80}$/;

/**
 * The form's recorded questions and warnings, by sentence. Anything missing is
 * simply spoken by the phone instead.
 */
export async function formAudio(blueprint: Blueprint): Promise<[string, Blob][]> {
  const wanted = [
    ...blueprint.fields.map((f) => [f.questions['en-IN'], f.audio?.['en-IN']] as const),
    ...blueprint.clauses.map((c) => [c.explanation['en-IN'], c.audio?.['en-IN']] as const),
  ];
  const got = await Promise.all(
    wanted.map(async ([text, path]): Promise<[string, Blob] | null> => {
      // Only our own address, and only the shape the backend writes.
      if (!path || !RECORDING.test(path)) return null;
      try {
        const response = await fetch(`${BASE}/${path}`, { signal: AbortSignal.timeout(10_000) });
        if (!response.ok || !response.headers.get('content-type')?.startsWith('audio/')) return null;
        return [text, await response.blob()];
      } catch {
        return null;
      }
    }),
  );
  return got.filter((entry) => entry !== null);
}

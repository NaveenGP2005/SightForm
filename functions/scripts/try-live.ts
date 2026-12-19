/**
 * Sends a page to a deployed site as the phone would and prints what comes back:
 *   npx tsx scripts/try-live.ts <site url> [image] [signature]
 * Without a signature a random one is used, so that nothing cached answers.
 */
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { Job } from '../shared/api';

const [site, image = '../web/public/sample/form.png', signature = randomBytes(32).toString('hex')] = process.argv.slice(2);
if (!site) throw new Error('give the site address');

const form = new FormData();
form.set('image', new Blob([new Uint8Array(await readFile(image))]), 'blank-page');
form.set('templateSignature', signature);
const started = Date.now();
const response = await fetch(`${site}/api/blueprint/compile`, { method: 'POST', body: form });
const { jobId, error } = (await response.json()) as { jobId?: string; error?: string };
if (!jobId) throw new Error(`upload refused: ${response.status} ${error}`);

for (;;) {
  await new Promise((done) => setTimeout(done, 5000));
  const job = await fetch(`${site}/api/blueprint/jobs/${jobId}`)
    .then((r) => r.json() as Promise<Job>)
    .catch(() => ({ status: 'running' }) as Job);
  if (job.status === 'running') {
    if (Date.now() - started > 15 * 60_000) throw new Error('gave up after 15 minutes');
    continue;
  }
  console.log(`${job.status} after ${Math.round((Date.now() - started) / 1000)}s`);
  if (job.status === 'failed') {
    console.log(job.reason);
    process.exitCode = 1;
  } else {
    const b = job.blueprint;
    console.log(`${b.layoutId} "${b.formTitle}", audit ${b.auditStatus}`);
    for (const f of b.fields) {
      console.log(`${f.trapFlag ? 'TRAP ' : ''}${f.required ? '*' : ' '} ${f.ocrConfidence} ${f.kind} ${f.piiCategory ?? ''} | ${f.labelEn} | ${f.questions['en-IN']}${f.audio ? ' [audio]' : ''}`);
      console.log(`      ${f.questions['hi-IN']}`);
    }
    for (const c of b.clauses) console.log(`${c.trap ? 'TRAP' : 'ok  '} ${c.linkedFieldIds.join()} | ${c.explanation['en-IN']}`);
  }
  break;
}

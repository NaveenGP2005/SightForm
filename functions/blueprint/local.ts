/**
 * The backend on this laptop:  npm start  ->  http://localhost:8787
 * The app's own server passes /api/* here, so the app talks to one address.
 *
 * npm run live  uses real Textract, Nova and Ergo with the `sightform` AWS profile.
 */
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { MAX_IMAGE_BYTES } from '../shared/api';
import { fileStore } from './file-store';
import { handle, runJob } from './handler';
import type { Deps } from './ports';
import { live } from './aws';
import { recorded } from './recorded';

export async function startBackend(dir: string, port: number, services = recorded()) {
  const deps: Deps = {
    store: await fileStore(dir),
    ...services,
    startJob: async (jobId, signature) => {
      setImmediate(() => {
        runJob(jobId, signature, deps).catch((error: unknown) => console.error('job failed:', String(error)));
      });
    },
    now: () => new Date(),
  };

  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      // A little over the limit is let through so that the handler can say why.
      if (size <= MAX_IMAGE_BYTES * 2) chunks.push(chunk);
    });
    req.on('end', () => {
      const path = new URL(req.url ?? '/', 'http://localhost').pathname;
      handle({ method: req.method ?? 'GET', path, contentType: req.headers['content-type'] ?? '', body: Buffer.concat(chunks) }, deps)
        .then((r) => res.writeHead(r.status, { 'content-type': r.contentType, 'cache-control': 'no-store' }).end(r.body))
        .catch((error: unknown) => {
          console.error('request failed:', String(error));
          res.writeHead(500).end();
        });
    });
  });
  // Only this computer: the phone reaches it through the app's server.
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  return { url: `http://127.0.0.1:${address.port}`, close: () => new Promise<void>((done) => server.close(() => done())) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const real = process.argv.includes('--live');
  // Never the laptop's default login: that may be another account.
  if (real) process.env.AWS_PROFILE ??= 'sightform';
  // Recorded and live results are cached apart, so one can't be mistaken for the other.
  const dir = process.env.DATA_DIR ?? fileURLToPath(new URL(real ? '../.data/live/' : '../.data/recorded/', import.meta.url));
  const backend = await startBackend(dir, Number(process.env.PORT ?? 8787), real ? live() : recorded());
  console.log(`Backend (${real ? `LIVE AWS, profile ${process.env.AWS_PROFILE}` : 'recorded results'}) on ${backend.url}`);
}

/**
 * Serves the built app with the same headers production will use, and keeps a
 * list of every request so tests can prove nothing was sent after sealing.
 * Requests under /api go on to the backend, as CloudFront does in production.
 */
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer, request as forward, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

export const HEADERS = {
  // Cross-origin isolation lets speech recognition use several CPU cores.
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  // The page may only ever talk to its own origin.
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:; " +
    "connect-src 'self' blob: data:; img-src 'self' blob: data:; media-src 'self' blob:; " +
    "style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'",
  'Referrer-Policy': 'no-referrer',
};

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json',
  '.webmanifest': 'application/manifest+json', '.onnx': 'application/octet-stream',
};

export const BACKEND = 'http://127.0.0.1:8787';

function proxy(req: IncomingMessage, res: ServerResponse, backend: string | null) {
  const unreachable = () => {
    if (!res.headersSent) res.writeHead(502, HEADERS);
    res.end();
  };
  if (!backend) return unreachable();
  const to = new URL(req.url!.slice('/api'.length), backend);
  const headers = Object.fromEntries(
    ['content-type', 'content-length'].flatMap((h) => (req.headers[h] ? [[h, req.headers[h]!]] : [])),
  );
  const out = forward(to, { method: req.method, headers }, (reply) => {
    res.writeHead(reply.statusCode ?? 502, {
      ...HEADERS,
      'Content-Type': reply.headers['content-type'] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    reply.pipe(res);
  });
  out.on('error', unreachable);
  req.pipe(out);
}

/** `backend` is where /api goes; null means there is none. */
export async function startServer(dir = 'dist', port = 4173, backend: string | null = null) {
  const root = resolve(dir);
  const requests: { method: string; path: string }[] = [];

  const server = createServer((req, res) => {
    void (async () => {
      const path = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
      requests.push({ method: req.method ?? '', path });
      if (path.startsWith('/api/')) return proxy(req, res, backend);
      const file = normalize(join(root, path === '/' ? 'index.html' : path));
      const inside = file === root || file.startsWith(root + sep);
      const info = inside ? await stat(file).catch(() => null) : null;
      if (req.method !== 'GET' && req.method !== 'HEAD') return void res.writeHead(405, HEADERS).end();
      if (!info?.isFile()) return void res.writeHead(404, HEADERS).end('Not found');
      res.writeHead(200, {
        ...HEADERS,
        'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
        'Content-Length': info.size,
        'Cache-Control': 'no-cache',
      });
      if (req.method === 'HEAD') return void res.end();
      createReadStream(file).pipe(res);
    })().catch(() => res.destroy());
  });

  // Loopback only: a phone reaches it through `adb reverse`.
  await new Promise<void>((ok, fail) => server.once('error', fail).listen(port, '127.0.0.1', ok));
  return {
    url: `http://localhost:${port}`,
    requests,
    close: () => new Promise<void>((ok) => { server.close(() => ok()); server.closeAllConnections(); }),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const backend = process.env.BACKEND ?? BACKEND;
  const { url } = await startServer('dist', 4173, backend);
  console.log(`SIGHTFORM on ${url}  (phone: adb reverse tcp:4173 tcp:4173, then open the same address)`);
  console.log(`New forms are read by the backend at ${backend} (start it with "npm start" in functions/).`);
}

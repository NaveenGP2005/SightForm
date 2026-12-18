/**
 * Serves the built app with the same headers production will use, and keeps a
 * list of every request so tests can prove nothing was sent after sealing.
 */
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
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
  '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json', '.onnx': 'application/octet-stream',
};

export async function startServer(dir = 'dist', port = 4173) {
  const root = resolve(dir);
  const requests: { method: string; path: string }[] = [];

  const server = createServer((req, res) => {
    void (async () => {
      const path = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
      requests.push({ method: req.method ?? '', path });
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
  const { url } = await startServer();
  console.log(`SIGHTFORM on ${url}  (phone: adb reverse tcp:4173 tcp:4173, then open the same address)`);
}

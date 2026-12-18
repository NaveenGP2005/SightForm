import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/** Lists the built files so the service worker can cache them before sealing. */
function precacheList(): Plugin {
  return {
    name: 'sightform-precache',
    apply: 'build',
    closeBundle() {
      const walk = (dir: string): string[] =>
        readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
          e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]);
      const hash = createHash('sha256');
      const core: string[] = [];
      const models: Record<string, string[]> = {};
      for (const path of walk('dist').sort()) {
        const url = '/' + relative('dist', path).replaceAll('\\', '/');
        if (url === '/sw.js' || url === '/precache.json') continue;
        // The bundler emits a second copy of the ONNX runtime; the worker loads /ort/ instead.
        if (/^\/assets\/ort-wasm.*\.wasm$/.test(url)) continue;
        hash.update(url).update(readFileSync(path));
        const model = /^\/models\/([^/]+)\//.exec(url)?.[1];
        if (model) (models[model] ??= []).push(url);
        else core.push(url);
      }
      const version = hash.digest('hex').slice(0, 12);
      writeFileSync('dist/precache.json', JSON.stringify({ version, core, models }));
    },
  };
}

export default defineConfig({
  plugins: [react(), precacheList()],
  worker: { format: 'es' },
  server: {
    fs: { allow: ['..'] },
    proxy: { '/api': { target: 'http://127.0.0.1:8787', rewrite: (path) => path.slice('/api'.length) } },
    headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' },
  },
  // The image tests work on full-size pages and take seconds each when run side by side.
  test: { include: ['tests/**/*.test.ts'], testTimeout: 30_000 },
});

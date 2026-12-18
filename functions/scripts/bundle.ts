/** Packs the Lambda code where infra/template.yaml expects it:  npm run bundle */
import { build } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));
const out = path('../../infra/.build/lambda/');

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await build({
  entryPoints: [path('../blueprint/lambda.ts')],
  outfile: `${out}blueprint/index.mjs`,
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  // Some AWS SDK parts still call require().
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  logLevel: 'info',
});
// The prompts are read from ../shared/prompts, relative to the bundle.
await cp(path('../shared/prompts'), `${out}shared/prompts`, { recursive: true });

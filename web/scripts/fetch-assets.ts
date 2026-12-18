/**
 * One-time download so the app can serve everything itself and work offline.
 *
 *   npm run assets  ->  public/models/<whisper>/...  and  public/ort/...
 */
import { createWriteStream } from 'node:fs';
import { copyFile, mkdir, rename, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

// Whisper (OpenAI), ONNX export by onnx-community. Revisions pinned.
const MODELS = {
  'whisper-tiny.en': '794207fec2761281fe63a23a94b7e9f53a4efbc1',
  'whisper-base.en': '51eefc0af78b103839eda9e7e4f4186acc6517fe',
};
const FILES = [
  'config.json', 'generation_config.json', 'preprocessor_config.json', 'tokenizer.json', 'tokenizer_config.json',
  'onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_merged_quantized.onnx',
];
const ORT = ['ort-wasm-simd-threaded.asyncify.mjs', 'ort-wasm-simd-threaded.asyncify.wasm'];

async function download(url: string, to: string) {
  if (await stat(to).then((s) => s.size > 0, () => false)) return;
  await mkdir(dirname(to), { recursive: true });
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`${response.status} for ${url}`);
  await pipeline(Readable.fromWeb(response.body as import('node:stream/web').ReadableStream), createWriteStream(`${to}.part`));
  await rename(`${to}.part`, to);
  console.log(`got ${to}`);
}

await mkdir('public/ort', { recursive: true });
for (const file of ORT) await copyFile(join('node_modules/onnxruntime-web/dist', file), join('public/ort', file));

await Promise.all(
  Object.entries(MODELS).flatMap(([model, revision]) =>
    FILES.map((file) =>
      download(`https://huggingface.co/onnx-community/${model}/resolve/${revision}/${file}`, `public/models/${model}/${file}`),
    ),
  ),
);
console.log('Assets ready.');

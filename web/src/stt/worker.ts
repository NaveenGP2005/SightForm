/** Whisper runs here, on the device. Audio never leaves this worker. */
import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
import { createGuard } from '../seal/guard';
import type { FromWorker, ToWorker } from './protocol';

const guard = createGuard(self);

env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = '/models/';
env.useBrowserCache = false; // the service worker already caches these files
env.useWasmCache = false;
env.backends.onnx.wasm!.wasmPaths = {
  mjs: '/ort/ort-wasm-simd-threaded.asyncify.mjs',
  wasm: '/ort/ort-wasm-simd-threaded.asyncify.wasm',
};

let recogniser: AutomaticSpeechRecognitionPipeline | undefined;
const reply = (message: FromWorker) => self.postMessage(message);

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  try {
    if (data.type === 'seal') guard.seal();
    if (data.type === 'unseal') guard.unseal();
    if (data.type === 'load') {
      recogniser = (await pipeline('automatic-speech-recognition', data.model, {
        dtype: 'q8',
        device: 'wasm',
      })) as AutomaticSpeechRecognitionPipeline;
      // Warm up so that nothing is left to load once the network is sealed.
      await recogniser(new Float32Array(16000), { max_new_tokens: 4 });
      reply({ type: 'ready' });
    }
    if (data.type === 'transcribe') {
      if (!recogniser) throw new Error('Speech model is not loaded');
      const start = performance.now();
      // Room for a name spelled out as "N for Nagpur, A for apple, ...".
      const output = await recogniser(data.audio, { max_new_tokens: 160 });
      const text = (Array.isArray(output) ? output[0]!.text : output.text).trim();
      reply({ type: 'result', id: data.id, text, ms: Math.round(performance.now() - start), blocked: guard.attempts() });
    }
  } catch (error) {
    reply({ type: 'error', ...(data.type === 'transcribe' ? { id: data.id } : {}), message: String(error) });
  }
};

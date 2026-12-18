import type { FromWorker, ToWorker } from './protocol';

export type Transcript = { text: string; ms: number; blocked: number };
export type Transcriber = {
  transcribe(audio: Float32Array): Promise<Transcript>;
  seal(): void;
  unseal(): void;
  close(): void;
};

export function loadTranscriber(model: string): Promise<Transcriber> {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const send = (message: ToWorker) => worker.postMessage(message);
  const waiting = new Map<number, { resolve(t: Transcript): void; reject(e: Error): void }>();
  let next = 0;

  const api: Transcriber = {
    transcribe: (audio) =>
      new Promise((resolve, reject) => {
        const id = ++next;
        waiting.set(id, { resolve, reject });
        send({ type: 'transcribe', id, audio });
      }),
    seal: () => send({ type: 'seal' }),
    unseal: () => send({ type: 'unseal' }),
    close: () => worker.terminate(),
  };

  return new Promise((ready, failed) => {
    worker.onerror = (e) => failed(new Error(e.message || 'The speech worker could not start'));
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === 'ready') return ready(api);
      if (data.type === 'result') waiting.get(data.id)?.resolve(data);
      else if (data.id === undefined) return failed(new Error(data.message));
      else waiting.get(data.id)?.reject(new Error(data.message));
      waiting.delete(data.id!);
    };
    send({ type: 'load', model });
  });
}

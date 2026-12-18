/** Talks to public/sw.js. These are in-device messages, not network requests. */
export type SwStatus = { sealed: boolean; blocked: number };

type Reply =
  | { type: 'progress'; done: number; total: number }
  | ({ type: 'done' } & SwStatus)
  | { type: 'error'; message: string };

export const offlineSupported = () => import.meta.env.PROD && 'serviceWorker' in navigator;

function send(message: object, onProgress?: (done: number, total: number) => void): Promise<SwStatus> {
  const worker = navigator.serviceWorker.controller;
  if (!worker) return Promise.reject(new Error('Offline support is not ready. Reload the page.'));
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = ({ data }: MessageEvent<Reply>) => {
      if (data.type === 'progress') return onProgress?.(data.done, data.total);
      channel.port1.close();
      if (data.type === 'error') reject(new Error(data.message));
      else resolve(data);
    };
    worker.postMessage(message, [channel.port2]);
  });
}

export async function startOfflineWorker(): Promise<void> {
  await navigator.serviceWorker.register('/sw.js');
  const registration = await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) {
    const taken = new Promise<void>((ok) => navigator.serviceWorker.addEventListener('controllerchange', () => ok(), { once: true }));
    // After a hard refresh the page isn't controlled, and won't be unless the worker is asked.
    registration.active?.postMessage({ type: 'claim' });
    await taken;
  }
}

export const swPrecache = (version: string, files: string[], onProgress: (done: number, total: number) => void) =>
  send({ type: 'precache', version, files }, onProgress);
export const swSeal = () => send({ type: 'seal' });
export const swUnseal = () => send({ type: 'unseal' });
export const swStatus = () => send({ type: 'status' });

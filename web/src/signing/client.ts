import type { Frame } from '../capture/protocol';
import type { SignView } from './sign';
import type { FromSigner, SignForm, ToSigner } from './worker';

export type { SignForm };

export type Signer = { load(forms: SignForm[]): Promise<void>; look(frame: Frame): Promise<SignView>; close(): void };

type Request = ToSigner extends infer T ? (T extends ToSigner ? Omit<T, 'id'> : never) : never;

/** Started when the person asks for help; its code comes from the offline cache. */
export async function startSigner(): Promise<Signer> {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const waiting = new Map<number, { resolve(m: FromSigner): void; reject(e: Error): void }>();
  let next = 0;
  const fail = (error: Error) => {
    for (const request of waiting.values()) request.reject(error);
    waiting.clear();
  };
  worker.onerror = (e) => fail(new Error(e.message || 'The camera worker could not start'));
  worker.onmessage = ({ data }: MessageEvent<FromSigner>) => {
    const request = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.type === 'error') request?.reject(new Error(data.message));
    else request?.resolve(data);
  };
  const ask = (message: Request, transfer: Transferable[] = []) =>
    new Promise<FromSigner>((resolve, reject) => {
      const id = ++next;
      waiting.set(id, { resolve, reject });
      worker.postMessage({ ...message, id }, transfer);
    });

  await ask({ type: 'hello' });
  return {
    load: async (forms) => void (await ask({ type: 'load', forms })),
    look: async (frame) => {
      const reply = await ask({ type: 'frame', frame }, [frame.data]);
      return (reply as Extract<FromSigner, { type: 'view' }>).view;
    },
    close: () => {
      fail(new Error('Signing stopped'));
      worker.terminate();
    },
  };
}

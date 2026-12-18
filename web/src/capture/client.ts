import type { Assessment } from './framing';
import type { Frame, FromCapture, KnownForm, ScanOutcome, ToCapture } from './protocol';

export type Scanner = {
  assess(frame: Frame): Promise<Assessment>;
  process(photo: ImageBitmap): Promise<ScanOutcome>;
  adopt(form: KnownForm): Promise<ScanOutcome>;
  close(): void;
};

type Request = ToCapture extends infer T ? (T extends ToCapture ? Omit<T, 'id'> : never) : never;

export async function loadScanner(forms: KnownForm[]): Promise<Scanner> {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const waiting = new Map<number, { resolve(m: FromCapture): void; reject(e: Error): void }>();
  let next = 0;

  const fail = (error: Error) => {
    for (const request of waiting.values()) request.reject(error);
    waiting.clear();
  };
  worker.onerror = (e) => fail(new Error(e.message || 'The camera worker could not start'));
  worker.onmessage = ({ data }: MessageEvent<FromCapture>) => {
    const request = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.type === 'error') request?.reject(new Error(data.message));
    else request?.resolve(data);
  };

  const ask = <T extends FromCapture['type']>(message: Request, transfer: Transferable[] = []) =>
    new Promise<Extract<FromCapture, { type: T }>>((resolve, reject) => {
      const id = ++next;
      waiting.set(id, { resolve: resolve as (m: FromCapture) => void, reject });
      worker.postMessage({ ...message, id }, transfer);
    });

  await ask<'ready'>({ type: 'load', forms });
  return {
    assess: async (frame) => (await ask<'assessment'>({ type: 'frame', frame }, [frame.data])).assessment,
    process: async (photo) => (await ask<'outcome'>({ type: 'photo', photo }, [photo])).outcome,
    adopt: async (form) => (await ask<'outcome'>({ type: 'adopt', form })).outcome,
    close: () => { fail(new Error('Scanning stopped')); worker.terminate(); },
  };
}

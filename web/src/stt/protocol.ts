export type ToWorker =
  | { type: 'load'; model: string }
  | { type: 'transcribe'; id: number; audio: Float32Array }
  | { type: 'seal' }
  | { type: 'unseal' };

export type FromWorker =
  | { type: 'ready' }
  | { type: 'result'; id: number; text: string; ms: number; blocked: number }
  | { type: 'error'; id?: number; message: string };

import type { Blueprint } from '../types';
import type { Assessment } from './framing';
import type { CaptureResult } from './pipeline';

/** A small camera frame, used only for guidance. */
export type Frame = { width: number; height: number; data: ArrayBuffer };

/** The verdict on a photo. `image` is the straightened page, sent only when it is blank. */
export type ScanOutcome = Omit<CaptureResult, 'page'> & { image?: Blob };

export type ToCapture =
  | { type: 'load'; id: number; form: Blob; blueprint: Blueprint }
  | { type: 'frame'; id: number; frame: Frame }
  | { type: 'photo'; id: number; photo: ImageBitmap };

export type FromCapture =
  | { type: 'ready'; id: number }
  | { type: 'assessment'; id: number; assessment: Assessment }
  | { type: 'outcome'; id: number; outcome: ScanOutcome }
  | { type: 'error'; id: number; message: string };

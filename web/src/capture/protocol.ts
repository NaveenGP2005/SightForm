import type { Blueprint } from '../types';
import type { Assessment } from './framing';
import type { BlankReport } from './blank';
import type { CaptureStatus } from './pipeline';

/** A small camera frame, used only for guidance. */
export type Frame = { width: number; height: number; data: ArrayBuffer };

/** A blank form the phone can compare a photo with. */
export type KnownForm = { blueprint: Blueprint; image: Blob; source: 'cache' | 'builtin' };

/** The verdict on a photo. */
export type ScanOutcome = {
  /** `new_form`: a good picture of a page none of the known forms explains. */
  status: CaptureStatus | 'new_form';
  score: number;
  anchors: number;
  sharp: number;
  ms: number;
  report?: BlankReport;
  /** The straightened page, only when it is blank. */
  image?: Blob;
  /** Which known form it is. */
  form?: { layoutId: string; source: KnownForm['source'] };
  /** The page seen as if it were new, for asking the backend about it. */
  fresh?: { signature: string; blank: boolean; image?: Blob };
};

export type ToCapture =
  | { type: 'load'; id: number; forms: KnownForm[] }
  | { type: 'frame'; id: number; frame: Frame }
  | { type: 'photo'; id: number; photo: ImageBitmap }
  /** Compare the last photo with one more form. */
  | { type: 'adopt'; id: number; form: KnownForm };

export type FromCapture =
  | { type: 'ready'; id: number }
  | { type: 'assessment'; id: number; assessment: Assessment }
  | { type: 'outcome'; id: number; outcome: ScanOutcome }
  | { type: 'error'; id: number; message: string };

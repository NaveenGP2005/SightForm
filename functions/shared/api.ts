/**
 * The whole API (CLAUDE.md §4.2, with the job polling of PLAN.md §3 #3).
 * No request here can carry anything a user said or typed.
 */
import type { Blueprint } from '../../web/src/types';

/** POST /blueprint/match  { templateSignature } */
export type Found = { layoutId: string; blueprint: Blueprint };
/** POST /blueprint/compile  multipart { image, templateSignature }  ->  202 */
export type Started = { jobId: string };
/** GET /blueprint/jobs/{jobId} */
export type Job =
  | { status: 'running' }
  | ({ status: 'done' } & Found)
  | { status: 'failed'; reason: 'written' | 'no_fields' | 'error' };
/** GET /blueprint/{layoutId}/image returns the blank page, for the next user's phone. */

/** 256-bit picture hash of the straightened blank page, as hex. */
export const SIGNATURE = /^[0-9a-f]{64}$/;
/** Two photos of one form differ by a few bits. The phone then confirms by matching detail. */
export const MAX_DISTANCE = 40;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export function distance(a: string, b: string): number {
  let bits = 0;
  for (let i = 0; i < a.length; i++) {
    for (let x = parseInt(a[i]!, 16) ^ parseInt(b[i]!, 16); x; x >>= 1) bits += x & 1;
  }
  return bits;
}

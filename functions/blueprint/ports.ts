/** What differs between this laptop and AWS. Everything else is the same code. */
import type { Blueprint } from '../../web/src/types';
import type { Job } from '../shared/api';
import type { Model } from '../shared/llm';
import type { Block } from '../shared/textract';

export interface Store {
  /** Every cached layout, to compare signatures against. */
  layouts(): Promise<{ layoutId: string; templateSignature: string }[]>;
  blueprint(layoutId: string): Promise<Blueprint | null>;
  saveBlueprint(blueprint: Blueprint): Promise<void>;
  /** A held page is kept from other phones until a person has looked at it. */
  hold(layoutId: string): Promise<void>;
  release(layoutId: string): Promise<void>;
  isHeld(layoutId: string): Promise<boolean>;
  image(id: string): Promise<Uint8Array | null>;
  saveImage(id: string, image: Uint8Array): Promise<void>;
  deleteImage(id: string): Promise<void>;
  job(jobId: string): Promise<Job | null>;
  saveJob(jobId: string, job: Job): Promise<void>;
}

export type Deps = {
  store: Store;
  /** Amazon Textract. */
  analyze(image: Uint8Array, templateSignature: string): Promise<Block[]>;
  /** Writes the spoken questions (Nova). */
  writer: Model;
  /** Audits the tick boxes (Ergo). */
  auditor: Model;
  /** Speaks a sentence from the blank form as MP3 (Polly). Absent: the phone speaks it. */
  voice?(text: string): Promise<Uint8Array>;
  /**
   * Set where the reader cannot tell handwriting from print: a newly read page
   * might hold someone's writing, so no other phone gets it before review.
   */
  holdForReview?: boolean;
  /** Runs `runJob` outside the request, so the request returns at once. */
  startJob(jobId: string, templateSignature: string): Promise<void>;
  now(): Date;
  /** The cost guard: false once no more pages may be read today. */
  allowCompile?(): Promise<boolean>;
};

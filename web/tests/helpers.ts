import { readFileSync } from 'node:fs';
import * as cedar from '@cedar-policy/cedar-wasm/nodejs';
import { createPolicyCheck } from '../src/policy/cedar';
import type { Heard, InterviewIO, DecisionLogEntry } from '../src/interview/interview';
import type { Blueprint, Field } from '../src/types';

export const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
export const policyText = read('../../policies/fill.cedar');
export const policy = createPolicyCheck(cedar, policyText);
export const sample = (): Blueprint => JSON.parse(read('../public/sample/blueprint.json')) as Blueprint;

export const field = (over: Partial<Field> = {}): Field => ({
  id: 'f', labelEn: 'F', kind: 'text', box: { x: 0, y: 0, w: 0.5, h: 0.05 }, labelBox: { x: 0, y: 0, w: 0.1, h: 0.05 },
  required: true, optional: false, ocrConfidence: 99, trapFlag: false,
  questions: { 'en-IN': 'Q?', 'hi-IN': 'प्र?' }, ...over,
});

/** A demo Aadhaar number: starts with 0 (real ones don't) and passes the checksum. */
export const DEMO_AADHAAR = '012345678906';

/** Answers, in order, for the whole sample form, saying SKIP to the insurance. */
export const HAPPY_ANSWERS = [
  'Shanta Devi.', 'yes',
  '1234 5678 9012', 'yes',
  '5 0 1 0 0 2 3 4 5 6 7 8', 'yes',
  '0123', '4567', '8906', 'yes',
  '5th March, 1952', 'yes',
  '9000012345', 'yes',
  '12 Lake View Road, Mysuru 570001', 'yes',
  'skip',
  'yes', // alive
  'yes', // not re-employed
  'no', // SMS
  'skip', // insurance
];

export function scriptedIO(answers: string[]) {
  const said: string[] = [];
  const decisions: DecisionLogEntry[] = [];
  const queue = [...answers];
  const io: InterviewIO = {
    say: async (text) => { said.push(text); },
    listen: async (): Promise<Heard> => {
      if (!queue.length) throw new Error(`Ran out of answers after: ${said.at(-1)}`);
      return { text: queue.shift()!, source: 'voice' };
    },
    onDecision: (d) => decisions.push(d),
  };
  const values: Record<string, string> = {};
  const store = { put: async (id: string, v: string) => { values[id] = v; } };
  return { io, store, values, said, decisions, left: () => queue.length };
}

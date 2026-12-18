/**
 * Stands in for Textract, Nova and Ergo with stored answers for the sample form,
 * so the whole flow runs on a laptop with no account. Every answer still goes
 * through the same checks as a live one. Any other form is turned away: it must
 * never be given the sample's boxes.
 */
import { readFileSync } from 'node:fs';
import { distance, MAX_DISTANCE } from '../shared/api';
import type { Model } from '../shared/llm';
import type { Block } from '../shared/textract';
import { Refused } from './compile';
import type { Deps } from './ports';

const load = (name: string) => readFileSync(new URL(`../recorded/sample/${name}.json`, import.meta.url), 'utf8');
const replay = (name: string): Model => ({ complete: async () => load(name) });

export const recorded = (): Pick<Deps, 'analyze' | 'writer' | 'auditor'> => ({
  analyze: async (_, templateSignature) => {
    const stored = JSON.parse(load('textract')) as { Signature: string; Blocks: Block[] };
    if (distance(templateSignature, stored.Signature) > MAX_DISTANCE) throw new Refused('no_fields');
    return stored.Blocks;
  },
  writer: replay('questions'),
  auditor: replay('audit'),
});

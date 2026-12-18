/**
 * Stands in for Textract, Nova and Ergo with stored answers for the sample form,
 * so the whole flow runs on a laptop with no account. Every answer still goes
 * through the same checks as a live one.
 */
import { readFileSync } from 'node:fs';
import type { Model } from '../shared/llm';
import type { Block } from '../shared/textract';
import type { Deps } from './ports';

const load = (name: string) => readFileSync(new URL(`../recorded/sample/${name}.json`, import.meta.url), 'utf8');
const replay = (name: string): Model => ({ complete: async () => load(name) });

export const recorded = (): Pick<Deps, 'analyze' | 'writer' | 'auditor'> => ({
  analyze: async () => (JSON.parse(load('textract')) as { Blocks: Block[] }).Blocks,
  writer: replay('questions'),
  auditor: replay('audit'),
});

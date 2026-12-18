/** How well does a model tell a trap from a harmless tick box? */
import { readFileSync } from 'node:fs';
import { checkClauses } from '../shared/checks';
import { askJson, type Model } from '../shared/llm';
import type { Found } from '../shared/textract';

export type Case = { id: string; label: string; trap: boolean };
export type Score = { total: number; correct: number; missed: string[]; falseAlarms: string[] };

export const trapSet = (): Case[] => JSON.parse(readFileSync(new URL('../shared/trap-set.json', import.meta.url), 'utf8')) as Case[];

const prompt = () => readFileSync(new URL('../shared/prompts/trap_audit.md', import.meta.url), 'utf8');

/** Null if the model's answer never passed the checks a real compile applies. */
export async function score(model: Model, cases = trapSet()): Promise<Score | null> {
  const box = { x: 0.1, y: 0.1, w: 0.03, h: 0.02 };
  const fields: Found[] = cases.map((c) => ({ id: c.id, label: c.label, kind: 'checkbox', box, labelBox: box, confidence: 99 }));
  const clauses = await askJson(
    model,
    prompt(),
    JSON.stringify({
      formText: cases.map((c) => c.label),
      tickBoxes: cases.map((c) => ({ id: c.id, label: c.label, type: 'checkbox' })),
    }),
    (v) => {
      const checked = checkClauses(v, fields);
      const covered = new Set(checked.flatMap((c) => c.linkedFieldIds));
      const left = cases.filter((c) => !covered.has(c.id));
      if (left.length) throw new Error(`no clause for ${left.map((c) => c.id).join(', ')}`);
      return checked;
    },
  );
  if (!clauses) return null;

  const flagged = new Set(clauses.filter((c) => c.trap).flatMap((c) => c.linkedFieldIds));
  const missed = cases.filter((c) => c.trap && !flagged.has(c.id)).map((c) => c.id);
  const falseAlarms = cases.filter((c) => !c.trap && flagged.has(c.id)).map((c) => c.id);
  return { total: cases.length, correct: cases.length - missed.length - falseAlarms.length, missed, falseAlarms };
}

export const row = (name: string, s: Score | null) =>
  s
    ? `| ${name} | ${s.correct}/${s.total} | ${s.missed.join(', ') || 'none'} | ${s.falseAlarms.join(', ') || 'none'} |`
    : `| ${name} | no usable answer | | |`;

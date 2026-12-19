/** Blank page image in, blueprint out. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Blueprint, Clause, Field } from '../../web/src/types';
import { checkClauses, checkQuestions, type Question } from '../shared/checks';
import { addPrintedTraps, printedFacts, shortName, unasked } from '../shared/printed';
import { askJson } from '../shared/llm';
import { hasHandwriting, readLayout, type Found } from '../shared/textract';
import { imageSize } from './image';
import type { Deps } from './ports';

const prompt = (name: string) => readFileSync(new URL(`../shared/prompts/${name}.md`, import.meta.url), 'utf8');

/** Why a page cannot become a blueprint. */
export class Refused extends Error {
  constructor(public reason: 'written' | 'no_fields') { super(reason); }
}

/** Formats that code can check, whatever the model says about the field. */
function validation(found: Found, question: Question): Field['validation'] {
  const stated = /(\d{1,2})\s*digits?/i.exec(found.label)?.[1];
  const length = question.piiCategory === 'aadhaar' ? 12 : question.piiCategory === 'phone' ? 10 : stated ? Number(stated) : undefined;
  return question.kind === 'number' && length ? { regex: `^\\d{${length}}$`, length } : undefined;
}

export async function compile(image: Uint8Array, templateSignature: string, deps: Deps): Promise<Blueprint> {
  const size = imageSize(image);
  if (!size) throw new Error('not an image');

  const blocks = await deps.analyze(image, templateSignature);
  // The phone already checked; this is the second lock. Nothing is kept from a written page.
  if (hasHandwriting(blocks)) throw new Refused('written');
  const layout = readLayout(blocks);
  if (!layout.fields.some((f) => f.kind !== 'signature')) throw new Refused('no_fields');

  const asked = layout.fields.map((f) => ({ id: f.id, label: f.label, type: f.kind }));
  // Only blanks need a model's words: a tick box is read as printed, and nobody is asked to sign aloud.
  const blanks = layout.fields.filter((f) => f.kind === 'blank');
  const written = blanks.length
    ? await askJson(
        deps.writer,
        prompt('questions'),
        JSON.stringify({ title: layout.title, fields: asked.filter((f) => f.type === 'blank') }),
        (v) => checkQuestions(v, blanks),
      )
    : [];
  if (!written) throw new Error('could not write the questions');
  const questions = printedFacts(layout.fields, layout.fields.map((f) => written.find((q) => q.id === f.id) ?? unasked(f)));

  const tickBoxes = asked.filter((f) => f.type === 'checkbox');
  const audited: Clause[] | null = tickBoxes.length
    ? await askJson(
        deps.auditor,
        prompt('trap_audit'),
        JSON.stringify({ formText: layout.lines.map((l) => l.text), tickBoxes }),
        (v) => {
          const checked = checkClauses(v, layout.fields);
          const covered = new Set(checked.flatMap((c) => c.linkedFieldIds));
          const missed = tickBoxes.filter((b) => !covered.has(b.id));
          if (missed.length) throw new Error(`no clause for ${missed.map((b) => b.id).join(', ')}`);
          return checked;
        },
      )
    : [];
  const clauses = audited && addPrintedTraps(audited, layout.fields);
  const trapped = new Set((clauses ?? []).filter((c) => c.trap).flatMap((c) => c.linkedFieldIds));

  const fields: Field[] = layout.fields.map((found, i) => {
    const question = questions[i]!;
    const kind = found.kind === 'blank' ? question.kind : found.kind;
    const rules = validation(found, question);
    return {
      id: found.id,
      labelEn: question.labelEn || shortName(found.label),
      kind,
      box: found.box,
      labelBox: found.labelBox,
      required: question.required,
      optional: !question.required,
      ocrConfidence: found.confidence,
      trapFlag: trapped.has(found.id),
      ...(kind === 'checkbox' || kind === 'signature' ? {} : { piiCategory: question.piiCategory }),
      questions: question.questions,
      ...(rules ? { validation: rules } : {}),
    };
  });

  return {
    layoutId: `form-${createHash('sha256').update(templateSignature).digest('hex').slice(0, 12)}`,
    formTitle: layout.title,
    page: { widthPx: size.width, heightPx: size.height },
    templateSignature,
    // PLAN.md §3 #7: without a trap audit, the app refuses every tick.
    auditStatus: clauses ? 'ok' : 'failed',
    fields,
    clauses: clauses ?? [],
    signatureBoxes: fields.filter((f) => f.kind === 'signature').map((f) => f.box),
    createdAt: deps.now().toISOString(),
  };
}

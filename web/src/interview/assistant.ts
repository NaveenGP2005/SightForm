/** What can be asked for once the form is finished. Anything unclear is "unknown": never guess. */
import type { Field } from '../types';
import { parseCommand, tokens } from './normalise';

export type Request =
  | { kind: 'review' | 'save' | 'sign' | 'erase' | 'restart' | 'help' | 'close' | 'unknown' }
  | { kind: 'change'; fieldId: string };

/** Words too common in labels to tell one field from another. */
const WEAK = new Set(['number', 'no', 'of', 'the', 'my', 'a', 'i', 'to', 'for', 'and', 'is', 'am', 'yes', 'optional']);

function findField(said: string[], fields: Field[]): Field | null {
  const scored = fields
    .filter((f) => f.kind !== 'signature')
    .map((field) => ({ field, score: tokens(field.labelEn).filter((w) => !WEAK.has(w) && said.includes(w)).length }))
    .sort((a, b) => b.score - a.score);
  const [best, next] = scored;
  return best && best.score > 0 && best.score > (next?.score ?? 0) ? best.field : null;
}

export function parseRequest(text: string, fields: Field[]): Request {
  const words = tokens(text).filter((w) => w !== 'please');
  const said = words.join(' ');

  // Before the general commands: "start again" would otherwise mean "repeat".
  if (/^(start|begin) (again|over)$/.test(said)) return { kind: 'restart' };
  const change = /^(?:change|fix|correct|edit|redo)\b(.*)$/.exec(said);
  if (change) {
    const field = findField(tokens(change[1]!), fields);
    return field ? { kind: 'change', fieldId: field.id } : { kind: 'unknown' };
  }
  if (/^(erase|delete|clear)( all| everything| my answers| the answers)+$/.test(said)) return { kind: 'erase' };
  if (/^(save|safe|same|download)( it| the pdf| the form| my form| the p d f)?$/.test(said)) return { kind: 'save' };
  if (/^(help me sign|sign|sign it)$/.test(said)) return { kind: 'sign' };
  if (/^(no|no thanks|no thank you|nothing|done|close|goodbye|bye|thats all)$/.test(said)) return { kind: 'close' };

  const command = parseCommand(text);
  if (command === 'help' || command === 'review') return { kind: command };
  if (command === 'stop' || command === 'back') return { kind: 'close' };
  return { kind: 'unknown' };
}

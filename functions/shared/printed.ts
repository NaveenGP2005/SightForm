/**
 * What the print itself settles, whatever a model says. A form that stars its
 * required fields, or calls a field "Aadhaar number", has already answered.
 * And a tick box that talks of money or rights is never left to a model alone.
 */
import type { Clause, PiiCategory } from '../../web/src/types';
import { SKIP_SENTENCE, type Question } from './checks';
import type { Found } from './textract';

const STARRED = /\*\s*$|\b(mandatory|compulsory|required)\b/i;
const OPTIONAL = /\boptional\b/i;

/** What someone agrees to is read out as printed, never paraphrased. */
function readAloud(label: string): string {
  const words = label.replace(/\(optional\)/gi, '').replace(/\*/g, '').replace(/\s+/g, ' ').trim();
  const sentence = /[.?!]$/.test(words) ? words : `${words}.`;
  return `The form says: ${sentence} Say yes to tick it, or ${OPTIONAL.test(label) ? 'skip' : 'no'}.`;
}

/** In order: the first that matches decides. */
const KNOWN: [RegExp, PiiCategory, Question['kind']][] = [
  [/aadhaar|aadhar/i, 'aadhaar', 'number'],
  [/\bpan\b/i, 'pan', 'text'],
  [/e-?mail/i, 'other', 'text'], // before "address": an email address is not an address
  [/mobile|phone|contact number/i, 'phone', 'number'],
  [/account (number|no)|a\/c/i, 'bank', 'number'],
  [/date of birth|\bdob\b/i, 'dob', 'date'],
  [/address/i, 'address', 'text'],
  [/\bname\b/i, 'name', 'text'],
  [/\bdate\b/i, 'other', 'date'],
  [/\b(number|no\.|digits|pin ?code)/i, 'other', 'number'],
];

export function printedFacts(fields: Found[], questions: Question[]): Question[] {
  // Only a form that marks required fields can be read as leaving others optional.
  const marked = fields.some((f) => STARRED.test(f.label));
  return questions.map((question, i) => {
    const { label, kind } = fields[i]!;
    // A signature box is never starred, and the app never fills it anyway.
    if (kind === 'signature') return question;
    const known = kind === 'blank' ? KNOWN.find(([pattern]) => pattern.test(label)) : undefined;
    const printed = kind === 'checkbox' ? readAloud(label) : undefined;
    return {
      ...question,
      ...(printed ? { questions: { 'en-IN': printed, 'hi-IN': printed } } : {}),
      ...(known ? { piiCategory: known[1], kind: known[2] } : {}),
      required: OPTIONAL.test(label) ? false : marked ? STARRED.test(label) : question.required,
    };
  });
}

const COSTS = /premium|debit|charg|per (year|annum|month|quarter)|yearly|renews?\b|not (be )?liable|waive|shar(e|ed|ing)\b|consent|insurance|enrol/i;
const AMOUNT = /₹|\brs\.?\s?\d|charges? of/i;

/** Words that mean money or a right is at stake. "Free" clears a box that names no amount. */
export const soundsCostly = (label: string) => COSTS.test(label) && (AMOUNT.test(label) || !/\bfree\b|no (charge|cost)/i.test(label));

export function addPrintedTraps(clauses: Clause[], fields: Found[]): Clause[] {
  const labels = new Map(fields.map((f) => [f.id, f.label]));
  return clauses.map((clause) => {
    if (clause.trap || !clause.linkedFieldIds.some((id) => soundsCostly(labels.get(id) ?? ''))) return clause;
    return {
      ...clause,
      trap: true,
      trapType: 'other',
      explanation: {
        'en-IN': `Ticking this may cost money or give away a right. ${SKIP_SENTENCE}`,
        'hi-IN': 'इसे टिक करने से पैसे कट सकते हैं या कोई अधिकार जा सकता है। छोड़ने के लिए SKIP कहिए।',
      },
    };
  });
}

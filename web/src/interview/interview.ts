import type { Blueprint, Clause, Field } from '../types';
import type { Action, Decision, DenyReason, PolicyCheck } from '../policy/types';
import {
  parseCommand, parseDate, parseDigits, parseEmail, parseFreeText, parseName, parsePan, parseSpelling, parseYesNo,
  speakableDate, speakableDigits, spellOut, verhoeffValid,
} from './normalise';
import { S } from './strings';

export type Heard = { text: string; source: 'voice' | 'typed' };
export type Expect = 'yesno' | 'digits' | 'text' | 'date' | 'spell';

export interface InterviewIO {
  /** Speaks and shows the text. Resolves when speech has finished. */
  say(text: string): Promise<void>;
  /** Waits for one spoken or typed answer. Empty text means nothing was heard. */
  listen(expect: Expect): Promise<Heard>;
  onField?(field: Field): void;
  onDecision?(entry: DecisionLogEntry): void;
  onStored?(fieldId: string, value: string): void;
  /** The person asked to be spoken to slower (-1) or faster (1). */
  onSpeed?(step: -1 | 1): void;
}

export interface Store {
  put(fieldId: string, value: string): Promise<void>;
  remove?(fieldId: string): Promise<void>;
}

/** Shown on screen. Deliberately holds no answer values. */
export type DecisionLogEntry = {
  fieldId: string;
  label: string;
  action: Action;
  allowed: boolean;
  reason?: DenyReason;
};

export type Outcome = 'filled' | 'ticked' | 'skipped' | 'refused' | 'signature';
export type InterviewResult = { outcomes: Record<string, Outcome>; stopped: boolean };

export type InterviewOptions = {
  /** Ask this one field again, without the introduction or the summary. */
  only?: string;
  /** Saved answers as they are read aloud, by field. Kept in memory so they can be read back. */
  answers?: Map<string, string>;
};

export const TICK = '✓';
const MAX_TRIES = 3;

class Stopped extends Error {}
class Back extends Error {}

type Reply = { kind: 'answer'; text: string; source: Heard['source'] } | { kind: 'skip' } | { kind: 'repeat' } | { kind: 'silence' };

export async function runInterview(
  blueprint: Blueprint,
  io: InterviewIO,
  store: Store,
  policy: PolicyCheck,
  options: InterviewOptions = {},
): Promise<InterviewResult> {
  const answers = options.answers ?? new Map<string, string>();
  let at = 0; // the field being asked about
  const outcomes: Record<string, Outcome> = {};
  const auditOk = blueprint.auditStatus === 'ok';

  const trapFor = (field: Field): Clause | undefined =>
    blueprint.clauses.find((c) => c.trap && c.linkedFieldIds.includes(field.id));

  const askable = () => blueprint.fields.filter((f) => f.kind !== 'signature');

  /** Talk that isn't an answer. The question is asked again afterwards. */
  const aside = async (command: 'help' | 'explain' | 'progress' | 'review' | 'slower' | 'faster') => {
    const field = blueprint.fields[at]!;
    if (command === 'help') return io.say(S.help);
    if (command === 'slower' || command === 'faster') {
      io.onSpeed?.(command === 'slower' ? -1 : 1);
      return io.say(S[command]);
    }
    if (command === 'explain') {
      const clause = blueprint.clauses.find((c) => c.linkedFieldIds.includes(field.id));
      return io.say(clause ? S.explainBox(clause.text) : S.explain(field.labelEn, field.required));
    }
    if (command === 'progress') {
      return io.say(S.progress(askable().indexOf(field) + 1, askable().length, field.labelEn, answers.size));
    }
    const lines = blueprint.fields.flatMap((f) => {
      const value = answers.get(f.id);
      if (value === undefined) return [];
      return [value === TICK ? S.reviewTick(f.labelEn) : `${f.labelEn}: ${value}`];
    });
    return io.say(S.review(lines));
  };

  const listen = async (expect: Expect): Promise<Reply> => {
    const { text, source } = await io.listen(expect);
    if (!text.trim()) return { kind: 'silence' };
    const command = parseCommand(text, expect);
    if (command === 'stop') throw new Stopped();
    if (command === 'back') throw new Back();
    if (command === 'skip') return { kind: 'skip' };
    if (command === 'repeat') return { kind: 'repeat' };
    if (command) {
      await aside(command);
      return { kind: 'repeat' };
    }
    return { kind: 'answer', text, source };
  };

  /** Ask until there is an answer. `repeat` re-asks without using up a try. */
  const ask = async <T>(
    prompt: string,
    expect: Expect,
    parse: (text: string, source: Heard['source']) => T | null,
    invalid: string,
  ): Promise<T | 'skip' | 'gaveUp'> => {
    let tries = 0;
    let say = prompt;
    while (tries < MAX_TRIES) {
      await io.say(say);
      const reply = await listen(expect);
      if (reply.kind === 'skip') return 'skip';
      if (reply.kind === 'repeat') { say = prompt; continue; }
      tries++;
      if (reply.kind === 'silence') { say = `${S.notHeard} ${prompt}`; continue; }
      const value = parse(reply.text, reply.source);
      if (value !== null) return value;
      say = invalid;
    }
    return 'gaveUp';
  };

  const askYesNo = (prompt: string) => ask(prompt, 'yesno', parseYesNo, S.invalid.yesno);

  const check = (field: Field, action: Action, userConfirmed: boolean, warningHeard: boolean): Decision => {
    const decision = policy(field, action, { userConfirmed, warningHeard, auditOk });
    return decision;
  };

  const record = (field: Field, action: Action, decision: Decision) => {
    io.onDecision?.({
      fieldId: field.id,
      label: field.labelEn,
      action,
      allowed: decision.allowed,
      ...(decision.allowed ? {} : { reason: decision.reason }),
    });
  };

  const remove = async (field: Field) => {
    if (answers.delete(field.id)) await store.remove?.(field.id);
  };

  /** No usable new answer. Skipping it on purpose clears it; failing to hear does not. */
  const skip = async (field: Field, asked = true) => {
    if (asked) await remove(field);
    else if (answers.has(field.id)) {
      outcomes[field.id] = 'filled';
      return io.say(S.kept);
    }
    outcomes[field.id] = 'skipped';
    await io.say(field.required ? S.skippedRequired : S.skipped);
  };

  const tickBox = async (field: Field) => {
    const trap = field.trapFlag ? trapFor(field) : undefined;
    let warningHeard = false;
    if (trap) {
      await io.say(trap.explanation['en-IN']);
      warningHeard = true;
    }

    let answer = await askYesNo(field.questions['en-IN']);
    // Trap boxes need a second, separate yes that names the cost.
    if (answer === 'yes' && field.trapFlag) answer = await askYesNo(S.trapAgain(trap?.costInr));

    const confirmed = answer === 'yes';
    const decision = check(field, 'tick', confirmed, warningHeard);
    record(field, 'tick', decision);

    if (decision.allowed) {
      await store.put(field.id, TICK);
      answers.set(field.id, TICK);
      io.onStored?.(field.id, TICK);
      outcomes[field.id] = 'ticked';
      await io.say(S.ticked);
    } else if (confirmed) {
      outcomes[field.id] = 'refused';
      await io.say(S.refuse[decision.reason]);
    } else {
      outcomes[field.id] = 'skipped';
      await io.say(field.required ? S.skippedRequired : S.unticked);
    }
  };

  type Value = { stored: string; spoken: string };

  const askDigits = async (field: Field): Promise<Value | 'skip' | 'gaveUp'> => {
    const pattern = new RegExp(field.validation?.regex ?? '^\\d+$');
    const length = field.validation?.length;
    const needed = length ? `${length} digits` : 'the number';
    const prompt = field.questions['en-IN'];

    if (field.piiCategory === 'aadhaar') {
      for (let attempt = 0; attempt < MAX_TRIES; attempt++) {
        let all = '';
        for (let i = 0; i < 3 && all.length < 12; i++) {
          const group = await ask(
            i === 0 && attempt === 0 ? `${prompt} ${S.aadhaarGroup(i)}` : S.aadhaarGroup(i),
            'digits',
            // All 12 at once (typed, or a fast speaker) is accepted too.
            (t) => {
              const d = parseDigits(t);
              return d && (d.length === 4 || (i === 0 && d.length === 12)) ? d : null;
            },
            S.invalid.digits('four digits'),
          );
          if (group === 'skip' || group === 'gaveUp') return group;
          all += group;
        }
        if (verhoeffValid(all)) return { stored: all, spoken: speakableDigits(all) };
        await io.say(S.invalid.aadhaar);
      }
      return 'gaveUp';
    }

    const digits = await ask(
      prompt,
      'digits',
      (t) => {
        const d = parseDigits(t);
        return d && pattern.test(d) ? d : null;
      },
      S.invalid.digits(needed),
    );
    if (digits === 'skip' || digits === 'gaveUp') return digits;
    return { stored: digits, spoken: speakableDigits(digits) };
  };

  const askValue = async (field: Field): Promise<Value | 'skip' | 'gaveUp'> => {
    if (field.kind === 'number') return askDigits(field);
    const prompt = field.questions['en-IN'];
    if (field.kind === 'date') {
      const date = await ask(prompt, 'date', (t) => parseDate(t), S.invalid.date);
      return date === 'skip' || date === 'gaveUp' ? date : { stored: date, spoken: speakableDate(date) };
    }
    if (field.piiCategory === 'pan') {
      const pan = await ask(prompt, 'spell', (t) => parsePan(t), S.invalid.pan);
      return pan === 'skip' || pan === 'gaveUp' ? pan : { stored: pan, spoken: spellOut(pan) };
    }
    const [parse, invalid] =
      field.piiCategory === 'name'
        ? [parseName, S.invalid.name]
        : /email/i.test(field.labelEn)
          ? [parseEmail, S.invalid.email]
          : [parseFreeText, S.invalid.text];
    const text = await ask(prompt, 'text', parse, invalid);
    return text === 'skip' || text === 'gaveUp' ? text : { stored: text, spoken: text };
  };

  /** A name that wasn't recognised is spelled: first name, then surname. */
  const askSpelledName = async (): Promise<Value | 'skip' | 'gaveUp'> => {
    const part = (prompt: string, atLeast: number) =>
      ask(prompt, 'spell', (t, source) => (source === 'typed' ? parseName(t) : parseSpelling(t, atLeast)), S.spell.invalid);
    const first = await part(S.spell.first, 2);
    if (first === 'skip' || first === 'gaveUp') return first;
    // Someone typing may give the whole name at once.
    const last = first.includes(' ') ? 'skip' : await part(S.spell.last, 1);
    const name = last === 'skip' || last === 'gaveUp' ? first : `${first} ${last}`;
    return { stored: name, spoken: name };
  };

  const fillValue = async (field: Field) => {
    const isName = field.piiCategory === 'name';
    let spelling = false;
    // Up to three rounds of "say it, hear it back, confirm it".
    for (let round = 0; round < MAX_TRIES; round++) {
      const value = spelling ? await askSpelledName() : await askValue(field);
      if (value === 'gaveUp' && isName && !spelling) { spelling = true; continue; }
      if (value === 'skip' || value === 'gaveUp') return skip(field, value === 'skip');

      const answer = await askYesNo(S.confirm(field.labelEn, value.spoken));
      if (answer === 'skip' || answer === 'gaveUp') return skip(field, answer === 'skip');
      if (answer === 'no') {
        if (isName) spelling = true;
        else await io.say(S.again);
        continue;
      }

      const decision = check(field, 'fill', true, false);
      record(field, 'fill', decision);
      if (!decision.allowed) {
        outcomes[field.id] = 'refused';
        return io.say(S.refuse[decision.reason]);
      }
      await store.put(field.id, value.stored);
      answers.set(field.id, value.spoken);
      io.onStored?.(field.id, value.stored);
      outcomes[field.id] = 'filled';
      return io.say(S.saved);
    }
    return skip(field, false);
  };

  const questions = askable();
  const warnings = blueprint.clauses.filter((c) => c.trap).length;

  /** Refused before asking: the signature, an unreadable line, a failed audit. */
  const actionFor = (field: Field): Action => (field.kind === 'checkbox' ? 'tick' : 'fill');
  const allowable = (field: Field) => check(field, actionFor(field), true, true).allowed;

  const visit = async (field: Field) => {
    io.onField?.(field);
    const action = actionFor(field);
    // A tick has to be agreed to again. A written answer stays until it is replaced or skipped.
    if (action === 'tick') await remove(field);
    delete outcomes[field.id];

    // Could this ever be allowed, even with a yes? If not, say why and don't ask.
    const best = check(field, action, true, true);
    if (!best.allowed) {
      record(field, action, best);
      outcomes[field.id] = field.kind === 'signature' ? 'signature' : 'refused';
      await io.say(field.kind === 'signature' ? S.signature : `${field.labelEn}. ${S.refuse[best.reason]}`);
      return;
    }

    if (action === 'tick') await tickBox(field);
    else await fillValue(field);
  };

  try {
    if (!options.only) await io.say(S.intro(blueprint.formTitle, questions.length, warnings));

    const fields = options.only ? blueprint.fields.filter((f) => f.id === options.only) : blueprint.fields;
    for (let i = 0; i < fields.length; i++) {
      at = blueprint.fields.indexOf(fields[i]!);
      try {
        await visit(fields[i]!);
      } catch (error) {
        if (!(error instanceof Back)) throw error;
        // The previous line that can actually be asked about.
        let to = i - 1;
        while (to >= 0 && !allowable(fields[to]!)) to--;
        await io.say(to < 0 ? S.firstQuestion : S.goingBack);
        i = (to < 0 ? i : to) - 1;
      }
    }
  } catch (error) {
    if (!(error instanceof Stopped)) throw error;
    await io.say(S.stopped);
    return { outcomes, stopped: true };
  }

  if (!options.only) {
    const count = (o: Outcome) => Object.values(outcomes).filter((x) => x === o).length;
    await io.say(S.done(count('filled'), count('ticked'), count('skipped') + count('refused')));
  }
  return { outcomes, stopped: false };
}

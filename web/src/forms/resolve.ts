/**
 * From a good photo to a form that can be filled: use what the phone knows, else
 * ask the backend whether it has read this layout, else (with a spoken yes) send
 * the empty page to be read.
 */
import type { CompileResult, MatchResult } from '../api/blueprint';
import type { KnownForm, ScanOutcome } from '../capture/protocol';
import { S } from '../interview/strings';
import type { Blueprint } from '../types';

export type ResolveIO = {
  match(signature: string): Promise<MatchResult>;
  formImage(layoutId: string): Promise<Blob>;
  compile(image: Blob, signature: string): Promise<CompileResult>;
  /** Checks the same photo against a form just fetched. */
  adopt(form: KnownForm): Promise<ScanOutcome>;
  /** Asks the person aloud whether the empty page may be sent. */
  confirmSend(): Promise<boolean>;
  say(text: string): Promise<void>;
  remember(form: KnownForm): Promise<void>;
};

export type Resolved = { blueprint: Blueprint; page: Blob } | { refused: string };

export async function resolveForm(outcome: ScanOutcome, forms: KnownForm[], io: ResolveIO): Promise<Resolved> {
  if (outcome.status === 'written') return { refused: S.scan.written };
  const known = outcome.status === 'blank' ? forms.find((f) => f.blueprint.layoutId === outcome.form?.layoutId) : undefined;
  const recognised = known && outcome.image ? { blueprint: known.blueprint, page: outcome.image } : undefined;
  // A form this phone has already had read: nothing needs to leave it.
  if (recognised && outcome.form?.source === 'cache') return recognised;

  /** The built-in sample still works when the backend can't help, and we say so. */
  const giveUp = async (why: string): Promise<Resolved> => {
    if (!recognised) return { refused: why };
    await io.say(`${why} ${S.scan.usingKnown}`);
    return recognised;
  };
  const fresh = outcome.fresh;
  if (!fresh) return giveUp(S.scan.unknown);

  const found = await io.match(fresh.signature);
  if (found.kind === 'unavailable') return giveUp(S.scan.cannotRead);
  if (found.kind === 'hit') {
    const form: KnownForm = { blueprint: found.blueprint, image: await io.formImage(found.layoutId), source: 'cache' };
    const seen = await io.adopt(form);
    if (seen.status === 'written') return { refused: S.scan.written };
    if (seen.status === 'blank' && seen.image) {
      await io.remember(form);
      return { blueprint: form.blueprint, page: seen.image };
    }
    // A different form that only looked alike: read this one as new.
  }

  // Without a blank copy to compare with, any sign of writing stops the upload.
  if (!fresh.image || (!recognised && !fresh.blank)) return { refused: S.scan.marks };
  if (!(await io.confirmSend())) return giveUp(S.scan.notSent);

  await io.say(S.scan.sending);
  const made = await io.compile(fresh.image, fresh.signature);
  if (made.kind === 'failed') {
    if (made.reason === 'written') return { refused: S.scan.serverWritten };
    return giveUp(made.reason === 'no_fields' ? S.scan.noFields : S.scan.compileFailed);
  }
  const form: KnownForm = { blueprint: made.blueprint, image: fresh.image, source: 'cache' };
  const seen = await io.adopt(form);
  await io.remember(form);
  return { blueprint: form.blueprint, page: seen.status === 'blank' && seen.image ? seen.image : fresh.image };
}

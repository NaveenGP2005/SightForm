import { describe, expect, it } from 'vitest';
import { row, score, trapSet } from '../blueprint/score';
import { SKIP_SENTENCE } from '../shared/checks';

/** A stand-in model that flags exactly the given boxes. */
const flags = (ids: string[]) => ({
  complete: async () =>
    JSON.stringify({
      clauses: trapSet().map((c) => ({
        linkedFieldIds: [c.id],
        trap: ids.includes(c.id),
        trapType: ids.includes(c.id) ? 'other' : null,
        costInr: null,
        explanationEn: ids.includes(c.id) ? `An optional extra. ${SKIP_SENTENCE}` : 'A plain box.',
        explanationHi: 'ठीक है',
      })),
    }),
});
const traps = trapSet().filter((c) => c.trap).map((c) => c.id);

describe('the trap test set', () => {
  it('is half traps and half harmless', () => {
    expect(trapSet()).toHaveLength(12);
    expect(traps).toHaveLength(6);
  });

  it('counts misses and false alarms', async () => {
    expect(await score(flags(traps))).toEqual({ total: 12, correct: 12, missed: [], falseAlarms: [] });
    expect(await score(flags([...traps.slice(1), 'alive']))).toMatchObject({ correct: 10, missed: ['insurance'], falseAlarms: ['alive'] });
    expect(await score({ complete: async () => 'no' })).toBeNull();
    expect(row('X', null)).toContain('no usable answer');
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { runInterview, TICK } from '../src/interview/interview';
import { layoutMarks } from '../src/stamp/layout';
import type { Blueprint } from '../src/types';
import { DEMO_AADHAAR, HAPPY_ANSWERS, policy, sample, scriptedIO } from './helpers';

const only = (...ids: string[]): Blueprint => {
  const bp = sample();
  return { ...bp, fields: bp.fields.filter((f) => ids.includes(f.id)) };
};
async function run(bp: Blueprint, answers: string[]) {
  const s = scriptedIO(answers);
  const result = await runInterview(bp, s.io, s.store, policy);
  return { ...s, result };
}

afterEach(() => vi.unstubAllGlobals());

describe('whole sample form', () => {
  it('fills everything, leaves the insurance unticked and logs the Cedar deny', async () => {
    const r = await run(sample(), HAPPY_ANSWERS);
    expect(r.left()).toBe(0);
    expect(r.values).toEqual({
      name: 'Shanta Devi',
      ppo: '123456789012',
      account: '501002345678',
      aadhaar: DEMO_AADHAAR,
      dob: '05/03/1952',
      mobile: '9000012345',
      address: '12 Lake View Road, Mysuru 570001',
      decl_alive: TICK,
      decl_employment: TICK,
    });
    expect(r.result.outcomes).toMatchObject({
      health_shield: 'skipped', passbook: 'refused', sms: 'skipped', email: 'skipped', signature: 'signature',
    });
    expect(r.decisions).toContainEqual(expect.objectContaining({ fieldId: 'health_shield', allowed: false }));
    // The decision log is shown on screen and must not carry answers.
    expect(JSON.stringify(r.decisions)).not.toContain('Shanta');
  });

  it('makes no network request while interviewing or laying out the page', async () => {
    const blocked = vi.fn(() => { throw new Error('network used'); });
    for (const name of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource']) vi.stubGlobal(name, blocked);
    vi.stubGlobal('navigator', { sendBeacon: blocked });

    const bp = sample();
    const r = await run(bp, HAPPY_ANSWERS);
    const marks = layoutMarks(bp.fields, r.values, bp.page, (t, px) => t.length * px * 0.55);

    expect(marks.length).toBeGreaterThan(0);
    expect(blocked).not.toHaveBeenCalled();
  });
});

describe('trap box', () => {
  const bp = () => only('health_shield');

  it('is warned about before it is asked', async () => {
    const r = await run(bp(), ['skip']);
    const warning = r.said.findIndex((s) => s.startsWith('Stop. Optional insurance'));
    const question = r.said.findIndex((s) => s.startsWith('Do you want to buy'));
    expect(warning).toBeGreaterThanOrEqual(0);
    expect(warning).toBeLessThan(question);
    expect(r.values).toEqual({});
  });

  it('needs a second yes', async () => {
    const r = await run(bp(), ['yes', 'no']);
    expect(r.values).toEqual({});
    expect(r.said.join(' ')).toContain('pay 1499 rupees');
  });

  it('is ticked only after two clear yeses', async () => {
    expect((await run(bp(), ['yes', 'yes'])).values).toEqual({ health_shield: TICK });
  });

  it('is left alone when the answer is never clear', async () => {
    const r = await run(bp(), ['', 'thank you', 'maybe']);
    expect(r.values).toEqual({});
    expect(r.result.outcomes.health_shield).toBe('skipped');
  });
});

describe('refusals and recovery', () => {
  it('does not ask about a line it could not read', async () => {
    const r = await run(only('passbook'), []);
    expect(r.said.join(' ')).toContain('cannot read this line clearly');
    expect(r.values).toEqual({});
  });

  it('ticks nothing when the trap audit failed', async () => {
    const r = await run({ ...only('decl_alive', 'health_shield'), auditStatus: 'failed' }, []);
    expect(r.values).toEqual({});
    expect(r.result.outcomes).toEqual({ decl_alive: 'refused', health_shield: 'refused' });
  });

  it('asks again when the value is read back wrong', async () => {
    const r = await run(only('name'), [
      'Santa Davy', 'no',
      'S for sun, H for house, A for apple, N for Nagpur, T for tiger, A for apple.',
      'D for dog, E for elephant, V for van, I for India', 'yes',
    ]);
    expect(r.values).toEqual({ name: 'Shanta Devi' });
  });

  it('rejects an Aadhaar number with one wrong digit', async () => {
    const r = await run(only('aadhaar'), ['0123', '4567', '8904', '0123', '4567', '8906', 'yes']);
    expect(r.said.join(' ')).toContain('does not pass its check');
    expect(r.values).toEqual({ aadhaar: DEMO_AADHAAR });
  });

  it('accepts all twelve Aadhaar digits typed at once', async () => {
    expect((await run(only('aadhaar'), [DEMO_AADHAAR, 'yes'])).values).toEqual({ aadhaar: DEMO_AADHAAR });
  });

  it('gives up after three bad answers without guessing', async () => {
    const r = await run(only('mobile'), ['123', 'hello', '']);
    expect(r.values).toEqual({});
    expect(r.said.join(' ')).toContain('fill it by hand');
  });

  it('"repeat" re-asks without using a try, "stop" ends the interview', async () => {
    const r = await run(only('mobile', 'name'), ['repeat', 'repeat', 'repeat', 'repeat', 'stop']);
    expect(r.result.stopped).toBe(true);
    expect(r.values).toEqual({});
  });
});

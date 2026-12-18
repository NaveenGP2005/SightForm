import * as cedar from '@cedar-policy/cedar-wasm/nodejs';
import { describe, expect, it } from 'vitest';
import { policiesById } from '../src/policy/cedar';
import type { PolicyContext } from '../src/policy/types';
import { field, policy, policyText, read } from './helpers';

const yes: PolicyContext = { userConfirmed: true, warningHeard: true, auditOk: true };
const box = (over = {}) => field({ kind: 'checkbox', ...over });
const trap = box({ required: false, optional: true, trapFlag: true });

describe('Cedar rules', () => {
  it('pass Cedar validation against the schema', () => {
    const answer = cedar.validate({
      validationSettings: { mode: 'strict' },
      schema: read('../../policies/schema.cedarschema'),
      policies: { staticPolicies: policiesById(cedar, policyText) },
    });
    expect(answer).toMatchObject({ type: 'success', validationErrors: [], validationWarnings: [] });
  });

  it('never lets the app itself fill or tick, even with everything confirmed', () => {
    for (const action of ['fill', 'tick']) {
      const answer = cedar.isAuthorized({
        principal: { type: 'Agent', id: 'sightform' },
        action: { type: 'Action', id: action },
        resource: { type: 'Field', id: 'f' },
        context: { userConfirmed: true, warningHeard: true },
        policies: { staticPolicies: policiesById(cedar, policyText) },
        entities: [{
          uid: { type: 'Field', id: 'f' },
          attrs: { kind: 'text', required: true, optional: false, ocrConfidence: 99, trapFlag: false, auditOk: true },
          parents: [],
        }],
      });
      expect(answer).toMatchObject({ type: 'success', response: { decision: 'deny', diagnostics: { errors: [] } } });
    }
  });

  it('allows a confirmed value, required or optional', () => {
    expect(policy(field(), 'fill', yes)).toEqual({ allowed: true });
    expect(policy(field({ required: false, optional: true }), 'fill', yes)).toEqual({ allowed: true });
  });

  it('allows a confirmed tick', () => {
    expect(policy(box(), 'tick', yes)).toEqual({ allowed: true });
    expect(policy(box({ required: false, optional: true }), 'tick', yes)).toEqual({ allowed: true });
  });

  it('refuses anything not confirmed, even a required declaration', () => {
    const no = { ...yes, userConfirmed: false };
    expect(policy(field(), 'fill', no)).toEqual({ allowed: false, reason: 'not_confirmed' });
    expect(policy(box(), 'tick', no)).toEqual({ allowed: false, reason: 'not_confirmed' });
    expect(policy(box({ optional: true, required: false }), 'tick', no)).toEqual({ allowed: false, reason: 'not_confirmed' });
  });

  it('refuses low OCR confidence even when confirmed', () => {
    expect(policy(field({ ocrConfidence: 84.9 }), 'fill', yes)).toEqual({ allowed: false, reason: 'deny_low_confidence' });
    expect(policy(box({ ocrConfidence: 10 }), 'tick', yes)).toEqual({ allowed: false, reason: 'deny_low_confidence' });
    expect(policy(field({ ocrConfidence: 85 }), 'fill', yes)).toEqual({ allowed: true });
  });

  it('never writes in a signature box', () => {
    expect(policy(field({ kind: 'signature' }), 'fill', yes)).toEqual({ allowed: false, reason: 'deny_signature' });
  });

  it('refuses every tick when the trap audit failed, but still fills text', () => {
    const failed = { ...yes, auditOk: false };
    expect(policy(box(), 'tick', failed)).toEqual({ allowed: false, reason: 'deny_audit_failed' });
    expect(policy(field(), 'fill', failed)).toEqual({ allowed: true });
  });

  it('ticks a trap box only after the warning and a yes', () => {
    expect(policy(trap, 'tick', yes)).toEqual({ allowed: true });
    expect(policy(trap, 'tick', { ...yes, warningHeard: false })).toEqual({ allowed: false, reason: 'deny_trap_unwarned' });
    expect(policy(trap, 'tick', { ...yes, userConfirmed: false })).toEqual({ allowed: false, reason: 'not_confirmed' });
  });
});

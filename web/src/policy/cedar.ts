import type { AuthorizationCall, AuthorizationAnswer, PolicySetTextToPartsAnswer } from '@cedar-policy/cedar-wasm';
import type { DenyReason, PolicyCheck } from './types';

/** The two Cedar calls we need. The browser and the tests load different builds. */
export type CedarEngine = {
  isAuthorized(call: AuthorizationCall): AuthorizationAnswer;
  policySetTextToParts(text: string): PolicySetTextToPartsAnswer;
};

// Most important reason first, when several forbids apply at once.
const REASONS: DenyReason[] = ['deny_signature', 'deny_low_confidence', 'deny_audit_failed', 'deny_trap_unwarned'];

/** Name each policy by its @id so a deny can be explained out loud. */
export function policiesById(engine: CedarEngine, text: string): Record<string, string> {
  const parts = engine.policySetTextToParts(text);
  if (parts.type !== 'success') throw new Error('The safety rules could not be read.');
  return Object.fromEntries(
    parts.policies.map((policy) => {
      const id = /@id\("([^"]+)"\)/.exec(policy)?.[1];
      if (!id) throw new Error('Every safety rule needs an @id.');
      return [id, policy];
    }),
  );
}

export function createPolicyCheck(engine: CedarEngine, policyText: string): PolicyCheck {
  const staticPolicies = policiesById(engine, policyText);

  return (field, action, context) => {
    const resource = { type: 'Field', id: field.id };
    const answer = engine.isAuthorized({
      principal: { type: 'User', id: 'owner' },
      action: { type: 'Action', id: action },
      resource,
      context: { userConfirmed: context.userConfirmed, warningHeard: context.warningHeard },
      policies: { staticPolicies },
      entities: [
        {
          uid: resource,
          attrs: {
            kind: field.kind,
            required: field.required,
            optional: field.optional,
            ocrConfidence: Math.floor(field.ocrConfidence),
            trapFlag: field.trapFlag,
            auditOk: context.auditOk,
          },
          parents: [],
        },
      ],
    });

    // Anything unexpected is a refusal.
    if (answer.type !== 'success' || answer.response.diagnostics.errors.length) {
      return { allowed: false, reason: 'not_confirmed' };
    }
    const { decision, diagnostics } = answer.response;
    if (decision === 'allow') return { allowed: true };
    const reason = REASONS.find((r) => diagnostics.reason.includes(r)) ?? 'not_confirmed';
    return { allowed: false, reason };
  };
}

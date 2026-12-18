import type { Field } from '../types';

export type Action = 'fill' | 'tick';
export type DenyReason =
  | 'deny_low_confidence'
  | 'deny_audit_failed'
  | 'deny_trap_unwarned'
  | 'deny_signature'
  | 'not_confirmed';

export type Decision = { allowed: true } | { allowed: false; reason: DenyReason };

export type PolicyContext = { userConfirmed: boolean; warningHeard: boolean; auditOk: boolean };
export type PolicyCheck = (field: Field, action: Action, context: PolicyContext) => Decision;

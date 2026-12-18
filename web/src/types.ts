/** Data contracts shared by the app and (from Phase 3) the backend. See CLAUDE.md §4. */

/** Normalised 0..1 in page space. */
export type Box = { x: number; y: number; w: number; h: number };

export type PiiCategory =
  | 'name' | 'dob' | 'aadhaar' | 'pan' | 'phone' | 'address' | 'bank' | 'medical' | 'other';

export type Lang = 'en-IN' | 'hi-IN';

export type Field = {
  id: string;
  labelEn: string;
  kind: 'text' | 'date' | 'checkbox' | 'number' | 'signature';
  box: Box;
  labelBox: Box;
  required: boolean;
  optional: boolean;
  ocrConfidence: number;
  trapFlag: boolean;
  piiCategory?: PiiCategory;
  questions: { 'en-IN': string; 'hi-IN': string; 'kn-IN'?: string };
  audio?: { 'en-IN'?: string; 'hi-IN'?: string };
  validation?: { regex?: string; length?: number };
};

export type Clause = {
  id: string;
  text: string;
  box: Box;
  linkedFieldIds: string[];
  trap: boolean;
  trapType?: 'paid_addon' | 'liability_waiver' | 'data_sharing' | 'auto_renewal' | 'other';
  costInr?: number;
  explanation: { 'en-IN': string; 'hi-IN': string };
  audio?: { 'en-IN'?: string; 'hi-IN'?: string };
  required: boolean;
};

export type Blueprint = {
  layoutId: string;
  formTitle: string;
  page: { widthPx: number; heightPx: number };
  templateSignature: string;
  /** PLAN.md §3 #7: if the trap audit failed, no box may be ticked. */
  auditStatus: 'ok' | 'failed';
  fields: Field[];
  clauses: Clause[];
  signatureBoxes: Box[];
  createdAt: string;
};

import init, { isAuthorized, policySetTextToParts } from '@cedar-policy/cedar-wasm/web';
import wasmUrl from '@cedar-policy/cedar-wasm/web/cedar_wasm_bg.wasm?url';
import policyText from '../../../policies/fill.cedar?raw';
import { createPolicyCheck } from './cedar';
import type { PolicyCheck } from './types';

/** Loads Cedar (WebAssembly) once. Call before sealing the network. */
export async function loadPolicy(): Promise<PolicyCheck> {
  await init({ module_or_path: wasmUrl });
  return createPolicyCheck({ isAuthorized, policySetTextToParts }, policyText);
}

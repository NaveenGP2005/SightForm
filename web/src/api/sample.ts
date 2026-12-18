/** The only folder allowed to use the network (see eslint.config.js). */
import type { Blueprint } from '../types';

export type Precache = { version: string; core: string[]; models: Record<string, string[]> };

async function get(path: string): Promise<Response> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Could not load ${path} (${response.status})`);
  return response;
}

/** Phase 1 fixture: the sample form's blank image and hand-checked blueprint. */
export async function loadSampleForm(): Promise<{ blueprint: Blueprint; image: Blob }> {
  const [blueprint, image] = await Promise.all([
    get('/sample/blueprint.json').then((r) => r.json() as Promise<Blueprint>),
    get('/sample/form.png').then((r) => r.blob()),
  ]);
  return { blueprint, image };
}

/** Written by the build: every file needed to run offline. */
export const loadPrecacheList = (): Promise<Precache> => get('/precache.json').then((r) => r.json() as Promise<Precache>);

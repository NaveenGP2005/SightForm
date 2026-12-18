/** Everything that has to be in place before the network is sealed. */
import { loadPrecacheList } from '../api/sample';
import { offlineSupported, startOfflineWorker, swPrecache, swUnseal } from '../seal/worker-client';

export async function cacheForOffline(model: string | null, onProgress: (percent: number) => void) {
  if (!offlineSupported()) return; // development server
  await startOfflineWorker();
  await swUnseal();
  const list = await loadPrecacheList();
  const files = [...list.core, ...(model ? (list.models[model] ?? []) : [])];
  if (model && !list.models[model]) throw new Error('Speech model is missing. Run "npm run assets" and rebuild.');
  await swPrecache(list.version, files, (done, total) => onProgress(Math.round((done / total) * 100)));
}

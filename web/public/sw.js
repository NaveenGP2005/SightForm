/*
 * Offline cache and network seal.
 * While sealed, only what was cached beforehand is served and nothing reaches the network.
 */
const PREFIX = 'sightform-v-';
const STATE = 'sightform-state';

let sealed; // remembered in the Cache API, because the browser may restart this worker
let blocked = 0;

async function isSealed() {
  if (sealed === undefined) sealed = !!(await (await caches.open(STATE)).match('/__sealed'));
  return sealed;
}

async function setSealed(value) {
  sealed = value;
  blocked = 0;
  const state = await caches.open(STATE);
  if (value) await state.put('/__sealed', new Response('1'));
  else await state.delete('/__sealed');
}

async function precache(version, files, port) {
  const cache = await caches.open(PREFIX + version);
  let done = 0;
  for (const file of files) {
    if (!(await cache.match(file))) {
      const response = await fetch(file, { cache: 'reload' });
      if (!response.ok) throw new Error(`${response.status} for ${file}`);
      await cache.put(file, response);
    }
    port.postMessage({ type: 'progress', done: ++done, total: files.length });
  }
  for (const key of await caches.keys()) {
    if (key.startsWith(PREFIX) && key !== PREFIX + version) await caches.delete(key);
  }
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('message', (event) => {
  const port = event.ports[0];
  const { type, version, files } = event.data ?? {};
  event.waitUntil(
    (async () => {
      if (type === 'claim') await self.clients.claim();
      if (type === 'precache') await precache(version, files, port);
      if (type === 'seal') await setSealed(true);
      if (type === 'unseal') await setSealed(false);
      port?.postMessage({ type: 'done', sealed: await isSealed(), blocked });
    })().catch((error) => port?.postMessage({ type: 'error', message: String(error) })),
  );
});

async function handle(request) {
  const url = new URL(request.url);
  const key = request.mode === 'navigate' ? '/index.html' : url.pathname;
  const cached = () => caches.match(key, { ignoreVary: true });

  if (await isSealed()) {
    const hit = url.origin === self.location.origin && request.method === 'GET' ? await cached() : undefined;
    if (hit) return hit;
    blocked++;
    return new Response('Blocked: the app is sealed while you are filling the form.', { status: 503 });
  }

  // Get the newest page and file list when online; everything else is fine from cache.
  if (key === '/index.html' || key === '/precache.json') {
    return fetch(request).catch(async () => (await cached()) ?? Response.error());
  }
  return (await cached()) ?? fetch(request);
}

self.addEventListener('fetch', (event) => event.respondWith(handle(event.request)));

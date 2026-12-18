/**
 * Second lock, inside the page and the speech worker: after seal() every network
 * API throws. (A service worker can't see WebSockets, so this is needed too.)
 */
export type Guard = { seal(): void; unseal(): void; attempts(): number };

const LOCAL = /^(blob|data):/;

export function createGuard(scope: Record<string, any>): Guard { // eslint-disable-line @typescript-eslint/no-explicit-any
  let sealed = false;
  let attempts = 0;
  const check = (url: unknown) => {
    if (!sealed || LOCAL.test(String(url))) return;
    attempts++;
    throw new Error('Network is sealed while the form is being filled.');
  };

  const realFetch = scope.fetch;
  if (realFetch) {
    scope.fetch = (input: unknown, init?: unknown) => {
      try {
        check((input as { url?: string })?.url ?? input);
      } catch (error) {
        return Promise.reject(error);
      }
      return realFetch.call(scope, input, init);
    };
  }

  for (const name of ['WebSocket', 'EventSource']) {
    const Real = scope[name];
    if (!Real) continue;
    scope[name] = class extends Real {
      constructor(url: unknown, ...rest: unknown[]) {
        check(url);
        super(url, ...rest);
      }
    };
  }

  const xhr = scope.XMLHttpRequest?.prototype;
  if (xhr) {
    const open = xhr.open;
    xhr.open = function (method: string, url: unknown, ...rest: unknown[]) {
      check(url);
      return open.call(this, method, url, ...rest);
    };
  }

  const nav = scope.navigator;
  const beacon = nav?.sendBeacon;
  if (beacon) {
    nav.sendBeacon = (url: unknown, data?: unknown) => {
      check(url);
      return beacon.call(nav, url, data);
    };
  }

  return {
    seal: () => { sealed = true; attempts = 0; },
    unseal: () => { sealed = false; },
    attempts: () => attempts,
  };
}

/// <reference lib="webworker" />
/**
 * Card service worker (plan §20 `sw.ts`, §23.3): caches the APP SHELL only.
 *  - Navigations: network first, falling back to the cached shell, so a saved card opens offline.
 *  - Hashed build assets (/assets/*): cache first (their names change with every build).
 *  - API calls are never intercepted: card data is cached by the page under sha256(token), and
 *    history, rewards, consent and join requests stay online-only.
 */
export {};
const sw = globalThis as unknown as ServiceWorkerGlobalScope;

const SHELL = 'lp-shell-v1';
const KEEP = new Set([SHELL, 'lp-cards-v1']);

sw.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((c) => c.addAll(['/', '/manifest.webmanifest']))
      .then(() => sw.skipWaiting()),
  );
});

sw.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !KEEP.has(k)).map((k) => caches.delete(k))))
      .then(() => sw.clients.claim()),
  );
});

sw.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== sw.location.origin || url.pathname.startsWith('/api/')) return;

  if (req.mode === 'navigate') {
    // The shell is the same document for every path (/, /c/…, /j/…); never cache the card URL itself.
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            void caches.open(SHELL).then((c) => c.put('/', copy));
          }
          return res;
        })
        .catch(async () => (await caches.match('/')) ?? Response.error()),
    );
    return;
  }

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ??
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              void caches.open(SHELL).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
  }
});

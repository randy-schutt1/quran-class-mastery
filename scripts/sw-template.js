/* Offline shell for Quran Class Mastery. Generated at build time: the file
   list and version below are filled in by scripts/build-sw.mjs.

   What it caches: the exported app shell only (HTML, scripts, styles, the
   local Arabic font, icons). Course content, progress and library files live
   in IndexedDB and never pass through this cache. Nothing from another origin
   and nothing under /__local/ is ever cached. */

const VERSION = '__VERSION__';
const PRECACHE = __FILES__;
const CACHE = `qcm-shell-${VERSION}`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(PRECACHE.map((url) => new Request(url, { cache: 'reload' })))),
  );
  // No skipWaiting here: an open study session keeps the version it started
  // with until the learner chooses to update.
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith('qcm-shell-') && k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' && req.method !== 'HEAD') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/__local/') || url.pathname === '/sw.js') return;

  // The router probes a route with HEAD before navigating to it. Answer from
  // the cached page so in-app navigation also works with no network.
  if (req.method === 'HEAD') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        const dir = url.pathname.endsWith('/') ? url.pathname : `${url.pathname}/`;
        const page = (await cache.match(`${dir}index.html`)) || (await cache.match(url.pathname));
        if (page) return new Response(null, { status: 200, headers: page.headers });
        try {
          return await fetch(req);
        } catch {
          return new Response(null, { status: 504, statusText: 'Offline' });
        }
      })(),
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      if (req.mode === 'navigate') {
        const dir = url.pathname.endsWith('/') ? url.pathname : `${url.pathname}/`;
        const page = (await cache.match(`${dir}index.html`)) || (await cache.match(url.pathname));
        if (page) return page;
        try {
          return await fetch(req);
        } catch {
          return (await cache.match('/404.html')) || (await cache.match('/index.html')) || Response.error();
        }
      }
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      try {
        return await fetch(req);
      } catch {
        return Response.error();
      }
    })(),
  );
});

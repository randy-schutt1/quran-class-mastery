/* Retires the offline shell that Quran Class Mastery 0.4.0 to 0.5.0 installed.

   Those versions kept the whole app in this browser and served it from there.
   The app is now loaded from the server every time, so this file is all that
   is left of the service worker: a browser that still has the old one fetches
   this as its update, and this one removes the stored shell and then itself.
   A browser that never had the old one never asks for this file.

   It takes over exactly as an update did before, so nothing is interrupted:
   when the learner taps "Update now" in the old copy, or once every open copy
   has been closed. It has no fetch listener: from then on every request goes
   to the server. Course content, progress and library files live in IndexedDB
   and are not touched.

   Keep this file, served "no-cache" (vercel.json), for as long as a browser
   might still hold the old shell. scripts/build-app.mjs copies it to out/sw.js. */

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith('qcm-shell-')).map((k) => caches.delete(k)));
      await self.registration.unregister();
    })(),
  );
});

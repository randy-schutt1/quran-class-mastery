/* Retires the offline shell that Quran Class Mastery kept up to 0.5.0.

   Those versions kept the whole app in this browser and served it from there.
   The app is now loaded from the server every time, so this file is all that
   is left of the service worker: a browser that still has the old one fetches
   this as its update, and this one removes the stored shell and then itself.
   A browser that never had the old one never asks for this file.

   It takes over at once, without being asked. Up to 0.8.0 it waited, as an
   update did in the old copy: for a tap on "Update now", or for every open
   copy to be closed. An app on a phone's Home Screen is hardly ever closed,
   and the owner's stayed on 0.5.0 a day after four newer versions were
   published. Now the first time an old copy is loaded it finds this file,
   this takes control, and the old copy, which has always loaded itself again
   when a new worker takes control, comes back from the server as the current
   version. A browser in which the earlier form of this file is still waiting
   gets this one as its update the same way.

   It has no fetch listener: from the moment it takes control every request
   goes to the server. Course content, progress and library files live in
   IndexedDB and are not touched.

   Keep this file, served "no-cache" (vercel.json), for as long as a browser
   might still hold the old shell. scripts/build-app.mjs copies it to out/sw.js. */

self.addEventListener('install', () => {
  void self.skipWaiting();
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

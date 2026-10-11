#!/usr/bin/env node
// Checks, in a real browser, what the test suite cannot: real builds replacing
// one another under an open copy of the app.
//
//  1. A browser that holds the offline shell of 0.5.0, with a course and some
//     answers, moves to this version by itself the first time it is loaded
//     again, with nothing tapped. The shell and its service worker must go,
//     the course and every answer must stay, and the page must never come up
//     blank. Also from a browser in which the retiring worker of 0.6.0 to
//     0.8.0 is already waiting for a tap on "Update now", as it was on the
//     owner's phone.
//  2. A newer build of this version, published while the app is open, arrives
//     by itself when the app comes to the front.
//
//   node scripts/check-updates.mjs <old-export> <first-export> <second-export> [webkit|chromium]
//
// <old-export> is the `out` folder of a build of 0.5.0 (commit 8fb5030). The
// other two are two builds of this version: run `npm run build` twice and copy
// `out` aside each time. The script serves them itself on port 3058 and
// "publishes" by changing which one it serves. Every request to another
// address is cut off and reported, so it cannot reach any database.

import { chromium, devices, webkit } from '@playwright/test';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';

const [oldDir, firstDir, secondDir] = process.argv.slice(2, 5).map((p) => resolve(p ?? ''));
const engine = process.argv[5] ?? 'webkit';
for (const dir of [oldDir, firstDir, secondDir]) {
  if (!existsSync(join(dir, 'index.html'))) {
    console.error('Usage: node scripts/check-updates.mjs <old-export> <first-export> <second-export> [webkit|chromium]');
    process.exit(2);
  }
}
const APP = 'http://localhost:3058';

// The retiring worker as 0.6.0 to 0.8.0 published it. It waited for "Update now" or for every copy to be closed.
const EARLIER_WORKER = `self.addEventListener('message', (event) => {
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
`;

// ---- the server: a static export, the way the host serves it
let published = oldDir;
/** When set, what the server sends as /sw.js instead of the published build's own. */
let worker = null;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };
const isFile = (path) => existsSync(path) && statSync(path).isFile();
const server = createServer((request, response) => {
  const path = normalize(decodeURIComponent(new URL(request.url, APP).pathname));
  const candidates = path.endsWith('/') ? [join(published, path, 'index.html')] : [join(published, path), join(published, path, 'index.html')];
  let file = candidates.find(isFile);
  let status = 200;
  if (!file) {
    file = join(published, '404.html');
    status = 404;
  }
  const headers = { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': status === 200 && path.startsWith('/_next/static/') ? 'public, max-age=31536000, immutable' : 'no-cache' };
  response.writeHead(status, headers);
  response.end(request.method === 'HEAD' ? undefined : path === '/sw.js' && worker !== null ? worker : readFileSync(file));
});
await new Promise((ready) => server.listen(3058, '127.0.0.1', ready));

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};
const browser = await (engine === 'chromium' ? chromium : webkit).launch();

/** A phone that has 0.5.0 installed, with the built-in course and one card answered. */
async function device(label) {
  published = oldDir;
  worker = null;
  const context = await browser.newContext({ ...devices['iPhone 14'], timezoneId: 'America/New_York', locale: 'en-US' });
  const strays = [];
  await context.route((url) => url.origin !== APP, (route) => {
    strays.push(route.request().url());
    return route.abort();
  });
  const d = { label, context, strays, page: await context.newPage() };
  d.page.setDefaultTimeout(15_000);
  d.count = (store) =>
    d.page.evaluate(
      (s) =>
        new Promise((done, fail) => {
          const open = indexedDB.open('quran-class-mastery');
          open.onerror = () => fail(open.error);
          open.onsuccess = () => {
            const request = open.result.transaction(s).objectStore(s).count();
            request.onsuccess = () => {
              done(request.result);
              open.result.close();
            };
            request.onerror = () => fail(request.error);
          };
        }),
      store,
    );
  d.data = async () => `${await d.count('vocab')} words, ${await d.count('events')} events, ${await d.count('schedules')} schedules, ${await d.count('sessions')} sessions`;
  d.kept = () => d.page.evaluate(async () => `${(await navigator.serviceWorker.getRegistrations()).length} service workers, ${(await caches.keys()).filter((k) => k.startsWith('qcm-shell-')).length} shells`).catch(() => 'unreadable');
  d.controlled = () => d.page.evaluate(() => !!navigator.serviceWorker.controller).catch(() => false);
  // Which build the page is running: every script it loaded exists in that export.
  d.runs = async (dir) => {
    const scripts = await d.page.evaluate(() => [...document.scripts].map((s) => (s.src ? new URL(s.src).pathname : '')).filter((p) => p.startsWith('/_next/'))).catch(() => []);
    return scripts.length > 0 && scripts.every((p) => isFile(join(dir, p)));
  };
  d.shows = (text) => d.page.getByText(text).first().isVisible().catch(() => false);
  d.notBlank = async () => ((await d.page.locator('main').innerText().catch(() => '')).trim().length > 20);
  d.until = async (test, ms = 20_000) => {
    for (const end = Date.now() + ms; Date.now() < end; ) {
      if (await test()) return true;
      await d.page.waitForTimeout(250);
    }
    return false;
  };
  d.toFront = () => d.page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange'))).catch(() => undefined);
  let loads = 0;
  d.watchLoads = () => {
    loads = 0;
    d.page.on('load', () => (loads += 1));
  };
  d.loads = () => loads;

  await d.page.goto(`${APP}/`);
  await d.page.getByRole('button', { name: 'Skip and use the defaults' }).click();
  await d.page.getByRole('button', { name: /Start today/ }).click();
  // Read the new words, then turn one card over and grade it. Each step looks again, because the
  // screen changes underneath it.
  const visible = (name) => d.page.getByRole('button', { name, exact: true }).isVisible().catch(() => false);
  const tap = (name) => d.page.getByRole('button', { name, exact: true }).click({ timeout: 2_000 }).then(() => true, () => false);
  const card = d.page.getByRole('button', { name: /^Flip card/ });
  for (let i = 0, graded = false; i < 200 && !graded; i += 1) {
    if (await visible('I have read it')) await tap('I have read it');
    else if (await visible('Good')) graded = await tap('Good');
    else if (await card.isVisible().catch(() => false)) await card.click({ timeout: 2_000 }).catch(() => undefined);
    else if (await visible('Show answer')) await tap('Show answer');
    await d.page.waitForTimeout(150);
  }
  await d.until(async () => (await d.count('events')) > 0);
  await d.until(async () => (await d.controlled()) && (await d.kept()) === '1 service workers, 1 shells');
  check(`${label}: 0.5.0 is installed, with its offline shell, the course and an answer`, (await d.runs(oldDir)) && (await d.kept()) === '1 service workers, 1 shells' && (await d.count('events')) > 0, `${await d.kept()}; ${await d.data()}`);
  return d;
}

/** What must be true once a phone has moved to this version, and what must happen next. */
async function arrived(d, before) {
  const { label } = d;
  check(`${label}: this version is running and the page is not blank`, (await d.until(() => d.runs(firstDir))) && (await d.until(d.notBlank)));
  check(`${label}: the offline shell and its service worker are gone`, await d.until(async () => (await d.kept()) === '0 service workers, 0 shells'), await d.kept());
  check(`${label}: the course and every answer are as they were`, (await d.data()) === before, await d.data());
  await d.page.waitForTimeout(2_000);
  d.watchLoads();
  await d.toFront();
  await d.page.waitForTimeout(2_500);
  check(`${label}: it does not load itself again`, d.loads() === 0 && (await d.until(d.notBlank)));
  // Leave any session screen, so that nothing holds the next build back.
  await d.page.goto(`${APP}/`);
  await d.page.waitForTimeout(1_500);
  published = secondDir;
  await d.toFront();
  check(`${label}: the next build then arrives by itself, without closing`, (await d.until(() => d.runs(secondDir))) && (await d.until(d.notBlank)));
  check(`${label}: and still nothing is kept, with the course and answers as they were`, (await d.kept()) === '0 service workers, 0 shells' && (await d.data()) === before, `${await d.kept()}; ${await d.data()}`);
  check(`${label}: no other address was tried`, d.strays.length === 0, d.strays.slice(0, 3).join(' '));
  await d.context.close();
}

try {
  // On Today when the app is loaded again: nothing is tapped.
  let d = await device('Loaded again, on Today');
  await d.page.goto(`${APP}/`);
  let before = await d.data();
  // A browser looks for a newer worker a moment after each page load. Let that look finish before anything is published.
  await d.page.waitForTimeout(4_000);
  published = firstDir;
  d.watchLoads();
  await d.toFront();
  await d.page.waitForTimeout(2_500);
  check(`${d.label}: coming to the front changes nothing in 0.5.0, as before`, d.loads() === 0 && (await d.runs(oldDir)));
  await d.page.reload();
  await arrived(d, before);

  // In a session when the app is loaded again: the same card is on screen afterwards.
  d = await device('Loaded again, in a session');
  before = await d.data();
  published = firstDir;
  await d.page.reload();
  check(`${d.label}: after the move the same session is on screen`, (await d.until(() => d.runs(firstDir))) && (await d.until(() => d.shows(/^Card \d+ of \d+/))));
  await arrived(d, before);

  // The owner's phone on 2026-10-11: the retiring worker of 0.6.0 to 0.8.0 is waiting, and "Update now" was never tapped.
  d = await device('The earlier worker was waiting');
  await d.page.goto(`${APP}/`);
  before = await d.data();
  published = firstDir;
  worker = EARLIER_WORKER;
  await d.page.reload();
  check(`${d.label}: 0.5.0 still shows a whole page and only offers the update`, (await d.until(() => d.shows('An app update is ready'))) && (await d.until(d.notBlank)) && (await d.runs(oldDir)));
  await d.page.waitForTimeout(2_500);
  check(`${d.label}: and it stays on 0.5.0 for as long as nothing is tapped`, (await d.runs(oldDir)) && (await d.kept()) === '1 service workers, 1 shells', await d.kept());
  worker = null;
  await d.page.reload();
  await arrived(d, before);

  // The earlier worker waiting, and the app closed and opened again instead.
  d = await device('The earlier worker was waiting, then closed and opened again');
  await d.page.goto(`${APP}/`);
  before = await d.data();
  published = firstDir;
  worker = EARLIER_WORKER;
  await d.page.reload();
  check(`${d.label}: loaded again, 0.5.0 still shows a whole page`, (await d.until(() => d.shows('An app update is ready'))) && (await d.until(d.notBlank)));
  worker = null;
  await d.page.close();
  d.page = await d.context.newPage();
  d.page.setDefaultTimeout(15_000);
  await d.page.goto(`${APP}/`);
  await arrived(d, before);
} finally {
  await browser.close();
  server.close();
}
console.log(failed ? `${failed} FAILED` : `all passed in ${engine}`);
process.exit(failed ? 1 : 0);

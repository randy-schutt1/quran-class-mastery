import { expect, test, type Page } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { count, finishSession, readNewWords, setUp, shot } from './helpers';

// Runs against the production build on localhost, which browsers treat as a
// secure context, so the real service worker is registered and used.

async function waitForShell(page: Page): Promise<void> {
  await page.waitForFunction(async () => {
    if (!('serviceWorker' in navigator)) return false;
    const reg = await navigator.serviceWorker.getRegistration();
    return !!reg?.active && !!navigator.serviceWorker.controller;
  }, undefined, { timeout: 30_000 });
}

test('the installed shell and the imported course work with no network, across reloads and a restart', async ({ page, context }, info) => {
  await setUp(page);
  await waitForShell(page);
  const cached = await page.evaluate(async () => {
    const names = (await caches.keys()).filter((k) => k.startsWith('qcm-shell-'));
    const keys = await (await caches.open(names[0])).keys();
    return { caches: names.length, files: keys.length, privatePaths: keys.filter((r) => r.url.includes('/__local/')).length };
  });
  expect(cached.caches).toBe(1);
  expect(cached.files).toBeGreaterThan(50);
  expect(cached.privatePaths).toBe(0);

  await context.setOffline(true);
  // Requests the page itself cancels (the router aborts its own route probes)
  // are not network failures and are left out.
  const failed: string[] = [];
  page.on('requestfailed', (r) => {
    // Chromium reports these as ERR_ABORTED, WebKit as "cancelled".
    if (!['net::ERR_ABORTED', 'cancelled'].includes(r.failure()?.errorText ?? '')) failed.push(`${r.method()} ${r.url()} ${r.failure()?.errorText}`);
  });

  // Full reload with no network.
  await page.reload();
  await expect(page.getByRole('button', { name: /Start today/ })).toBeVisible();
  await expect(page.getByText('Offline. Study still works and saves on this device.')).toBeVisible();
  await shot(page, info.project.name, '30-offline-today');

  // Move between screens offline.
  const nav = page.getByRole('navigation', { name: 'Main' }).first();
  await nav.getByRole('link', { name: 'Path' }).click();
  await expect(page.getByRole('heading', { name: 'Path', level: 1 })).toBeVisible();
  await nav.getByRole('link', { name: 'Words' }).click();
  await expect(page.getByText('18 of 18 words')).toBeVisible();
  // A direct load of a deep route, offline.
  await page.goto('/progress/');
  await expect(page.getByRole('heading', { name: 'Recall after a gap' })).toBeVisible();
  await page.goto('/word/?id=syn-syn-l02-003');
  await expect(page.locator('h1')).toHaveText('meaning 8');

  // Study offline, reload mid-session, and finish.
  await page.goto('/');
  await page.getByRole('button', { name: /Start today/ }).click();
  const taught = await readNewWords(page);
  await page.getByRole('button', { name: 'Show answer' }).click();
  await page.getByRole('button', { name: 'Good', exact: true }).click();
  await expect.poll(() => count(page, 'events')).toBe(taught + 1);
  await page.reload();
  await expect(page.getByText(/^Card \d+ of \d+/)).toBeVisible();
  expect(await count(page, 'events')).toBe(taught + 1);
  await finishSession(page);
  const events = await count(page, 'events');
  expect(events).toBeGreaterThan(taught + 1);

  // "Restart": a brand new page in the same browser profile, still offline.
  await page.close();
  const again = await context.newPage();
  await again.goto('/');
  await expect(again.getByText('1 day studied')).toBeVisible();
  expect(await count(again, 'events')).toBe(events);
  expect(await count(again, 'vocab')).toBe(18);
  await again.goto('/settings/');
  await expect(again.getByRole('heading', { name: 'Your data' })).toBeVisible();

  // Nothing the app needed failed to load; the only failures allowed are
  // optional probes for the local launcher, which are never cached.
  expect(failed.filter((u) => !u.includes('/__local/') && !u.includes('/build-info.json'))).toEqual([]);

  await context.setOffline(false);
  await again.reload();
  await expect(again.getByText('Offline. Study still works')).toHaveCount(0);
});

test('a shell update during a session waits for the learner and keeps every answer', async ({ page }, info) => {
  const swPath = join(process.cwd(), 'out', 'sw.js');
  const original = readFileSync(swPath, 'utf8');
  try {
    await setUp(page);
    await waitForShell(page);
    await page.getByRole('button', { name: /Start today/ }).click();
    const taught = await readNewWords(page);
    await page.getByRole('button', { name: 'Show answer' }).click();
    await page.getByRole('button', { name: 'Good', exact: true }).click();
    await expect.poll(() => count(page, 'events')).toBe(taught + 1);
    const position = await page.getByText(/^Card \d+ of \d+/).textContent();

    // Publish a new shell version while the session is open.
    writeFileSync(swPath, original.replace(/const VERSION = '([0-9a-f]+)'/, "const VERSION = '$1-next'"));
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.update());
    await expect(page.getByText('An app update is ready. Finish your session first; your answers are already saved.')).toBeVisible({ timeout: 20_000 });
    // It does not reload on its own, and study continues on the old shell.
    await expect(page.getByText(position as string)).toBeVisible();
    await page.getByRole('button', { name: 'Show answer' }).click();
    await page.getByRole('button', { name: 'Good', exact: true }).click();
    await expect.poll(() => count(page, 'events')).toBe(taught + 2);
    await shot(page, info.project.name, '31-update-ready');

    // The learner chooses to update: one reload, same session, nothing lost.
    let loads = 0;
    page.on('load', () => (loads += 1));
    await page.getByRole('button', { name: 'Update now' }).click();
    await expect.poll(() => loads, { timeout: 15_000 }).toBeGreaterThanOrEqual(1);
    await expect(page.getByText(/^Card \d+ of \d+/)).toBeVisible();
    await page.waitForTimeout(2_500);
    expect(loads).toBe(1);
    expect(await count(page, 'events')).toBe(taught + 2);
    await expect(page.getByText('An app update is ready')).toHaveCount(0);
    const shells = await page.evaluate(async () => (await caches.keys()).filter((k) => k.startsWith('qcm-shell-')));
    expect(shells.length).toBe(1);
    expect(shells[0].endsWith('-next')).toBe(true);
    await finishSession(page);
  } finally {
    writeFileSync(swPath, original);
  }
});

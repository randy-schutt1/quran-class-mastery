import { expect, test } from './fixtures';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { bringToFront, count, finishSession, flipCard, keptInBrowser, readNewWords, setUp, shot } from './helpers';

// Nothing of the app is kept in the browser: every opening loads it from the
// server, and a copy that stays open moves to a newer build by itself.
// Runs against the production build on localhost. With E2E_BASE_URL set the
// first test runs against a deployed copy instead.

test('nothing of the app is kept in the browser, and an open copy carries on when the connection drops', async ({ page, context }, info) => {
  await setUp(page);
  expect(await keptInBrowser(page)).toEqual({ workers: 0, shells: 0 });

  // Loaded again from the server: the course and the settings are still there.
  await page.reload();
  await expect(page.getByRole('button', { name: /Start today/ })).toBeVisible();
  expect(await count(page, 'vocab')).toBe(18);
  // Give the app a moment to fetch the session screen ahead of time.
  await page.waitForTimeout(2_500);

  // The connection drops while the app is open.
  await context.setOffline(true);
  await expect(page.getByText('Offline. Keep the app open: study still works and saves on this device.')).toBeVisible();
  await shot(page, info.project.name, '30-offline-today');
  const nav = page.getByRole('navigation', { name: 'Main' }).first();
  await nav.getByRole('link', { name: 'Path' }).click();
  await expect(page.getByRole('heading', { name: 'Path', level: 1 })).toBeVisible();
  await nav.getByRole('link', { name: 'Words', exact: true }).click();
  await expect(page.getByText('18 of 18 words')).toBeVisible();
  await nav.getByRole('link', { name: 'Today' }).click();

  // Study with no connection, start to finish.
  await page.getByRole('button', { name: /Start today/ }).click();
  const taught = await readNewWords(page);
  await flipCard(page).click();
  await page.getByRole('button', { name: 'Good', exact: true }).click();
  await expect.poll(() => count(page, 'events')).toBe(taught + 1);
  await finishSession(page);
  const events = await count(page, 'events');
  expect(events).toBeGreaterThan(taught + 1);

  // Back on the network, loaded again from the server: everything answered is there.
  await context.setOffline(false);
  await expect(page.getByText('Offline. Keep the app open')).toHaveCount(0);
  await page.goto('/');
  await expect(page.getByText('1 day studied')).toBeVisible();
  expect(await count(page, 'events')).toBe(events);
  expect(await keptInBrowser(page)).toEqual({ workers: 0, shells: 0 });
});

test('a newer build reaches an open copy when it comes to the front, once, and never during a session', async ({ page }, info) => {
  test.skip(!!process.env.E2E_BASE_URL, 'Publishes a build by rewriting the served version.json, which only works against the local build.');
  const file = join(process.cwd(), 'out', 'version.json');
  const original = readFileSync(file, 'utf8');
  const publish = (build: string) => writeFileSync(file, JSON.stringify({ build }));
  try {
    await setUp(page);
    let loads = 0;
    page.on('load', () => (loads += 1));

    // Nothing new is published: coming to the front changes nothing.
    await bringToFront(page);
    await page.waitForTimeout(1_500);
    expect(loads).toBe(0);

    // A new build is published while a session is on screen.
    await page.getByRole('button', { name: /Start today/ }).click();
    const taught = await readNewWords(page);
    await flipCard(page).click();
    await page.getByRole('button', { name: 'Good', exact: true }).click();
    await expect.poll(() => count(page, 'events')).toBe(taught + 1);
    const position = await page.getByText(/^Card \d+ of \d+/).textContent();
    publish('a-newer-build');
    await bringToFront(page);
    await page.waitForTimeout(3_000);
    // It does not load itself again, and study continues.
    expect(loads).toBe(0);
    await expect(page.getByText(position as string)).toBeVisible();
    await finishSession(page);
    const events = await count(page, 'events');
    expect(events).toBeGreaterThan(taught + 1);
    expect(loads).toBe(0);

    // The session is left: the page loads itself again, once, with nothing lost.
    await page.getByRole('link', { name: 'Back to Today' }).click();
    await expect.poll(() => loads, { timeout: 15_000 }).toBe(1);
    await expect(page.getByText('1 day studied')).toBeVisible();
    expect(await count(page, 'events')).toBe(events);
    await page.waitForTimeout(3_000);
    expect(loads).toBe(1);
    await shot(page, info.project.name, '31-after-update');

    // Another build is published while typed text is on screen: it waits for that too.
    const nav = page.getByRole('navigation', { name: 'Main' }).first();
    await nav.getByRole('link', { name: 'Words', exact: true }).click();
    await page.getByLabel('Search words, meanings, lessons and your notes').fill('meaning 12');
    await expect(page.getByText('1 of 18 words')).toBeVisible();
    publish('another-build');
    await bringToFront(page);
    await page.waitForTimeout(3_000);
    expect(loads).toBe(1);
    await expect(page.getByLabel('Search words, meanings, lessons and your notes')).toHaveValue('meaning 12');
    // The screen with the typed text is left: the page loads itself again, once.
    await nav.getByRole('link', { name: 'Today' }).click();
    await expect.poll(() => loads, { timeout: 15_000 }).toBe(2);
    await expect(page.getByText('1 day studied')).toBeVisible();
    expect(await count(page, 'events')).toBe(events);
    await page.waitForTimeout(3_000);
    expect(loads).toBe(2);
  } finally {
    writeFileSync(file, original);
  }
});

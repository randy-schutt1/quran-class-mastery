import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { CLOUD_PORT } from './global-setup';
import { collectErrors, count, finishSession, rows, setUp } from './helpers';

// Two devices are two separate browser contexts, each with its own storage.
// The database is the stand-in started by global-setup.ts: the real migration
// behind this project's own approximation of the Supabase API.

const CLOUD = `http://localhost:${CLOUD_PORT}`;

test.skip(!!process.env.E2E_BASE_URL, 'Needs the stand-in database, which only runs with the local build.');

async function device(browser: Browser, baseURL: string | undefined): Promise<{ context: BrowserContext; page: Page; errors: string[] }> {
  const context = await browser.newContext({ baseURL, serviceWorkers: 'allow', timezoneId: 'America/New_York', locale: 'en-US' });
  await context.addInitScript((url) => {
    const w = window as unknown as { __qcmSkipBundledCourse: boolean; __qcmCloud: { url: string; key: string } };
    w.__qcmSkipBundledCourse = true;
    w.__qcmCloud = { url, key: 'test-publishable-key' };
  }, CLOUD);
  const page = await context.newPage();
  const errors = collectErrors(page);
  await setUp(page);
  return { context, page, errors };
}

const cloudEvents = async (page: Page) => ((await (await page.request.get(`${CLOUD}/__test/events`)).json()) as { n: number }).n;

async function openSync(page: Page): Promise<void> {
  await page.goto('/settings/#sync');
  await expect(page.getByRole('heading', { name: 'Sync between your devices' })).toBeVisible();
}

async function studyToday(page: Page): Promise<void> {
  await page.goto('/');
  // Whatever the Path offers next on this device: the first device meets the words, the second goes on to recall them.
  await page.getByRole('button', { name: /Start today|Start another session|Practise early anyway/ }).first().click();
  await finishSession(page);
}

const schedules = async (page: Page) => (await rows<{ cardId: string; due: string }>(page, 'schedules')).map((s) => `${s.cardId} ${s.due}`).sort();

test.beforeEach(async ({ request }) => {
  expect((await request.post(`${CLOUD}/__test/reset`)).ok()).toBe(true);
});

test('two devices share progress with one sync code and no account', async ({ browser, baseURL }) => {
  test.setTimeout(180_000);
  const mac = await device(browser, baseURL);
  await studyToday(mac.page);
  const studied = await count(mac.page, 'events');
  expect(studied).toBeGreaterThan(0);

  // First device: sync is off and says nothing is in any cloud.
  await openSync(mac.page);
  await expect(mac.page.getByRole('button', { name: 'Turn on sync on this device' })).toBeVisible();
  expect(await cloudEvents(mac.page)).toBe(0);
  await mac.page.getByRole('button', { name: 'Turn on sync on this device' }).click();
  await expect(mac.page.getByText('Sync is on. Copy the code below')).toBeVisible();
  const code = await mac.page.getByLabel('Your sync code').inputValue();
  expect(code).toMatch(/^[A-Za-z0-9_-]{43}$/);
  await expect(mac.page.getByText('Nothing. Every answer on this device is in the cloud copy.')).toBeVisible();
  expect(await cloudEvents(mac.page)).toBe(studied);
  // No password, email or account field anywhere in the panel.
  await expect(mac.page.locator('#sync input[type="password"], #sync input[type="email"]')).toHaveCount(0);

  // Second device: a fresh browser with no history. Paste the code, once.
  const phone = await device(browser, baseURL);
  expect(await count(phone.page, 'events')).toBe(0);
  await openSync(phone.page);
  const link = phone.page.getByRole('button', { name: 'Link this device' });
  await expect(link).toBeDisabled();
  await phone.page.getByLabel('Already have a sync code?').fill(`  ${code}\n`);
  await link.click();
  await expect(phone.page.getByText(`This device is linked. Synced: 0 answers sent, ${studied} received.`)).toBeVisible();
  expect(await count(phone.page, 'events')).toBe(studied);
  expect(await schedules(phone.page)).toEqual(await schedules(mac.page));
  // The place on the Path came across with the answers: the words were met on the first device, so this one goes on to recall.
  await phone.page.goto('/path/');
  await expect(phone.page.getByRole('region', { name: 'Continue' })).toContainText('Recall');
  await openSync(phone.page);
  // The link survives a reload, and the code can be shown again for a third device.
  await phone.page.reload();
  await expect(phone.page.getByRole('button', { name: 'Sync now' })).toBeVisible();
  await phone.page.getByRole('button', { name: 'Show sync code' }).click();
  await expect(phone.page.getByLabel('Your sync code')).toHaveValue(code);

  // Study on the second device; it is sent in the background, without pressing anything.
  await studyToday(phone.page);
  const total = await count(phone.page, 'events');
  expect(total).toBeGreaterThan(studied);
  await expect.poll(() => cloudEvents(phone.page), { timeout: 30_000 }).toBe(total);

  // Back on the first device: it fetches them, by itself on opening or on "Sync now", whichever comes first.
  await openSync(mac.page);
  await mac.page.getByRole('button', { name: 'Sync now' }).click();
  await expect(mac.page.getByText(/^Synced: 0 answers sent, \d+ received\.$/)).toBeVisible();
  await expect.poll(() => count(mac.page, 'events')).toBe(total);
  await phone.page.goto('/settings/#sync');
  await phone.page.getByRole('button', { name: 'Sync now' }).click();
  await expect(phone.page.getByText(/^Synced: /)).toBeVisible();
  expect(await schedules(mac.page)).toEqual(await schedules(phone.page));

  expect(mac.errors).toEqual([]);
  expect(phone.errors).toEqual([]);
  await mac.context.close();
  await phone.context.close();
});

test('with the database out of reach, answers stay on the device and are sent later', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const mac = await device(browser, baseURL);
  await openSync(mac.page);
  await mac.page.getByRole('button', { name: 'Turn on sync on this device' }).click();
  await expect(mac.page.getByText('Sync is on. Copy the code below')).toBeVisible();

  expect((await mac.page.request.post(`${CLOUD}/__test/outage?on=1`)).ok()).toBe(true);
  await studyToday(mac.page);
  const studied = await count(mac.page, 'events');
  await openSync(mac.page);
  await mac.page.getByRole('button', { name: 'Sync now' }).click();
  await expect(mac.page.getByText('The database could not be reached. Your answers are saved on this device and will be sent when there is a connection.')).toBeVisible();
  await expect(mac.page.getByText(`${studied} answers, saved on this device`)).toBeVisible();
  expect(await cloudEvents(mac.page)).toBe(0);
  expect(await count(mac.page, 'events')).toBe(studied);

  expect((await mac.page.request.post(`${CLOUD}/__test/outage?on=0`)).ok()).toBe(true);
  await mac.page.getByRole('button', { name: 'Sync now' }).click();
  await expect(mac.page.getByText(/^Synced: \d+ answers sent, 0 received\.$/)).toBeVisible();
  await expect(mac.page.getByText('Nothing. Every answer on this device is in the cloud copy.')).toBeVisible();
  expect(await cloudEvents(mac.page)).toBe(studied);
  await mac.context.close();
});

test('a different code is refused, and turning sync off deletes nothing', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const mac = await device(browser, baseURL);
  await studyToday(mac.page);
  const studied = await count(mac.page, 'events');
  await openSync(mac.page);
  await mac.page.getByRole('button', { name: 'Turn on sync on this device' }).click();
  await expect(mac.page.getByText('Sync is on. Copy the code below')).toBeVisible();

  const stranger = await device(browser, baseURL);
  await openSync(stranger.page);
  await stranger.page.getByRole('button', { name: 'Turn on sync on this device' }).click();
  await expect(stranger.page.getByText('Sync is already set up with a code from another device. Paste that code below instead.')).toBeVisible();
  await stranger.page.getByLabel('Already have a sync code?').fill('x'.repeat(43));
  await stranger.page.getByRole('button', { name: 'Link this device' }).click();
  await expect(stranger.page.getByText('Sync is already set up with a code from another device.')).toBeVisible();
  expect(await count(stranger.page, 'events')).toBe(0);
  await expect(stranger.page.getByRole('button', { name: 'Sync now' })).toHaveCount(0);

  await mac.page.getByRole('button', { name: 'Turn off sync on this device' }).click();
  await mac.page.getByRole('button', { name: 'Turn off sync', exact: true }).click();
  await expect(mac.page.getByText('Sync is off on this device. Nothing was deleted, here or in the cloud copy.')).toBeVisible();
  expect(await count(mac.page, 'events')).toBe(studied);
  expect(await cloudEvents(mac.page)).toBe(studied);
  await mac.context.close();
  await stranger.context.close();
});

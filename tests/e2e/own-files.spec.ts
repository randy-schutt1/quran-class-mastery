import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { CLOUD_PORT } from './global-setup';
import { collectErrors, phoneProblems, rows, shot } from './helpers';

// The verse translation reaching a device from the owner's private storage,
// with the real course, which every build carries built in.
//
// The first test needs nothing but the build, so it also runs against the
// live site. The second links two devices through the stand-in database and
// storage (global-setup.ts), stocked with the owner's own files as
// `npm run files:prepare` laid them out on this Mac; it skips itself where
// they are not. This file holds no course text and no translation text.
// Screenshots go to the ignored evidence/ folder.

const CLOUD = `http://localhost:${CLOUD_PORT}`;
const HOSTED = !!process.env.E2E_BASE_URL;

interface Manifest {
  counts?: { vocabulary: number };
  translation?: { sha256: string };
  translationPinned?: { sha256: string; version: string };
}
async function manifest(baseURL: string | undefined): Promise<Manifest | null> {
  try {
    const res = await fetch(`${baseURL}/course/manifest.json`);
    return res.ok ? ((await res.json()) as Manifest) : null;
  } catch {
    return null;
  }
}

test.beforeEach(async ({ baseURL }, info) => {
  const m = await manifest(baseURL);
  test.skip(m?.counts?.vocabulary !== 467, 'This build does not have the owner’s course built in.');
  test.skip(!!m?.translation, 'This build carries the translation itself (a build for the Mac only), so nothing has to reach it.');
  test.skip(!m?.translationPinned, 'This build names no verse translation.');
  mkdirSync(info.outputDir, { recursive: true });
});

async function firstLaunch(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page).toHaveURL(/\/welcome\/$/);
  await page.getByRole('button', { name: 'Skip and use the defaults' }).click();
  await expect(page.getByRole('button', { name: /Start today/ })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 800 });
}

async function openTranslation(page: Page): Promise<void> {
  await page.goto('/admin/');
  await page.getByRole('group', { name: 'Section' }).getByText('Translation', { exact: true }).click();
}

type Decision = { id: string; status: string; reviewedAt: string };
const decisions = async (page: Page) =>
  (await rows<{ key: string; value: Decision }>(page, 'meta'))
    .filter((m) => m.key.startsWith('mapping:'))
    .map((m) => `${m.value.id} ${m.value.status}`)
    .sort();

test('real course, on a device with no sync code: Owner tools says where the translation is kept and what brings it, and the screen fits a phone', async ({ page }, info) => {
  const errors = collectErrors(page);
  // Everything asked of anything but the app's own address. With sync off there must be nothing.
  const outside: string[] = [];
  const home = new URL(page.url() === 'about:blank' ? (info.project.use.baseURL ?? 'http://localhost') : page.url()).origin;
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== home) outside.push(new URL(r.url()).origin);
  });
  await firstLaunch(page);
  await openTranslation(page);
  const notice = page.getByRole('status').filter({ hasText: 'The English verse translation is not on this device yet' });
  await expect(notice).toBeVisible();
  await expect(notice).toContainText('kept in your private storage, for your personal use');
  await expect(notice).toContainText('Nobody without the code can fetch it');
  await expect(notice).toContainText('every stage uses exercises that need no translation');
  // What the notice used to say is gone.
  await expect(page.getByText(/does not carry an English verse translation|publisher.s permission is settled|QCM_BUNDLE_TRANSLATION/)).toHaveCount(0);
  expect(await phoneProblems(page, 'translation, not on this device')).toEqual([]);
  await shot(page, 'real', 'translation-not-on-device');

  await notice.getByRole('link', { name: 'In Settings, turn on sync' }).click();
  await expect(page).toHaveURL(/\/settings\/#sync$/);
  await expect(page.getByRole('button', { name: 'Turn on sync on this device' })).toBeVisible();
  expect(await rows(page, 'privateFiles')).toEqual([]);
  expect(outside).toEqual([]);
  expect(errors).toEqual([]);
});

async function device(browser: Browser, baseURL: string | undefined): Promise<{ context: BrowserContext; page: Page; errors: string[] }> {
  const context = await browser.newContext({ baseURL, serviceWorkers: 'allow', timezoneId: 'America/New_York', locale: 'en-US' });
  await context.addInitScript((url) => {
    (window as unknown as { __qcmCloud: { url: string; key: string } }).__qcmCloud = { url, key: 'test-publishable-key' };
  }, CLOUD);
  const page = await context.newPage();
  const errors = collectErrors(page);
  await firstLaunch(page);
  return { context, page, errors };
}

test('real course, two devices and one sync code: the translation arrives, its proposals carry no gloss text, and links confirmed or taken back on one device are so on the other', async ({ browser, baseURL, request }) => {
  test.skip(HOSTED, 'Needs the stand-in database and storage, which only run with the local build.');
  expect((await request.post(`${CLOUD}/__test/reset`)).ok()).toBe(true);
  const stocked = (await (await request.post(`${CLOUD}/__test/own-files`)).json()) as { staged: boolean; list?: { translation: { sha256: string }; candidates: { sha256: string } } };
  test.skip(!stocked.staged, 'The owner’s files are not laid out on this machine (npm run files:prepare).');
  test.setTimeout(240_000);
  const cloud = async () => (await (await request.get(`${CLOUD}/__test/events`)).json()) as { n: number; decisions: number };

  const mac = await device(browser, baseURL);
  await mac.page.goto('/settings/#sync');
  await mac.page.getByRole('button', { name: 'Turn on sync on this device' }).click();
  await expect(mac.page.getByText('Sync is on. Copy the code below')).toBeVisible();
  const code = await mac.page.getByLabel('Your sync code').inputValue();

  // The translation and its proposals arrive, each the very file that was stored.
  await expect.poll(async () => (await rows(mac.page, 'privateFiles')).length, { timeout: 60_000 }).toBe(2);
  const kept = await rows<{ name: string; sha256: string; text: string }>(mac.page, 'privateFiles');
  expect(kept.map((r) => [r.name, r.sha256]).sort()).toEqual([
    ['translation', stocked.list!.translation.sha256],
    ['translation-candidates', stocked.list!.candidates.sha256],
  ]);
  // The proposals hold places only: none of the word-by-word source's words left the Mac.
  expect(kept.find((r) => r.name === 'translation-candidates')!.text).not.toMatch(/"gloss"\s*:/);
  await expect(mac.page.getByText(/^On this device: the verse translation and 3 course PDFs\.$/)).toBeVisible({ timeout: 90_000 });

  // Owner tools now shows the proposals, as the alignment script made them.
  await openTranslation(mac.page);
  await expect(mac.page.getByText('These proposals were made by the alignment script')).toBeVisible();
  // The translation is credited above the list and again under every verse shown: its name, QuranEnc.com and its version.
  await expect(mac.page.getByText(/as published by QuranEnc\.com \(english_saheeh, version \d/).first()).toBeVisible();
  expect(await mac.page.getByText(/as published by QuranEnc\.com \(english_saheeh, version \d/).count()).toBeGreaterThan(await mac.page.getByRole('button', { name: 'Confirm', exact: true }).count());
  await expect(mac.page.getByText('Second source for some proposals')).toBeVisible();
  await expect(mac.page.getByText('only the places it points at are here, not its words')).toBeVisible();
  await expect(mac.page.getByText(/Word-by-word gloss of this word/)).toHaveCount(0);
  await expect(mac.page.getByText('A second, word-by-word source agrees with the place marked.').first()).toBeVisible();
  expect(await phoneProblems(mac.page, 'translation review, from storage')).toEqual([]);
  await shot(mac.page, 'real', 'translation-review-from-storage');

  const summary = mac.page.getByRole('status').filter({ hasText: 'possible links for' });
  for (let i = 0; i < 2; i += 1) {
    await mac.page.getByRole('button', { name: 'Confirm', exact: true }).first().click();
    await expect(summary).toContainText(`You have confirmed ${i + 1},`);
  }
  // They go to the cloud copy by themselves, and the screen says so.
  await expect.poll(async () => (await cloud()).decisions, { timeout: 30_000 }).toBe(2);
  await expect(mac.page.getByText('All of them are in the cloud copy.')).toBeVisible({ timeout: 15_000 });
  const confirmed = await decisions(mac.page);
  expect(confirmed.length).toBe(2);

  // The second device: the code, and nothing else.
  const phone = await device(browser, baseURL);
  await openTranslation(phone.page);
  await expect(phone.page.getByRole('status').filter({ hasText: 'The English verse translation is not on this device yet' })).toBeVisible();
  await phone.page.goto('/settings/#sync');
  await phone.page.getByLabel('Already have a sync code?').fill(code);
  await phone.page.getByRole('button', { name: 'Link this device' }).click();
  await expect(phone.page.getByText(/^This device is linked\..*Decisions about translation links: 0 sent, 2 received\./)).toBeVisible();
  await expect.poll(async () => (await rows(phone.page, 'privateFiles')).length, { timeout: 60_000 }).toBe(2);
  expect(await decisions(phone.page)).toEqual(confirmed);
  await openTranslation(phone.page);
  await expect(phone.page.getByRole('status').filter({ hasText: 'possible links for' })).toContainText('You have confirmed 2,');

  // Taken back on the phone, one of them is taken back on the Mac too.
  await phone.page.getByRole('group', { name: 'Show' }).getByText('Confirmed', { exact: true }).click();
  await phone.page.getByRole('button', { name: 'Undo' }).first().click();
  await expect(phone.page.getByRole('status').filter({ hasText: 'possible links for' })).toContainText('You have confirmed 1,');
  await expect.poll(async () => (await cloud()).decisions, { timeout: 30_000 }).toBe(3);
  // The Mac fetches it the next time it syncs, which it does by itself when the app is opened.
  await mac.page.goto('/settings/#sync');
  const onPhone = await decisions(phone.page);
  await expect.poll(() => decisions(mac.page), { timeout: 30_000 }).toEqual(onPhone);
  expect(onPhone.filter((d) => d.endsWith(' reviewed')).length).toBe(1);
  expect(onPhone.filter((d) => d.endsWith(' cleared')).length).toBe(1);
  await mac.page.getByRole('button', { name: 'Sync now' }).click();
  await expect(mac.page.getByText(/^Synced: 0 answers sent, 0 received\./)).toBeVisible();
  await openTranslation(mac.page);
  await expect(mac.page.getByRole('status').filter({ hasText: 'possible links for' })).toContainText('You have confirmed 1,');

  // Nothing of what the owner typed or of the files went up: the cloud copy holds decisions, and no answers were given.
  expect((await cloud()).n).toBe(0);
  expect(mac.errors).toEqual([]);
  expect(phone.errors).toEqual([]);
  await mac.context.close();
  await phone.context.close();
});

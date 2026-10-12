import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { CLOUD_PORT } from './global-setup';
import { collectErrors, count, finishSession, importPack, openProfile, packFile, PASSPHRASE, phoneProblems, rows, setUp, shot, startProfile } from './helpers';

// The owner's profile, between devices. Two devices are two separate browser
// contexts, each with its own storage. The database is the stand-in started by
// global-setup.ts: the real migrations behind this project's own approximation
// of the Supabase API.

const CLOUD = `http://localhost:${CLOUD_PORT}`;
const OTHER_PASSPHRASE = 'a ladder left against the orchard wall';

test.skip(!!process.env.E2E_BASE_URL, 'Needs the stand-in database, which only runs with the local build.');

async function fresh(browser: Browser, baseURL: string | undefined): Promise<{ context: BrowserContext; page: Page; errors: string[] }> {
  const context = await browser.newContext({ baseURL, serviceWorkers: 'allow', timezoneId: 'America/New_York', locale: 'en-US' });
  await context.addInitScript((url) => {
    const w = window as unknown as { __qcmSkipBundledCourse: boolean; __qcmCloud: { url: string; key: string } };
    w.__qcmSkipBundledCourse = true;
    w.__qcmCloud = { url, key: 'test-publishable-key' };
  }, CLOUD);
  const page = await context.newPage();
  return { context, page, errors: collectErrors(page) };
}

/** A device that has been set up with the defaults and has the course, as one in use would. */
async function device(browser: Browser, baseURL: string | undefined) {
  const d = await fresh(browser, baseURL);
  await setUp(d.page);
  return d;
}

const cloudEvents = async (page: Page) => ((await (await page.request.get(`${CLOUD}/__test/events`)).json()) as { n: number }).n;

async function openPanel(page: Page): Promise<void> {
  await page.goto('/settings/#profile');
  await expect(page.getByRole('heading', { name: 'Your profile' })).toBeVisible();
}

async function studyToday(page: Page): Promise<void> {
  await page.goto('/');
  // Whatever the Path offers next on this device: the first device meets the words, the second goes on to recall them.
  await page.getByRole('button', { name: /Start today|Start another session|Practise early anyway/ }).first().click();
  await finishSession(page);
}

const schedules = async (page: Page) => (await rows<{ cardId: string; due: string }>(page, 'schedules')).map((s) => `${s.cardId} ${s.due}`).sort();
const showsPoints = async (page: Page) => (await rows<{ showXp: boolean }>(page, 'settings'))[0].showXp;

test.beforeEach(async ({ request }) => {
  expect((await request.post(`${CLOUD}/__test/reset`)).ok()).toBe(true);
});

test('a profile started on one device opens on a new one from its first screen, with the history, a setting and a note, and nothing to set up', async ({ browser, baseURL }, info) => {
  test.setTimeout(240_000);
  const mac = await device(browser, baseURL);
  await studyToday(mac.page);
  const studied = await count(mac.page, 'events');
  expect(studied).toBeGreaterThan(0);

  // Something of the owner's own besides answers: a setting, a favourite and a note.
  await mac.page.goto('/settings/');
  await mac.page.getByRole('switch', { name: 'Show points' }).click();
  await expect.poll(() => showsPoints(mac.page)).toBe(false);
  const word = (await rows<{ id: string; courseOrder: number }>(mac.page, 'vocab')).sort((a, b) => a.courseOrder - b.courseOrder)[0].id;
  await mac.page.goto(`/word/?id=${word}`);
  await mac.page.getByRole('button', { name: 'Add favourite' }).click();
  await mac.page.getByLabel('Note', { exact: true }).fill('my own note');
  await mac.page.getByRole('button', { name: 'Save notes' }).click();
  await expect(mac.page.getByText('Notes saved')).toBeVisible();

  // Not in a profile yet: Today says so, and nothing is in the database.
  await mac.page.goto('/');
  await expect(mac.page.getByText('This device is not in your profile')).toBeVisible();
  expect(await cloudEvents(mac.page)).toBe(0);
  await mac.page.getByRole('link', { name: 'Open your profile' }).click();
  await expect(mac.page).toHaveURL(/\/settings\/#profile$/);
  await expect(mac.page.getByRole('heading', { name: 'Your profile' })).toBeVisible();
  expect(await phoneProblems(mac.page, 'profile, not open')).toEqual([]);

  // Starting it: a passphrase that is easy to guess is refused, and so is one typed two ways.
  await mac.page.getByText('No profile yet? Start one').click();
  const start = mac.page.getByRole('button', { name: 'Start my profile' });
  await mac.page.getByLabel('New passphrase', { exact: true }).fill('quran class');
  await expect(mac.page.getByText('Use at least four words.')).toBeVisible();
  await expect(start).toBeDisabled();
  await mac.page.getByLabel('New passphrase', { exact: true }).fill(PASSPHRASE);
  await mac.page.getByLabel('The same again', { exact: true }).fill('seven quiet lamps');
  await expect(mac.page.getByText('The two are not the same.')).toBeVisible();
  await expect(start).toBeDisabled();
  expect(await phoneProblems(mac.page, 'profile, starting')).toEqual([]);
  await shot(mac.page, info.project.name, 'profile-start');
  await startProfile(mac.page);
  await expect(mac.page.getByText('Nothing. Everything on this device is in your profile.')).toBeVisible();
  await expect(mac.page.getByText('Set. It opens your profile on any device.')).toBeVisible();
  expect(await cloudEvents(mac.page)).toBe(studied);
  expect(await phoneProblems(mac.page, 'profile, open')).toEqual([]);
  await shot(mac.page, info.project.name, 'profile-open');
  // The passphrase is not kept on the device as typed, and the reminder on Today is gone.
  expect(JSON.stringify(await rows(mac.page, 'meta'))).not.toContain(PASSPHRASE);
  await mac.page.goto('/');
  await expect(mac.page.getByRole('button', { name: /Start another session|Practise early anyway|Start today/ }).first()).toBeVisible();
  await expect(mac.page.getByText('This device is not in your profile')).toHaveCount(0);
  await expect(mac.page.getByText(/You have not made a backup yet|Your last backup is/)).toHaveCount(0);

  // A new device: its first screen offers the profile before any set-up.
  const phone = await fresh(browser, baseURL);
  await phone.page.goto('/');
  await expect(phone.page).toHaveURL(/\/welcome\/$/);
  await expect(phone.page.getByRole('heading', { name: 'Already studying on another device?' })).toBeVisible();
  expect(await phoneProblems(phone.page, 'first screen')).toEqual([]);
  await shot(phone.page, info.project.name, 'profile-first-screen');
  const openIt = phone.page.getByRole('button', { name: 'Open my profile' });
  await expect(openIt).toBeDisabled();
  await phone.page.getByLabel('Your passphrase', { exact: true }).fill(OTHER_PASSPHRASE);
  await openIt.click();
  await expect(phone.page.getByText('No profile opens with that passphrase. Check each word, or look at it with Show.')).toBeVisible();
  await expect(phone.page).toHaveURL(/\/welcome\/$/);
  expect(await count(phone.page, 'events')).toBe(0);
  // Typed the way a phone would: a capital first, and a space too many.
  await phone.page.getByLabel('Your passphrase', { exact: true }).fill('Seven quiet  lamps in the window');
  await openIt.click();
  // Straight in: no choices to make. (In these tests the course is a file; the app itself carries it.)
  await expect(phone.page.getByRole('heading', { name: 'No course is installed yet' })).toBeVisible();
  await expect(phone.page).not.toHaveURL(/welcome/);
  await importPack(phone.page, packFile());
  expect(await count(phone.page, 'events')).toBe(studied);
  await expect.poll(() => schedules(phone.page)).toEqual(await schedules(mac.page));
  expect(await showsPoints(phone.page)).toBe(false);
  expect(await rows<{ vocabId: string; favorite: boolean; note: string }>(phone.page, 'annotations')).toMatchObject([{ vocabId: word, favorite: true, note: 'my own note' }]);
  await phone.page.goto(`/word/?id=${word}`);
  await expect(phone.page.getByLabel('Note', { exact: true })).toHaveValue('my own note');
  await expect(phone.page.getByRole('button', { name: 'Favourite', exact: true })).toHaveAttribute('aria-pressed', 'true');
  // The place on the Path came across with the answers: the words were met on the first device, so this one goes on to recall.
  await phone.page.goto('/path/');
  await expect(phone.page.getByRole('region', { name: 'Continue' })).toContainText('Recall');
  // It stays open over a reload.
  await openPanel(phone.page);
  await phone.page.reload();
  await expect(phone.page.getByRole('button', { name: 'Sync now' })).toBeVisible();
  await expect(phone.page.getByText('Set. It opens your profile on any device.')).toBeVisible();

  // Study and change a setting on the second device; both are sent in the background, without pressing anything.
  await studyToday(phone.page);
  const total = await count(phone.page, 'events');
  expect(total).toBeGreaterThan(studied);
  await expect.poll(() => cloudEvents(phone.page), { timeout: 30_000 }).toBe(total);
  await phone.page.goto('/settings/');
  await phone.page.getByRole('switch', { name: 'Show points' }).click();
  await expect.poll(() => showsPoints(phone.page)).toBe(true);
  await openPanel(phone.page);
  await expect(phone.page.getByText('Nothing. Everything on this device is in your profile.')).toBeVisible({ timeout: 30_000 });

  // Back on the first device: it fetches them, by itself on opening or on "Sync now", whichever comes first.
  await openPanel(mac.page);
  await mac.page.getByRole('button', { name: 'Sync now' }).click();
  await expect(mac.page.getByText(/^Synced: 0 answers sent, \d+ received\./)).toBeVisible();
  await expect.poll(() => count(mac.page, 'events')).toBe(total);
  await expect.poll(() => showsPoints(mac.page)).toBe(true);
  await phone.page.getByRole('button', { name: 'Sync now' }).click();
  await expect(phone.page.getByText(/^Synced: /)).toBeVisible();
  expect(await schedules(mac.page)).toEqual(await schedules(phone.page));

  expect(mac.errors).toEqual([]);
  expect(phone.errors).toEqual([]);
  await mac.context.close();
  await phone.context.close();
});

test('with the database out of reach, what is done stays on the device and is sent later', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const mac = await device(browser, baseURL);
  await startProfile(mac.page);

  expect((await mac.page.request.post(`${CLOUD}/__test/outage?on=1`)).ok()).toBe(true);
  await studyToday(mac.page);
  const studied = await count(mac.page, 'events');
  await openPanel(mac.page);
  await mac.page.getByRole('button', { name: 'Sync now' }).click();
  await expect(mac.page.getByText('The database could not be reached. What you do is saved on this device and will be sent when there is a connection.')).toBeVisible();
  await expect(mac.page.getByText(new RegExp(`^${studied} answers.*saved on this device$`))).toBeVisible();
  expect(await cloudEvents(mac.page)).toBe(0);
  expect(await count(mac.page, 'events')).toBe(studied);

  expect((await mac.page.request.post(`${CLOUD}/__test/outage?on=0`)).ok()).toBe(true);
  await mac.page.getByRole('button', { name: 'Sync now' }).click();
  await expect(mac.page.getByText(/^Synced: \d+ answers sent, 0 received\./)).toBeVisible();
  await expect(mac.page.getByText('Nothing. Everything on this device is in your profile.')).toBeVisible();
  expect(await cloudEvents(mac.page)).toBe(studied);
  await mac.context.close();
});

test('when the database stops answering, the wait ends by itself, nothing is called confirmed, and a later sync sends everything once', async ({ browser, baseURL }, info) => {
  test.setTimeout(120_000);
  const mac = await device(browser, baseURL);
  // A short limit for the test; the app's own is twenty seconds.
  await mac.context.addInitScript(() => {
    (window as unknown as { __qcmCloudTimeoutMs: number }).__qcmCloudTimeoutMs = 1500;
  });
  await startProfile(mac.page);
  const before = await count(mac.page, 'events');
  expect(await cloudEvents(mac.page)).toBe(before);

  // The database accepts every request and answers none of them.
  expect((await mac.page.request.post(`${CLOUD}/__test/stall?on=1`)).ok()).toBe(true);
  await studyToday(mac.page);
  const studied = (await count(mac.page, 'events')) - before;
  expect(studied).toBeGreaterThan(0);
  await openPanel(mac.page);
  await mac.page.getByRole('button', { name: 'Sync now' }).click();
  // The wait ends by itself, and the panel says plainly what is and is not known.
  await expect(mac.page.getByText(/^The database did not answer in time\. Nothing from that attempt is counted as saved to your profile\./)).toBeVisible({ timeout: 10_000 });
  await expect(mac.page.getByText(new RegExp(`^${studied} answers?(, .+)?, saved on this device$`))).toBeVisible();
  await expect(mac.page.getByText(new RegExp(`^${before + studied} answers?\\. Each is saved here the moment it is given`))).toBeVisible();
  await expect(mac.page.getByText(new RegExp(`^${before} answers?, counted only once your database has answered for them\\.`))).toBeVisible();
  await expect(mac.page.getByText('Nothing. Everything on this device is in your profile.')).toHaveCount(0);
  await expect(mac.page.getByText(/^The words you typed in an answer, a session that is still open/)).toBeVisible();
  await shot(mac.page, info.project.name, 'pf-01-database-not-answering');
  if (info.project.name !== 'desktop-chromium') expect(await phoneProblems(mac.page, 'profile panel, database not answering')).toEqual([]);
  expect(await cloudEvents(mac.page)).toBe(before);
  // Study still works with the database silent: the button is free again and a second try ends the same way.
  await mac.page.getByRole('button', { name: 'Sync now' }).click();
  await expect(mac.page.getByRole('button', { name: 'Sync now' })).toBeEnabled({ timeout: 10_000 });

  // Now it acts on what it is sent and still never answers: stored, and not confirmed.
  expect((await mac.page.request.post(`${CLOUD}/__test/stall?on=after`)).ok()).toBe(true);
  await mac.page.getByRole('button', { name: 'Sync now' }).click();
  await expect(mac.page.getByRole('button', { name: 'Sync now' })).toBeEnabled({ timeout: 10_000 });
  await expect.poll(() => cloudEvents(mac.page)).toBe(before + studied);
  await expect(mac.page.getByText(new RegExp(`^${studied} answers?(, .+)?, saved on this device$`))).toBeVisible();

  // It answers again. Everything is confirmed, and nothing is stored twice.
  expect((await mac.page.request.post(`${CLOUD}/__test/stall?on=0`)).ok()).toBe(true);
  await mac.page.getByRole('button', { name: 'Sync now' }).click();
  await expect(mac.page.getByText('Nothing. Everything on this device is in your profile.')).toBeVisible({ timeout: 15_000 });
  await expect(mac.page.getByText(new RegExp(`^${before + studied} answers?, counted only once your database has answered for them\\.`))).toBeVisible();
  expect(await cloudEvents(mac.page)).toBe(before + studied);
  expect(await count(mac.page, 'events')).toBe(before + studied);
  await shot(mac.page, info.project.name, 'pf-02-database-answering-again');
  expect(mac.errors.filter((e) => !/Failed to load resource|net::ERR|aborted|AbortError/i.test(e))).toEqual([]);
  await mac.context.close();
});

test('a profile that began with a sync code gets a passphrase; a device in use joins with what it has; a stranger gets nowhere; closing deletes nothing', async ({ browser, baseURL, request }, info) => {
  test.setTimeout(240_000);
  // How the owner's profile stood before passphrases: one device, one long code, nothing else.
  const code = `e2e-${'c'.repeat(39)}`;
  const claimed = await request.post(`${CLOUD}/rest/v1/rpc/claim`, { headers: { apikey: 'test-publishable-key', 'Content-Profile': 'quran_mastery', 'x-qcm-key': code }, data: {} });
  expect(await claimed.json()).toBe(true);

  const mac = await device(browser, baseURL);
  await studyToday(mac.page);
  const onMac = await count(mac.page, 'events');
  await openPanel(mac.page);
  await mac.page.getByText('Have a sync code instead?').click();
  const link = mac.page.getByRole('button', { name: 'Link this device' });
  await expect(link).toBeDisabled();
  await mac.page.getByLabel('Sync code', { exact: true }).fill(`  ${code}\n`);
  await link.click();
  await expect(mac.page.getByText(new RegExp(`^Your profile is open on this device\\. Synced: ${onMac} answers sent, 0 received\\.`))).toBeVisible();
  await expect(mac.page.getByText('Not set yet.')).toBeVisible();
  await expect(mac.page.getByRole('heading', { name: 'Choose a passphrase' })).toBeVisible();
  expect(await phoneProblems(mac.page, 'profile, no passphrase yet')).toEqual([]);
  await shot(mac.page, info.project.name, 'profile-choose-passphrase');
  await mac.page.getByLabel('New passphrase', { exact: true }).fill(PASSPHRASE);
  await mac.page.getByLabel('The same again', { exact: true }).fill(PASSPHRASE);
  await mac.page.getByRole('button', { name: 'Save passphrase' }).click();
  await expect(mac.page.getByText(/^Passphrase saved\./)).toBeVisible();
  await expect(mac.page.getByText('Set. It opens your profile on any device.')).toBeVisible();
  await expect(mac.page.getByRole('heading', { name: 'Choose a passphrase' })).toHaveCount(0);
  // This device still holds the code it came in with, and can show it.
  await mac.page.getByText('Sync code', { exact: true }).click();
  await mac.page.getByRole('button', { name: 'Show sync code' }).click();
  await expect(mac.page.getByLabel('Your sync code')).toHaveValue(code);

  // A device that has been in use by itself: what it has is added to the profile, and the profile's is added to it.
  const phone = await device(browser, baseURL);
  await studyToday(phone.page);
  const onPhone = await count(phone.page, 'events');
  await openProfile(phone.page);
  await expect(phone.page.getByText(new RegExp(`^Your profile is open on this device\\. Synced: ${onPhone} answers sent, ${onMac} received\\.`))).toBeVisible();
  expect(await count(phone.page, 'events')).toBe(onMac + onPhone);
  expect(await cloudEvents(phone.page)).toBe(onMac + onPhone);
  // It came in by the passphrase, so it has no sync code to show.
  await expect(phone.page.getByText('Sync code', { exact: true })).toHaveCount(0);

  // Someone with the address and no passphrase.
  const stranger = await device(browser, baseURL);
  await openPanel(stranger.page);
  await stranger.page.getByLabel('Your passphrase', { exact: true }).fill(OTHER_PASSPHRASE);
  await stranger.page.getByRole('button', { name: 'Open my profile' }).click();
  await expect(stranger.page.getByText('No profile opens with that passphrase. Check each word, or look at it with Show.')).toBeVisible();
  await stranger.page.getByText('No profile yet? Start one').click();
  await stranger.page.getByLabel('New passphrase', { exact: true }).fill(OTHER_PASSPHRASE);
  await stranger.page.getByLabel('The same again', { exact: true }).fill(OTHER_PASSPHRASE);
  await stranger.page.getByRole('button', { name: 'Start my profile' }).click();
  await expect(stranger.page.getByText('You already have a profile. Open it with its passphrase, above.')).toBeVisible();
  await stranger.page.getByText('Have a sync code instead?').click();
  await stranger.page.getByLabel('Sync code', { exact: true }).fill('x'.repeat(43));
  await stranger.page.getByRole('button', { name: 'Link this device' }).click();
  await expect(stranger.page.getByText(/^That is not the sync code your profile was made with\./)).toBeVisible();
  expect(await count(stranger.page, 'events')).toBe(0);
  await expect(stranger.page.getByRole('button', { name: 'Sync now' })).toHaveCount(0);

  // The passphrase is changed on the phone. The phone carries on; the Mac, which holds the code, is not affected.
  await phone.page.getByText('Change the passphrase').click();
  await phone.page.getByLabel('New passphrase', { exact: true }).fill(OTHER_PASSPHRASE);
  await phone.page.getByLabel('The same again', { exact: true }).fill(OTHER_PASSPHRASE);
  await phone.page.getByRole('button', { name: 'Save the new passphrase' }).click();
  await expect(phone.page.getByText(/^Passphrase saved\./)).toBeVisible();
  await phone.page.getByRole('button', { name: 'Sync now' }).click();
  await expect(phone.page.getByText(/^Synced: 0 answers sent, 0 received\./)).toBeVisible();
  await openPanel(mac.page);
  // It may already have fetched them by itself on opening; either way it ends with the phone's answers.
  await mac.page.getByRole('button', { name: 'Sync now' }).click();
  await expect(mac.page.getByText(/^Synced: 0 answers sent, \d+ received\./)).toBeVisible();
  await expect.poll(() => count(mac.page, 'events')).toBe(onMac + onPhone);
  // The old passphrase now opens nothing; the new one does, and is what a stranger would have needed all along.
  await stranger.page.reload();
  await stranger.page.getByLabel('Your passphrase', { exact: true }).fill(PASSPHRASE);
  await stranger.page.getByRole('button', { name: 'Open my profile' }).click();
  await expect(stranger.page.getByText('No profile opens with that passphrase. Check each word, or look at it with Show.')).toBeVisible();

  // Closing the profile on a device deletes nothing, here or there.
  await mac.page.getByRole('button', { name: 'Close the profile on this device' }).click();
  await mac.page.getByRole('button', { name: 'Close the profile', exact: true }).click();
  await expect(mac.page.getByText('Your profile is closed on this device. Nothing was deleted, here or in your profile.')).toBeVisible();
  expect(await count(mac.page, 'events')).toBe(onMac + onPhone);
  expect(await cloudEvents(mac.page)).toBe(onMac + onPhone);
  await expect(mac.page.getByRole('button', { name: 'Open my profile' })).toBeVisible();

  expect(mac.errors).toEqual([]);
  expect(phone.errors).toEqual([]);
  expect(stranger.errors).toEqual([]);
  await mac.context.close();
  await phone.context.close();
  await stranger.context.close();
});

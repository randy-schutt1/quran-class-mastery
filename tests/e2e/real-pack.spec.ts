import { expect, test } from './fixtures';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { count, currentCard, finishSession, isOwnersCourse, nextStage, OWNERS_COURSE as C, ownFiles, rows, shot } from './helpers';

// Walkthrough with the real course, which every build carries built in (it is
// skipped for a copy made with build:public). This file holds counts only, no
// course text. Screenshots it takes contain course content and go to the
// ignored evidence/ folder.

test.describe.configure({ mode: 'serial' });
test.use({ builtInCourse: true });

async function courseBuiltIn(baseURL: string | undefined): Promise<boolean> {
  try {
    const res = await fetch(`${baseURL}/course/manifest.json`);
    return res.ok && isOwnersCourse((await res.json()) as { id?: string });
  } catch {
    return false;
  }
}

test.beforeEach(async ({ baseURL }, info) => {
  test.skip(!(await courseBuiltIn(baseURL)), 'This build does not have the owner\u2019s course built in.');
  mkdirSync(info.outputDir, { recursive: true });
});

/** First launch: the course is already there. Nothing to choose, pick or import. */
async function firstLaunch(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('/');
  await expect(page).toHaveURL(/\/welcome\/$/);
  await expect(page.getByText(new RegExp(`^Ready: .* ${C.words} words in ${C.lessons} lessons\\. There is nothing to import\\.`))).toBeVisible();
  await expect(page.getByRole('button', { name: /course pack file|pack found on this Mac/ })).toHaveCount(0);
}

test('real course: built in on first launch with true counts; study, path, words and owner tools use it', async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await firstLaunch(page);
  await shot(page, 'real', '01-first-launch-course-ready');
  expect(await count(page, 'vocab')).toBe(C.words);
  expect(await count(page, 'lessons')).toBe(C.lessons);
  expect(await count(page, 'examples')).toBe(232);
  expect(await count(page, 'events')).toBe(0);
  await page.getByRole('button', { name: 'Skip and use the defaults' }).click();
  await expect(page.getByRole('button', { name: /Start today/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No course is installed yet' })).toHaveCount(0);
  await shot(page, 'real', '02-today');
  // A second launch changes nothing: same course, no duplicate install.
  await page.reload();
  await expect(page.getByRole('button', { name: /Start today/ })).toBeVisible();
  expect(await count(page, 'vocab')).toBe(C.words);
  expect((await rows<{ action: string }>(page, 'audit')).filter((a) => a.action === 'content.builtin').length).toBe(1);

  // First session with real words.
  await page.getByRole('button', { name: /Start today/ }).click();
  await expect(page.getByText('New word.')).toBeVisible();
  await page.waitForTimeout(300);
  await shot(page, 'real', '03-new-word');
  // The first step of the real course: its words are met, then recalled from memory with one of them missed.
  expect((await currentCard(page))?.stage).toBe('s1');
  await finishSession(page);
  await page.waitForTimeout(300);
  await shot(page, 'real', '03b-met');
  expect(await count(page, 'schedules')).toBe(0);
  await nextStage(page, (n) => (n === 2 ? 'Missed it' : 'Good'));
  await shot(page, 'real', '04-summary');

  // Words in ayahs: every ayah of the Qur'an with a word learned so far, and nothing else highlighted.
  await page.goto('/ayahs/');
  await expect(page.getByText('of 6,236 ayahs')).toBeVisible();
  const stat = async (label: string) => Number(((await page.locator('div').filter({ has: page.getByText(label, { exact: true }) }).last().locator('p').first().textContent()) ?? '').replace(/,/g, ''));
  const withAWord = await stat('At least one word');
  expect(withAWord).toBeGreaterThan(50);
  expect(withAWord).toBeLessThan(6236);
  expect(await stat('Every word linked')).toBeLessThanOrEqual(await stat('Half or more'));
  await expect(page.getByRole('link', { name: 'Tanzil Project (tanzil.net)' })).toBeVisible();
  // Each ayah on screen is, character for character, an ayah of the Tanzil text.
  const tanzil = await page.evaluate(async () => {
    const [text, links] = await Promise.all([fetch('/course/quran-uthmani.txt').then((r) => r.text()), fetch('/course/ayah-links.json').then((r) => r.json())]);
    const lines = text.split('\n').filter((l) => l && !l.startsWith('#'));
    return lines.map((l, i) => l.split('|').slice(2).join('|').split(' ').slice((links.ayahs[i] as [number, unknown])[0]).join(' '));
  });
  expect(tanzil).toHaveLength(6236);
  const shownAyahs = await page.locator('p.arabic-ayah').allTextContents();
  expect(shownAyahs.length).toBeGreaterThan(0);
  for (const text of shownAyahs) expect(tanzil.includes(text), 'each ayah is shown exactly as in the text file').toBe(true);
  // A highlighted word leads to an entry the learner has started, never to one they have not.
  const learned = new Set((await rows<{ vocabId: string }>(page, 'schedules')).map((x) => x.vocabId));
  const firstCard = page.getByRole('listitem').filter({ has: page.locator('.ayah-word') }).first();
  await firstCard.locator('.ayah-word').first().click();
  const target = await firstCard.getByRole('link').first().getAttribute('href');
  expect(learned.has(decodeURIComponent((target ?? '').split('id=')[1] ?? ''))).toBe(true);
  await page.waitForTimeout(300);
  await shot(page, 'real', '04b-ayahs-open');
  const introduced = await count(page, 'schedules');
  expect(introduced).toBeGreaterThanOrEqual(3);

  // Path: the workbook's three parts, 35 lessons and the one reference slot, then the common words and phrases.
  await page.goto('/path/');
  await expect(page.getByRole('heading', { level: 2 }).filter({ hasText: /^Part I+$/ })).toHaveCount(3);
  await expect(page.getByRole('heading', { level: 2 }).filter({ hasText: /^Part (IV|V)$/ })).toHaveCount(2);
  await expect(page.getByText('Reading in the workbook, not a word list.')).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Read it in the Library' })).toHaveAttribute('href', /\/library\/\?source=workbook&page=63$/);
  await shot(page, 'real', '05-path');

  // Words: all listed; Arabic search works without vowel marks.
  await page.goto('/words/');
  await expect(page.getByText(`${C.words} of ${C.words} words`)).toBeVisible();
  const vocab = await rows<{ id: string; arabic: string; status: string; spellingNotes: unknown[] }>(page, 'vocab');
  const sample = vocab.find((v) => [...v.arabic].length >= 6 && !/[\s(]/.test(v.arabic))!;
  const bare = sample.arabic.normalize('NFC').replace(/[ً-ٰٟۖ-ۭ]/g, '');
  await page.getByLabel('Search words, meanings, lessons and your notes').fill(bare);
  await expect(page.getByText(new RegExp(`^[1-9]\\d* of ${C.words} words`))).toBeVisible();
  await expect(page.locator(`a[href="/word/?id=${sample.id}"]`)).toBeVisible();
  await page.getByLabel('Search words, meanings, lessons and your notes').fill('');
  await page.getByRole('button', { name: /^Filters/ }).click();
  await page.getByLabel('Content check').selectOption('held');
  await expect(page.getByText(`1 of ${C.words} words`)).toBeVisible();
  await page.getByLabel('Content check').selectOption('spelling');
  await expect(page.getByText(`36 of ${C.words} words`)).toBeVisible();
  await shot(page, 'real', '06-words-spelling-notes');
  expect(vocab.filter((v) => v.status === 'needs-review').length).toBe(1);

  // Owner tools: counts and queues match the audit.
  await page.goto('/admin/');
  await expect(page.getByRole('row', { name: `All ${C.lessons} ${C.words} ${C.usable} 1` })).toBeVisible();
  await expect(page.getByText(`Course outline: ${C.lessons + 1} slots, ${C.lessons} with a lesson in the pack.`, { exact: false })).toBeVisible();
  await expect(page.getByText(/408 passed both automated checks .* 59 were compared by eye by the build agent; 0 reviewed by you/)).toBeVisible();
  await shot(page, 'real', '07-admin-course');
  await page.getByText('Review', { exact: true }).click();
  await expect(page.getByText('Words held back (1)')).toBeVisible();
  await expect(page.getByText('Spelling notes (36)')).toBeVisible();
  await expect(page.getByText('Ayah links held back (119)')).toBeVisible();
  await page.getByRole('button').filter({ hasText: /PDF page 85/ }).click();
  await expect(page.getByRole('dialog', { name: 'Review entry' }).getByText('Agent, by eye')).toBeVisible();
  await page.waitForTimeout(300);
  await shot(page, 'real', '08-admin-review-held-word');
  await page.getByRole('dialog', { name: 'Review entry' }).getByRole('button', { name: 'Close' }).last().click();
  await page.getByText('Ayah links held back (119)').click();
  await page.locator('ul button').first().click();
  await expect(page.getByRole('dialog', { name: 'Review highlighted word' })).toBeVisible();
  await page.waitForTimeout(300);
  await shot(page, 'real', '09-admin-review-link');
  await page.getByRole('dialog', { name: 'Review highlighted word' }).getByRole('button', { name: 'Close' }).last().click();

  // Context practice: ayah text is shown exactly as stored.
  await page.goto('/practice/');
  await page.getByRole('group', { name: 'How' }).getByText('Words in ayahs', { exact: true }).click();
  await page.getByRole('switch', { name: 'Include words I have not started' }).click();
  // With the whole Qur'an linked, far more words have an ayah to be asked in than the 291 the course's own examples covered.
  const available = Number(((await page.getByText(/cards will be drawn from \d+ available/).textContent()) ?? '').match(/from (\d+) available/)?.[1]);
  expect(available).toBeGreaterThan(400);
  expect(available).toBeLessThanOrEqual(C.usable);
  await page.getByLabel('How many cards').selectOption('25');
  await page.getByRole('button', { name: 'Start practice' }).click();
  const examples = await rows<{ arabicText: string; status: string }>(page, 'examples');
  expect(examples.every((e) => e.status === 'source-checked')).toBe(true);
  // The ayah on the card is one of the course's own examples or an ayah of the Tanzil text, exactly as stored.
  const shown = (await page.locator('p.arabic-ayah').textContent()) as string;
  expect(examples.some((e) => e.arabicText === shown) || tanzil.includes(shown)).toBe(true);
  await page.waitForTimeout(300);
  await shot(page, 'real', '10-context-card');
  await finishSession(page);

  await page.goto('/progress/');
  await expect(page.getByRole('heading', { name: 'Recall after a gap' })).toBeVisible();
  await shot(page, 'real', '11-progress');
  expect(errors).toEqual([]);
});

test('real course: reference PDFs are in the Library without being added by hand, and a lesson and the reading section of the Path open them', async ({ page, context, request }) => {
  // On the Mac that has them they come from the local launcher. Anywhere else, and so against the live site, they
  // come from the owner's private storage, read here with a code that can read the owner's files and nothing else.
  const hosted = !!process.env.E2E_BASE_URL;
  if (hosted) {
    const files = await ownFiles(context, request);
    // Against the live site this is the proof that the PDFs reach a device. It is never skipped there.
    if (!files.ok) throw new Error(`The reference-PDF test must run against the live site and cannot: ${files.why}`);
  }
  test.setTimeout(hosted ? 480_000 : 240_000);
  await firstLaunch(page);
  await page.getByRole('button', { name: 'Skip and use the defaults' }).click();
  await expect(page.getByRole('button', { name: /Start today/ })).toBeVisible();

  // The course PDFs under 60 MB arrive in the background; the 158 MB mushaf is fetched only when asked for. On this Mac
  // that includes the Top 500 Phrases and Top 50 Verses lists (2026.11.09-1), and the 101 MB Top 500 Words list waits to
  // be asked for. Private storage holds the three workbook PDFs alone until the owner says to upload the lists.
  const sizes = hosted ? [835777, 3457814, 23474248] : [835777, 2801098, 3457814, 23474248, 27954189];
  await expect.poll(() => count(page, 'libraryFiles'), { timeout: hosted ? 360_000 : 90_000 }).toBe(sizes.length);
  const files = await rows<{ name: string; sha256: string; sourceId: string | null; size: number }>(page, 'libraryFiles');
  expect(files.find((f) => f.sourceId === 'workbook')).toMatchObject({ size: 3457814, sha256: '549c1cd1472c3525a7d5b10bb3143dd3a300d673f7d85cc13feb92d388eff00f' });
  expect(files.map((f) => f.size).sort((a, b) => a - b)).toEqual(sizes);
  expect(files.some((f) => f.name === 'standard1-quran.pdf')).toBe(false);
  if (hosted) expect((await rows<{ key: string }>(page, 'meta')).some((m) => m.key === 'sync.code')).toBe(false);
  await page.goto('/library/');
  await expect(page.getByRole('heading', { name: `In your library (${sizes.length})` })).toBeVisible();
  const scan = page.getByRole('listitem').filter({ hasText: 'standard1-quran.pdf' });
  await expect(scan.getByRole('button', { name: hosted ? 'Download' : 'Add' })).toBeVisible();
  if (hosted) await expect(scan).toContainText('Fetched only when you ask');

  // A lesson opens the workbook at its first page. Nothing on a word's own page or on a card cites a page any more.
  const first = (await rows<{ id: string; lessonId: string; courseOrder: number; sourceRef: { pdfPage: number } }>(page, 'vocab')).sort((a, b) => a.courseOrder - b.courseOrder)[0];
  await page.goto(`/word/?id=${first.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByText(/PDF page/)).toHaveCount(0);
  await page.goto(`/lesson/?id=${first.lessonId}`);
  await page.getByRole('link', { name: 'Open this lesson in the workbook' }).click();
  await expect(page).toHaveURL(/\/library\/\?source=workbook&page=19/);
  await expect(page.getByRole('region', { name: 'Viewing how-to-understand-85-of-quran-bookmarks.pdf' })).toBeVisible();
  await expect(page.locator('iframe')).toHaveAttribute('src', /^blob:.*#page=19$/);

  // The Path's reading section opens it too, at that section's page.
  await page.goto('/path/');
  await page.getByRole('link', { name: 'Read it in the Library' }).click();
  await expect(page).toHaveURL(/\/library\/\?source=workbook&page=63/);
  await expect(page.locator('iframe')).toHaveAttribute('src', /^blob:.*#page=63$/);
});

test('real course: works offline; full backup restores', async ({ page, context }, info) => {
  test.skip(!!process.env.E2E_BASE_URL, 'Written for the local build and not tried against the live site.');
  test.setTimeout(240_000);
  await firstLaunch(page);
  await page.getByRole('button', { name: 'Skip and use the defaults' }).click();
  await expect(page.getByRole('button', { name: /Start today/ })).toBeVisible();

  // The connection drops while the app is open, with the real course.
  await page.goto('/');
  await expect(page.getByRole('button', { name: /Start today/ })).toBeVisible();
  // Let the app fetch the session screen ahead of time before the network goes.
  await page.waitForTimeout(2_500);
  await context.setOffline(true);
  await expect(page.getByText('Offline. Keep the app open: study still works and saves on this device.')).toBeVisible();
  await page.getByRole('button', { name: /Start today/ }).click();
  await finishSession(page);
  const events = await count(page, 'events');
  expect(events).toBeGreaterThan(5);

  await context.setOffline(false);

  // Full backup, wipe everything including the course, and come back.
  await page.goto('/settings/#data');
  await page.getByRole('switch', { name: 'Include the course' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download backup' }).click()]);
  const path = join(info.outputDir, 'full-backup.json');
  await download.saveAs(path);
  await page.getByRole('button', { name: 'Reset this device' }).click();
  const dialog = page.getByRole('dialog', { name: 'Reset this device?' });
  await dialog.getByRole('switch', { name: 'Also remove the course' }).click();
  await dialog.getByLabel('Type RESET to confirm').fill('RESET');
  await dialog.getByRole('button', { name: 'Erase and reset' }).click();
  await expect(page).toHaveURL(/\/welcome\/$/);
  // The built-in course is back at once; progress is gone until restored.
  expect(await count(page, 'vocab')).toBe(C.words);
  expect(await count(page, 'events')).toBe(0);
  await page.getByRole('button', { name: 'Skip and use the defaults' }).click();
  await expect(page.getByRole('button', { name: /Start today/ })).toBeVisible();
  await page.goto('/settings/#data');
  await page.locator('#backup-file').setInputFiles(path);
  await expect(page.getByText('The course is inside this backup and will be restored with it.')).toBeVisible();
  await page.getByRole('button', { name: 'Replace and restore' }).click();
  await expect(page.getByText(/^Restored\./)).toBeVisible();
  expect(await count(page, 'vocab')).toBe(C.words);
  expect(await count(page, 'examples')).toBe(232);
  expect(await count(page, 'events')).toBe(events);
  await page.goto('/');
  await expect(page.getByText('1 day studied')).toBeVisible();
});

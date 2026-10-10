import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { count, finishSession, rows, shot } from './helpers';

// Walkthrough with the owner's real course, taken from the local launcher's
// loopback-only seed route. It is skipped wherever the private pack is absent
// (a clean clone, CI, a deployed copy). This file holds counts only, no course
// text. Screenshots it takes contain course content and go to the ignored
// evidence/ folder.

test.describe.configure({ mode: 'serial' });

async function seedAvailable(baseURL: string | undefined): Promise<boolean> {
  try {
    const res = await fetch(`${baseURL}/__local/status`);
    if (!res.ok) return false;
    const j = (await res.json()) as { pack: { name: string } | null };
    return !!j.pack && j.pack.name.includes('v2');
  } catch {
    return false;
  }
}

test.beforeEach(async ({ baseURL }, info) => {
  test.skip(!(await seedAvailable(baseURL)), 'The audited private course pack is not present on this machine.');
  mkdirSync(info.outputDir, { recursive: true });
});

async function install(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('/');
  await expect(page).toHaveURL(/\/welcome\/$/);
  await page.getByRole('button', { name: 'Use the pack found on this Mac' }).click();
  await expect(page.getByRole('heading', { name: /^Preview:/ })).toBeVisible();
}

test('real course: import shows true counts, and study, path, words and owner tools use it', async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await install(page);
  // Counts as audited: nothing is rounded up or hidden.
  await expect(page.getByText('35 of 36 course slots')).toBeVisible();
  await expect(page.getByText('466 of 467')).toBeVisible();
  await expect(page.getByText('232 of 232')).toBeVisible();
  const preview = page.locator('dl').filter({ hasText: 'Words held back' });
  await expect(preview.locator('div').filter({ hasText: 'Words held back' }).locator('dd')).toHaveText('1');
  await expect(preview.locator('div').filter({ hasText: 'Words with context practice' }).locator('dd')).toHaveText('291');
  await expect(preview.locator('div').filter({ hasText: 'Checked by you' }).locator('dd')).toHaveText('0');
  await shot(page, 'real', '01-import-preview');
  await page.getByRole('button', { name: 'Install this course' }).click();
  await expect(page.getByText(/Installed:/)).toBeVisible();
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page.getByRole('button', { name: /Start today/ })).toBeVisible();
  expect(await count(page, 'vocab')).toBe(467);
  expect(await count(page, 'lessons')).toBe(35);
  expect(await count(page, 'examples')).toBe(232);
  expect(await count(page, 'events')).toBe(0);
  await shot(page, 'real', '02-today');

  // First session with real words.
  await page.getByRole('button', { name: /Start today/ }).click();
  await expect(page.getByText('New word.')).toBeVisible();
  await page.waitForTimeout(300);
  await shot(page, 'real', '03-new-word');
  await finishSession(page, (n) => (n === 2 ? 'Missed it' : 'Good'));
  await shot(page, 'real', '04-summary');
  const introduced = await count(page, 'schedules');
  expect(introduced).toBeGreaterThanOrEqual(5);

  // Path: three parts, 35 lessons and the one reference slot.
  await page.goto('/path/');
  await expect(page.getByRole('heading', { level: 2 }).filter({ hasText: /^Part I+$/ })).toHaveCount(3);
  await expect(page.getByText('Reading in the workbook, not a word list.')).toHaveCount(1);
  await expect(page.getByRole('link', { name: /Read it in the Library \(PDF page 63, printed page 51\)/ })).toBeVisible();
  await shot(page, 'real', '05-path');

  // Words: all 467 listed; Arabic search works without vowel marks.
  await page.goto('/words/');
  await expect(page.getByText('467 of 467 words')).toBeVisible();
  const vocab = await rows<{ id: string; arabic: string; status: string; spellingNotes: unknown[] }>(page, 'vocab');
  const sample = vocab.find((v) => [...v.arabic].length >= 6 && !/[\s(]/.test(v.arabic))!;
  const bare = sample.arabic.normalize('NFC').replace(/[ً-ٰٟۖ-ۭ]/g, '');
  await page.getByLabel('Search words, meanings, lessons and your notes').fill(bare);
  await expect(page.getByText(/^[1-9]\d* of 467 words/)).toBeVisible();
  await expect(page.locator(`a[href="/word/?id=${sample.id}"]`)).toBeVisible();
  await page.getByLabel('Search words, meanings, lessons and your notes').fill('');
  await page.getByRole('button', { name: /^Filters/ }).click();
  await page.getByLabel('Content check').selectOption('held');
  await expect(page.getByText('1 of 467 words')).toBeVisible();
  await page.getByLabel('Content check').selectOption('spelling');
  await expect(page.getByText('36 of 467 words')).toBeVisible();
  await shot(page, 'real', '06-words-spelling-notes');
  expect(vocab.filter((v) => v.status === 'needs-review').length).toBe(1);

  // Owner tools: counts and queues match the audit.
  await page.goto('/admin/');
  await expect(page.getByRole('row', { name: 'All 35 467 466 1' })).toBeVisible();
  await expect(page.getByText(/Course outline: 36 slots, 35 with a lesson in the pack\./)).toBeVisible();
  await expect(page.getByText(/408 passed both automated checks .* 59 were compared by eye by the build agent; 0 reviewed by you/)).toBeVisible();
  await shot(page, 'real', '07-admin-course');
  await page.getByText('Review', { exact: true }).click();
  await expect(page.getByText('Words held back (1)')).toBeVisible();
  await expect(page.getByText('Spelling notes (36)')).toBeVisible();
  await expect(page.getByText('Ayah links held back (108)')).toBeVisible();
  await page.getByRole('button').filter({ hasText: /PDF page 85/ }).click();
  await expect(page.getByRole('dialog', { name: 'Review entry' }).getByText('Agent, by eye')).toBeVisible();
  await page.waitForTimeout(300);
  await shot(page, 'real', '08-admin-review-held-word');
  await page.getByRole('dialog', { name: 'Review entry' }).getByRole('button', { name: 'Close' }).last().click();
  await page.getByText('Ayah links held back (108)').click();
  await page.locator('ul button').first().click();
  await expect(page.getByRole('dialog', { name: 'Review highlighted word' })).toBeVisible();
  await page.waitForTimeout(300);
  await shot(page, 'real', '09-admin-review-link');
  await page.getByRole('dialog', { name: 'Review highlighted word' }).getByRole('button', { name: 'Close' }).last().click();

  // Context practice: ayah text is shown exactly as stored.
  await page.goto('/practice/');
  await page.getByText('Words in ayahs', { exact: true }).click();
  await page.getByRole('switch', { name: 'Include words I have not started' }).click();
  await expect(page.getByText(/cards will be drawn from 291 available/)).toBeVisible();
  await page.getByLabel('How many cards').selectOption('5');
  await page.getByRole('button', { name: 'Start practice' }).click();
  const examples = await rows<{ arabicText: string; status: string }>(page, 'examples');
  expect(examples.every((e) => e.status === 'source-checked')).toBe(true);
  const shown = (await page.locator('p.arabic-ayah').textContent()) as string;
  expect(examples.some((e) => e.arabicText === shown)).toBe(true);
  await page.waitForTimeout(300);
  await shot(page, 'real', '10-context-card');
  await finishSession(page);

  await page.goto('/progress/');
  await expect(page.getByRole('heading', { name: 'Recall after a gap' })).toBeVisible();
  await shot(page, 'real', '11-progress');
  expect(errors).toEqual([]);
});

test('real course: workbook in the Library matches its hash and opens at a word’s source page; works offline; full backup restores', async ({ page, context }, info) => {
  test.setTimeout(240_000);
  await install(page);
  await page.getByRole('button', { name: 'Install this course' }).click();
  await expect(page.getByText(/Installed:/)).toBeVisible();
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page.getByRole('button', { name: /Start today/ })).toBeVisible();

  await page.goto('/library/');
  const workbook = page.getByRole('listitem').filter({ hasText: 'how-to-understand-85-of-quran-bookmarks.pdf' });
  await workbook.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByText(/It matches a course source exactly \(same file hash\)\./)).toBeVisible({ timeout: 60_000 });
  const files = await rows<{ sha256: string; sourceId: string; size: number }>(page, 'libraryFiles');
  expect(files[0]).toMatchObject({ sourceId: 'workbook', size: 3457814, sha256: '549c1cd1472c3525a7d5b10bb3143dd3a300d673f7d85cc13feb92d388eff00f' });

  // A word's source link opens the workbook at its PDF page.
  const first = (await rows<{ id: string; courseOrder: number; sourceRef: { pdfPage: number } }>(page, 'vocab')).sort((a, b) => a.courseOrder - b.courseOrder)[0];
  await page.goto(`/word/?id=${first.id}`);
  await page.getByRole('link', { name: new RegExp(`PDF page ${first.sourceRef.pdfPage}`) }).click();
  await expect(page).toHaveURL(/\/library\/\?source=workbook&page=19/);
  await expect(page.locator('iframe')).toHaveAttribute('src', /^blob:.*#page=19$/);
  await page.waitForTimeout(1500);
  await shot(page, 'real', '12-library-source-page');

  // Offline with the real course.
  await page.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration())?.active && !!navigator.serviceWorker.controller, undefined, { timeout: 30_000 });
  await context.setOffline(true);
  await page.goto('/');
  await expect(page.getByText('Offline. Study still works and saves on this device.')).toBeVisible();
  await page.getByRole('button', { name: /Start today/ }).click();
  await finishSession(page);
  const events = await count(page, 'events');
  expect(events).toBeGreaterThan(5);
  await page.goto('/library/');
  await page.getByRole('button', { name: 'Open' }).click();
  await expect(page.locator('iframe')).toHaveAttribute('src', /^blob:/);
  await context.setOffline(false);

  // Full backup (progress + course), wipe everything, restore.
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
  expect(await count(page, 'vocab')).toBe(0);
  expect(await count(page, 'events')).toBe(0);
  await page.getByRole('button', { name: 'Skip and use the defaults' }).click();
  await expect(page.getByRole('heading', { name: 'No course is installed yet' })).toBeVisible();
  await page.goto('/settings/#data');
  await page.locator('#backup-file').setInputFiles(path);
  await expect(page.getByText('The course is inside this backup and will be restored with it.')).toBeVisible();
  await page.getByRole('button', { name: 'Replace and restore' }).click();
  await expect(page.getByText(/^Restored\./)).toBeVisible();
  expect(await count(page, 'vocab')).toBe(467);
  expect(await count(page, 'examples')).toBe(232);
  expect(await count(page, 'events')).toBe(events);
  await page.goto('/');
  await expect(page.getByText('1 day studied')).toBeVisible();
});

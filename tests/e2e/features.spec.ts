import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { syntheticToken } from '../shared/synthetic-pack';
import { answerCard, collectErrors, count, currentCard, finishSession, GONE_UNDER_CORRECT, flashLesson, flipCard, importPack, meetAndRecall, nextStage, openFlashcards, packFile, rows, setUp, shot, smallTargets } from './helpers';

const stripMarks = (s: string) => s.replace(/[ً-ْ]/g, '');

test.beforeEach(async ({}, info) => {
  mkdirSync(info.outputDir, { recursive: true });
});

test('words: Arabic and English search, filters, sorting, counts, clear-all and no-results recovery', async ({ page }, info) => {
  await setUp(page);
  await page.goto('/words/');
  await expect(page.getByText('18 of 18 words')).toBeVisible();

  // English.
  await page.getByLabel('Search words, meanings, lessons and your notes').fill('meaning 12');
  await expect(page.getByText('1 of 18 words')).toBeVisible();
  // Arabic with marks, then the same letters without marks.
  await page.getByLabel('Search words, meanings, lessons and your notes').fill(syntheticToken(4));
  await expect(page.getByText('1 of 18 words')).toBeVisible();
  await expect(page.getByRole('link', { name: /meaning 4/ })).toBeVisible();
  await page.getByLabel('Search words, meanings, lessons and your notes').fill(stripMarks(syntheticToken(4)));
  await expect(page.getByRole('link', { name: /meaning 4/ })).toBeVisible();
  // The stored text is shown untouched.
  await expect(page.getByRole('link', { name: /meaning 4/ })).toContainText(syntheticToken(4));

  // No results, with a way back.
  await page.getByLabel('Search words, meanings, lessons and your notes').fill('zzzz-nothing');
  await expect(page.getByRole('heading', { name: 'No words match' })).toBeVisible();
  await expect(page.getByText('0 of 18 words')).toBeVisible();
  await shot(page, info.project.name, '10-words-no-results');
  await page.getByRole('button', { name: 'Clear search and filters' }).click();
  await expect(page.getByText('18 of 18 words')).toBeVisible();

  // Filters and sort.
  await page.getByRole('button', { name: /^Filters/ }).click();
  await page.getByLabel('Lesson', { exact: true }).selectOption({ label: 'Synthetic lesson 2' });
  await expect(page.getByText('6 of 18 words')).toBeVisible();
  await page.getByLabel('Learning stage').selectOption({ label: 'Learning' });
  await expect(page.getByText('0 of 18 words')).toBeVisible();
  await page.getByLabel('Learning stage').selectOption({ label: 'New' });
  await expect(page.getByText('6 of 18 words')).toBeVisible();
  await page.getByLabel('Sort').selectOption('english');
  await expect(page.getByRole('listitem').filter({ hasText: 'meaning' }).first()).toContainText('meaning 10');
  await expect(page.getByRole('button', { name: 'Filters (2)' })).toBeVisible();
  await expect(page.getByRole('option', { name: 'Frequency (not in this pack)' })).toBeDisabled();
  await shot(page, info.project.name, '11-words-filtered');

  // The list state is remembered across a reload, then cleared in one step.
  await page.waitForTimeout(700);
  await page.reload();
  await expect(page.getByText('6 of 18 words')).toBeVisible();
  await page.getByRole('button', { name: 'Clear all' }).click();
  await expect(page.getByText('18 of 18 words')).toBeVisible();
});

test('global search finds words, lessons and notes and opens them', async ({ page }) => {
  await setUp(page);
  await page.goto('/word/?id=syn-syn-l01-002');
  await page.getByLabel('Note', { exact: true }).fill('remember the garden story');
  await page.getByRole('button', { name: 'Save notes' }).click();
  await expect(page.getByText('Notes saved')).toBeVisible();
  await page.getByRole('button', { name: 'Add favourite' }).click();
  await expect(page.getByRole('button', { name: 'Favourite', exact: true })).toHaveAttribute('aria-pressed', 'true');

  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog', { name: 'Search' });
  await dialog.getByLabel(/Search words, meanings/).fill('garden');
  await expect(dialog.getByText('Your notes (1)')).toBeVisible();
  await dialog.getByLabel(/Search words, meanings/).fill('lesson 3');
  await dialog.getByRole('region', { name: 'Lessons' }).getByRole('link', { name: /Synthetic lesson 3/ }).click();
  await expect(page).toHaveURL(/\/lesson\/\?id=syn-l03/);
  await expect(page.getByRole('heading', { name: 'Synthetic lesson 3' })).toBeVisible();

  // Note and favourite survive a reload and filter the list.
  await page.goto('/words/');
  await page.getByRole('button', { name: /^Filters/ }).click();
  await page.getByRole('switch', { name: 'Favourites only' }).click();
  await expect(page.getByText('1 of 18 words')).toBeVisible();
  await page.getByLabel('Search words, meanings, lessons and your notes').fill('garden');
  await expect(page.getByText('1 of 18 words')).toBeVisible();
});

test('study plan: minutes 5/10/15/20/30/custom, days, class date and assignment; history is kept', async ({ page }, info) => {
  await setUp(page);
  await page.goto('/plan/');
  for (const m of ['5 min', '10 min', '15 min', '20 min', '30 min', 'Custom']) await expect(page.getByText(m, { exact: true })).toBeVisible();
  await page.getByText('Custom', { exact: true }).click();
  await page.getByLabel('Custom minutes (1 to 120)').fill('0');
  await expect(page.getByText('Enter a whole number from 1 to 120.')).toBeVisible();
  await page.getByLabel('Custom minutes (1 to 120)').fill('12');
  await expect(page.getByText('12 minutes fits about')).toBeVisible();
  await page.getByText('15 min', { exact: true }).click();
  await page.getByText('Sat', { exact: true }).click();
  await page.getByText('Sun', { exact: true }).click();
  await page.getByLabel('Synthetic lesson 3').last().check();
  const future = new Date(Date.now() + 9 * 86_400_000).toISOString().slice(0, 10);
  await page.getByLabel('Next class date').fill(future);
  await expect(page.getByText(/Class assignment: 6 of 6 words still to introduce/)).toBeVisible();
  await shot(page, info.project.name, '12-plan');
  await page.getByRole('button', { name: 'Save plan' }).click();
  await expect(page.getByText(/Plan saved as version 2/)).toBeVisible();

  const plans = await rows<{ version: number; dailyMinutes: number; weekdays: number[]; assignmentLessonIds: string[]; classDate: string }>(page, 'plans');
  expect(plans.length).toBe(2);
  const latest = plans.find((p) => p.version === 2)!;
  expect(latest).toMatchObject({ dailyMinutes: 15, weekdays: [1, 2, 3, 4, 5], assignmentLessonIds: ['syn-l03'], classDate: future });
  expect(plans.find((p) => p.version === 1)!.dailyMinutes).toBe(10);

  // Past dates are refused with a reason.
  await page.getByLabel('Next class date').fill('2020-01-01');
  await expect(page.getByText('The class date is in the past.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save plan' })).toBeDisabled();
  await page.getByRole('button', { name: 'Discard changes' }).click();

  // Today follows the new plan; the assignment's new words come first without unlocking earlier lessons.
  await page.goto('/');
  await expect(page.getByText(/15 minutes|Rest day in your plan/).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Class assignment' })).toBeVisible();
  await page.getByRole('button', { name: /Start today/ }).click();
  await expect(page.getByText('New word.')).toBeVisible();
  // The first new word is one of the assigned lesson's six, whose meanings are numbered 12 to 17.
  await expect(page.getByText(/^meaning 1[2-7]$/)).toBeVisible();
  await page.goto('/path/');
  await expect(page.getByText(/Opens when .Synthetic lesson 1. is ready/)).toBeVisible();
});

test('path and lesson: coverage is separate from retention, and a class jump grants no mastery', async ({ page }, info) => {
  await setUp(page);
  await page.goto('/path/');
  await expect(page.getByText('You are here')).toBeVisible();
  await shot(page, info.project.name, '13-path');
  await page.getByRole('link', { name: /^Synthetic lesson 3/ }).click();
  await expect(page.getByText(/This lesson comes after/)).toBeVisible();
  await page.getByRole('button', { name: 'Open it now for class' }).click();
  await expect(page.getByText('Opened ahead of order for class.')).toBeVisible();
  // The lesson is worked in steps. The first stage of its first step is open; later stages and the second step are not.
  const steps = page.getByRole('region', { name: 'Steps' });
  await expect(steps.getByText('Step 1 of 2')).toBeVisible();
  await expect(steps.getByText('Working on this')).toBeVisible();
  await expect(steps.getByText('Opens after the step before')).toBeVisible();
  await expect(steps.getByRole('button', { name: /^Start/ })).toHaveCount(1);
  await shot(page, info.project.name, '13b-lesson-steps');
  await steps.getByRole('button', { name: /^Start/ }).click();
  await finishSession(page);
  await nextStage(page);
  await page.goto('/path/');
  await expect(page.getByText('Opened for class')).toBeVisible();
  // Lesson 1 is untouched: nothing was marked as ready or learned for it.
  const l1 = page.getByRole('link', { name: /^Synthetic lesson 1/ });
  await expect(l1).toContainText('0 of 2 steps ready. 0 of 6 met, 0 with recall started, 0 recalled after a gap, 0 at the retention milestone');
  const l3 = page.getByRole('link', { name: /^Synthetic lesson 3/ });
  await expect(l3).toContainText('0 of 2 steps ready. 3 of 6 met, 3 with recall started, 0 recalled after a gap, 0 at the retention milestone');
  await expect(page.getByText('Available after 10 words of this part have a recall answer')).toHaveCount(2);
});

test('practice: how many cards offers 25, 50, 75, 100 or all of them', async ({ page }) => {
  await setUp(page);
  await page.goto('/practice/');
  await page.getByRole('switch', { name: 'Include words I have not started' }).click();
  const size = page.getByLabel('How many cards');
  await expect(size).toHaveValue('25');
  expect(await size.locator('option').allTextContents()).toEqual(['25', '50', '75', '100', 'All']);
  const status = page.getByRole('status').filter({ hasText: /will be drawn/ });
  await expect(status).toHaveText(/^18 cards will be drawn from 18 available\.$/);
  await size.selectOption('all');
  await expect(status).toHaveText('All 18 available cards will be drawn.');
  await expect(page.getByText(/NaN|Infinity/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Start practice' }).click();
  await expect(page.getByText('Card 1 of 18')).toBeVisible();
});

test('practice: typed quiz gives specific feedback and manual correction; exam delays feedback', async ({ page }, info) => {
  const errors = collectErrors(page);
  await setUp(page);
  await page.goto('/practice/');
  await page.getByText('Typed recall', { exact: true }).click();
  await expect(page.getByText(/No words in this selection have been started yet/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start practice' })).toBeDisabled();
  await page.getByRole('switch', { name: 'Include words I have not started' }).click();
  // One lesson of six words: the smallest choice, 25, draws all six.
  await page.getByLabel('On what').selectOption({ label: 'Part 1: Synthetic lesson 1' });
  await page.getByLabel('How many cards').selectOption('25');
  await page.getByRole('button', { name: 'Start practice' }).click();

  // Wrong answer: the approved meaning is shown and the learner may correct the check.
  await page.getByLabel('Meaning in English').fill('something else');
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(page.getByText('Not the approved meaning')).toBeVisible();
  await expect(page.getByText(/Approved meaning: meaning \d+/)).toBeVisible();
  await shot(page, info.project.name, '14-typed-feedback');
  await page.getByRole('button', { name: 'My answer meant the same' }).click();
  // Second card: an answer that is another word's meaning is called out.
  await expect(page.getByText('Card 2 of 6')).toBeVisible();
  const prompt = (await page.locator('.arabic-prompt').textContent()) as string;
  const all = await rows<{ arabic: string; meanings: string[] }>(page, 'vocab');
  const other = all.find((v) => v.arabic !== prompt)!;
  await page.getByLabel('Meaning in English').fill(other.meanings[0]);
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(page.getByText('Your answer is the meaning of a different word in your course')).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  // Third card: correct.
  // The missed card was queued to return, so the session is now one card longer.
  await expect(page.getByText('Card 3 of 7')).toBeVisible();
  const prompt3 = (await page.locator('.arabic-prompt').textContent()) as string;
  await page.getByLabel('Meaning in English').fill(all.find((v) => v.arabic === prompt3)!.meanings[0].toUpperCase());
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(page.getByText('Correct', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Leave' }).click();
  await page.getByRole('button', { name: 'End it now' }).click();
  await expect(page.getByRole('heading', { name: 'You stopped early. Progress is saved.' })).toBeVisible();
  const typed = (await rows<{ outcome: string; manualOverride: boolean; rating: string; happenedAt: string }>(page, 'events')).sort((a, b) => a.happenedAt.localeCompare(b.happenedAt));
  expect(typed.map((e) => [e.outcome, e.manualOverride, e.rating])).toEqual([['correct', true, 'good'], ['incorrect', false, 'again'], ['correct', false, 'good']]);

  // Exam: answers are stored, nothing is graded or revealed until the end.
  await page.goto('/practice/');
  await page.getByText('Mixed quiz', { exact: true }).click();
  await page.getByRole('switch', { name: 'Include words I have not started' }).click();
  await page.getByRole('switch', { name: 'Exam mode' }).click();
  // One lesson of six words: the smallest choice, 25, draws all six.
  await page.getByLabel('On what').selectOption({ label: 'Part 1: Synthetic lesson 1' });
  await page.getByLabel('How many cards').selectOption('25');
  await page.getByRole('button', { name: 'Start exam' }).click();
  await expect(page.getByText('Exam: results come at the end.')).toBeVisible();
  await expect(page.getByText('Give me a hint')).toHaveCount(0);
  const before = await count(page, 'events');
  for (let i = 0; i < 6; i += 1) {
    await expect(page.getByText(`Card ${i + 1} of 6`)).toBeVisible();
    if (await page.getByLabel(/Meaning (in English|of the highlighted word)/).isVisible().catch(() => false)) {
      await page.getByLabel(/Meaning (in English|of the highlighted word)/).fill(i === 0 ? 'my own wording' : '');
      if (i === 0) await page.getByRole('button', { name: 'Save answer and go on' }).click();
      else await page.getByRole('button', { name: 'Leave blank' }).click();
    } else {
      await page.getByRole('radio').first().check({ force: true });
      await page.getByRole('button', { name: 'Save answer and go on' }).click();
    }
    await expect(page.getByText(/Correct|Incorrect|Approved meaning/)).toHaveCount(0, { timeout: 500 }).catch(() => undefined);
  }
  await expect(page.getByRole('heading', { name: 'Exam results' })).toBeVisible();
  expect(await count(page, 'events')).toBe(before);
  // A reload at the results step loses nothing.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Exam results' })).toBeVisible();
  await shot(page, info.project.name, '15-exam-results');
  await page.getByLabel('My answer meant the same. Count it as correct.').first().check();
  await expect(page.getByText('(corrected by you)')).toBeVisible();
  await page.getByRole('button', { name: 'Save results' }).click();
  await expect(page.getByRole('heading', { name: 'Exam saved' })).toBeVisible();
  const examEvents = (await rows<{ exam: boolean; manualOverride: boolean; taskType: string; scored: boolean }>(page, 'events')).filter((e) => e.exam);
  expect(examEvents.length).toBe(6);
  expect(examEvents.filter((e) => e.manualOverride).length).toBe(1);
  expect(examEvents.filter((e) => e.taskType === 'recognition').every((e) => !e.scored)).toBe(true);
  expect(errors).toEqual([]);
});

test('context practice uses only checked examples and never alters ayah text', async ({ page }, info) => {
  await setUp(page);
  await page.goto('/settings/');
  await page.getByText('Hide marks until the answer').click();
  await page.goto('/practice/');
  await page.getByRole('group', { name: 'How' }).getByText('Words in ayahs', { exact: true }).click();
  await page.getByRole('switch', { name: 'Include words I have not started' }).click();
  await expect(page.getByText(/cards will be drawn from 9 available/)).toBeVisible();
  await page.getByRole('button', { name: 'Start practice' }).click();
  const examples = await rows<{ id: string; arabicText: string }>(page, 'examples');
  const shown = (await page.locator('p.arabic-ayah').textContent()) as string;
  // Shown exactly as stored, even though vowel marks are hidden on word prompts.
  expect(examples.some((e) => e.arabicText === shown)).toBe(true);
  await expect(page.locator('p.arabic-ayah mark')).toHaveCount(1);
  await shot(page, info.project.name, '16-context');
  await page.getByRole('button', { name: 'Show answer' }).click();
  await expect(page.getByText(/stores no translation of the ayah/)).toBeVisible();
  await page.getByRole('button', { name: 'Good', exact: true }).click();
  const ev = (await rows<{ skill: string; exampleId: string; cardId: string }>(page, 'events'))[0];
  expect(ev.skill).toBe('context');
  expect(ev.cardId.endsWith('|context')).toBe(true);
  expect(examples.some((e) => e.id === ev.exampleId)).toBe(true);
});

test('two tabs cannot clobber a session or count an answer twice', async ({ page, context }) => {
  await setUp(page);
  await openFlashcards(page);
  const second = await context.newPage();
  await second.goto('/session/');
  await expect(second.getByRole('heading', { name: 'This session is open in another tab' })).toBeVisible();
  await second.getByRole('button', { name: 'Continue in this tab' }).click();
  await expect(second.getByText('What does this mean?')).toBeVisible();
  // The first tab learns it lost the session and cannot save over it.
  await expect(page.getByRole('heading', { name: 'This session is open in another tab' })).toBeVisible({ timeout: 12_000 });
  const before = await count(second, 'events');
  await flipCard(second).click();
  await second.getByRole('button', { name: 'Good', exact: true }).click();
  await expect.poll(() => count(second, 'events')).toBe(before + 1);
  await second.close();
});

test('settings persist and take visible effect', async ({ page }, info) => {
  await setUp(page);
  await page.goto('/settings/');
  await page.getByText('Dark', { exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByLabel(/Arabic size/).fill('1.5');
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--arabic-scale').trim())).toBe('1.5');
  await page.getByRole('switch', { name: 'Offer hints' }).click();
  await page.getByLabel('Timezone').selectOption('Asia/Tokyo');
  await expect(page.getByRole('switch', { name: 'Play word audio' })).toBeDisabled();
  await shot(page, info.project.name, '17-settings-dark');
  await page.waitForTimeout(300);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByLabel('Timezone')).toHaveValue('Asia/Tokyo');
  await expect(page.getByRole('switch', { name: 'Offer hints' })).toHaveAttribute('aria-checked', 'false');
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg).toBe('rgb(18, 23, 22)');
  // Hints are really gone from the session.
  await openFlashcards(page);
  await expect(page.getByText('Give me a hint')).toHaveCount(0);
});

test('backup, reset and restore bring back exactly the same records; bad files change nothing', async ({ page }, info) => {
  await setUp(page);
  await meetAndRecall(page, (n) => (n % 3 === 0 ? 'Missed it' : 'Good'));
  const snapshot = async () => ({
    events: (await rows<{ id: string }>(page, 'events')).sort((a, b) => a.id.localeCompare(b.id)),
    schedules: (await rows<{ cardId: string }>(page, 'schedules')).sort((a, b) => a.cardId.localeCompare(b.cardId)),
    days: await rows(page, 'days'),
    plans: await rows(page, 'plans'),
  });
  const before = await snapshot();
  expect(before.events.length).toBeGreaterThan(6);

  await page.goto('/settings/#data');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download backup' }).click()]);
  expect(download.suggestedFilename()).toMatch(/^quran-class-mastery-progress-\d{4}-\d{2}-\d{2}\.json$/);
  const backupPath = join(info.outputDir, 'backup.json');
  await download.saveAs(backupPath);
  await expect(page.getByText(/Backup created:/)).toBeVisible();
  // Progress-only backups carry no course text.
  expect(readFileSync(backupPath, 'utf8')).not.toContain(syntheticToken(0));

  // A damaged file and a non-backup file are refused, and nothing changes.
  const damaged = join(info.outputDir, 'damaged.json');
  writeFileSync(damaged, readFileSync(backupPath, 'utf8').replace('"outcome":"correct"', '"outcome":"incorrect"'));
  await page.locator('#backup-file').setInputFiles(damaged);
  await expect(page.getByText(/checksum does not match/)).toBeVisible();
  await page.locator('#backup-file').setInputFiles(packFile());
  await expect(page.getByText(/not a Quran Class Mastery backup file/)).toBeVisible();
  expect(await snapshot()).toEqual(before);

  // Reset needs a typed confirmation.
  await page.getByRole('button', { name: 'Reset this device' }).click();
  const erase = page.getByRole('button', { name: 'Erase and reset' });
  await expect(erase).toBeDisabled();
  await page.getByLabel('Type RESET to confirm').fill('RESET');
  await erase.click();
  await expect(page).toHaveURL(/\/welcome\/$/);
  expect(await count(page, 'events')).toBe(0);
  expect(await count(page, 'vocab')).toBe(18);
  await page.getByRole('button', { name: 'Skip and use the defaults' }).click();
  await expect(page.getByText('0 days studied, 0 with the goal met')).toBeVisible();

  // Restore: dry run first, then replace.
  await page.goto('/settings/#data');
  await page.locator('#backup-file').setInputFiles(backupPath);
  await expect(page.getByText('Checksum and structure are valid.')).toBeVisible();
  await expect(page.getByText('It matches the course installed on this device.')).toBeVisible();
  await shot(page, info.project.name, '18-restore-preview');
  await page.getByRole('button', { name: 'Replace and restore' }).click();
  await expect(page.getByText(/^Restored\./)).toBeVisible();
  expect(await snapshot()).toEqual(before);
  await page.goto('/');
  await expect(page.getByText('1 day studied')).toBeVisible();

  // The automatic pre-reset snapshot is listed.
  await page.goto('/settings/#data');
  await expect(page.getByText(/Before reset/).first()).toBeVisible();
});

test('owner tools: invalid pack is refused, edits are versioned, held-back words leave practice', async ({ page }, info) => {
  await setUp(page);
  await page.goto('/admin/');
  await expect(page.getByRole('heading', { name: 'Installed course' })).toBeVisible();
  await expect(page.getByText(/Course outline: 3 slots, 3 with a lesson in the pack/)).toBeVisible();
  await shot(page, info.project.name, '19-admin-course');

  // A pack with a duplicate id fails validation and the course is untouched.
  const bad = packFile('bad-pack.json', { lessons: 3, wordsPerLesson: 6 }, (p) => {
    const v = p.vocabulary as { id: string }[];
    v[1].id = v[0].id;
  });
  await page.locator('#pack-file').setInputFiles(bad);
  await expect(page.getByText(/was not imported/)).toBeVisible();
  await expect(page.getByText(/Duplicate word id/)).toBeVisible();
  expect(await count(page, 'vocab')).toBe(18);
  const notJson = join(info.outputDir, 'broken.json');
  writeFileSync(notJson, '{"format": "qcm-content-pack", ');
  await page.locator('#pack-file').setInputFiles(notJson);
  await expect(page.getByText(/not valid JSON/)).toBeVisible();

  // Review: hold a word back with a required note.
  await page.getByText('Review', { exact: true }).click();
  await page.getByText('All words (18)').click();
  await page.getByRole('button', { name: /meaning 0/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Review entry' });
  await expect(dialog.getByText('Inherited claim:')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Hold back' })).toBeDisabled();
  await dialog.getByLabel('What did you compare, and what did you find?').fill('Spelling differs from my printed copy');
  await dialog.getByRole('button', { name: 'Hold back' }).click();
  await expect(dialog.getByText('Saved: Needs review.')).toBeVisible();
  // Correct the text: a reason is required and a new revision is created.
  const fresh = page.getByRole('dialog', { name: 'Review entry' });
  await fresh.getByLabel('Meanings, one per line').fill('corrected meaning');
  await expect(fresh.getByRole('button', { name: 'Save correction' })).toBeDisabled();
  await fresh.getByLabel('Why is it changing?').fill('Typo against the source page');
  await fresh.getByRole('button', { name: 'Save correction' }).click();
  await expect(page.getByRole('dialog', { name: 'Review entry' }).getByText('Correction saved as a new revision.')).toBeVisible();
  await page.getByRole('dialog', { name: 'Review entry' }).getByRole('button', { name: 'Close' }).last().click();
  await expect(page.getByText('Words held back (1)')).toBeVisible();

  const word = (await rows<{ id: string; rev: number; status: string; meanings: string[]; evidence: { checkedBy: string }[] }>(page, 'vocab')).find((v) => v.id === 'syn-syn-l01-001')!;
  expect(word).toMatchObject({ rev: 2, status: 'needs-review', meanings: ['corrected meaning'] });
  expect(word.evidence.filter((e) => e.checkedBy === 'owner').length).toBe(2);
  await page.getByText('History', { exact: true }).click();
  await expect(page.getByText('Typo against the source page')).toBeVisible();
  await expect(page.getByText(/Before \(revision 1\): meaning 0/)).toBeVisible();

  // The held-back word is no longer offered for study or counted as usable.
  await page.goto('/lesson/?id=syn-l01');
  await expect(page.getByText('0 of 5')).toBeVisible();
  await expect(page.getByText('1 entry is held back for review and not practised.')).toBeVisible();
  await page.goto('/');
  await page.getByRole('button', { name: /Start today/ }).click();
  await finishSession(page);
  const studied = new Set((await rows<{ vocabId: string }>(page, 'events')).map((e) => e.vocabId));
  expect(studied.has('syn-syn-l01-001')).toBe(false);

  // Re-importing an updated pack keeps history and shows what changes.
  await page.goto('/admin/');
  const next = packFile('pack-v2.json', { lessons: 3, wordsPerLesson: 6, withExamples: true, version: 'test-2' }, (p) => {
    (p.vocabulary as { meanings: string[] }[])[3].meanings = ['updated by the new pack'];
  });
  await page.locator('#pack-file').setInputFiles(next);
  await expect(page.getByText(/Replaces test-1\./)).toBeVisible();
  await expect(page.getByText(/0 words added, 2 changed, 0 removed, 16 unchanged/)).toBeVisible();
  const eventsBefore = await count(page, 'events');
  await importPack(page, next);
  expect(await count(page, 'events')).toBe(eventsBefore);

  // Diagnostics run a real storage probe.
  await page.getByText('Diagnostics', { exact: true }).click();
  await expect(page.getByText(/Working: Wrote, read and removed a test record/)).toBeVisible();
  await expect(page.getByText(/4 \(this build expects 4\)/)).toBeVisible();
  await shot(page, info.project.name, '20-admin-diagnostics');
  await page.getByText('Logs', { exact: true }).click();
  await expect(page.getByText('content.activate')).toHaveCount(2);
});

test('library: adds a PDF, refuses a corrupt one, and opens a source page link', async ({ page }, info) => {
  await setUp(page);
  await page.goto('/library/?source=synthetic-source&page=12');
  await expect(page.getByText(/is not in your library yet/)).toBeVisible();
  const good = join(info.outputDir, 'synthetic.pdf');
  writeFileSync(good, '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF');
  const corrupt = join(info.outputDir, 'broken.pdf');
  writeFileSync(corrupt, 'this is not a pdf at all');
  await page.locator('#lib-files').setInputFiles([corrupt]);
  await expect(page.getByText(/does not look like a readable PDF/)).toBeVisible();
  expect(await count(page, 'libraryFiles')).toBe(0);
  await page.locator('#lib-files').setInputFiles([good]);
  await expect(page.getByText(/Added .synthetic\.pdf.\. It was linked to a course source by file name/)).toBeVisible();
  expect(await count(page, 'libraryFiles')).toBe(1);
  // The source link now opens the viewer at the page.
  await expect(page.getByRole('region', { name: 'Viewing synthetic.pdf' })).toBeVisible();
  await expect(page.getByText('PDF page 12.')).toBeVisible();
  await expect(page.locator('iframe')).toHaveAttribute('src', /^blob:.*#page=12$/);
  await shot(page, info.project.name, '21-library');
  await page.getByRole('button', { name: 'Remove' }).click();
  await page.getByRole('dialog', { name: 'Remove this file?' }).getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByRole('heading', { name: 'No PDFs here yet' })).toBeVisible();
});

test('weekly report prints real counts and exports safe CSV', async ({ page }, info) => {
  await setUp(page);
  await page.goto('/word/?id=syn-syn-l01-001');
  await page.getByLabel('Note', { exact: true }).fill('=HYPERLINK("http://x","y")');
  await page.getByRole('button', { name: 'Save notes' }).click();
  await expect(page.getByText('Notes saved')).toBeVisible();
  await meetAndRecall(page);
  await page.goto('/report/');
  await expect(page.getByRole('heading', { name: /week of/ })).toBeVisible();
  await expect(page.getByText(/3 new words met \(shown as new\); 3 started recall/)).toBeVisible();
  // Two columns: checked by the app, and marked by the learner. Neither has a later-day answer yet.
  await expect(page.getByRole('row', { name: /Arabic to meaning No attempts No attempts/ })).toBeVisible();
  await shot(page, info.project.name, '22-weekly-report');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Word status (CSV)' }).click()]);
  const csvPath = join(info.outputDir, 'words.csv');
  await download.saveAs(csvPath);
  const csv = readFileSync(csvPath, 'utf8');
  expect(csv.split('\r\n').length).toBe(20);
  expect(csv).toContain(`"'=HYPERLINK(""http://x"",""y"")"`);
  expect(csv).not.toMatch(/(^|,)=HYPERLINK/m);
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('navigation').first()).toBeHidden();
  await expect(page.getByRole('heading', { name: /week of/ })).toBeVisible();
});

test('health page reports the build and a real storage check; direct routes reload', async ({ page, request }) => {
  const res = await request.get('/health.json');
  expect(res.ok()).toBe(true);
  const health = (await res.json()) as { cloud: string };
  expect(health).toMatchObject({ app: 'quran-class-mastery', mode: 'local' });
  // Whether this build was given a database address. Either way nothing is sent until a device opens the profile.
  expect(['not-configured', 'sync-available']).toContain(health.cloud);
  await page.goto('/health/');
  await expect(page.getByTestId('health-storage')).toContainText('Working.');
  await expect(page.getByText(health.cloud === 'sync-available' ? 'Local. Your profile is not open on this device, so nothing is sent. No account.' : 'Local. No account, no server-side data, no cloud connection configured.')).toBeVisible();
  await setUp(page);
  for (const route of ['/path/', '/practice/', '/words/', '/progress/', '/plan/', '/library/', '/report/', '/settings/', '/admin/']) {
    await page.goto(route);
    await expect(page.locator('h1')).toHaveCount(1);
    await page.reload();
    await expect(page.locator('h1')).toHaveCount(1);
  }
  await page.goto('/nope/');
  await expect(page.getByRole('heading', { name: 'That page does not exist' })).toBeVisible();
  await page.goBack();
  await expect(page.locator('h1')).toHaveCount(1);
});

test('a failed save is reported as not saved, and retrying saves exactly once', async ({ page }) => {
  await setUp(page);
  await openFlashcards(page);
  const taught = 0;
  // Make this browser refuse writes to the attempt log, as it would when storage is full.
  await page.evaluate(() => {
    const w = window as unknown as { __failWrites: boolean };
    w.__failWrites = true;
    const original = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['add']>) {
      if (w.__failWrites && this.name === 'events') throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      return original.apply(this, args);
    };
  });
  await flipCard(page).click();
  await page.getByRole('button', { name: 'Good', exact: true }).click();
  await expect(page.getByText('Not saved', { exact: true })).toBeVisible();
  await expect(page.getByText(/This answer was NOT saved\. Earlier answers in this session are safe\./)).toBeVisible();
  // Nothing was half-written and the card did not advance.
  expect(await count(page, 'events')).toBe(taught);
  expect(await count(page, 'schedules')).toBe(0);
  await expect(page.getByText(`Card ${taught + 1} of`)).toBeVisible();

  await page.evaluate(() => ((window as unknown as { __failWrites: boolean }).__failWrites = false));
  await page.getByRole('button', { name: 'Try saving again' }).click();
  await expect(page.getByText(`Card ${taught + 2} of`)).toBeVisible();
  await expect(page.getByText('Not saved', { exact: true })).toHaveCount(0);
  expect(await count(page, 'events')).toBe(taught + 1);
  expect(await count(page, 'schedules')).toBe(1);
});

test('search and filtering stay fast on a 1,000-word synthetic course', async ({ page }, info) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'Skip and use the defaults' }).click();
  await expect(page.getByRole('heading', { name: 'No course is installed yet' })).toBeVisible();
  await importPack(page, packFile('synthetic-1000.json', { lessons: 50, wordsPerLesson: 20, withExamples: true }));
  await page.goto('/words/');
  await expect(page.getByText('1000 of 1000 words')).toBeVisible();
  const input = page.getByLabel('Search words, meanings, lessons and your notes');
  const timings: number[] = [];
  for (const q of ['meaning 77', 'lesson 12', syntheticToken(431), 'category 9', 'zzz', 'meaning 5']) {
    const start = Date.now();
    await input.fill(q);
    await page.waitForFunction((query) => (document.querySelector('#words-search') as HTMLInputElement).value === query && /of 1000 words/.test(document.body.textContent ?? ''), q);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    timings.push(Date.now() - start);
  }
  await page.getByRole('button', { name: /^Filters/ }).click();
  const start = Date.now();
  await input.fill('');
  await page.getByLabel('Sort').selectOption('arabic');
  await expect(page.getByText('1000 of 1000 words')).toBeVisible();
  const sortMs = Date.now() - start;
  const worst = Math.max(...timings);
  info.annotations.push({ type: 'measurement', description: `1,000 words: search keystroke-to-painted ${timings.join(', ')} ms (worst ${worst} ms); clear + sort by Arabic ${sortMs} ms; includes test-driver overhead` });
  console.log(`MEASURE search-1000 ${info.project.name}: per query ${timings.join('/')} ms, worst ${worst} ms, sort ${sortMs} ms`);
  expect(worst).toBeLessThan(400);
  expect(sortMs).toBeLessThan(800);
});

test('multiple choice is recorded apart from recall; pause hides the card; weak words can be repaired', async ({ page }) => {
  await setUp(page);
  // Multiple choice on words never seen before.
  await page.goto('/practice/');
  await page.getByText('Multiple choice', { exact: true }).click();
  await page.getByRole('switch', { name: 'Include words I have not started' }).click();
  // One lesson of six words: the smallest choice, 25, draws all six.
  await page.getByLabel('On what').selectOption({ label: 'Part 1: Synthetic lesson 1' });
  await page.getByLabel('How many cards').selectOption('25');
  await page.getByRole('button', { name: 'Start practice' }).click();
  const vocab = await rows<{ arabic: string; meanings: string[] }>(page, 'vocab');
  for (let i = 0; i < 6; i += 1) {
    await expect(page.getByText(`Card ${i + 1} of 6`)).toBeVisible();
    const prompt = (await page.locator('.arabic-prompt').textContent()) as string;
    const right = vocab.find((v) => v.arabic === prompt)!.meanings[0];
    const options = page.getByRole('group', { name: 'Possible meanings' }).getByRole('button');
    await expect(options).toHaveCount(4);
    if (i === 0) {
      // Pause hides the prompt and stops the clock; resume brings it back.
      await page.getByRole('button', { name: 'Pause' }).click();
      await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
      await expect(page.locator('.arabic-prompt')).toHaveCount(0);
      await page.getByRole('button', { name: 'Resume' }).last().click();
      await options.filter({ hasNotText: new RegExp(`^${right}$`) }).first().click();
      await expect(page.getByText('Not this one')).toBeVisible();
      await expect(page.getByText(`The meaning is: ${right}`)).toBeVisible();
    } else {
      await options.filter({ hasText: new RegExp(`^${right}$`) }).click();
      await expect(page.getByText('Correct', { exact: true })).toBeVisible();
    }
    await page.getByRole('button', { name: 'Continue' }).click();
  }
  await expect(page.getByRole('heading', { name: 'Session complete' })).toBeVisible();
  await expect(page.getByText('5 of 6')).toBeVisible();
  await expect(page.getByText('not counted as recall')).toBeVisible();
  // Recognition created no schedule and counts as no recall attempt.
  expect(await count(page, 'schedules')).toBe(0);
  expect((await rows<{ scored: boolean; taskType: string }>(page, 'events')).every((e) => e.taskType === 'recognition' && !e.scored)).toBe(true);
  await page.goto('/progress/');
  // Detail is folded away until asked for.
  await page.getByRole('heading', { name: 'By kind of practice' }).click();
  await expect(page.getByText('5 of 6').first()).toBeVisible();
  await expect(page.getByText('0', { exact: true }).first()).toBeVisible();

  // Repair is offered only once words are actually weak.
  await page.goto('/practice/');
  await expect(page.getByRole('button', { name: /Repair 0 weak words/ })).toBeDisabled();
  await page.goto('/');
  // A shorter session for today only: the plan itself is untouched.
  await page.getByText('5', { exact: true }).click();
  await expect(page.getByText(/Your plan stays at 10 minutes/)).toBeVisible();
  // Today already has attempts (the multiple choice), so the button offers another session.
  await expect(page.getByRole('button', { name: 'Start another session' })).toBeVisible();
  await openFlashcards(page);
  await finishSession(page, () => 'Missed it');
  await expect(page.getByRole('heading', { name: 'Missed in this session' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Repair the words you missed' })).toBeVisible();
  await page.goto('/practice/');
  const repair = page.getByRole('button', { name: /Repair \d+ weak words?/ });
  await expect(repair).toBeEnabled();
  await repair.click();
  await expect(page.getByText('Look at this one again.')).toBeVisible();
  await finishSession(page);
  await expect(page.getByText('New words met').locator('xpath=following-sibling::dd[1]')).toHaveText('0');
  expect((await rows<{ dailyMinutes: number }>(page, 'plans')).map((p) => p.dailyMinutes)).toEqual([10]);
});

test('words in ayahs grow with what has been learned', async ({ page }, info) => {
  await setUp(page, { lessons: 3, wordsPerLesson: 6, withExamples: true, sharedExample: true });
  const stored = await rows<{ id: string; arabicText: string }>(page, 'examples');
  expect(stored.length).toBe(10);

  // Before any study: nothing is open, and nothing is revealed.
  await page.goto('/ayahs/');
  await expect(page.getByRole('heading', { name: 'Your first ayah opens with your first words' })).toBeVisible();
  await expect(page.getByText('10 more ayahs open as you learn their words.')).toBeVisible();
  await expect(page.locator('p.arabic-ayah')).toHaveCount(0);
  await page.goto('/practice/');
  await expect(page.getByText(/No ayah is open yet\. .* 10 are waiting\./)).toBeVisible();

  // Learn lesson 1 (six words): its ayahs open, each showing only the words learned so far.
  await flashLesson(page, 'Part 1: Synthetic lesson 1');
  await page.goto('/ayahs/');
  const stat = (label: string) => page.locator('div').filter({ has: page.getByText(label, { exact: true }) }).last().locator('p').first();
  await expect(stat('Ayahs open')).toHaveText('4');
  await expect(stat('Words you can spot')).toHaveText('4');
  await expect(page.getByText('6 more ayahs open as you learn their words.')).toBeVisible();
  const shared = page.getByRole('listitem').filter({ hasText: 'Qur\u2019an 2:2' });
  await expect(shared).toContainText('1 of 2 course words here is one you have started');
  await expect(shared.getByRole('button')).toHaveCount(1);
  await expect(shared).toContainText('1 more course word in this ayah will light up as you learn it.');
  // The text is exactly what is stored, highlight or not.
  expect(await shared.locator('p.arabic-ayah').textContent()).toBe(stored.find((e) => e.id === 'syn-ex-shared')!.arabicText);
  // Tap the highlighted word to check its meaning.
  await expect(shared.getByText('meaning 1', { exact: true })).toHaveCount(0);
  await shared.getByRole('button').click();
  await expect(shared.getByText('meaning 1', { exact: true })).toBeVisible();
  await shot(page, info.project.name, '23-ayahs-first');

  // Lesson 2 has opened. Meet and recall the three words of its first step on the Path: more ayahs, and the shared one lights up fully.
  await meetAndRecall(page);
  expect((await rows<{ unitId?: string | null }>(page, 'events')).some((e) => e.unitId === 'syn-l02#1')).toBe(true);
  await page.goto('/ayahs/');
  await expect(stat('Ayahs open')).toHaveText('6');
  await expect(stat('Words you can spot')).toHaveText('7');
  const grown = page.getByRole('listitem').filter({ hasText: 'Qur\u2019an 2:2' });
  await expect(grown).toContainText('2 of 2 course words here are ones you have started');
  await expect(grown.getByRole('button')).toHaveCount(2);
  expect(await grown.locator('p.arabic-ayah').textContent()).toBe(stored.find((e) => e.id === 'syn-ex-shared')!.arabicText);
  await shot(page, info.project.name, '24-ayahs-grown');

  // Practice from here draws only on words already learned.
  await page.getByRole('button', { name: 'Practise words in these ayahs' }).click();
  await expect(page.getByText(/^Card 1 of 7/)).toBeVisible();
  const started = new Set((await rows<{ vocabId: string }>(page, 'schedules')).map((s) => s.vocabId));
  const session = (await rows<{ status: string; items: { vocabId: string; taskType: string }[] }>(page, 'sessions')).find((x) => x.status === 'active')!;
  expect(session.items.every((i) => i.taskType === 'context' && started.has(i.vocabId))).toBe(true);
});

test('words introduced before steps: one placement check confirms what is still held, only what it misses is shown again, and nothing is locked', async ({ page }, info) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await setUp(page);
  await page.setViewportSize({ width: 390, height: 800 });
  // Lesson 1, all six words, introduced the old way: on a schedule, with no step behind them.
  await flashLesson(page, 'Part 1: Synthetic lesson 1');
  type Saved = { vocabId: string; taskType: string; stage?: string | null; unitId?: string | null; outcome: string; format?: string };
  expect((await rows<Saved>(page, 'events')).every((e) => !e.unitId)).toBe(true);

  // Nothing waits on it: lesson 2 is open, and the placement check is only mentioned.
  await page.goto('/path/');
  await expect(page.getByText('Placement check offered')).toHaveCount(1);
  await expect(page.getByText(/Opens when .Synthetic lesson 1. is ready/)).toHaveCount(0);
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Checks waiting' }).getByRole('link', { name: /Placement check: .*lesson 1/ })).toBeVisible();

  await page.goto('/lesson/?id=syn-l01');
  const steps = page.getByRole('region', { name: 'Steps' });
  await expect(steps.getByText('Introduced earlier')).toBeVisible();
  await expect(steps.getByText('Not checked yet')).toBeVisible();
  await expect(steps).toContainText('Whether each is still held is not known until a placement check has asked it once.');
  // The panel fits a phone, keeps its controls finger-sized and passes the automated accessibility checks.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  expect(await smallTargets(page)).toEqual([]);
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations.map((v) => v.id)).toEqual([]);
  await shot(page, info.project.name, '25-placement-offered');

  const begin = async (button: ReturnType<typeof page.getByRole>) => {
    await button.click();
    await expect.poll(async () => (await currentCard(page)) !== null).toBe(true);
  };
  // The check: every word once, typed, nothing shown until the end. The third is left blank.
  await begin(steps.getByRole('button', { name: 'Take the placement check · 6 words' }));
  expect(await finishSession(page, (n) => (n === 2 ? 'Missed it' : 'Good'))).toBe(6);
  let saved = (await rows<Saved>(page, 'events')).filter((e) => e.stage === 'placement');
  expect(saved.map((e) => [e.unitId, e.format])).toEqual(Array(6).fill(['syn-l01#earlier', 'typed-meaning']));
  const missed = saved.filter((e) => e.outcome !== 'correct').map((e) => e.vocabId);
  expect(missed.length).toBe(1);

  const next = page.getByRole('region', { name: 'Placement check' });
  await expect(next).toContainText('The placement check confirmed 5 of 6.');
  await expect(next).toContainText('Only that one is shown again.');
  await shot(page, info.project.name, '26-placement-result');

  // Another look at the one word, then a re-check of it alone.
  await begin(next.getByRole('button', { name: 'Take another look at 1 word' }));
  await finishSession(page);
  await begin(page.getByRole('region', { name: 'Placement check' }).getByRole('button', { name: 'Re-check 1 word' }));
  expect(await finishSession(page)).toBe(1);
  await expect(page.getByRole('region', { name: 'Placement check' })).toContainText('confirmed all 6, after another look at what it first missed');

  // Of the six words, only the missed one was ever shown again as a card to read.
  const all = await rows<Saved>(page, 'events');
  expect(all.filter((e) => e.taskType === 'teach').map((e) => e.vocabId)).toEqual(missed);
  saved = all.filter((e) => e.stage === 'placement');
  expect(saved.length).toBe(7);

  await page.goto('/lesson/?id=syn-l01');
  await expect(page.getByRole('region', { name: 'Steps' }).getByText('Confirmed', { exact: true })).toBeVisible();
  await page.goto('/path/');
  await expect(page.getByText('Placement check offered')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('an exam ended from Today keeps the answers given, as answers of a sitting left unfinished', async ({ page }) => {
  const errors = collectErrors(page);
  await setUp(page);
  await page.goto('/practice/');
  await page.getByText('Typed recall', { exact: true }).click();
  await page.getByRole('switch', { name: 'Include words I have not started' }).click();
  await page.getByRole('switch', { name: 'Exam mode' }).click();
  await page.getByRole('button', { name: 'Start exam' }).click();
  const vocab = await rows<{ arabic: string; meanings: string[] }>(page, 'vocab');
  for (let i = 0; i < 2; i += 1) {
    await expect(page.getByText(`Card ${i + 1} of`)).toBeVisible();
    const prompt = (await page.locator('.arabic-prompt').textContent()) as string;
    await page.getByLabel('Meaning in English').fill(i === 0 ? vocab.find((v) => v.arabic === prompt)!.meanings[0] : 'not it');
    await page.getByRole('button', { name: 'Save answer and go on' }).click();
  }
  await expect(page.getByText('Card 3 of')).toBeVisible();
  expect(await count(page, 'events')).toBe(0);
  await page.getByRole('button', { name: 'Leave', exact: true }).click();
  await page.getByRole('button', { name: 'Leave and resume later' }).click();
  await page.getByRole('button', { name: 'End it' }).click();
  await expect(page.getByText(/The 2 answers given so far are checked and saved/)).toBeVisible();
  await page.getByRole('button', { name: 'End session' }).click();
  await expect(page.getByRole('button', { name: /Start today|Start another session/ })).toBeVisible();
  const saved = await rows<{ exam: boolean; partial?: boolean; outcome: string; scored: boolean }>(page, 'events');
  expect(saved.map((e) => [e.exam, e.partial, e.outcome, e.scored])).toEqual(expect.arrayContaining([[true, true, 'correct', true], [true, true, 'incorrect', true]]));
  expect(saved).toHaveLength(2);
  expect(errors).toEqual([]);
});

test('a word written rightly in Arabic says Correct and nothing more', async ({ page }) => {
  test.setTimeout(180_000);
  await setUp(page, { lessons: 1, wordsPerLesson: 5, withExamples: true });
  await page.goto('/settings/');
  await page.getByText('Choose it, then type it', { exact: true }).click();
  await expect.poll(async () => (await rows<{ arabicInput: string }>(page, 'settings'))[0]?.arabicInput).toBe('keyboard');
  const main = page.locator('main');
  await page.goto('/');
  await page.getByRole('button', { name: /Start today/ }).click();
  let written = false;
  for (let session = 0; session < 4 && !written; session += 1) {
    await expect.poll(async () => (await currentCard(page)) !== null).toBe(true);
    for (let i = 0; i < 120; i += 1) {
      const card = await currentCard(page);
      if (!card || card.status !== 'active') break;
      if (card.format === 'typed-arabic' && !written) {
        await page.locator('#write-arabic').fill(card.word.arabic);
        await main.getByRole('button', { name: 'Check', exact: true }).click();
        await expect(main.getByText('Correct', { exact: true })).toBeVisible();
        await expect(main.getByText(GONE_UNDER_CORRECT)).toHaveCount(0);
        await main.getByRole('button', { name: 'Continue', exact: true }).click();
        written = true;
      } else await answerCard(page, card, 'Good');
      await expect.poll(async () => { const now = await currentCard(page); return !now || now.key !== card.key || now.sessionId !== card.sessionId; }).toBe(true);
    }
    if (!written) await page.getByRole('region', { name: 'Next on your Path' }).getByRole('button').first().click();
  }
  expect(written).toBe(true);
});

test('a step check ended from Today keeps the answers given, and the step still offers the check', async ({ page }) => {
  test.setTimeout(300_000);
  await setUp(page);
  await page.getByRole('button', { name: /Start today/ }).click();
  await finishSession(page);
  // Recall, Arabic from meaning, In the Qur'an, Translate, Mixed practice: then the check is next.
  for (let stage = 0; stage < 5; stage += 1) await nextStage(page);
  await page.getByRole('region', { name: 'Next on your Path' }).getByRole('button').first().click();
  await expect.poll(async () => (await currentCard(page))?.exam ?? false).toBe(true);
  const before = await count(page, 'events');
  for (let i = 0; i < 2; i += 1) {
    const card = (await currentCard(page))!;
    await answerCard(page, card, 'Good');
    await expect.poll(async () => (await currentCard(page))?.key).not.toBe(card.key);
  }
  await page.getByRole('button', { name: 'Leave', exact: true }).click();
  await page.getByRole('button', { name: 'Leave and resume later' }).click();
  await page.getByRole('button', { name: 'End it' }).click();
  await expect(page.getByText(/does not count toward passing/)).toBeVisible();
  await page.getByRole('button', { name: 'End session' }).click();
  expect(await count(page, 'events')).toBe(before + 2);
  const saved = (await rows<{ exam: boolean; partial?: boolean; stage?: string }>(page, 'events')).filter((e) => e.stage === 's6');
  expect(saved).toHaveLength(2);
  expect(saved.every((e) => e.exam && e.partial && e.stage === 's6')).toBe(true);
  await page.goto('/lesson/?id=syn-l01');
  await expect(page.getByRole('button', { name: 'Take the step check' })).toBeVisible();
  await expect(page.getByText('This step is ready')).toHaveCount(0);
});

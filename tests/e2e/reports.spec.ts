import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { collectErrors, count, currentCard, finishSession, isOwnersCourse, meetAndRecall, nextStage, phoneProblems, rows, setUp, shot } from './helpers';

// What the screens say after study, and what they are careful not to say:
// met is not recalled, a retry is not a first try, a day before the learner
// started was not missed. Synthetic course, disposable profile. The last test
// uses the built-in course, for the screen that links it to the whole text.

const figure = (page: Page, label: string) => page.getByText(label, { exact: true }).locator('xpath=following-sibling::dd[1]');
const stat = (page: Page, label: string) => page.locator('div').filter({ has: page.getByText(label, { exact: true }) }).last().locator('p').first();
const phone = (name: string) => name !== 'desktop-chromium';

test('four words met and picked out, nothing recalled: every screen says met 4, recall 0, and no day before the start is held against the learner', async ({ page }, info) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  // A Sunday, so that the six days before it are in the same week.
  await page.clock.setFixedTime(new Date('2026-10-11T15:00:00Z'));
  await setUp(page, { lessons: 3, wordsPerLesson: 8, withExamples: true });

  // Before any study: the week has no day marked against a learner who started today.
  const week = page.getByRole('region', { name: 'This week' });
  await expect(week.getByRole('listitem')).toHaveCount(7);
  const labels = await week.getByRole('listitem').evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
  expect(labels).toEqual(['Mon: before you started', 'Tue: before you started', 'Wed: before you started', 'Thu: before you started', 'Fri: before you started', 'Sat: before you started', 'Sun: not yet']);
  await shot(page, info.project.name, 'rp-01-today-fresh-sunday');
  if (phone(info.project.name)) expect(await phoneProblems(page, 'Today, first day')).toEqual([]);

  // The Meet stage of the first step: four words shown, then picked out from choices. The first choice is missed.
  await page.getByRole('button', { name: /Start today/ }).click();
  await expect(page).toHaveURL(/\/session\/$/);
  let missed = false;
  await finishSession(page, (n, card) => {
    if (!missed && card.format === 'mc-meaning') {
      missed = true;
      return 'Missed it';
    }
    return 'Good';
  });

  // The summary: four met, no recall asked, and the milestone says practice, not recall.
  await expect(figure(page, 'New words met')).toHaveText('4');
  await expect(figure(page, 'Recall attempts')).toHaveText('0');
  await expect(figure(page, 'Unaided correct')).toHaveText('0');
  await expect(page.getByText('New words count as met, not as recalled or retained. No recall has been asked for yet')).toBeVisible();
  const milestone = page.getByText('First study day').locator('xpath=ancestor::*[self::li or self::div][1]');
  await expect(milestone).toContainText('You completed your first practice: reading new words and choosing among answers.');
  await expect(page.getByText('You completed your first recall attempt')).toHaveCount(0);
  // Chosen answers: first tries, with the card that came back counted apart.
  await expect(page.getByText('first tries, chosen from options; not counted as recall')).toBeVisible();
  await expect(page.getByText('2 of 2 on cards that came back')).toBeVisible();
  await shot(page, info.project.name, 'rp-02-meet-summary');
  if (phone(info.project.name)) expect(await phoneProblems(page, 'Meet summary')).toEqual([]);

  // Nothing was recalled, so nothing is on a schedule. None is made up.
  expect(await count(page, 'schedules')).toBe(0);
  const events = await rows<{ taskType: string; format?: string; outcome: string; vocabId: string }>(page, 'events');
  const shown = new Set(events.filter((e) => e.taskType === 'teach').map((e) => e.vocabId));
  expect(shown.size).toBe(4);
  const choices = events.filter((e) => e.format === 'mc-meaning');
  expect(choices.map((e) => e.outcome).sort()).toEqual(['correct', 'correct', 'correct', 'correct', 'correct', 'incorrect']);

  // The Path and the lesson.
  await page.goto('/path/');
  const lesson = page.getByRole('link', { name: /^Synthetic lesson 1/ });
  await expect(lesson).toContainText('4 of 8 met, 0 with recall started, 0 recalled after a gap, 0 at the retention milestone');
  await shot(page, info.project.name, 'rp-03-path-after-meet');
  await lesson.click();
  await expect(figure(page, 'Met')).toHaveText('4 of 8');
  await expect(figure(page, 'Recall started')).toHaveText('0');
  await expect(figure(page, 'Recalled after a gap')).toHaveText('0');
  await expect(figure(page, 'Retention milestone')).toHaveText('0');
  await expect(page.getByText('Quizzes open once at least one word of this lesson has a recall answer.')).toBeVisible();
  await shot(page, info.project.name, 'rp-04-lesson-after-meet');
  if (phone(info.project.name)) expect(await phoneProblems(page, 'Lesson after Meet')).toEqual([]);

  // A word that was met, and one that was not.
  const [metId] = [...shown];
  await page.goto(`/word/?id=${encodeURIComponent(metId)}`);
  const record = page.getByRole('region', { name: 'Your record, by skill' });
  await expect(record.getByRole('listitem').first()).toContainText('Met');
  await expect(record.getByRole('listitem').first()).toContainText('Not yet asked to recall, so nothing is known about whether it is remembered.');
  await shot(page, info.project.name, 'rp-05-word-met');
  const allIds = (await rows<{ id: string }>(page, 'vocab')).map((v) => v.id);
  await page.goto(`/word/?id=${encodeURIComponent(allIds.find((id) => !shown.has(id)) as string)}`);
  await expect(page.getByRole('region', { name: 'Your record, by skill' }).getByRole('listitem').first()).toContainText('Not met yet.');

  // The word list can be asked for exactly the words that were met.
  await page.goto('/words/');
  await page.getByText('Filters', { exact: false }).first().click().catch(() => undefined);
  await page.getByLabel('Stage').selectOption({ label: 'Met' });
  await expect(page.getByText(/^4 of 24/).or(page.getByText(/\b4 words?\b/)).first()).toBeVisible();

  // Progress.
  await page.goto('/progress/');
  const standing = page.getByRole('region', { name: 'Where you stand' });
  const standingAt = (label: string) => standing.getByText(label, { exact: true }).locator('xpath=preceding-sibling::p[1]');
  await expect(standingAt('Met')).toHaveText('4');
  await expect(standingAt('Recall started')).toHaveText('0');
  await expect(standingAt('Recalled after a gap')).toHaveText('0');
  await expect(standingAt('Holding')).toHaveText('0');
  await expect(page.getByText('Not tested yet').first()).toBeVisible();
  await shot(page, info.project.name, 'rp-06-progress-after-meet');
  if (phone(info.project.name)) expect(await phoneProblems(page, 'Progress after Meet')).toEqual([]);

  // By exercise: four original choices with one miss, and the two right retries apart from them.
  await page.getByRole('heading', { name: 'By exercise' }).click();
  const choose = page.getByText('Choose the meaning', { exact: true }).locator('xpath=ancestor::div[contains(@class,"justify-between")][1]');
  await expect(choose).toContainText('3 of 4');
  await expect(choose).toContainText('Repeats: 2 of 2');
  const match = page.getByText('Matching', { exact: true }).locator('xpath=ancestor::div[contains(@class,"justify-between")][1]');
  await expect(match).toContainText('4 of 4');
  await expect(page.getByText('counted once for each word')).toBeVisible();
  // Where the words are: four met, twenty not met, none anywhere further on.
  await page.getByRole('heading', { name: 'Where your words are' }).click();
  await expect(page.getByRole('progressbar', { name: 'Met: 4 of 24 words' })).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'New: 20 of 24 words' })).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Learning: 0 of 24 words' })).toBeVisible();
  // Consistency: counted from the day the learner started, which is today.
  await page.getByRole('heading', { name: 'Consistency' }).click();
  await expect(page.getByText(/Since you started \(Oct 11, 1 day ago counting today\): studied on 1 day, met the minute goal on 0, out of 1 planned\./)).toBeVisible();
  await expect(page.getByRole('listitem', { name: 'Oct 10: before you started' })).toHaveCount(1);
  await expect(page.getByRole('listitem', { name: /planned, not studied/ })).toHaveCount(0);
  await page.getByRole('heading', { name: 'Milestones' }).click();
  await expect(page.getByText('You completed your first practice: reading new words and choosing among answers.')).toBeVisible();
  await shot(page, info.project.name, 'rp-07-progress-detail-open');
  if (phone(info.project.name)) expect(await phoneProblems(page, 'Progress with detail open')).toEqual([]);

  // Today after study: the earlier days are still not held against the learner, and today is a study day.
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'This week' }).getByRole('listitem')).toHaveCount(7);
  const after = await page.getByRole('region', { name: 'This week' }).getByRole('listitem').evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
  expect(after).toEqual(['Mon: before you started', 'Tue: before you started', 'Wed: before you started', 'Thu: before you started', 'Fri: before you started', 'Sat: before you started', 'Sun: studied']);

  // The weekly report says the same.
  await page.goto('/report/');
  await expect(page.getByText(/4 new words met \(shown as new\); 0 started recall/)).toBeVisible();
  await expect(page.getByRole('row', { name: /Oct 10 Before you started/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Multiple choice \(recognition\), first tries 7 of 8 .* cards that came back: 2 of 2/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test('recall after a gap keeps app-checked answers, a correction by hand and a word seen the same day apart, and says what a gap is', async ({ page }, info) => {
  test.setTimeout(180_000);
  await page.clock.setFixedTime(new Date('2026-10-05T15:00:00Z'));
  await setUp(page);
  // Three words met and recalled on the 5th.
  await meetAndRecall(page);
  expect(await count(page, 'schedules')).toBe(3);

  // Three days on: each is asked again. One is right, one is typed in other words and corrected by hand, one is missed.
  await page.clock.setFixedTime(new Date('2026-10-08T15:00:00Z'));
  await page.goto('/practice/');
  await page.getByText('Typed recall', { exact: true }).click();
  await page.getByLabel('How many cards').selectOption('25');
  await page.getByRole('button', { name: 'Start practice' }).click();
  const input = page.getByLabel('Meaning in English');
  for (let i = 0; i < 3; i += 1) {
    const card = await currentCard(page);
    await input.fill(i === 0 ? (card?.word.meanings[0] as string) : 'in other words');
    await page.getByRole('button', { name: 'Check' }).click();
    if (i === 1) await page.getByRole('button', { name: 'My answer meant the same' }).click();
    else await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect.poll(async () => (await currentCard(page))?.key ?? 'done').not.toBe(card?.key);
  }
  await page.getByRole('button', { name: 'Leave' }).click();
  await page.getByRole('button', { name: 'End it now' }).click();
  await expect(page.getByRole('heading', { name: /You stopped early|Session complete/ })).toBeVisible();

  await page.goto('/progress/');
  await expect(page.getByRole('heading', { name: 'Recall after a gap' })).toBeVisible();
  const recall = page.getByRole('region', { name: 'Recall after a gap' });
  // Checked by the app: one right and one missed. The answer corrected by hand is in neither number.
  await expect(recall.getByRole('heading', { name: 'Checked by the app' })).toBeVisible();
  await expect(recall.getByText('1 of 2, small sample').first()).toBeVisible();
  await expect(recall.getByText(/1 more answer was counted right by your own correction of the check/)).toBeVisible();
  await expect(recall.getByText(/A “later study date” is a date on your study calendar, not 24 hours\./)).toBeVisible();
  await expect(recall.getByText(/the last recorded card about the word was a middle 3 days earlier/)).toBeVisible();
  // Nothing here was marked by the learner, so that heading is not shown with empty rows.
  await expect(recall.getByRole('heading', { name: 'Marked by you' })).toHaveCount(0);
  await shot(page, info.project.name, 'rp-08-recall-after-a-gap-tiers');
  if (phone(info.project.name)) expect(await phoneProblems(page, 'Recall after a gap')).toEqual([]);

  // The correction is still what it was: a right answer that moved the schedule.
  const corrected = (await rows<{ manualOverride: boolean; outcome: string; scored: boolean; rating: string | null }>(page, 'events')).filter((e) => e.manualOverride);
  expect(corrected).toHaveLength(1);
  expect(corrected[0]).toMatchObject({ outcome: 'correct', scored: true, rating: 'good' });

  // The weekly report keeps them apart as well.
  await page.goto('/report/');
  await expect(page.getByRole('row', { name: /Arabic to meaning 1 more counted by your own correction 1 of 2 \(50%, small sample\) No attempts/ })).toBeVisible();
});

test('Today offers one next action in each state (first day, session open, more to do, back after days away), and everything else is still a tap away', async ({ page }, info) => {
  test.setTimeout(180_000);
  await page.clock.setFixedTime(new Date('2026-10-05T15:00:00Z'));
  await setUp(page);
  // The one control on Today that is drawn as the thing to do next.
  const primary = () => page.locator('main').locator('button.bg-emerald, a.bg-emerald').filter({ visible: true });
  const names = async () => (await primary().allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());

  // First day: start.
  await expect(page.getByRole('button', { name: /Start today/ })).toBeVisible();
  expect(await names()).toEqual(['Start today’s session']);
  await shot(page, info.project.name, 'rp-14-today-first-day');

  // A session left open: resume it. Nothing else competes with that.
  await page.getByRole('button', { name: /Start today/ }).click();
  await expect(page.getByRole('button', { name: 'I have read it' })).toBeVisible();
  await page.getByRole('button', { name: 'I have read it' }).click();
  await page.getByRole('button', { name: 'Leave' }).click();
  await page.getByRole('button', { name: 'Leave and resume later' }).click();
  await expect(page.getByRole('heading', { name: 'Session in progress' })).toBeVisible();
  expect(await names()).toEqual(['Resume session']);
  await expect(page.getByRole('region', { name: 'Current lesson' })).toHaveCount(0);
  await shot(page, info.project.name, 'rp-15-today-session-open');
  if (phone(info.project.name)) expect(await phoneProblems(page, 'Today, session open')).toEqual([]);

  // Finished, with the next stage waiting: one more session, and where it stands on the Path beside it, not above it.
  await page.getByRole('link', { name: 'Resume session' }).click();
  await finishSession(page);
  await nextStage(page);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Start another session' })).toBeVisible();
  expect(await names()).toEqual(['Start another session']);
  await expect(page.getByRole('region', { name: 'Current lesson' }).getByRole('button')).toHaveCount(1);

  // Back after three days: the reviews that are due are the session, and it is still the one thing asked.
  await page.clock.setFixedTime(new Date('2026-10-08T15:00:00Z'));
  await page.goto('/');
  await expect(page.getByRole('button', { name: /Start today/ })).toBeVisible();
  expect(await names()).toEqual(['Start today’s session']);
  await expect(page.getByRole('region', { name: "Today's session" })).toContainText(/3 (overdue )?reviews?/);
  await shot(page, info.project.name, 'rp-16-today-back-after-days');
  if (phone(info.project.name)) expect(await phoneProblems(page, 'Today, back after days')).toEqual([]);

  // Nothing was taken away to make room: every place the app has is still one or two taps from here.
  for (const name of ['Today', 'Path', 'Practice', 'Words', 'Progress']) await expect(page.getByRole('navigation').getByRole('link', { name, exact: true }).first()).toBeVisible();
  // The rest are under More on a phone, and in the side list on a wide screen.
  const moreButton = page.getByRole('button', { name: /^More/ });
  const onPhone = await moreButton.isVisible();
  if (onPhone) await moreButton.click();
  const rest = onPhone ? page.getByRole('dialog', { name: 'More' }) : page.locator('body');
  for (const name of [/Study plan/, /Words in ayahs/, /Library/, /Weekly report/, /Settings/, /Owner tools/]) await expect(rest.getByRole('link', { name }).first()).toBeVisible();
  if (onPhone) await page.keyboard.press('Escape');
  await page.goto('/progress/');
  // The page's own link: on a wide screen the side list has one too.
  await expect(page.locator('main').getByRole('link', { name: 'Weekly report' })).toBeVisible();
  for (const title of ['Where you stand', 'Recall after a gap', 'Words that need attention', 'By kind of practice', 'First recall on a later day', 'By exercise', 'Is the practice working?', 'Where your words are', 'Reviews', 'Consistency', 'Milestones']) await expect(page.getByRole('heading', { name: title, exact: true })).toHaveCount(1);
  // On the Path the way on comes first.
  await page.goto('/path/');
  await expect(page.getByRole('region', { name: 'Continue' })).toBeVisible();
  expect((await page.locator('main').locator('button.bg-emerald, a.bg-emerald').filter({ visible: true }).count())).toBe(1);
  await shot(page, info.project.name, 'rp-17-path-continue');
});

test.describe('the built-in course', () => {
  test.use({ builtInCourse: true });

  test('words in ayahs speaks of forms linked to words started, never of words known; a missed word is started and not "recalled after a gap"', async ({ page, baseURL }, info) => {
    const manifest = await fetch(`${baseURL}/course/manifest.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null) as { id?: string } | null;
    test.skip(!isOwnersCourse(manifest), 'This build does not have the owner’s course built in.');
    test.setTimeout(240_000);
    await page.clock.setFixedTime(new Date('2026-10-05T15:00:00Z'));
    await page.goto('/');
    await page.getByRole('button', { name: 'Skip and use the defaults' }).click();
    await expect(page.getByRole('button', { name: /Start today/ })).toBeVisible();

    // Before any recall: nothing is lit, and the screen says what would light a word.
    await page.goto('/ayahs/');
    await expect(page.getByRole('heading', { name: 'Your first ayahs open with your first words' })).toBeVisible();
    await expect(page.getByText('reading it or choosing it from options is not enough')).toBeVisible();

    // Meet the first step's words, then be asked to recall them: every answer is wrong.
    await page.goto('/');
    await page.getByRole('button', { name: /Start today/ }).click();
    await finishSession(page);
    expect(await count(page, 'schedules')).toBe(0);
    await page.goto('/ayahs/');
    // Met is not started: still nothing lit.
    await expect(page.getByRole('heading', { name: 'Your first ayahs open with your first words' })).toBeVisible();
    await page.goBack();
    await page.getByRole('region', { name: 'Next on your Path' }).getByRole('button').first().click();
    await expect.poll(async () => (await currentCard(page)) !== null).toBe(true);
    await finishSession(page, () => 'Missed it');
    const started = await count(page, 'schedules');
    expect(started).toBeGreaterThanOrEqual(3);
    const stats = await rows<{ stats: { unaidedCorrect: number; delayedCorrect: number } }>(page, 'schedules');
    expect(stats.every((s) => s.stats.delayedCorrect === 0)).toBe(true);

    await page.goto('/ayahs/');
    await expect(page.getByText('of 6,236 ayahs')).toBeVisible();
    // The words are lit as started. Nothing on the page says known, understood or can read.
    await expect(page.getByText(/are forms of words you have started\./).first()).toBeVisible();
    await expect(page.getByText(/does not say you remember the word, or that it means here what your course lists: a word counts as started from its first recall answer, right or wrong/)).toBeVisible();
    await expect(page.getByText('Every word linked', { exact: true }).first()).toBeVisible();
    const text = (await page.locator('main').innerText()).toLowerCase();
    expect(text).not.toMatch(/you know|every word known|you understand|can read/);
    await expect(page.locator('.ayah-word').first()).toBeVisible();
    await shot(page, info.project.name, 'rp-09-ayahs-started-after-failed-recall');
    if (phone(info.project.name)) expect(await phoneProblems(page, 'Words in ayahs, started')).toEqual([]);

    // The whole course against the whole text, with its denominator stated.
    await page.getByRole('heading', { name: 'How far the course’s words reach' }).click();
    await expect(page.getByText(/Out of 77,433 words: every word of all 6,236 ayahs/)).toBeVisible();
    // With the common words of the Top 500 list (2026.11.09-1); the workbook's own figure stays what it was.
    await expect(page.getByText('55,069 (71%)')).toBeVisible();
    await expect(page.getByText('59,916 (77%)')).toBeVisible();
    await expect(page.getByText(/The workbook’s own entries alone: 50,524 words \(65%\)/)).toBeVisible();
    await expect(page.getByText(/Neither is a share of the Qur’an that is understood/)).toBeVisible();
    await shot(page, info.project.name, 'rp-10-ayahs-coverage-definition');
    if (phone(info.project.name)) expect(await phoneProblems(page, 'Words in ayahs, coverage open')).toEqual([]);

    // The narrower view: nothing has been recalled after a gap, so nothing is lit.
    await page.getByText('Recalled after a gap', { exact: true }).click();
    await expect(page.getByRole('heading', { name: 'No word has been recalled after a gap yet' })).toBeVisible();
    await expect(page.locator('.ayah-word')).toHaveCount(0);
    await shot(page, info.project.name, 'rp-11-ayahs-recalled-view-empty');

    // Three days on the words are due. This time every answer is right: recalled after a gap.
    await page.clock.setFixedTime(new Date('2026-10-08T15:00:00Z'));
    await page.goto('/practice/');
    await page.getByText('Typed recall', { exact: true }).click();
    await page.getByLabel('How many cards').selectOption('25');
    await page.getByRole('button', { name: 'Start practice' }).click();
    await finishSession(page);
    const held = (await rows<{ stats: { delayedCorrect: number; lastResult: string } }>(page, 'schedules')).filter((s) => s.stats.delayedCorrect >= 1 && s.stats.lastResult === 'success').length;
    expect(held).toBeGreaterThanOrEqual(3);
    await page.goto('/ayahs/');
    await page.getByText('Recalled after a gap', { exact: true }).click();
    await expect(page.getByText(/are forms of words you have recalled after a gap\./).first()).toBeVisible();
    await expect(page.locator('.ayah-word').first()).toBeVisible();
    const litHeld = Number(((await stat(page, 'At least one word').textContent()) ?? '0').replace(/,/g, ''));
    expect(litHeld).toBeGreaterThan(0);
    await shot(page, info.project.name, 'rp-12-ayahs-recalled-view-lit');

    // The next day they are missed. They are still started; they are no longer "recalled after a gap".
    await page.clock.setFixedTime(new Date('2026-10-09T15:00:00Z'));
    await page.goto('/practice/');
    await page.getByText('Typed recall', { exact: true }).click();
    await page.getByLabel('How many cards').selectOption('25');
    await page.getByRole('button', { name: 'Start practice' }).click();
    await finishSession(page, () => 'Missed it');
    await page.goto('/ayahs/');
    const litStarted = Number(((await stat(page, 'At least one word').textContent()) ?? '0').replace(/,/g, ''));
    expect(litStarted).toBeGreaterThanOrEqual(litHeld);
    await page.getByText('Recalled after a gap', { exact: true }).click();
    await expect(page.getByRole('heading', { name: 'No word has been recalled after a gap yet' })).toBeVisible();
    await shot(page, info.project.name, 'rp-13-ayahs-recalled-view-after-lapse');
  });
});

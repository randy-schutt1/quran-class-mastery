import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { answerCard, answerRush, ayahWord, collectErrors, count, currentCard, huntTargets, phoneProblems, rows, setUp, shot, smallTargets, wordsForGames } from './helpers';

// The games (2026-10-18): Word Rush and Ayah Hunt, on a phone, with the
// answers saved as they are given and no schedule moved. Synthetic course.

const DAY1 = new Date('2026-10-05T15:00:00Z');
const DAY2 = new Date('2026-10-06T15:00:00Z');
const at = (base: Date, seconds: number) => new Date(base.getTime() + seconds * 1000);

const schedules = async (page: Page) => JSON.stringify((await rows<{ cardId: string }>(page, 'schedules')).sort((a, b) => a.cardId.localeCompare(b.cardId)));
const gameAnswers = async (page: Page) => (await rows<{ stage?: string; scored: boolean; rating: string | null; format?: string; outcome: string }>(page, 'events')).filter((e) => e.stage === 'game');

/** What only a quick look can check while a result is on screen for a moment: nothing too wide, every control finger-sized. */
async function quickFit(page: Page, label: string): Promise<string[]> {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  return [...(over > 1 ? [`${label}: ${over}px wider than the screen`] : []), ...(await smallTargets(page)).map((t) => `${label}: small target ${t}`)];
}

test('Word Rush: a round on a phone; answers in a row score more; nothing moves a schedule, and the time counts as study', async ({ page }, info) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 390, height: 800 });
  await wordsForGames(page, DAY1, DAY2);
  const before = await schedules(page);
  const dayBefore = (await rows<{ studyDate: string; activeMs: number }>(page, 'days')).find((d) => d.studyDate === '2026-10-06')!.activeMs;
  const problems: string[] = [];

  await page.goto('/play/');
  await expect(page.getByRole('heading', { name: 'Games', level: 1 })).toBeVisible();
  await expect(page.getByText(/^Level \d+$/)).toBeVisible();
  problems.push(...(await phoneProblems(page, 'games')));
  await shot(page, info.project.name, 'games');
  await page.getByRole('button', { name: 'Play Word Rush' }).click();
  await expect(page.getByText('6 of your words are in play.')).toBeVisible();
  problems.push(...(await phoneProblems(page, 'rush ready')));
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByRole('timer')).toHaveText('1:00');
  problems.push(...(await phoneProblems(page, 'rush prompt')));
  await shot(page, info.project.name, 'rush-prompt');

  // Five right in a row, then the next is worth twice as much.
  let t = 0;
  for (let i = 0; i < 5; i += 1) {
    t += 2;
    await page.clock.setFixedTime(at(DAY2, t));
    await answerRush(page, true);
  }
  await expect(page.getByText('×2 for the next right answer')).toBeVisible();
  await expect(page.locator('main').getByText('10', { exact: true })).toBeVisible();
  problems.push(...(await phoneProblems(page, 'rush, five in a row')));
  await shot(page, info.project.name, 'rush-combo');
  t += 2;
  await page.clock.setFixedTime(at(DAY2, t));
  await answerRush(page, true);
  await expect(page.locator('main').getByText('14', { exact: true })).toBeVisible();
  // A miss: the right answer is marked, and the run starts again.
  t += 2;
  await page.clock.setFixedTime(at(DAY2, t));
  await answerRush(page, false, async () => {
    problems.push(...(await quickFit(page, 'rush, a miss shown')));
    await shot(page, info.project.name, 'rush-miss');
  });
  await expect(page.getByText('×2 for the next right answer')).toHaveCount(0);

  // Every answer was saved as it was given, unscored, and no schedule moved.
  const saved = await gameAnswers(page);
  expect(saved).toHaveLength(7);
  expect(saved.every((e) => !e.scored && e.rating === null && (e.format === 'game-meaning' || e.format === 'game-arabic'))).toBe(true);
  expect(saved.filter((e) => e.outcome === 'correct')).toHaveLength(6);
  expect(await schedules(page)).toBe(before);
  const dayAfter = (await rows<{ studyDate: string; activeMs: number }>(page, 'days')).find((d) => d.studyDate === '2026-10-06')!.activeMs;
  expect(dayAfter - dayBefore).toBe(7 * 2000);

  // Time runs out: the round's score, and a new best.
  t += 61;
  await page.clock.setFixedTime(at(DAY2, t));
  await expect(page.getByRole('heading', { name: 'Time!' })).toBeVisible();
  await expect(page.getByText('14 points')).toBeVisible();
  await expect(page.getByText('A new best for Word Rush.')).toBeVisible();
  problems.push(...(await phoneProblems(page, 'rush over')));
  await shot(page, info.project.name, 'rush-over');

  // The points are in the one total: on Progress and on Today.
  await page.goto('/progress/');
  await page.getByRole('heading', { name: 'Points and levels' }).click();
  await expect(page.getByText('From games').locator('xpath=preceding-sibling::p[1]')).toHaveText('14');
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Points and games' }).getByText('Best: Word Rush 14.')).toBeVisible();
  expect(problems).toEqual([]);
  expect(errors).toEqual([]);
});

test('Ayah Hunt: a stray tap costs time and saves nothing; words found are saved as they are tapped, words missed when the ayah ends', async ({ page }, info) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.clock.setFixedTime(DAY1);
  await setUp(page, { lessons: 1, wordsPerLesson: 5, withExamples: true });
  // Every word put on a schedule, so that every ayah of the course holds words that have been met.
  await page.goto('/practice/');
  await page.getByText('Typed recall', { exact: true }).click();
  await page.getByRole('switch', { name: 'Include words I have not started' }).click();
  await page.getByRole('button', { name: 'Start practice' }).click();
  for (let i = 0; i < 5; i += 1) {
    const card = await currentCard(page);
    await answerCard(page, card!, 'Good');
    await expect.poll(async () => (await currentCard(page))?.key ?? null).not.toBe(card!.key);
  }
  const before = await schedules(page);
  const problems: string[] = [];

  await page.goto('/play/');
  await page.getByRole('button', { name: 'Play Ayah Hunt' }).click();
  await expect(page.getByText(/ayahs? hold at least one of your words\./)).toBeVisible();
  problems.push(...(await phoneProblems(page, 'hunt ready')));
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByRole('timer')).toBeVisible();
  const main = page.locator('main');

  // First ayah: a tap on a word that is not the learner's says so, takes four seconds and saves nothing.
  let targets = await huntTargets(page);
  expect(targets.length).toBeGreaterThan(0);
  const shownTime = await page.getByRole('timer').textContent();
  await main.locator(`.ayah-token:not([data-at="${targets.join('"]):not([data-at="')}"])`).first().click();
  await expect(main.getByText(/is not one of your words yet\. 4 seconds off\./)).toBeVisible();
  await expect(page.getByRole('timer')).not.toHaveText(shownTime ?? '');
  expect(await gameAnswers(page)).toHaveLength(0);
  problems.push(...(await phoneProblems(page, 'hunt ayah')));
  await shot(page, info.project.name, 'hunt-ayah');
  // One word found: saved at once, and marked.
  await ayahWord(page, targets[0]).click();
  await expect(ayahWord(page, targets[0])).toHaveAttribute('data-state', 'right');
  let saved = await gameAnswers(page);
  expect(saved.map((e) => [e.format, e.outcome, e.scored, e.rating])).toEqual([['game-find', 'correct', false, null]]);
  // Ended before the rest are found: they are marked, and saved as missed. (An ayah with one word of the learner's ends when it is found.)
  if (targets.length > 1) await main.getByRole('button', { name: 'I have found them all' }).click();
  await expect(main.getByRole('button', { name: /Next ayah|See your score/ })).toBeVisible();
  for (const start of targets.slice(1)) await expect(ayahWord(page, start)).toHaveAttribute('data-state', 'missed');
  saved = await gameAnswers(page);
  expect(saved).toHaveLength(targets.length);
  expect(saved.filter((e) => e.outcome === 'incorrect')).toHaveLength(targets.length - 1);
  problems.push(...(await phoneProblems(page, 'hunt ayah ended')));
  await shot(page, info.project.name, 'hunt-ended');

  // The other ayahs: every word found.
  while (await main.getByRole('button', { name: 'Next ayah' }).isVisible()) {
    await main.getByRole('button', { name: 'Next ayah' }).click();
    await expect(page.getByRole('timer')).toBeVisible();
    targets = await huntTargets(page);
    for (const start of targets) await ayahWord(page, start).click();
    await expect(main.getByText('You found every one.')).toBeVisible();
  }
  await main.getByRole('button', { name: 'See your score' }).click();
  await expect(page.getByRole('heading', { name: 'Round over' })).toBeVisible();
  problems.push(...(await phoneProblems(page, 'hunt over')));
  await shot(page, info.project.name, 'hunt-over');
  expect((await gameAnswers(page)).every((e) => e.format === 'game-find' && !e.scored && e.rating === null)).toBe(true);
  expect(await schedules(page)).toBe(before);
  expect(problems).toEqual([]);
  expect(errors).toEqual([]);
});

test('at twice the text size the games fit a phone in every state', async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 390, height: 800 });
  await wordsForGames(page, DAY1, DAY2);
  await page.goto('/play/');
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  const problems: string[] = [];
  const wide = async (label: string) => {
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (over > 1) problems.push(`${label}: ${over}px wider than the screen at 200% text`);
  };
  await wide('games');
  await page.getByRole('button', { name: 'Play Word Rush' }).click();
  await wide('rush ready');
  await page.getByRole('button', { name: 'Start' }).click();
  await wide('rush prompt');
  await answerRush(page, false, () => wide('rush miss'));
  await page.getByRole('button', { name: 'Pause' }).click();
  await wide('rush paused');
  await page.getByRole('button', { name: 'Resume' }).click();
  await page.clock.setFixedTime(at(DAY2, 70));
  await expect(page.getByRole('heading', { name: 'Time!' })).toBeVisible();
  await wide('rush over');
  expect(problems).toEqual([]);
  expect(await count(page, 'events')).toBeGreaterThan(0);
});

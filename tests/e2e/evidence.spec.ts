import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { answerCard, answerRush, ayahWord, collectErrors, count, currentCard, flipCard, openFlashcards, phoneProblems, rows, setUp, shot, smallTargets, wordsForGames } from './helpers';

// First-response protection, on the screens themselves. What a card has shown
// (feedback, a hint, the answer) is saved before it is shown, so a reload, a
// reopening, another tab or a new session cannot turn a seen answer into a
// clean first try. Synthetic course, disposable profile.

const SMALL = { lessons: 1, wordsPerLesson: 5, withExamples: true };

/** The screen as it stands, at each width the app is checked at: nothing wider than the screen, every control finger-sized. Puts the width back. */
async function fitsEveryWidth(page: Page, label: string): Promise<string[]> {
  const was = page.viewportSize();
  const problems: string[] = [];
  for (const width of [360, 390, 430, 1440]) {
    await page.setViewportSize({ width, height: width >= 1024 ? 900 : 800 });
    await page.waitForTimeout(150);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (over > 1) problems.push(`${label} at ${width}px: ${over}px wider than the screen`);
    for (const t of await smallTargets(page)) problems.push(`${label} at ${width}px: small target ${t}`);
  }
  if (was) await page.setViewportSize(was);
  return problems;
}

interface Saved {
  vocabId: string;
  taskType: string;
  outcome: string;
  rating: string | null;
  unaided: boolean;
  hintCount: number;
  revealed: boolean;
  scored: boolean;
  practice?: boolean;
  manualOverride: boolean;
  guard?: number;
  restored?: boolean;
  closed?: boolean;
  lastSeenAt?: string | null;
  happenedAt: string;
  commandId: string;
}

const saved = async (page: Page) => (await rows<Saved>(page, 'events')).sort((a, b) => a.happenedAt.localeCompare(b.happenedAt));
const figure = (page: Page, label: string) => page.getByText(label, { exact: true }).locator('xpath=following-sibling::dd[1]');
const input = (page: Page) => page.getByLabel('Meaning in English');

/** A typed-recall quiz over the whole of a five-word course: every session asks every word. */
async function typedQuiz(page: Page): Promise<void> {
  await page.goto('/practice/');
  await page.getByText('Typed recall', { exact: true }).click();
  await page.getByRole('switch', { name: 'Include words I have not started' }).click();
  await page.getByLabel('How many cards').selectOption('25');
  await page.getByRole('button', { name: 'Start practice' }).click();
  await expect(input(page)).toBeVisible();
}

async function endNow(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Leave' }).click();
  await page.getByRole('button', { name: 'End it now' }).click();
  await expect(page.getByRole('heading', { name: 'You stopped early. Progress is saved.' })).toBeVisible();
}

test('a wrong answer that was checked stays wrong through a reload: the card comes back with its feedback and the summary claims no unaided first try', async ({ page }, info) => {
  const errors = collectErrors(page);
  await setUp(page, SMALL);
  await typedQuiz(page);
  const card = await currentCard(page);
  await input(page).fill('something else');
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(page.getByText('Not the approved meaning')).toBeVisible();
  // Before anything was shown, the answer was already on the session row. Nothing is scored yet.
  const [row] = await rows<{ items: { checkpoint?: { exposed: boolean; hints: number; first?: { outcome: string; response: string } } }[]; position: number }>(page, 'sessions');
  expect(row.items[row.position].checkpoint).toMatchObject({ exposed: true, hints: 0, first: { outcome: 'incorrect', response: 'something else' } });
  expect(await count(page, 'events')).toBe(0);
  await shot(page, info.project.name, 'ev-01-wrong-feedback');

  await page.reload();
  // The card is back as it was: the first answer, its feedback, and no way to answer again.
  await expect(page.getByText('Not the approved meaning')).toBeVisible();
  await expect(page.getByText(`Approved meaning: ${card?.word.meanings[0]}`)).toBeVisible();
  await expect(input(page)).toHaveValue('something else');
  await expect(input(page)).not.toBeEditable();
  await expect(page.getByRole('button', { name: 'Check' })).toHaveCount(0);
  await expect(page.getByText('Picked up where it was left')).toBeVisible();
  await shot(page, info.project.name, 'ev-02-wrong-after-reload');
  if (info.project.name !== 'desktop-chromium') expect(await phoneProblems(page, 'restored typed card')).toEqual([]);
  expect(await fitsEveryWidth(page, 'restored typed card')).toEqual([]);

  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByText('Card 2 of')).toBeVisible();
  await endNow(page);
  await expect(figure(page, 'Unaided correct')).toHaveText('0');
  await expect(figure(page, 'Missed or shown')).toHaveText('1');
  await shot(page, info.project.name, 'ev-03-summary-no-unaided-claim');
  if (info.project.name !== 'desktop-chromium') expect(await phoneProblems(page, 'summary')).toEqual([]);
  expect(await fitsEveryWidth(page, 'summary')).toEqual([]);

  const events = await saved(page);
  expect(events.length).toBe(1);
  expect(events[0]).toMatchObject({ vocabId: card?.word.id, outcome: 'incorrect', unaided: false, rating: 'again', guard: 1, restored: true });
  expect(events[0].closed).toBeUndefined();
  expect(errors).toEqual([]);
});

test('a hint, "show me" and a turned flashcard each survive a reload and a reopening', async ({ page, context }, info) => {
  await setUp(page, SMALL);
  await typedQuiz(page);

  // A hint, then a reload: the hint is still on the card and the answer is saved as assisted.
  const first = await currentCard(page);
  await page.getByRole('button', { name: 'Give me a hint' }).click();
  await expect(page.getByText('saved as assisted')).toBeVisible();
  await page.reload();
  await expect(page.getByText('saved as assisted')).toBeVisible();
  await expect(page.getByText('A hint had already been shown on this card')).toBeVisible();
  await shot(page, info.project.name, 'ev-04-hint-after-reload');
  await input(page).fill(first?.word.meanings[0] as string);
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(page.getByText('Correct, with a hint')).toBeVisible();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByText('Card 2 of')).toBeVisible();

  // "Show me", then the tab is closed and the app opened again in a new one.
  const second = await currentCard(page);
  await page.getByRole('button', { name: 'Reveal', exact: true }).click();
  await expect(page.getByText('Here is the answer')).toBeVisible();
  await page.close();
  const again = await context.newPage();
  await again.goto('/');
  await again.getByRole('link', { name: 'Resume session' }).click();
  // A new tab asks before taking the session over, unless the first one has been gone for a while.
  const takeOver = again.getByRole('button', { name: 'Continue in this tab' });
  await expect(takeOver.or(again.getByText('Here is the answer'))).toBeVisible();
  if (await takeOver.isVisible()) await takeOver.click();
  await expect(again.getByText('Here is the answer')).toBeVisible();
  await expect(again.getByRole('button', { name: 'Check' })).toHaveCount(0);
  await again.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(again.getByText('Card 3 of')).toBeVisible();

  const events = await saved(again);
  expect(events.map((e) => [e.vocabId, e.outcome, e.unaided, e.rating, e.hintCount, e.revealed, e.restored])).toEqual([
    [first?.word.id, 'correct', false, 'again', 1, false, true],
    [second?.word.id, 'revealed', false, 'again', 0, true, true],
  ]);
  await endNow(again);

  // A flashcard that was turned over comes back turned over. It can still be marked, as itself.
  await openFlashcards(again);
  await flipCard(again).click();
  await expect(again.getByRole('button', { name: 'Good', exact: true })).toBeVisible();
  const before = await count(again, 'events');
  await again.reload();
  await expect(again.locator('.flip-inner')).toHaveAttribute('data-side', 'back');
  await expect(again.getByRole('button', { name: 'Good', exact: true })).toBeVisible();
  await expect(again.getByText('Picked up where it was left')).toBeVisible();
  await shot(again, info.project.name, 'ev-05-flashcard-after-reload');
  expect(await count(again, 'events')).toBe(before);
  await again.getByRole('button', { name: 'Good', exact: true }).click();
  await expect.poll(() => count(again, 'events')).toBe(before + 1);
  expect((await saved(again)).at(-1)).toMatchObject({ outcome: 'correct', restored: true, guard: 1 });
});

test('a second tab that takes the session over finds the card as it was, and the first tab can save nothing', async ({ page, context }) => {
  await setUp(page, SMALL);
  await typedQuiz(page);
  const card = await currentCard(page);
  await input(page).fill('something else');
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(page.getByText('Not the approved meaning')).toBeVisible();

  const second = await context.newPage();
  await second.goto('/session/');
  await expect(second.getByRole('heading', { name: 'This session is open in another tab' })).toBeVisible();
  await second.getByRole('button', { name: 'Continue in this tab' }).click();
  await expect(second.getByText('Not the approved meaning')).toBeVisible();
  await expect(second.getByLabel('Meaning in English')).toHaveValue('something else');
  await expect(second.getByRole('button', { name: 'Check' })).toHaveCount(0);

  // The first tab learns at once that the session has moved: the card and its Continue are gone from it.
  await expect(page.getByRole('heading', { name: 'This session is open in another tab' })).toBeVisible({ timeout: 12_000 });
  await expect(page.getByRole('button', { name: 'Continue', exact: true })).toHaveCount(0);
  expect(await count(page, 'events')).toBe(0);

  await second.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(second.getByText('Card 2 of')).toBeVisible();
  const events = await saved(second);
  expect(events.length).toBe(1);
  expect(events[0]).toMatchObject({ vocabId: card?.word.id, outcome: 'incorrect', unaided: false, restored: true });
  await second.close();
});

test('an answer seen in one session is not a clean first try in the next: ending the session saves the shown card, and the summary counts the later answer apart', async ({ page }, info) => {
  await setUp(page, SMALL);
  await typedQuiz(page);
  const shown = await currentCard(page);
  await page.getByRole('button', { name: 'Reveal', exact: true }).click();
  await expect(page.getByText('Here is the answer')).toBeVisible();
  // Leaving says what ending would do to the card on screen.
  await page.getByRole('button', { name: 'Leave' }).click();
  await expect(page.getByText('Ending now saves it as not recalled')).toBeVisible();
  await shot(page, info.project.name, 'ev-06-leave-with-answer-shown');
  if (info.project.name !== 'desktop-chromium') expect(await phoneProblems(page, 'leave dialog')).toEqual([]);
  expect(await fitsEveryWidth(page, 'leave dialog')).toEqual([]);
  await page.getByRole('button', { name: 'End it now' }).click();
  await expect(page.getByRole('heading', { name: 'You stopped early. Progress is saved.' })).toBeVisible();
  await expect(figure(page, 'Missed or shown')).toHaveText('1');
  await expect(page.getByText('One card had already shown its answer or a hint when the session ended')).toBeVisible();
  const first = await saved(page);
  expect(first.length).toBe(1);
  expect(first[0]).toMatchObject({ vocabId: shown?.word.id, outcome: 'revealed', revealed: true, rating: 'again', closed: true, guard: 1 });

  // A fresh session the same day asks all five words. Every answer is right.
  await typedQuiz(page);
  for (let i = 0; i < 5; i += 1) {
    const card = await currentCard(page);
    await input(page).fill(card?.word.meanings[0] as string);
    await page.getByRole('button', { name: 'Check' }).click();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect.poll(async () => (await currentCard(page))?.key ?? 'done').not.toBe(card?.key);
  }
  await expect(page.getByRole('heading', { name: 'Session complete' })).toBeVisible();
  // Four first tries. The fifth right answer had been shown earlier today, and moved no schedule: it is practice, counted apart.
  await expect(figure(page, 'Unaided correct')).toHaveText('4');
  await expect(figure(page, 'Recall attempts')).toHaveText('4');
  await expect(figure(page, 'Practice')).toHaveText('1 of 1');
  await shot(page, info.project.name, 'ev-07-summary-seen-earlier-today');
  const later = (await saved(page)).find((e) => e.vocabId === shown?.word.id && e.outcome === 'correct');
  expect(later).toMatchObject({ scored: false, practice: true, rating: null, lastSeenAt: first[0].happenedAt });
  // The schedule still stands where the shown card put it.
  const schedule = (await rows<{ vocabId: string; stats: { attempts: number; unaidedCorrect: number; lastResult: string } }>(page, 'schedules')).find((s) => s.vocabId === shown?.word.id);
  expect(schedule?.stats).toMatchObject({ attempts: 1, unaidedCorrect: 0, lastResult: 'fail' });
});

test('a choice that was made, and a word that was shown to be read, come back as they were', async ({ page }, info) => {
  await setUp(page, SMALL);
  // Today's first session meets the words: each is shown to be read, then picked out from choices.
  await page.getByRole('button', { name: /Start today/ }).click();
  await expect(page.getByRole('button', { name: 'I have read it' })).toBeVisible();
  const read = await currentCard(page);
  expect(read?.format).toBe('teach');
  // The word on screen is on record as shown before anything is tapped.
  const [row] = await rows<{ items: { checkpoint?: { exposed: boolean; close?: { outcome: string } } }[]; position: number }>(page, 'sessions');
  expect(row.items[row.position].checkpoint).toMatchObject({ exposed: true, close: { outcome: 'viewed' } });
  await page.reload();
  await expect(page.getByRole('button', { name: 'I have read it' })).toBeVisible();
  expect((await currentCard(page))?.key).toBe(read?.key);

  // Go on to the first card with choices, and choose wrongly.
  for (let i = 0; i < 12; i += 1) {
    const card = await currentCard(page);
    if (card?.format === 'mc-meaning') break;
    if (card?.format === 'teach') await page.getByRole('button', { name: 'I have read it' }).click();
    else throw new Error(`Unexpected card before the first choice: ${card?.format}`);
    await expect.poll(async () => (await currentCard(page))?.key).not.toBe(card?.key);
  }
  const choice = await currentCard(page);
  expect(choice?.format).toBe('mc-meaning');
  const wrongAt = choice?.choices.findIndex((id) => id !== choice.word.id) as number;
  await page.locator('main fieldset button').nth(wrongAt).click();
  await expect(page.getByText('Not this one')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Not this one')).toBeVisible();
  await expect(page.locator('main fieldset')).toHaveAttribute('disabled', '');
  await expect(page.locator('main fieldset button').first()).toBeDisabled();
  await expect(page.getByText('Picked up where it was left')).toBeVisible();
  await shot(page, info.project.name, 'ev-08-choice-after-reload');
  if (info.project.name !== 'desktop-chromium') expect(await phoneProblems(page, 'restored choice card')).toEqual([]);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect.poll(async () => (await currentCard(page))?.key).not.toBe(choice?.key);
  const events = await saved(page);
  expect(events.at(-1)).toMatchObject({ vocabId: choice?.word.id, taskType: 'recognition', outcome: 'incorrect', scored: false, restored: true });
  // Every card was saved once.
  expect(new Set(events.map((e) => e.commandId)).size).toBe(events.length);

  // Ending the session on a word that is being shown saves it as shown.
  for (let i = 0; i < 20; i += 1) {
    const card = await currentCard(page);
    if (!card || card.format === 'teach') break;
    const at = card.format === 'mc-meaning' ? card.choices.indexOf(card.word.id) : -1;
    if (at < 0) break;
    await page.locator('main fieldset button').nth(at).click();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect.poll(async () => (await currentCard(page))?.key ?? 'done').not.toBe(card.key);
  }
  const last = await currentCard(page);
  if (last?.format === 'teach') {
    await expect(page.getByRole('button', { name: 'I have read it' })).toBeVisible();
    const before = await count(page, 'events');
    await page.getByRole('button', { name: 'Leave' }).click();
    await expect(page.getByText('ending now saves it as shown')).toBeVisible();
    await page.getByRole('button', { name: 'End it now' }).click();
    await expect(page.getByRole('heading', { name: 'You stopped early. Progress is saved.' })).toBeVisible();
    expect(await count(page, 'events')).toBe(before + 1);
    expect((await saved(page)).at(-1)).toMatchObject({ vocabId: last.word.id, taskType: 'teach', outcome: 'viewed', scored: false, closed: true });
  }
});

test('a matching board keeps its wrong tries through a reload: the pairs that slipped are saved as slipped', async ({ page }, info) => {
  await setUp(page, { lessons: 1, wordsPerLesson: 4, withExamples: true });
  await page.getByRole('button', { name: /Start today/ }).click();
  const main = page.locator('main');
  // Read and choose until the first matching board.
  let board = await currentCard(page);
  for (let i = 0; i < 20 && board?.format !== 'match'; i += 1) {
    if (!board) throw new Error('The session ended before a matching board came up.');
    if (board.format === 'teach') await main.getByRole('button', { name: 'I have read it' }).click();
    else {
      await main.locator('fieldset button').nth(board.choices.indexOf(board.word.id)).click();
      await main.getByRole('button', { name: 'Continue', exact: true }).click();
    }
    const was = board.key;
    await expect.poll(async () => (await currentCard(page))?.key).not.toBe(was);
    board = await currentCard(page);
  }
  expect(board?.format).toBe('match');
  const [a, b, ...rest] = (board as NonNullable<typeof board>).group;
  const arabic = (w: { arabic: string }) => main.getByRole('list', { name: 'Arabic words' }).getByRole('button', { name: w.arabic, exact: true });
  const meaning = (w: { meanings: string[] }) => main.getByRole('list', { name: 'Meanings' }).getByRole('button', { name: w.meanings.join(' / '), exact: true });
  // One wrong try (the first word against the second word's meaning), then one right pair.
  await arabic(a).click();
  await meaning(b).click();
  await expect(main.getByText('2 words with a wrong try')).toBeVisible();
  const third = rest[0];
  await arabic(third).click();
  await meaning(third).click();
  await expect(main.getByText(`1 of ${(board as NonNullable<typeof board>).group.length} matched, 2 words with a wrong try.`)).toBeVisible();
  expect(await count(page, 'events')).toBeGreaterThan(0);
  const before = await count(page, 'events');

  await page.reload();
  // The board is as it was left: the pair made is still made, and the wrong tries are still counted.
  await expect(main.getByText(`1 of ${(board as NonNullable<typeof board>).group.length} matched, 2 words with a wrong try.`)).toBeVisible();
  await expect(arabic(third)).toBeDisabled();
  await expect(page.getByText('Picked up where it was left')).toBeVisible();
  expect(await count(page, 'events')).toBe(before);
  await shot(page, info.project.name, 'ev-10-matching-board-after-reload');
  if (info.project.name !== 'desktop-chromium') expect(await phoneProblems(page, 'restored matching board')).toEqual([]);

  // Finished without another slip. The two words that slipped before the reload are saved as slipped.
  for (const w of [a, b, ...rest.slice(1)]) {
    await arabic(w).click();
    await meaning(w).click();
  }
  await expect(main.getByText('Matched after a wrong try')).toBeVisible();
  await main.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect.poll(async () => (await currentCard(page))?.key ?? 'done').not.toBe((board as NonNullable<typeof board>).key);
  const saved = (await rows<{ format?: string; vocabId: string; outcome: string; restored?: boolean; scored: boolean }>(page, 'events')).filter((e) => e.format === 'match').slice(-(board as NonNullable<typeof board>).group.length);
  const outcomeOf = (id: string) => saved.find((e) => e.vocabId === id)?.outcome;
  expect([outcomeOf(a.id), outcomeOf(b.id), outcomeOf(third.id)]).toEqual(['incorrect', 'incorrect', 'correct']);
  expect(saved.every((e) => e.restored === true && !e.scored)).toBe(true);
});

test('written Arabic: a word built wrongly from its letters, and a word asked to be shown, come back as they were', async ({ page }, info) => {
  test.setTimeout(180_000);
  await setUp(page, SMALL);
  await page.goto('/settings/');
  await page.getByText('Choose it, then build it from letters', { exact: true }).click();
  await expect.poll(async () => (await rows<{ arabicInput: string }>(page, 'settings'))[0]?.arabicInput).toBe('tiles');
  const main = page.locator('main');

  // Work through the step until two cards ask for the Arabic to be built from letter tiles.
  await page.goto('/');
  await page.getByRole('button', { name: /Start today/ }).click();
  const done: string[] = [];
  // Two different words: a missed card comes back the same day, and a second miss of one card that day moves no schedule.
  const words: string[] = [];
  for (let session = 0; session < 4 && done.length < 2; session += 1) {
    await expect.poll(async () => (await currentCard(page)) !== null).toBe(true);
    for (let i = 0; i < 120; i += 1) {
      const card = await currentCard(page);
      if (!card || card.status !== 'active') break;
      if (card.format === 'typed-arabic' && done.length < 2 && !words.includes(card.word.id)) {
        const letters = main.getByRole('button', { name: /^Letter / });
        await expect(letters.first()).toBeVisible();
        if (done.length === 0) {
          // Every tile, in the order they lie: more letters than the word has, so it is not the word and not one letter out.
          const n = await letters.count();
          for (let t = 0; t < n; t += 1) await letters.nth(t).click();
          await main.getByRole('button', { name: 'Check', exact: true }).click();
          await expect(main.getByText('Not this word')).toBeVisible();
        } else {
          await main.getByRole('button', { name: 'Reveal', exact: true }).click();
          await expect(main.getByText('Here is the word')).toBeVisible();
        }
        await page.reload();
        await expect(main.getByText(done.length === 0 ? 'Not this word' : 'Here is the word')).toBeVisible();
        await expect(page.getByText('Picked up where it was left')).toBeVisible();
        // The letters cannot be laid again.
        await expect(main.getByRole('button', { name: /^Letter / })).toHaveCount(0);
        await expect(main.getByRole('button', { name: 'Check', exact: true })).toHaveCount(0);
        if (info.project.name !== 'desktop-chromium') expect(await phoneProblems(page, `restored written Arabic ${done.length}`)).toEqual([]);
        await shot(page, info.project.name, `ev-11-written-arabic-after-reload-${done.length}`);
        await main.getByRole('button', { name: 'Continue', exact: true }).click();
        done.push(card.key);
        words.push(card.word.id);
      } else await answerCard(page, card, 'Good');
      await expect.poll(async () => { const now = await currentCard(page); return !now || now.key !== card.key || now.sessionId !== card.sessionId; }).toBe(true);
    }
    if (done.length < 2) {
      const next = page.getByRole('region', { name: 'Next on your Path' }).getByRole('button').first();
      await expect(next).toBeVisible();
      await next.click();
    }
  }
  expect(done).toHaveLength(2);
  const written = (await saved(page)).filter((e) => e.restored && e.taskType === 'production');
  expect(written.map((e) => [e.outcome, e.revealed, e.unaided, e.rating])).toEqual([
    ['incorrect', false, false, 'again'],
    ['revealed', true, false, 'again'],
  ]);
});

test('if the first answer cannot be saved nothing is shown, and trying again checks it once', async ({ page }, info) => {
  await setUp(page, SMALL);
  await typedQuiz(page);
  const card = await currentCard(page);
  // Make this browser refuse writes to the session, as it would when storage is full.
  await page.evaluate(() => {
    const w = window as unknown as { __failSessions: boolean };
    w.__failSessions = true;
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
      if (w.__failSessions && this.name === 'sessions') throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      return original.apply(this, args);
    };
  });
  await input(page).fill('something else');
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(page.getByText('Not saved, so not checked yet')).toBeVisible();
  await expect(page.getByText(/Nothing was checked and nothing has been shown/)).toBeVisible();
  // No feedback, no answer on screen, and the card has not moved.
  await expect(page.getByText('Not the approved meaning')).toHaveCount(0);
  await expect(page.getByText(`Approved meaning: ${card?.word.meanings[0]}`)).toHaveCount(0);
  await expect(input(page)).toBeEditable();
  await expect(page.getByText('Card 1 of')).toBeVisible();
  expect(await count(page, 'events')).toBe(0);
  await shot(page, info.project.name, 'ev-09-first-answer-not-saved');
  if (info.project.name !== 'desktop-chromium') expect(await phoneProblems(page, 'checkpoint not saved')).toEqual([]);
  expect(await fitsEveryWidth(page, 'checkpoint not saved')).toEqual([]);

  await page.evaluate(() => ((window as unknown as { __failSessions: boolean }).__failSessions = false));
  // Two taps in the same instant, faster than any re-render: still one check.
  await page.evaluate(() => {
    const check = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Check') as HTMLButtonElement;
    check.click();
    check.click();
  });
  await expect(page.getByText('Not the approved meaning')).toBeVisible();
  await expect(page.getByText('Not saved, so not checked yet')).toHaveCount(0);
  await page.evaluate(() => {
    const go = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Continue') as HTMLButtonElement;
    go.click();
    go.click();
    go.click();
  });
  await expect(page.getByText('Card 2 of')).toBeVisible();
  await page.waitForTimeout(400);
  const events = await saved(page);
  expect(events.length).toBe(1);
  expect(events[0]).toMatchObject({ vocabId: card?.word.id, outcome: 'incorrect', guard: 1 });
  expect(await count(page, 'schedules')).toBe(1);
  expect((await rows<{ attempts: number }>(page, 'days'))[0].attempts).toBe(1);
});

test('a whole ayah to translate: each word is told only once it is saved, a reload brings the card back as it was, and a studied word not found is a miss', async ({ page }, info) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await setUp(page, SMALL);
  await page.setViewportSize({ width: 390, height: 800 });
  // Every word of the course is put on a schedule first: an ayah opens once it holds a word that has been met.
  await typedQuiz(page);
  for (let i = 0; i < 5; i += 1) {
    const card = await currentCard(page);
    await answerCard(page, card!, 'Good');
    await expect.poll(async () => (await currentCard(page))?.key ?? null).not.toBe(card!.key);
  }
  const problems: string[] = [];

  // The section: what there is to translate, and no English-to-Arabic on a device without the translation.
  await page.goto('/translate/');
  await expect(page.getByRole('heading', { name: 'Translate ayahs', level: 1 })).toBeVisible();
  await expect(page.getByText('Arabic to English only on this device')).toBeVisible();
  problems.push(...(await phoneProblems(page, 'translate section')), ...(await fitsEveryWidth(page, 'translate section')));
  await shot(page, info.project.name, 'translate-section');
  await page.getByRole('button', { name: 'Translate 3 ayahs' }).click();
  await expect.poll(async () => (await currentCard(page))?.format ?? null).toBe('ayah-typed');
  type Row = Saved & { format?: string; stage?: string | null; exampleId: string | null; response: string | null };
  const before = (await rows<Row>(page, 'events')).length;
  const main = page.locator('main');
  const done = main.getByRole('button', { name: 'I have found them all' });

  // First ayah. A word that is not one of the learner's says so and saves nothing.
  let card = (await currentCard(page))!;
  expect(card.ayah?.from).toBe('ar');
  expect(card.stage).toBe('translate');
  const target = card.ayah!.targets[0];
  await expect(done).toBeVisible();
  problems.push(...(await phoneProblems(page, 'ayah card')), ...(await fitsEveryWidth(page, 'ayah card')));
  await shot(page, info.project.name, 'ayah-card-plain');
  await main.locator('.ayah-token:not([data-at="' + target.at + '"])').first().click();
  await expect(main.getByText('is not one of your words yet.')).toBeVisible();
  await expect(page.locator('#ayah-meaning')).toHaveCount(0);
  // Its word, answered wrongly: the miss is told, in the list and on the word.
  await ayahWord(page, target.at).click();
  await expect(page.locator('#ayah-meaning')).toBeFocused();
  problems.push(...(await phoneProblems(page, 'ayah card, a word open')), ...(await fitsEveryWidth(page, 'ayah card, a word open')));
  await shot(page, info.project.name, 'ayah-card-word-open');
  await page.locator('#ayah-meaning').fill('zzz');
  await main.getByRole('button', { name: 'Check', exact: true }).click();
  await expect(main.getByRole('region', { name: 'Answered so far' })).toContainText('Not right');
  await expect(main.getByRole('region', { name: 'Answered so far' })).toContainText(target.meaning);
  await expect(ayahWord(page, target.at)).toHaveAttribute('data-state', 'wrong');
  expect(await rows(page, 'events')).toHaveLength(before);

  // Reloaded: the same card, the word still marked as missed, and no way to answer it again.
  await page.reload();
  await expect(page.getByText('Picked up where it was left')).toBeVisible();
  expect((await currentCard(page))?.key).toBe(card.key);
  await expect(ayahWord(page, target.at)).toHaveAttribute('data-state', 'wrong');
  await expect(ayahWord(page, target.at)).toBeDisabled();
  await expect(main.getByRole('region', { name: 'Answered so far' })).toContainText('Not right');
  await expect(page.locator('#ayah-meaning')).toHaveCount(0);
  expect(await rows(page, 'events')).toHaveLength(before);
  await done.click();
  await expect(main.getByRole('region', { name: 'Your words in this ayah' })).toContainText('Not right');
  await expect(main.getByText(/every answer here is practice and moves no schedule/)).toBeVisible();
  problems.push(...(await phoneProblems(page, 'ayah card finished')), ...(await fitsEveryWidth(page, 'ayah card finished')));
  await shot(page, info.project.name, 'ayah-card-finished');
  // Finished, and reloaded once more: still finished, with the same verdict.
  await page.reload();
  await expect(main.getByRole('region', { name: 'Your words in this ayah' })).toContainText('Not right');
  await expect(done).toHaveCount(0);
  await main.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect.poll(async () => (await currentCard(page))?.key ?? null).not.toBe(card.key);
  let events = await rows<Row>(page, 'events');
  expect(events).toHaveLength(before + 1);
  let last = events.sort((a, b) => a.happenedAt.localeCompare(b.happenedAt))[events.length - 1];
  expect([last.format, last.taskType, last.outcome, last.scored, last.rating, last.restored, last.guard, last.stage, last.response]).toEqual(['ayah-typed', 'context', 'incorrect', false, null, true, 1, 'translate', 'zzz']);

  // Second ayah: nothing tapped. Its studied word is shown as not found, and saved as a miss.
  card = (await currentCard(page))!;
  await done.click();
  await expect(main.getByRole('region', { name: 'Your words in this ayah' })).toContainText('Not found');
  await expect(ayahWord(page, card.ayah!.targets[0].at)).toHaveAttribute('data-state', 'missed');
  await main.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect.poll(async () => (await currentCard(page))?.key ?? null).not.toBe(card.key);
  events = await rows<Row>(page, 'events');
  last = events.sort((a, b) => a.happenedAt.localeCompare(b.happenedAt))[events.length - 1];
  expect([last.format, last.outcome, last.scored, last.response]).toEqual(['ayah-typed', 'incorrect', false, null]);

  // Third ayah: the meaning chosen from the list. Right, and saved as a choice, which is never recall.
  card = (await currentCard(page))!;
  await ayahWord(page, card.ayah!.targets[0].at).click();
  await main.getByRole('button', { name: 'Choose instead' }).click();
  problems.push(...(await phoneProblems(page, 'ayah card, choosing')));
  await main.locator('fieldset').getByRole('button', { name: card.ayah!.targets[0].meaning, exact: true }).click();
  await expect(ayahWord(page, card.ayah!.targets[0].at)).toHaveAttribute('data-state', 'right');
  await done.click();
  await main.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Session complete' })).toBeVisible();
  events = await rows<Row>(page, 'events');
  last = events.sort((a, b) => a.happenedAt.localeCompare(b.happenedAt))[events.length - 1];
  expect([last.format, last.taskType, last.outcome, last.scored]).toEqual(['ayah-chosen', 'recognition', 'correct', false]);
  // Three ayahs, three answers, each saved once; and none of them touched a schedule.
  expect(events).toHaveLength(before + 3);
  expect(new Set(events.map((e) => e.commandId)).size).toBe(events.length);
  expect((await rows<{ cardId: string }>(page, 'schedules')).every((r) => r.cardId.endsWith('|recall'))).toBe(true);

  // The session summary says these were practice, and Progress counts them under translating.
  await expect(page.getByText('Recall attempts', { exact: true }).locator('xpath=following-sibling::dd[1]')).toHaveText('0');
  await page.goto('/progress/');
  await page.getByRole('heading', { name: 'Translating ayahs' }).click();
  const translating = page.locator('details').filter({ has: page.getByRole('heading', { name: 'Translating ayahs' }) });
  await expect(translating.getByText(/^The ayah read, your words found and their meanings given\. 3 ayahs \(3 different\), 3 this week; words right this week: 1 of 3\.$/)).toBeVisible();
  await expect(translating.getByText(/3 of 3 were practice/)).toBeVisible();
  problems.push(...(await phoneProblems(page, 'progress, translating')));
  expect(problems).toEqual([]);
  expect(errors).toEqual([]);
});

test('a game answer is saved before its result is shown: a reload ends the round, and what was answered stays, once and unscored', async ({ page }) => {
  const day1 = new Date('2026-10-05T15:00:00Z');
  const day2 = new Date('2026-10-06T15:00:00Z');
  await wordsForGames(page, day1, day2);
  const schedules = async () => JSON.stringify((await rows<{ cardId: string }>(page, 'schedules')).sort((a, b) => a.cardId.localeCompare(b.cardId)));
  const before = await schedules();
  const all = await count(page, 'events');
  await page.goto('/play/');
  await page.getByRole('button', { name: 'Play Word Rush' }).click();
  await page.getByRole('button', { name: 'Start' }).click();
  await answerRush(page, true);
  // The second answer: reloaded while its result is on screen.
  const group = page.getByRole('group', { name: /^Possible (meanings|words)$/ });
  await group.getByRole('button').first().click();
  // Its result is on screen, so it has been saved.
  await expect(page.locator('main').getByText(/^(Right|Not this one; the right answer is marked)$/)).toBeAttached();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Play Word Rush' })).toBeVisible();
  const games = (await rows<{ stage?: string; scored: boolean; rating: string | null; commandId: string }>(page, 'events')).filter((e) => e.stage === 'game');
  expect(games).toHaveLength(2);
  expect(games.every((e) => !e.scored && e.rating === null)).toBe(true);
  expect(new Set(games.map((e) => e.commandId)).size).toBe(2);
  expect(await count(page, 'events')).toBe(all + 2);
  expect(await schedules()).toBe(before);
});

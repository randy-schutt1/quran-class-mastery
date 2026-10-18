import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { answerCard, collectErrors, currentCard, finishSession, flashLesson, flipCard, meetAndRecall, nextStage, openFlashcards, phoneProblems, rows, setUp, shot, smallTargets, type CurrentCard } from './helpers';

const ROUTES = ['/', '/ayahs/', '/translate/', '/play/', '/path/', '/lesson/?id=syn-l01', '/practice/', '/words/', '/word/?id=syn-syn-l01-001', '/progress/', '/report/', '/plan/', '/library/', '/settings/', '/admin/'];
const WIDTHS = [360, 390, 430, 1440];

async function prepare(page: Page): Promise<void> {
  await setUp(page);
  await meetAndRecall(page, (n) => (n === 1 ? 'Missed it' : 'Good'));
}

test('no horizontal overflow and 44px touch targets at 360, 390, 430 and 1440', async ({ page }, info) => {
  test.setTimeout(240_000);
  await prepare(page);
  const problems: string[] = [];
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: width >= 1024 ? 900 : 800 });
    for (const route of ROUTES) {
      await page.goto(route);
      await expect(page.locator('h1')).toHaveCount(1);
      await page.waitForTimeout(250);
      const overflow = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
      if (overflow.scroll > overflow.client + 1) problems.push(`${width}px ${route}: page is ${overflow.scroll}px wide in a ${overflow.client}px viewport`);
      for (const t of await smallTargets(page)) problems.push(`${width}px ${route}: small target ${t}`);
      await shot(page, info.project.name, `w${width}-${route.replace(/[^a-z]+/gi, '-').replace(/^-|-$/g, '') || 'today'}`);
    }
  }
  expect(problems).toEqual([]);
});

test('active study card fits a 360px phone with large Arabic and keeps its controls reachable', async ({ page }, info) => {
  await setUp(page);
  await page.goto('/settings/');
  await page.getByLabel(/Arabic size/).fill('1.8');
  await page.setViewportSize({ width: 360, height: 640 });
  await openFlashcards(page);
  await expect(page.getByText('What does this mean?')).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  expect(await smallTargets(page)).toEqual([]);
  await flipCard(page).click();
  // A word met today is graded Missed it, Hard or Good. "Easy" is offered from the day after.
  await expect(page.getByRole('button', { name: 'Easy', exact: true })).toHaveCount(0);
  for (const name of ['Missed it', 'Hard', 'Good']) await expect(page.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 0.9 }).catch(async () => {
    await page.getByRole('button', { name, exact: true }).scrollIntoViewIfNeeded();
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
  });
  await shot(page, info.project.name, 'w360-session-large-arabic');
  // Arabic is right-to-left, marked as Arabic, and in the locally served face.
  const arabic = page.locator('.arabic-prompt').first();
  await expect(arabic).toHaveAttribute('lang', 'ar');
  await expect(arabic).toHaveAttribute('dir', 'rtl');
  const font = await arabic.evaluate((el) => getComputedStyle(el).fontFamily);
  expect(font).toContain('Scheherazade New');
  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter((f) => f.family.includes('Scheherazade') && f.status === 'loaded').length;
  });
  expect(loaded).toBeGreaterThan(0);
});

test('keyboard: skip link, visible focus, dialogs trap and release focus, reduced motion respected', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'Tab key focus order differs in WebKit without the system setting for full keyboard access');
  await setUp(page);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/words/');
  await expect(page.locator('h1')).toHaveCount(1);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement as Element).outlineStyle);
  expect(outline).not.toBe('none');
  // The More menu is a real dialog: Escape closes it and focus returns to its button.
  const more = page.getByRole('button', { name: /^More/ });
  await more.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'More' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('link', { name: /Owner tools/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(more).toBeFocused();
  // Reduced motion: transitions and the card entrance are neutralised.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.getByRole('button', { name: /Start today/ }).click();
  await expect(page.getByText('New word.')).toBeVisible();
  const duration = await page.locator('.settle').first().evaluate((el) => getComputedStyle(el).animationDuration);
  expect(parseFloat(duration)).toBeLessThan(0.01);
});

test('at twice the text size nothing is cut off sideways, every control is still there, and folded detail opens with the keyboard', async ({ page, browserName }, info) => {
  test.setTimeout(240_000);
  await prepare(page);
  await page.setViewportSize({ width: 390, height: 800 });
  // What a reader does who sets their browser's text size to 200%: every size in the app is relative to this one.
  const doubled = () => page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  const problems: string[] = [];
  const look = async (label: string) => {
    await doubled();
    await page.waitForTimeout(250);
    const size = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
    if (size < 31) problems.push(`${label}: text size was not doubled (${size}px)`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (overflow > 1) problems.push(`${label}: ${overflow}px wider than the screen at 200% text`);
    // A table may be wider than a phone at this size. It then scrolls inside its own labelled, focusable frame; the page does not.
    const loose = await page.evaluate(() => [...document.querySelectorAll('main table')].filter((t) => t.scrollWidth > (t.parentElement?.clientWidth ?? 0) + 1 && !t.closest('[role="region"][tabindex="0"]')).length);
    if (loose > 0) problems.push(`${label}: ${loose} wide table(s) with no scrolling frame`);
    for (const t of await smallTargets(page)) problems.push(`${label}: small target ${t}`);
    // Nothing a finger needs has been pushed off the side of the screen.
    const off = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('main button, main a[class*="min-h-"], main summary, main input, main select')].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !el.closest('details:not([open]) > :not(summary)') && !el.closest('.overflow-x-auto') && (r.left < -1 || r.right > window.innerWidth + 1); }).map((el) => (el.textContent ?? el.getAttribute('aria-label') ?? el.tagName).trim().slice(0, 30)));
    for (const o of off) problems.push(`${label}: control off the side: ${o}`);
  };
  for (const route of ['/', '/path/', '/lesson/?id=syn-l01', '/progress/', '/ayahs/', '/translate/', '/play/', '/words/', '/word/?id=syn-syn-l01-001', '/settings/', '/report/']) {
    await page.goto(route);
    await expect(page.locator('h1')).toHaveCount(1);
    await look(route);
    if (route === '/progress/' || route === '/') await shot(page, info.project.name, `text200-${route === '/' ? 'today' : 'progress'}`);
  }

  // Progress: the folded sections open and close from the keyboard, and say whether they are open.
  await page.goto('/progress/');
  const fold = page.locator('details').filter({ has: page.getByRole('heading', { name: 'By exercise' }) });
  await expect(fold).not.toHaveAttribute('open', '');
  await expect(page.getByText('counted once for each word')).toBeHidden();
  if (browserName !== 'webkit') {
    await fold.locator('summary').focus();
    await expect(fold.locator('summary')).toBeFocused();
    expect(await page.evaluate(() => getComputedStyle(document.activeElement as Element).outlineStyle)).not.toBe('none');
    await page.keyboard.press('Enter');
  } else await fold.locator('summary').click();
  await expect(fold).toHaveAttribute('open', '');
  await expect(page.getByText('counted once for each word')).toBeVisible();
  await look('/progress/ with detail open');
  await shot(page, info.project.name, 'text200-progress-detail');

  // A study card with its feedback showing, Arabic and English together, at 200%.
  await page.goto('/practice/');
  await page.getByText('Typed recall', { exact: true }).click();
  await page.getByRole('button', { name: 'Start practice' }).click();
  await page.getByLabel('Meaning in English').fill('a long answer in several words that is some other meaning than the one wanted');
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(page.getByText('Not the approved meaning', { exact: true })).toBeVisible();
  await look('typed card with feedback');
  await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'My answer meant the same' })).toBeVisible();
  const arabic = page.locator('.arabic-prompt').first();
  await expect(arabic).toHaveAttribute('dir', 'rtl');
  // The Arabic is not cut off by anything around it: no box between it and the page hides what spills out of it.
  const cut = await arabic.evaluate((el) => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p); if (o.overflowY === 'hidden' || o.overflowY === 'clip') { const a = el.getBoundingClientRect(); const b = p.getBoundingClientRect(); if (a.top < b.top - 1 || a.bottom > b.bottom + 1) return true; } } return false; });
  expect(cut).toBe(false);
  await shot(page, info.project.name, 'text200-typed-feedback');
  // The same card after a reload, still at 200%: the restore notice and the feedback both fit.
  await page.reload();
  await expect(page.getByText('Picked up where it was left')).toBeVisible();
  await look('restored typed card');
  expect(problems).toEqual([]);
});

for (const theme of ['light', 'dark'] as const) {
  test(`automated accessibility checks pass in the ${theme} theme`, async ({ page }, info) => {
    test.setTimeout(180_000);
    await page.emulateMedia({ colorScheme: theme });
    await prepare(page);
    await page.setViewportSize({ width: 390, height: 800 });
    const failures: string[] = [];
    const scan = async (label: string) => {
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      for (const v of results.violations) failures.push(`${label}: ${v.id} (${v.impact}) x${v.nodes.length}: ${v.nodes[0].target.join(' ')} | ${v.nodes[0].failureSummary?.split('\n').slice(1, 2).join(' ').trim()}`);
    };
    for (const route of ROUTES) {
      await page.goto(route);
      await expect(page.locator('h1')).toHaveCount(1);
      await page.waitForTimeout(250);
      await scan(route);
    }
    await page.goto('/practice/');
    await page.getByRole('button', { name: 'Start practice' }).click();
    await expect(page.getByText('What does this mean?')).toBeVisible();
    // Let the card's short entrance finish so colours are measured at rest.
    await page.waitForTimeout(400);
    await scan('session prompt');
    await flipCard(page).click();
    await page.waitForTimeout(400);
    await scan('session answer');
    // The detail that is folded away on Progress, opened: its colours and structure are checked too.
    await page.goto('/progress/');
    for (const title of ['By kind of practice', 'Translating ayahs', 'By exercise', 'Is the practice working?', 'Where your words are', 'Consistency', 'Milestones', 'Points and levels']) await page.getByRole('heading', { name: title }).click();
    await page.waitForTimeout(300);
    await scan('progress, every section open');
    if (theme === 'dark') await shot(page, info.project.name, 'dark-session-answer');
    expect(failures).toEqual([]);
  });
}

test('every exercise of a Path step fits a phone, keeps 44px targets and passes automated accessibility checks', async ({ page }, info) => {
  test.setTimeout(300_000);
  await setUp(page);
  await page.setViewportSize({ width: 390, height: 800 });
  const seen = new Set<string>();
  const problems: string[] = [];
  // The first card of each kind of exercise is checked as it stands, before it is answered.
  const before = async (card: CurrentCard) => {
    const label = card.exam ? `check-${card.format}` : card.format;
    if (seen.has(label)) return;
    seen.add(label);
    await page.waitForTimeout(400);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (overflow > 1) problems.push(`${label}: ${overflow}px wider than the screen`);
    for (const t of await smallTargets(page)) problems.push(`${label}: small target ${t}`);
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    for (const v of results.violations) problems.push(`${label}: ${v.id} (${v.impact}) x${v.nodes.length}: ${v.nodes[0].target.join(' ')}`);
    // Arabic is always marked as Arabic and right to left, in whatever exercise it appears.
    const arabic = await page.locator('main .arabic').evaluateAll((els) => els.map((el) => [el.getAttribute('lang'), el.getAttribute('dir')].join('/')));
    if (arabic.some((a) => a !== 'ar/rtl')) problems.push(`${label}: Arabic not marked lang="ar" dir="rtl"`);
    await shot(page, info.project.name, `exercise-${label}`);
  };
  await page.getByRole('button', { name: /Start today/ }).click();
  await finishSession(page, () => 'Good', before);
  for (let stage = 0; stage < 6; stage += 1) await nextStage(page, () => 'Good', before);
  await expect(page.getByText('This step is ready')).toBeVisible();
  expect([...seen].sort()).toEqual(expect.arrayContaining(['teach', 'mc-meaning', 'match', 'typed-meaning', 'mc-arabic', 'bank-arabic', 'spot-form', 'cloze-ar', 'ayah-typed', 'check-typed-meaning']));
  expect(problems).toEqual([]);
});

test('once a meaning is chosen the word is shown in an ayah, right or wrong, and the card still fits a phone', async ({ page }, info) => {
  test.setTimeout(120_000);
  await setUp(page);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.getByRole('button', { name: /Start today/ }).click();
  const main = page.locator('main');
  const inAyah = main.getByRole('region', { name: 'The word in an ayah' });
  const problems: string[] = [];
  const shown: string[] = [];
  for (let i = 0; i < 40 && shown.length < 2; i += 1) {
    const card = await currentCard(page);
    if (!card || card.status !== 'active') break;
    if (card.format !== 'mc-meaning') {
      await answerCard(page, card, 'Good');
    } else {
      // Nothing of the ayah before the choice: it would give the answer's place away.
      await expect(inAyah).toHaveCount(0);
      const right = shown.length === 0;
      const at = right ? card.choices.indexOf(card.word.id) : card.choices.findIndex((id) => id !== card.word.id);
      await main.locator('fieldset button').nth(at).click();
      await expect(main.getByText(right ? 'Correct' : 'Not this one', { exact: true })).toBeVisible();
      // The old line about what the schedule counts is gone, and so is "Why this card?".
      await expect(main.getByText(/what the schedule counts/)).toHaveCount(0);
      await expect(main.getByText('Why this card?')).toHaveCount(0);
      // Every other word of the synthetic course has an example; a word without one shows nothing more.
      if ((await inAyah.count()) > 0) {
        // The word is marked where it stands, and the line under the ayah says where it is from.
        await expect(inAyah.locator('.arabic-ayah mark')).toHaveCount(1);
        await expect(inAyah.getByText(/Qur\u2019an \d+:\d+/)).toBeVisible();
        problems.push(...(await phoneProblems(page, right ? 'meaning chosen' : 'wrong meaning chosen')));
        await shot(page, info.project.name, right ? 'meaning-chosen-ayah' : 'meaning-missed-ayah');
        shown.push(card.key);
      }
      await main.getByRole('button', { name: 'Continue', exact: true }).click();
    }
    await expect.poll(async () => { const now = await currentCard(page); return !now || now.key !== card.key; }).toBe(true);
  }
  expect(shown).toHaveLength(2);
  expect(problems).toEqual([]);
});


test('a lesson introduced before steps can be worked in steps: the choice, the lesson laid out, and each of the seven stages stand on a phone', async ({ page }, info) => {
  test.setTimeout(420_000);
  const errors = collectErrors(page);
  await setUp(page);
  await page.setViewportSize({ width: 390, height: 800 });
  // Lesson 1, all six words, introduced the old way: on a schedule, with no step behind them.
  await flashLesson(page, 'Part 1: Synthetic lesson 1');
  type Saved = { vocabId: string; stage?: string | null; unitId?: string | null; scored: boolean };
  type Row = { cardId: string; due: string; introducedAt: string; revision: number };
  const schedules = async () => (await rows<Row>(page, 'schedules')).map((r) => [r.cardId, r.due, r.introducedAt, r.revision].join(' ')).sort();
  const problems: string[] = [];
  const seen = new Set<string>();
  // The first card of each kind of exercise in each stage is checked as it stands, before it is answered.
  const before = async (card: CurrentCard) => {
    const label = `${card.stage ?? 'none'}-${card.format}`;
    if (seen.has(label)) return;
    seen.add(label);
    problems.push(...(await phoneProblems(page, label)));
    await shot(page, info.project.name, `in-steps-${label}`);
  };

  // The choice, beside the placement check, which is still there.
  await page.goto('/lesson/?id=syn-l01');
  const steps = page.getByRole('region', { name: 'Steps' });
  await expect(steps.getByText('Introduced earlier')).toBeVisible();
  await expect(steps.getByRole('button', { name: 'Take the placement check · 6 words' })).toBeVisible();
  await expect(steps).toContainText('2 steps of a few words');
  problems.push(...(await phoneProblems(page, 'the choice')));
  await shot(page, info.project.name, 'in-steps-0-choice');

  // Looking at the lesson in steps: step 1 of 2 with its seven stages, and nothing saved by looking.
  await steps.getByRole('link', { name: 'Work this lesson in steps' }).click();
  await expect(steps.getByText('Step 1 of 2')).toBeVisible();
  await expect(steps.getByText('Step 2 of 2')).toBeVisible();
  await expect(steps.getByText('Introduced earlier')).toHaveCount(0);
  await expect(page.getByText('This lesson, laid out in steps')).toBeVisible();
  for (const title of ['Meet', 'Recall', 'Arabic from meaning', 'In the Qur’an', 'Translate', 'Mixed practice', 'Step check']) await expect(steps.getByText(title, { exact: true })).toBeVisible();
  problems.push(...(await phoneProblems(page, 'laid out in steps')));
  await shot(page, info.project.name, 'in-steps-1-laid-out');
  await page.getByRole('link', { name: 'Back to the placement check' }).click();
  await expect(steps.getByText('Introduced earlier')).toBeVisible();
  expect((await rows<Saved>(page, 'events')).every((e) => !e.unitId)).toBe(true);
  await steps.getByRole('link', { name: 'Work this lesson in steps' }).click();
  await expect(steps.getByText('Step 1 of 2')).toBeVisible();

  // Meet: the words read again and chosen. No review date moves.
  const was = await schedules();
  expect(was.length).toBeGreaterThanOrEqual(6);
  await steps.getByRole('button', { name: /^Start · / }).click();
  await expect.poll(async () => (await currentCard(page)) !== null).toBe(true);
  await expect(page.getByText('A word you have met. Read it again.', { exact: true })).toBeVisible();
  await expect(page.getByText('Why this card?')).toHaveCount(0);
  await finishSession(page, () => 'Good', before);
  expect(await schedules()).toEqual(was);

  // From here the lesson is in steps without being asked, and each later stage is started from it.
  for (const stage of ['s2', 's3', 's4', 'st', 's5', 's6']) {
    await page.goto('/lesson/?id=syn-l01');
    await expect(steps.getByText('Step 1 of 2')).toBeVisible();
    await expect(steps.getByText('Introduced earlier')).toHaveCount(0);
    await expect(steps.getByRole('link', { name: 'Work this lesson in steps' })).toHaveCount(0);
    problems.push(...(await phoneProblems(page, `lesson before ${stage}`)));
    await shot(page, info.project.name, `in-steps-2-lesson-before-${stage}`);
    await steps.getByRole('button', { name: stage === 's6' ? 'Take the step check' : /^Start · / }).first().click();
    await expect.poll(async () => (await currentCard(page))?.stage ?? null).not.toBeNull();
    await finishSession(page, () => 'Good', before);
  }

  // Step 1 is ready and step 2 is the one being worked on. Lesson 2 was never locked.
  await page.goto('/lesson/?id=syn-l01');
  await expect(steps.getByText('Working on this')).toBeVisible();
  await expect(steps.getByText(/^Ready/)).toHaveCount(1);
  problems.push(...(await phoneProblems(page, 'lesson after step 1')));
  await shot(page, info.project.name, 'in-steps-3-step-1-ready');
  await page.goto('/path/');
  await expect(page.getByText('Placement check offered')).toHaveCount(0);
  await expect(page.getByText(/Opens when .*Synthetic lesson 1.* is ready/)).toHaveCount(0);
  problems.push(...(await phoneProblems(page, 'path')));

  // Every stage's answers are in the log under the step, and no word was introduced a second time.
  const saved = (await rows<Saved>(page, 'events')).filter((e) => e.unitId === 'syn-l01#1');
  expect([...new Set(saved.map((e) => e.stage))].sort()).toEqual(expect.arrayContaining(['s1', 's2', 's3', 's4', 'st', 's5', 's6']));
  const introduced = (list: string[]) => list.map((x) => x.split(' ').slice(0, 3).filter((_, i) => i !== 1).join(' '));
  expect(introduced(await schedules()).filter((x) => x.includes('|recall'))).toEqual(introduced(was).filter((x) => x.includes('|recall')));
  expect([...seen].sort()).toEqual(expect.arrayContaining(['s1-teach', 's1-mc-meaning', 's1-match', 's2-typed-meaning', 's3-mc-arabic', 's3-bank-arabic', 's4-spot-form', 's6-typed-meaning']));
  expect(problems).toEqual([]);
  expect(errors).toEqual([]);
});

test('a held step always has a way on: what clears the hold, and starting it anyway, at phone size and at twice the text size', async ({ page }, info) => {
  // Found 2026-10-18: a lesson whose earlier lessons were ready showed only "This step is waiting", with no button.
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await setUp(page);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/settings/');
  await page.getByLabel('Words waiting for a later-day recall').selectOption('10');
  // Twelve words met the old way and none yet recalled on a later day: the first step of lesson 3 waits.
  await flashLesson(page, 'Part 1: Synthetic lesson 1');
  await flashLesson(page, 'Part 1: Synthetic lesson 2');
  const anyway = () => page.getByRole('button', { name: /^Meet \d+ new words anyway$/ });
  const problems: string[] = [];
  for (const [route, title] of [['/lesson/?id=syn-l03', 'This step is waiting'], ['/path/', 'The next step is waiting'], ['/', 'The next step is waiting']] as const) {
    await page.goto(route);
    await expect(page.getByText(title, { exact: true })).toBeVisible();
    await expect(page.getByText(/12 words are waiting for their first recall on a later day/).last()).toBeVisible();
    await expect(anyway()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Change the limit' })).toBeVisible();
    problems.push(...(await phoneProblems(page, route)));
    await shot(page, info.project.name, `held-${route.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'today'}`);
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    await page.waitForTimeout(250);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (overflow > 1) problems.push(`${route} at 200%: ${overflow}px wider than the screen`);
    for (const t of await smallTargets(page)) problems.push(`${route} at 200%: small target ${t}`);
  }
  expect(problems).toEqual([]);
  // Starting anyway opens the step's first stage. Once its cards are answered the step is begun, and nothing holds it.
  await page.goto('/lesson/?id=syn-l03');
  await anyway().click();
  await expect(page).toHaveURL(/\/session\/$/);
  await finishSession(page);
  expect((await rows<{ unitId?: string | null }>(page, 'events')).some((e) => e.unitId === 'syn-l03#1')).toBe(true);
  await page.goto('/lesson/?id=syn-l03');
  await expect(page.getByText('Working on this', { exact: true })).toBeVisible();
  await expect(page.getByText('This step is waiting', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Start · / }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

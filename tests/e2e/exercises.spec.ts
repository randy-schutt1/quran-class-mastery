import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { mkdirSync } from 'node:fs';
import { answerCard, ayahWord, collectErrors, currentCard, finishSession, flipCard, isOwnersCourse, nextStage, ownFiles, phoneProblems, rows, shot, smallTargets, type CurrentCard } from './helpers';

// The exercise screens that only the real course brings up: an entry listed
// in parts, words that share a meaning, and, once the verse translation is on
// the device, a word recalled where it stands in an ayah and the note shown
// where the translation words it differently. The translation is the owner's
// for personal use: it reaches the test's browser from private storage, read
// with a code that can read the owner's files and nothing else (helpers.ts,
// ownFiles), or it is in the build itself when the build was made on the Mac
// to carry it. Each is checked as it stands on
// a phone-sized screen: it fits, its controls are finger-sized, the automated
// accessibility checks pass, and Arabic is marked as Arabic.
//
// This file holds no course text. Screenshots go to the ignored evidence/ folder.

test.use({ builtInCourse: true });

interface Manifest { id?: string; counts?: { vocabulary: number }; translation?: { sha256: string }; translationPinned?: { sha256: string } }
async function manifest(baseURL: string | undefined): Promise<Manifest | null> {
  try {
    const res = await fetch(`${baseURL}/course/manifest.json`);
    return res.ok ? ((await res.json()) as Manifest) : null;
  } catch {
    return null;
  }
}

test.beforeEach(async ({ baseURL }, info) => {
  test.skip(!isOwnersCourse(await manifest(baseURL)), 'This build does not have the owner\u2019s course built in.');
  mkdirSync(info.outputDir, { recursive: true });
});

async function firstLaunch(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page).toHaveURL(/\/welcome\/$/);
  await page.getByRole('button', { name: 'Skip and use the defaults' }).click();
  await expect(page.getByRole('button', { name: /Start today/ })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 800 });
}

/**
 * Looks at the first card of each wanted kind before it is answered. `name`
 * says what kind a card is (the word bank has two looks, told apart by whether
 * it shows tiles).
 */
function checker(page: Page, name: (card: CurrentCard, tiles: boolean) => string, wanted: string[]) {
  const seen = new Set<string>();
  const problems: string[] = [];
  const before = async (card: CurrentCard) => {
    const tiles = card.format === 'bank-arabic' && (await page.locator('main fieldset button').count()) === 0;
    const label = name(card, tiles);
    if (!wanted.includes(label) || seen.has(label)) return;
    seen.add(label);
    await page.waitForTimeout(400);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (overflow > 1) problems.push(`${label}: ${overflow}px wider than the screen`);
    for (const t of await smallTargets(page)) problems.push(`${label}: small target ${t}`);
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    for (const v of results.violations) problems.push(`${label}: ${v.id} (${v.impact}) x${v.nodes.length}: ${v.nodes[0].target.join(' ')}`);
    const arabic = await page.locator('main .arabic').evaluateAll((els) => els.map((el) => [el.getAttribute('lang'), el.getAttribute('dir')].join('/')));
    if (arabic.some((a) => a !== 'ar/rtl')) problems.push(`${label}: Arabic not marked lang="ar" dir="rtl"`);
    await shot(page, 'real', `exercise-${label}`);
  };
  return { seen, problems, before };
}

test('real course, with writing Arabic switched on: an entry listed in parts is built from tiles, a word from letters; both fit a phone and pass the accessibility checks', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await firstLaunch(page);
  await page.goto('/settings/');
  await page.getByText('Choose it, then build it from letters', { exact: true }).click();
  await expect.poll(async () => (await rows<{ arabicInput: string }>(page, 'settings'))[0]?.arabicInput).toBe('tiles');

  // A lesson whose first word is listed with a second form in brackets, opened ahead of order as for class.
  await page.goto('/lesson/?id=part-2-l03');
  await page.getByRole('button', { name: 'Open it now for class' }).click();
  const steps = page.getByRole('region', { name: 'Steps' });
  await expect(steps).toBeVisible();

  const { seen, problems, before } = checker(page, (card, tiles) => (tiles ? 'bank-arabic-tiles' : card.format), ['bank-arabic-tiles', 'typed-arabic']);

  // Meet, Recall, then Arabic from meaning, where both kinds of building come up.
  await steps.getByRole('button', { name: /^Start/ }).first().click();
  await expect.poll(async () => (await currentCard(page)) !== null).toBe(true);
  await finishSession(page, () => 'Good', before);
  await nextStage(page, () => 'Good', before);
  await nextStage(page, () => 'Good', before);
  expect([...seen].sort()).toEqual(['bank-arabic-tiles', 'typed-arabic']);
  expect(problems).toEqual([]);

  // The entry built from its tiles was saved as a right answer chosen from what was on screen: it moved no schedule.
  type Saved = { format?: string; stage?: string | null; outcome: string; scored: boolean; response: string | null };
  const bank = (await rows<Saved>(page, 'events')).filter((e) => e.format === 'bank-arabic' && e.stage === 's3');
  expect(bank.length).toBeGreaterThan(0);
  expect(bank.every((e) => e.outcome === 'correct' && !e.scored)).toBe(true);
  // What was put into the frame is kept with the answer: the entry's two words, in order. The brackets are the frame's, not the learner's.
  expect(bank.some((e) => (e.response ?? '').trim().split(/\s+/).length === 2 && !/[()]/.test(e.response ?? ''))).toBe(true);
  expect(errors).toEqual([]);
});

/**
 * Take the card on screen as far as showing something in return (feedback, the
 * answer, a wrong try), wrongly where there is a choice. Returns how the card
 * is then finished, or null for a card with nothing to show before it is saved.
 */
async function showSomething(page: Page, card: CurrentCard): Promise<'continue' | 'grade' | 'board' | null> {
  const main = page.locator('main');
  const options = main.locator('fieldset button');
  const wrongAt = card.choices.findIndex((id) => id !== card.word.id && !card.group.some((g) => g.id === id));
  switch (card.format) {
    case 'typed-meaning':
    case 'context-typed':
      await page.locator(card.group.length > 1 ? '#typed-0' : '#typed-answer').fill('zzz');
      await main.getByRole('button', { name: 'Check', exact: true }).click();
      return 'continue';
    case 'typed-arabic':
    case 'cloze-en-ar-typed':
      await main.getByRole('button', { name: 'Reveal', exact: true }).click();
      return 'continue';
    case 'flash-meaning':
    case 'say-arabic':
      await flipCard(page).click();
      return 'grade';
    case 'context-meaning':
      await main.getByRole('button', { name: 'Show answer' }).click();
      return 'grade';
    case 'spot-form':
      await main.locator('.ayah-token').first().click();
      return 'continue';
    case 'match': {
      // One wrong try: the first word against a meaning that is not its own.
      const [a, b] = card.group;
      if (!a || !b) return null;
      await main.getByRole('list', { name: 'Arabic words' }).getByRole('button', { name: a.arabic, exact: true }).click();
      await main.getByRole('list', { name: 'Meanings' }).getByRole('button', { name: b.meanings.join(' / '), exact: true }).click();
      await expect(main.getByText(/with a wrong try/)).toBeVisible();
      return 'board';
    }
    case 'contrast':
      if (card.group.length > 1) {
        await options.nth(Math.max(0, wrongAt)).click();
        await main.getByRole('button', { name: 'Check', exact: true }).click();
        return 'continue';
      }
      await options.nth(Math.max(0, wrongAt)).click();
      return 'continue';
    case 'bank-arabic':
      // An entry built from word tiles has no single wrong tap; it is covered by its own test above.
      if ((await options.count()) === 0) return null;
      await options.nth(Math.max(0, wrongAt)).click();
      return 'continue';
    case 'mc-meaning':
    case 'mc-arabic':
    case 'cloze-ar':
      await options.nth(Math.max(0, wrongAt)).click();
      return 'continue';
    default:
      return null;
  }
}

test('real course: each kind of exercise, reloaded after it has shown its feedback, comes back as it was, fits a phone and is saved once as what it was', async ({ page }, info) => {
  test.setTimeout(420_000);
  const errors = collectErrors(page);
  await firstLaunch(page);
  await page.goto('/settings/');
  await page.getByText('Choose it, then build it from letters', { exact: true }).click();
  await expect.poll(async () => (await rows<{ arabicInput: string }>(page, 'settings'))[0]?.arabicInput).toBe('tiles');

  const seen = new Map<string, string>();
  const problems: string[] = [];
  const kindOf = (card: CurrentCard) => (card.group.length > 1 && card.format !== 'match' ? `${card.format}-group` : card.format);
  const movedOn = (card: CurrentCard) => expect.poll(async () => { const now = await currentCard(page); return !now || now.sessionId !== card.sessionId || now.key !== card.key; }, { timeout: 10_000 }).toBe(true);

  /** One session: the first card of each kind is interrupted after it has shown something; the rest are answered. */
  const walk = async () => {
    for (let i = 0; i < 200; i += 1) {
      const card = await currentCard(page);
      if (!card) break;
      if (card.status === 'grading') {
        await page.getByRole('button', { name: 'Save results' }).click();
        break;
      }
      const kind = kindOf(card);
      const how = card.exam || card.format === 'teach' || seen.has(kind) ? null : await showSomething(page, card);
      if (!how) {
        await answerCard(page, card, 'Good');
        await movedOn(card);
        continue;
      }
      seen.set(kind, card.key);
      const before = await rows(page, 'events');
      await page.reload();
      await expect(page.getByText('Picked up where it was left')).toBeVisible();
      // The same card, and nothing saved by the reload.
      expect((await currentCard(page))?.key).toBe(card.key);
      expect(await rows(page, 'events')).toHaveLength(before.length);
      if (how === 'board') await expect(page.locator('main').getByText(/with a wrong try/)).toBeVisible();
      else if (how === 'grade') await expect(page.locator('main').getByRole('button', { name: 'Good', exact: true }).or(page.locator('main').getByRole('button', { name: 'Continue', exact: true }))).toBeVisible();
      else await expect(page.locator('main').getByRole('button', { name: 'Continue', exact: true })).toBeVisible();
      // No way to answer the card afresh: nothing to type into, no option to pick again.
      if (card.format === 'typed-meaning' && card.group.length <= 1) await expect(page.locator('#typed-answer')).not.toBeEditable();
      problems.push(...(await phoneProblems(page, `restored ${kind}`)));
      await shot(page, info.project.name, `restored-${kind}`);
      if (how === 'board') await answerCard(page, card, 'Good');
      else if (how === 'grade') await page.locator('main').getByRole('button', { name: 'Good', exact: true }).or(page.locator('main').getByRole('button', { name: 'Continue', exact: true })).first().click();
      else await page.locator('main').getByRole('button', { name: 'Continue', exact: true }).click();
      await movedOn(card);
    }
    await expect(page.getByRole('heading', { name: /Session complete|You stopped early|Exam saved/ })).toBeVisible();
  };

  // The first step of the first lesson: Meet, then whatever the Path offers next, four sessions in all.
  await page.goto('/');
  await page.getByRole('button', { name: /Start today/ }).click();
  await expect.poll(async () => (await currentCard(page)) !== null).toBe(true);
  await walk();
  for (let stage = 0; stage < 4; stage += 1) {
    // The summary draws its "next" block a moment after its heading, once the Path has been read from the answers: wait for it.
    const next = page.getByRole('region', { name: 'Next on your Path' }).getByRole('button').first();
    await expect(next).toBeVisible();
    await next.click();
    await expect.poll(async () => (await currentCard(page)) !== null).toBe(true);
    await walk();
  }

  console.log(`MEASURE restored-kinds ${info.project.name}: ${[...seen.keys()].sort().join(', ')}`);
  // Choosing and typed recall are in every step; the rest depend on the words (this lesson's words share meanings, so it
  // has no matching board: that one is interrupted in evidence.spec.ts, on the synthetic course). At least five kinds in all.
  for (const kind of ['mc-meaning', 'typed-meaning']) expect([...seen.keys()], `a ${kind} card was interrupted`).toContain(kind);
  expect(seen.size).toBeGreaterThanOrEqual(5);
  expect(problems).toEqual([]);

  // Every interrupted card was saved once, as a card that was restored, and never as a clean unaided answer.
  type Saved = { commandId: string; restored?: boolean; guard?: number; unaided: boolean; outcome: string; format?: string; taskType: string; scored: boolean };
  const events = await rows<Saved>(page, 'events');
  expect(new Set(events.map((e) => e.commandId)).size).toBe(events.length);
  expect(events.every((e) => e.guard === 1)).toBe(true);
  const restored = events.filter((e) => e.restored);
  expect(restored.length).toBeGreaterThanOrEqual(seen.size);
  // A typed or written answer that was interrupted after a miss or "show me" is not unaided, whatever was done after the reload.
  expect(restored.filter((e) => (e.format === 'typed-meaning' || e.format === 'typed-arabic') && e.unaided)).toEqual([]);
  expect(errors).toEqual([]);
});

test('real course: words that share a meaning are asked for together, and the card fits a phone and passes the accessibility checks', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await firstLaunch(page);
  // The first lesson lists two words under one meaning, twice over. Once both of a pair have been met, the Arabic
  // for that meaning is "tap every one".
  const { seen, problems, before } = checker(page, (card) => (card.format === 'contrast' && card.group.length > 1 ? 'contrast-all' : card.format), ['contrast-all']);
  await page.goto('/');
  await page.getByRole('button', { name: /Start today/ }).click();
  await expect.poll(async () => (await currentCard(page)) !== null).toBe(true);
  await finishSession(page, () => 'Good', before);
  await nextStage(page, () => 'Good', before);
  await nextStage(page, () => 'Good', before);
  expect([...seen]).toEqual(['contrast-all']);
  expect(problems).toEqual([]);
  // One answer was saved for each word of the pair, and none of them moved a schedule.
  type Saved = { format?: string; stage?: string | null; outcome: string; scored: boolean; sessionId: string };
  const together = (await rows<Saved>(page, 'events')).filter((e) => e.format === 'contrast' && e.stage === 's3');
  expect(together.length).toBeGreaterThanOrEqual(2);
  expect(together.every((e) => e.outcome === 'correct' && !e.scored)).toBe(true);
  expect(errors).toEqual([]);
});

test('real course: once a meaning is chosen the word is shown in an ayah with its verse of the translation; a card that asks the meaning keeps the verse back until it is answered; both fit a phone', async ({ page, context, request, baseURL }, info) => {
  const built = await manifest(baseURL);
  let verse: 'the build' | 'private storage' | null = built?.translation ? 'the build' : null;
  if (!verse && built?.translationPinned) {
    const files = await ownFiles(context, request);
    if (files.ok) verse = 'private storage';
    // Against the live site the owner's files are there to be read: the verse must be seen, not passed over.
    else if (process.env.E2E_BASE_URL) throw new Error(`This test must see the translation against the live site and cannot: ${files.why}`);
  }
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await firstLaunch(page);
  if (verse === 'private storage') {
    await expect.poll(async () => (await rows(page, 'privateFiles')).length, { timeout: 90_000 }).toBe(2);
    expect((await rows<{ key: string }>(page, 'meta')).some((m) => m.key === 'sync.code')).toBe(false);
  }
  await page.goto('/');
  await page.getByRole('button', { name: /Start today/ }).click();
  await expect.poll(async () => (await currentCard(page)) !== null).toBe(true);

  const main = page.locator('main');
  const inAyah = main.getByRole('region', { name: 'The word in an ayah' });
  // The verse of the translation, inside the ayah's box. The only English paragraph a card marks as such.
  const verseIn = (within: typeof main) => within.locator('p[lang="en"]');
  const problems: string[] = [];
  let checked = 0;
  for (let i = 0; i < 60 && checked === 0; i += 1) {
    const card = await currentCard(page);
    if (!card || card.status !== 'active') break;
    if (card.format !== 'mc-meaning') {
      await answerCard(page, card, 'Good');
    } else {
      await expect(inAyah).toHaveCount(0);
      await main.locator('fieldset button').nth(card.choices.indexOf(card.word.id)).click();
      await expect(main.getByText('Correct', { exact: true })).toBeVisible();
      await expect(main.getByText(/what the schedule counts/)).toHaveCount(0);
      // A word whose spelling the course lists twice has no ayah to show; the first word that has one is looked at.
      if ((await inAyah.count()) > 0) {
        checked += 1;
        await expect(inAyah.locator('.arabic-ayah mark')).toHaveCount(1);
        const place = (await inAyah.getByText(/Qur\u2019an \d+:\d+/).first().textContent()) ?? '';
        // No translation has been confirmed against anything in this browser, so no words of the verse are marked.
        if (verse) {
          await expect(verseIn(inAyah)).toBeVisible();
          await expect(verseIn(inAyah).locator('mark')).toHaveCount(0);
        } else await expect(verseIn(inAyah)).toHaveCount(0);
        // The box ends with the ayah's place and says nothing more about where the text is from.
        await expect(inAyah.locator('p').last()).toHaveText(/^Qur\u2019an \d+:\d+$/);
        await expect(main.getByText(/matched to your course by rule/)).toHaveCount(0);
        problems.push(...(await phoneProblems(page, 'meaning chosen, word in an ayah')));
        await shot(page, info.project.name, verse ? 'meaning-chosen-ayah-and-verse' : 'meaning-chosen-ayah');
        const before = await rows(page, 'events');
        await page.reload();
        await expect(page.getByText('Picked up where it was left')).toBeVisible();
        expect(await rows(page, 'events')).toHaveLength(before.length);
        await expect(inAyah.getByText(place.match(/Qur\u2019an \d+:\d+/)?.[0] ?? 'no place read')).toBeVisible();
        if (verse) await expect(verseIn(inAyah)).toBeVisible();
      }
      await main.getByRole('button', { name: 'Continue', exact: true }).click();
    }
    await expect.poll(async () => { const now = await currentCard(page); return !now || now.key !== card.key; }, { timeout: 10_000 }).toBe(true);
  }
  expect(checked).toBe(1);

  // A card that asks what the highlighted word means: the verse would give the answer away, so it waits for the answer.
  await main.getByRole('button', { name: 'Leave' }).click();
  await page.getByRole('button', { name: 'End it now' }).click();
  await expect(page.getByRole('heading', { name: /You stopped early|Session complete/ })).toBeVisible();
  await page.goto('/practice/');
  await page.getByRole('group', { name: 'How' }).getByText('Words in ayahs', { exact: true }).click();
  await page.getByRole('switch', { name: 'Include words I have not started' }).click();
  await page.getByLabel('How many cards').selectOption('25');
  await page.getByRole('button', { name: 'Start practice' }).click();
  await expect.poll(async () => (await currentCard(page)) !== null).toBe(true);
  // A word not met before is shown to be read first; the card in its ayah follows.
  for (let i = 0; i < 12; i += 1) {
    const card = await currentCard(page);
    if (!card || card.format === 'context-meaning') break;
    await answerCard(page, card, 'Good');
    await expect.poll(async () => { const now = await currentCard(page); return !now || now.key !== card.key; }, { timeout: 10_000 }).toBe(true);
  }
  expect((await currentCard(page))?.format).toBe('context-meaning');
  await expect(main.locator('.arabic-ayah mark')).toHaveCount(1);
  await expect(main.getByText(/^Qur\u2019an \d+:\d+$/)).toBeVisible();
  await expect(verseIn(main)).toHaveCount(0);
  await main.getByRole('button', { name: 'Show answer' }).click();
  if (verse) await expect(verseIn(main)).toBeVisible();
  else await expect(verseIn(main)).toHaveCount(0);
  problems.push(...(await phoneProblems(page, 'meaning in an ayah, answer shown')));
  await shot(page, info.project.name, verse ? 'in-ayah-answer-and-verse' : 'in-ayah-answer');

  expect(problems).toEqual([]);
  expect(errors).toEqual([]);
});

test('real course, with the verse translation on the device: a confirmed link is recalled in its ayah, a different wording is shown as a note, and both fit a phone', async ({ page, context, request, baseURL }) => {
  const built = await manifest(baseURL);
  let from: 'the build' | 'private storage' | null = built?.translation ? 'the build' : null;
  if (!from && built?.translationPinned) {
    const files = await ownFiles(context, request);
    if (files.ok) from = 'private storage';
    // Against the live site this is the proof that the translation reaches a device and its exercises work. It is never skipped there.
    else if (process.env.E2E_BASE_URL) throw new Error(`The translation test must run against the live site and cannot: ${files.why}`);
    else test.skip(true, files.why);
  }
  test.skip(!from, 'This build names no verse translation.');
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await firstLaunch(page);
  if (from === 'private storage') {
    await expect.poll(async () => (await rows(page, 'privateFiles')).length, { timeout: 90_000 }).toBe(2);
    // Read with the files-only code: this device is not linked for sync, so nothing done here is sent anywhere.
    expect((await rows<{ key: string }>(page, 'meta')).some((m) => m.key === 'sync.code')).toBe(false);
  }

  // Owner tools: confirm the first proposals of the first lesson, and mark the first one whose wording differs.
  await page.goto('/admin/');
  await page.getByRole('group', { name: 'Section' }).getByText('Translation', { exact: true }).click();
  await expect(page.getByText(/These proposals were made by the alignment script|These proposals were worked out on this device/)).toBeVisible();
  const summary = page.getByRole('status').filter({ hasText: 'possible links for' });
  for (let i = 0; i < 4; i += 1) {
    await page.getByRole('button', { name: 'Confirm', exact: true }).first().click();
    // The confirmed proposal leaves the list of those still to decide, and the count goes up.
    await expect(summary).toContainText(`You have confirmed ${i + 1},`);
  }
  // With the proposals that could be confirmed at a glance out of the way, the ones where the meaning does not appear lead.
  // They come after every proposal that can be confirmed at a glance, a page of the list at a time.
  const others = page.getByRole('listitem').filter({ hasText: 'Meaning does not appear' });
  for (let i = 0; i < 8 && (await others.count()) === 0; i += 1) await page.getByRole('button', { name: /^Show \d+ more$/ }).click();
  const other = others.first();
  await other.getByRole('button', { name: /^Mark (the|other) words$/ }).click();
  await other.locator('button[aria-pressed]').first().click();
  await expect(other).toContainText('These are not words your course lists for this word.');
  await other.getByRole('button', { name: 'A different wording here' }).click();
  await expect(summary).toContainText('marked 1 as a different wording');
  type Review = { key: string; value: { vocabId: string; status: string; glossMatch?: string } };
  const decided = (await rows<Review>(page, 'meta')).filter((m) => m.key.startsWith('mapping:')).map((m) => m.value);
  expect(decided.filter((d) => d.status === 'reviewed' && !d.glossMatch).length).toBe(4);
  const noted = decided.filter((d) => d.glossMatch === 'divergent');
  expect(noted.length).toBe(1);

  // The first step, as far as the ayah stage.
  const { seen, problems, before: check } = checker(page, (card) => card.format, ['context-typed', 'notice', 'spot-form', 'cloze-ar']);
  // Where the verse stands before the answer. Finding a word and filling a gap in the Arabic do not ask its meaning, so the
  // verse is there from the start. The typed recall asks the meaning: its words are left out of the verse until it is answered.
  const verseAtOnce = new Set<string>();
  const before = async (card: CurrentCard) => {
    const verseLine = page.locator('main p[lang="en"]');
    if (card.format === 'spot-form' || card.format === 'cloze-ar') {
      await expect(verseLine).toBeVisible();
      await expect(verseLine.locator('mark')).toHaveCount(0);
      verseAtOnce.add(card.format);
    }
    if (card.format === 'context-typed') {
      await expect(verseLine.locator('.verse-gap')).toHaveCount(1);
      await expect(verseLine.locator('mark')).toHaveCount(0);
    }
    if (card.format !== 'teach') await expect(page.locator('main').getByText(/matched to your course by rule|Shown unchanged/)).toHaveCount(0);
    await check(card);
  };
  await page.goto('/');
  await page.getByRole('button', { name: /Start today/ }).click();
  await expect.poll(async () => (await currentCard(page)) !== null).toBe(true);
  await finishSession(page, () => 'Good', before);
  for (let stage = 0; stage < 3; stage += 1) await nextStage(page, () => 'Good', before);
  expect([...seen]).toEqual(expect.arrayContaining(['context-typed', 'notice']));
  console.log(`MEASURE verse-before-answer: ${[...verseAtOnce].sort().join(', ') || 'none'}`);
  expect(problems).toEqual([]);

  type Saved = { vocabId: string; format?: string; taskType: string; skill: string; outcome: string; scored: boolean; rating: string | null; stage?: string | null; mappingId?: string | null };
  const events = await rows<Saved>(page, 'events');
  // The note was saved as a card that was shown: nothing asked, nothing scored, and on a link marked as a different wording.
  const notes = events.filter((e) => e.format === 'notice');
  expect(notes.length).toBe(1);
  expect(notes[0]).toMatchObject({ taskType: 'teach', outcome: 'viewed', scored: false, rating: null, stage: 's4', vocabId: noted[0].vocabId });
  // The recall in the ayah was typed and checked, on a link confirmed as the course meaning.
  const inAyah = events.filter((e) => e.format === 'context-typed');
  expect(inAyah.length).toBeGreaterThan(0);
  expect(inAyah.every((e) => e.outcome === 'correct' && e.skill === 'context' && !!e.mappingId && e.mappingId !== notes[0].mappingId)).toBe(true);
  expect(errors).toEqual([]);
});

test('real course: a whole ayah is translated both ways; each word is told only once saved, the verse waits for the answers, and every state fits a phone', async ({ page, context, request, baseURL }) => {
  const built = await manifest(baseURL);
  let from: 'the build' | 'private storage' | null = built?.translation ? 'the build' : null;
  if (!from && built?.translationPinned) {
    const files = await ownFiles(context, request);
    if (files.ok) from = 'private storage';
  }
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await firstLaunch(page);
  if (from === 'private storage') await expect.poll(async () => (await rows(page, 'privateFiles')).length, { timeout: 90_000 }).toBe(2);
  const problems: string[] = [];
  const main = page.locator('main');
  const verse = main.locator('p[lang="en"]');
  const go = (name: string) => main.getByRole('button', { name, exact: true }).click();
  type Saved = { vocabId: string; format?: string; taskType: string; skill: string; outcome: string; scored: boolean; stage?: string | null; exampleId: string | null; commandId: string; restored?: boolean };
  const movedOn = (card: CurrentCard) => expect.poll(async () => { const now = await currentCard(page); return !now || now.sessionId !== card.sessionId || now.key !== card.key; }, { timeout: 10_000 }).toBe(true);

  // Meet the first step's words: an ayah opens once it holds a word that has been met.
  await page.goto('/');
  await page.getByRole('button', { name: /Start today/ }).click();
  await expect.poll(async () => (await currentCard(page)) !== null).toBe(true);
  await finishSession(page);

  // ---- Arabic to English ----
  await page.goto('/translate/');
  await expect(main.getByText('ayahs with a word of yours')).toBeVisible();
  problems.push(...(await phoneProblems(page, 'translate section')));
  await shot(page, 'real', 'translate-section');
  if (from) await main.getByText('Arabic to English', { exact: true }).click();
  else await expect(main.getByText('Arabic to English only on this device')).toBeVisible();
  await main.getByRole('button', { name: 'Translate 3 ayahs' }).click();
  await expect.poll(async () => (await currentCard(page))?.ayah?.from ?? null).toBe('ar');
  let card = (await currentCard(page))!;
  expect(card.format).toBe('ayah-typed');
  expect(card.ayah!.targets.length).toBeGreaterThan(0);
  // The ayah stands alone: no verse beside it before the words are given, since the verse holds their meanings.
  await expect(main.locator('.ayah-token').first()).toBeVisible();
  await expect(verse).toHaveCount(0);
  problems.push(...(await phoneProblems(page, 'ayah to English')));
  await shot(page, 'real', 'ayah-to-english');
  const first = card.ayah!.targets[0];
  await ayahWord(page, first.at).click();
  problems.push(...(await phoneProblems(page, 'ayah to English, a word open')));
  await page.locator('#ayah-meaning').fill(first.meaning);
  await go('Check');
  await expect(ayahWord(page, first.at)).toHaveAttribute('data-state', 'right');
  await expect(verse).toHaveCount(0);
  const before = (await rows(page, 'events')).length;
  await page.reload();
  await expect(page.getByText('Picked up where it was left')).toBeVisible();
  await expect(ayahWord(page, first.at)).toHaveAttribute('data-state', 'right');
  expect(await rows(page, 'events')).toHaveLength(before);
  await go('I have found them all');
  await expect(main.getByRole('region', { name: 'Your words in this ayah' })).toBeVisible();
  // Only now, and only in a copy that holds the translation, the verse stands under the ayah, whole.
  await expect(verse).toHaveCount(from ? 1 : 0);
  await expect(verse.locator('mark')).toHaveCount(0);
  problems.push(...(await phoneProblems(page, 'ayah to English, finished')));
  await shot(page, 'real', 'ayah-to-english-finished');
  await go('Continue');
  await movedOn(card);
  let events = await rows<Saved>(page, 'events');
  const mine = events.filter((e) => e.commandId.startsWith(`${card.sessionId}:${card.key}`));
  // One answer for each entry on the card, each practice: nobody has confirmed these links.
  expect(mine.length).toBeGreaterThanOrEqual(1);
  expect(mine.every((e) => e.format === 'ayah-typed' && e.skill === 'context' && e.stage === 'translate' && !e.scored && e.exampleId?.startsWith('quran:'))).toBe(true);
  expect(mine.filter((e) => e.outcome === 'correct').length).toBe(1);
  await page.getByRole('button', { name: 'Leave' }).click();
  await page.getByRole('button', { name: 'End it now' }).click();
  await expect(page.getByRole('heading', { name: /You stopped early|Session complete/ })).toBeVisible();

  if (!from) {
    console.log('MEASURE ayah-fill: skipped, this copy holds no verse translation');
    expect(problems).toEqual([]);
    expect(errors).toEqual([]);
    return;
  }

  // ---- English to Arabic, chosen ----
  await page.goto('/translate/');
  await main.getByText('English to Arabic', { exact: true }).click();
  await main.getByRole('button', { name: 'Translate 3 ayahs' }).click();
  await expect.poll(async () => (await currentCard(page))?.ayah?.from ?? null).toBe('en');
  card = (await currentCard(page))!;
  expect(card.format).toBe('ayah-fill-chosen');
  // The verse is there from the start, whole and unmarked; the studied words of the ayah are gaps.
  await expect(verse).toHaveCount(1);
  await expect(verse.locator('mark')).toHaveCount(0);
  await expect(main.locator('.ayah-blank')).toHaveCount(card.ayah!.targets.length);
  problems.push(...(await phoneProblems(page, 'ayah from English, chosen')));
  await shot(page, 'real', 'ayah-from-english-chosen');
  await main.locator('fieldset button').first().click();
  await expect(main.locator('.ayah-blank')).toHaveCount(card.ayah!.targets.length - 1);
  await expect(main.getByRole('region', { name: /Filled in so far|The words that were left out/ })).toBeVisible();
  const mid = (await rows(page, 'events')).length;
  await page.reload();
  await expect(page.getByText('Picked up where it was left')).toBeVisible();
  await expect(main.locator('.ayah-blank')).toHaveCount(card.ayah!.targets.length - 1);
  expect(await rows(page, 'events')).toHaveLength(mid);
  if (card.ayah!.targets.length > 1) await go('Show the rest');
  await expect(main.locator('.ayah-blank')).toHaveCount(0);
  await expect(main.getByRole('region', { name: 'The words that were left out' })).toBeVisible();
  problems.push(...(await phoneProblems(page, 'ayah from English, finished')));
  await shot(page, 'real', 'ayah-from-english-finished');
  await go('Continue');
  await movedOn(card);
  events = await rows<Saved>(page, 'events');
  const filled = events.filter((e) => e.commandId.startsWith(`${card.sessionId}:${card.key}`));
  expect(filled.length).toBeGreaterThanOrEqual(1);
  expect(filled.every((e) => e.format === 'ayah-fill-chosen' && e.skill === 'produce' && e.taskType === 'recognition' && !e.scored)).toBe(true);
  await page.getByRole('button', { name: 'Leave' }).click();
  await page.getByRole('button', { name: 'End it now' }).click();
  await expect(page.getByRole('heading', { name: /You stopped early|Session complete/ })).toBeVisible();

  // ---- English to Arabic, built from letters ----
  await page.goto('/settings/');
  await page.getByText('Choose it, then build it from letters', { exact: true }).click();
  await expect.poll(async () => (await rows<{ arabicInput: string }>(page, 'settings'))[0]?.arabicInput).toBe('tiles');
  await page.goto('/translate/');
  await main.getByText('English to Arabic', { exact: true }).click();
  await main.getByRole('button', { name: 'Translate 3 ayahs' }).click();
  await expect.poll(async () => (await currentCard(page))?.format ?? null).toBe('ayah-fill');
  card = (await currentCard(page))!;
  // A gap of one word is built from letters; a phrase is chosen. Either way the card must stand on a phone.
  const tiles = main.getByRole('button', { name: /^Letter / });
  problems.push(...(await phoneProblems(page, 'ayah from English, letters')));
  await shot(page, 'real', 'ayah-from-english-letters');
  if ((await tiles.count()) > 0) {
    await tiles.first().click();
    await go('Check');
  } else await main.locator('fieldset button').first().click();
  await expect(main.locator('.ayah-blank')).toHaveCount(card.ayah!.targets.length - 1);
  if (card.ayah!.targets.length > 1) await go('Show the rest');
  await go('Continue');
  await movedOn(card);
  events = await rows<Saved>(page, 'events');
  const written = events.filter((e) => e.commandId.startsWith(`${card.sessionId}:${card.key}`));
  expect(written.every((e) => (e.format === 'ayah-fill' || e.format === 'ayah-fill-chosen') && e.skill === 'produce' && !e.scored)).toBe(true);
  expect(new Set(events.map((e) => e.commandId)).size).toBe(events.length);
  expect(problems).toEqual([]);
  expect(errors).toEqual([]);
});

test('real course: Ayah Hunt on an ayah of the Qur’an fits a phone, credits its place, and marks the words not found', async ({ page }, info) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await firstLaunch(page);
  // The first step's words are met: that is enough for ayahs to hold some of them.
  await page.getByRole('button', { name: /Start today/ }).click();
  await finishSession(page);
  await page.goto('/play/');
  await page.getByRole('button', { name: 'Play Ayah Hunt' }).click();
  await expect(page.getByText(/ayahs? hold at least one of your words\./)).toBeVisible();
  await page.getByRole('button', { name: 'Start' }).click();
  const main = page.locator('main');
  await expect(page.getByRole('timer')).toBeVisible();
  await expect(main.locator('a[href^="https://tanzil.net/#"]')).toHaveText(/^Qur’an \d+:\d+$/);
  const problems = await phoneProblems(page, 'hunt, real ayah');
  await shot(page, info.project.name, 'hunt-real-ayah');
  await main.getByRole('button', { name: 'I have found them all' }).click();
  await expect(main.locator('.ayah-token[data-state="missed"]').first()).toBeVisible();
  problems.push(...(await phoneProblems(page, 'hunt, real ayah ended')));
  await shot(page, info.project.name, 'hunt-real-ended');
  const saved = (await rows<{ stage?: string; format?: string; outcome: string; scored: boolean }>(page, 'events')).filter((e) => e.stage === 'game');
  expect(saved.length).toBeGreaterThan(0);
  expect(saved.every((e) => e.format === 'game-find' && e.outcome === 'incorrect' && !e.scored)).toBe(true);
  expect(problems).toEqual([]);
  expect(errors).toEqual([]);
});

// ---------- The common words and phrases of the Top 500 lists (2026.11.09-1) ----------

/** What a reader sees with the browser's text size at 200%: nothing may run off the side. Lasts until the next page. */
async function atDoubleText(page: Page, label: string): Promise<string[]> {
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  await page.waitForTimeout(300);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  return overflow > 1 ? [`${label}: ${overflow}px wider than the screen at 200% text`] : [];
}

test('real course: a step of common phrases runs from meeting them to finding them in ayahs; a long phrase is built from tiles and never typed letter by letter; every kind of card fits a phone and passes the accessibility checks', async ({ page }) => {
  test.setTimeout(360_000);
  const errors = collectErrors(page);
  await firstLaunch(page);
  // The first lesson of Part V waits for no lesson of the workbook.
  await page.goto('/lesson/?id=part-5-l01');
  const steps = page.getByRole('region', { name: 'Steps' });
  await expect(steps).toBeVisible();
  const { seen, problems, before } = checker(page, (card, tiles) => (tiles ? 'bank-arabic-tiles' : card.format), ['teach', 'mc-meaning', 'typed-meaning', 'bank-arabic-tiles', 'spot-form', 'cloze-ar']);
  await steps.getByRole('button', { name: /^Start/ }).first().click();
  await expect.poll(async () => (await currentCard(page)) !== null).toBe(true);
  await finishSession(page, () => 'Good', before);
  // Recall, Arabic from meaning, In the Qur'an.
  for (let stage = 0; stage < 3; stage += 1) await nextStage(page, () => 'Good', before);
  console.log(`MEASURE phrase-step kinds: ${[...seen].sort().join(', ')}`);
  for (const kind of ['bank-arabic-tiles', 'spot-form']) expect([...seen], `a ${kind} card was seen`).toContain(kind);
  expect(problems).toEqual([]);

  const vocab = new Map((await rows<{ id: string; arabic: string }>(page, 'vocab')).map((v) => [v.id, v]));
  const events = await rows<{ vocabId: string; format?: string }>(page, 'events');
  expect(events.length).toBeGreaterThan(0);
  expect(events.every((e) => e.vocabId.startsWith('yq-'))).toBe(true);
  const typedLong = events.filter((e) => e.format === 'typed-arabic' && vocab.get(e.vocabId)!.arabic.trim().split(/\s+/).length > 2);
  expect(typedLong).toEqual([]);
  expect(errors).toEqual([]);
});

test('real course: a verb form is named in Practice; reloaded after its feedback it comes back as it was, fits a phone, and is saved once, as practice', async ({ page }, info) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await firstLaunch(page);
  await page.goto('/practice/');
  await page.getByRole('group', { name: 'How' }).getByText('Verb forms', { exact: true }).click();
  await page.getByRole('switch', { name: 'Include words I have not started' }).click();
  const available = Number(((await page.getByText(/cards will be drawn from \d+ available/).textContent()) ?? '').match(/from (\d+) available/)?.[1]);
  expect(available).toBeGreaterThan(100);
  await page.getByLabel('How many cards').selectOption('25');
  await page.getByRole('button', { name: 'Start practice' }).click();
  await expect(page.getByText('Which form of the verb is this?')).toBeVisible();
  const card = (await currentCard(page))!;
  expect(card.format).toBe('verb-form');
  const problems = await phoneProblems(page, 'verb-form');
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  for (const v of results.violations) problems.push(`verb-form: ${v.id} (${v.impact}) x${v.nodes.length}`);
  await shot(page, info.project.name, 'verb-form');

  const forms = page.getByRole('group', { name: 'Forms' });
  expect(await forms.getByRole('button').count()).toBeGreaterThanOrEqual(3);
  await forms.getByRole('button').first().click();
  await expect(page.locator('main').getByRole('button', { name: 'Continue', exact: true })).toBeVisible();
  const before = await rows(page, 'events');
  await page.reload();
  await expect(page.getByText('Picked up where it was left')).toBeVisible();
  expect((await currentCard(page))?.key).toBe(card.key);
  expect(await rows(page, 'events')).toHaveLength(before.length);
  await expect(page.getByRole('group', { name: 'Forms' }).getByRole('button').first()).toBeDisabled();
  problems.push(...(await phoneProblems(page, 'verb-form restored')));
  await shot(page, info.project.name, 'verb-form-restored');
  problems.push(...(await atDoubleText(page, 'verb-form restored')));
  await shot(page, info.project.name, 'verb-form-restored-200');
  await page.locator('main').getByRole('button', { name: 'Continue', exact: true }).click();

  type Saved = { key?: string; format?: string; scored: boolean; restored?: boolean; taskType: string };
  await expect.poll(async () => (await rows<Saved>(page, 'events')).filter((e) => e.format === 'verb-form').length).toBe(1);
  const saved = (await rows<Saved>(page, 'events')).find((e) => e.format === 'verb-form')!;
  expect(saved.taskType).toBe('recognition');
  expect(saved.scored).toBe(false);
  expect(saved.restored).toBe(true);
  expect(problems).toEqual([]);
  expect(errors).toEqual([]);
});

test('real course: the repeated ayahs, the word list by frequency and a verb’s forms fit a phone and pass the accessibility checks', async ({ page }, info) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await firstLaunch(page);
  const problems: string[] = [];
  const check = async (label: string) => {
    problems.push(...(await phoneProblems(page, label)));
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    for (const v of results.violations) problems.push(`${label}: ${v.id} (${v.impact}) x${v.nodes.length}: ${v.nodes[0].target.join(' ')}`);
    await shot(page, info.project.name, label);
    problems.push(...(await atDoubleText(page, label)));
    await shot(page, info.project.name, `${label}-200`);
  };

  await page.goto('/translate/');
  const repeated = page.getByRole('heading', { name: 'Ayahs the Qur’an repeats' });
  await expect(repeated).toBeVisible();
  const panel = page.locator('section, div').filter({ has: repeated }).last();
  await expect(panel.locator('ol > li')).toHaveCount(10);
  // Nothing studied yet: nothing to translate, and no word is "yours".
  await expect(page.getByRole('button', { name: 'Translate repeated ayahs' })).toBeDisabled();
  await expect(panel.locator('ol > li').first().locator('a[href^="https://tanzil.net/#"]').first()).toBeVisible();
  await check('repeated-ayahs');

  await page.goto('/words/');
  await page.getByLabel('Sort').selectOption('frequency');
  await page.getByRole('button', { name: /^Filters/ }).click();
  await page.getByLabel('On a list').selectOption({ label: 'Top 500 Phrases' });
  await expect(page.getByText(/^\d+ of \d+ words$/)).toBeVisible();
  const shown = Number(((await page.getByText(/^\d+ of \d+ words$/).textContent()) ?? '').split(' ')[0]);
  expect(shown).toBeGreaterThan(480);
  await check('words-phrases-by-frequency');

  const vocab = await rows<{ id: string; forms?: Record<string, unknown> }>(page, 'vocab');
  const verb = vocab.find((v) => v.forms && Object.keys(v.forms).length >= 4)!;
  await page.goto(`/word/?id=${encodeURIComponent(verb.id)}`);
  await expect(page.getByText('Forms of this verb')).toBeVisible();
  await check('word-verb-forms');
  expect(problems).toEqual([]);
  expect(errors).toEqual([]);
});

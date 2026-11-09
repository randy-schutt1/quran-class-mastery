import AxeBuilder from '@axe-core/playwright';
import { expect, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { syntheticPackJson, type SyntheticOptions } from '../shared/synthetic-pack';

export const EVIDENCE = join(process.cwd(), 'evidence');

export function packFile(name = 'synthetic-pack.json', opts: SyntheticOptions = { lessons: 3, wordsPerLesson: 6, withExamples: true }, mutate?: (pack: Record<string, unknown>) => void): string {
  const dir = join(process.cwd(), 'test-results', 'fixtures');
  mkdirSync(dir, { recursive: true });
  const pack = syntheticPackJson(opts);
  mutate?.(pack);
  const path = join(dir, name);
  writeFileSync(path, JSON.stringify(pack));
  return path;
}

export async function shot(page: Page, project: string, name: string): Promise<void> {
  const dir = join(EVIDENCE, 'screens', project);
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: join(dir, `${name}.png`), fullPage: true });
}

/** First launch with defaults, then install the synthetic course from a picked file. */
export async function setUp(page: Page, opts?: SyntheticOptions): Promise<void> {
  await page.goto('/');
  await expect(page).toHaveURL(/\/welcome\/$/);
  await page.getByRole('button', { name: 'Skip and use the defaults' }).click();
  await expect(page.getByRole('heading', { name: 'No course is installed yet' })).toBeVisible();
  await importPack(page, packFile('synthetic-pack.json', opts ?? { lessons: 3, wordsPerLesson: 6, withExamples: true }));
  await expect(page.getByRole('button', { name: /Start today/ })).toBeVisible();
}

export async function importPack(page: Page, path: string): Promise<void> {
  await page.locator('#pack-file').setInputFiles(path);
  await expect(page.getByRole('heading', { name: /^Preview:/ })).toBeVisible();
  await page.getByRole('button', { name: /Install this course|Replace the course with this pack/ }).click();
  // On Today the import panel is replaced by the session card once the course exists.
  await expect(page.getByRole('heading', { name: /^Preview:/ })).toHaveCount(0);
}

export async function count(page: Page, store: string): Promise<number> {
  return page.evaluate(
    (s) =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open('quran-class-mastery');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const req = db.transaction(s).objectStore(s).count();
          req.onsuccess = () => {
            resolve(req.result);
            db.close();
          };
          req.onerror = () => reject(req.error);
        };
      }),
    store,
  );
}

export async function rows<T = Record<string, unknown>>(page: Page, store: string): Promise<T[]> {
  return page.evaluate(
    (s) =>
      new Promise<unknown[]>((resolve, reject) => {
        const open = indexedDB.open('quran-class-mastery');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const req = db.transaction(s).objectStore(s).getAll();
          req.onsuccess = () => {
            resolve(req.result);
            db.close();
          };
          req.onerror = () => reject(req.error);
        };
      }),
    store,
  ) as Promise<T[]>;
}

/** Read every new word in the current batch. */
/** The two-sided flashcard. Its accessible name starts with "Flip card". */
export const flipCard = (page: Page) => page.getByRole('button', { name: /^Flip card/ });

export async function readNewWords(page: Page): Promise<number> {
  await expect(page.getByRole('button', { name: 'I have read it' }).or(flipCard(page))).toBeVisible();
  let n = 0;
  while (await page.getByRole('button', { name: 'I have read it' }).isVisible().catch(() => false)) {
    await page.getByRole('button', { name: 'I have read it' }).click();
    n += 1;
    await page.waitForTimeout(120);
    if (n > 20) break;
  }
  return n;
}

interface CardWord {
  id: string;
  arabic: string;
  meanings: string[];
}

export interface CurrentCard {
  sessionId: string;
  status: string;
  exam: boolean;
  key: string;
  format: string;
  taskType: string;
  stage: string | null;
  word: CardWord;
  group: CardWord[];
  choices: string[];
  /** The word as it stands in the example, for "find the word". */
  segmentText: string | null;
  /** On a whole-ayah card: which way it goes, and the words it asks, by where each stands in the ayah's text. */
  ayah: { from: 'ar' | 'en'; targets: { at: number; length: number; meaning: string }[] } | null;
}

/** The card the open session is on, read from the saved session, with what a right answer needs. */
export async function currentCard(page: Page): Promise<CurrentCard | null> {
  return page.evaluate(
    () =>
      new Promise<CurrentCard | null>((resolve, reject) => {
        const open = indexedDB.open('quran-class-mastery');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction(['sessions', 'vocab', 'examples']);
          const all = <T,>(store: string) => new Promise<T[]>((res) => { const r = tx.objectStore(store).getAll(); r.onsuccess = () => res(r.result as T[]); });
          void Promise.all([all<Record<string, unknown>>('sessions'), all<CardWord>('vocab'), all<{ id: string; segments: { text: string }[] }>('examples')]).then(([sessions, vocab, examples]) => {
            db.close();
            const live = (sessions as { id: string; status: string; exam: boolean; startedAt: string; position: number; items: Record<string, unknown>[] }[]).filter((x) => x.status === 'active' || x.status === 'grading').sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
            const item = live?.status === 'active' ? (live.items[live.position] as { key: string; vocabId: string; taskType: string; format?: string; stage?: string; group?: string[]; choices?: string[]; exampleId?: string; segmentIndex?: number; ayahCard?: { from: 'ar' | 'en'; targets: { at: number; length: number; vocabId: string }[] } }) : undefined;
            if (!live || !item) return resolve(live ? ({ sessionId: live.id, status: live.status, exam: live.exam, key: '', format: '', taskType: '', stage: null, word: { id: '', arabic: '', meanings: [] }, group: [], choices: [], segmentText: null, ayah: null }) : null);
            const byId = new Map(vocab.map((v) => [v.id, v]));
            const legacy: Record<string, string> = { teach: 'teach', flashcard: 'flash-meaning', typed: 'typed-meaning', recognition: 'mc-meaning', production: 'say-arabic', context: 'context-meaning' };
            const pick = (id: string): CardWord => { const v = byId.get(id) as CardWord; return { id: v.id, arabic: v.arabic, meanings: v.meanings }; };
            const example = item.exampleId ? examples.find((e) => e.id === item.exampleId) : undefined;
            resolve({ sessionId: live.id, status: live.status, exam: live.exam, key: item.key, format: item.format ?? legacy[item.taskType], taskType: item.taskType, stage: item.stage ?? null, word: pick(item.vocabId), group: (item.group ?? []).map(pick), choices: item.choices ?? [], segmentText: example?.segments[item.segmentIndex ?? 0]?.text ?? null, ayah: item.ayahCard ? { from: item.ayahCard.from, targets: item.ayahCard.targets.map((t) => ({ at: t.at, length: t.length, meaning: (byId.get(t.vocabId) as CardWord).meanings[0] })) } : null });
          });
        };
      }),
  );
}

type Grade = 'Good' | 'Missed it' | 'Easy' | 'Hard';

/** Answer the card on screen, rightly or wrongly, whatever kind of exercise it is. */
/** Lines once shown under "Correct" on cards with no ayah, taken out on 2026-10-18: none may come back. */
export const GONE_UNDER_CORRECT = /what the schedule counts|Built from the words on screen|You found every one\.|Letters and marks both right|marks are shown below; they are not required/;

export async function answerCard(page: Page, card: CurrentCard, grade: Grade = 'Good'): Promise<void> {
  const right = grade !== 'Missed it';
  const main = page.locator('main');
  const plain = async () => expect(main.getByText(GONE_UNDER_CORRECT)).toHaveCount(0);
  const go = async (name: string | RegExp) => main.getByRole('button', { name, exact: typeof name === 'string' }).click();
  const meaning = (w: CardWord) => w.meanings.join(' / ');
  const options = main.locator('fieldset button');
  const wrongIndex = () => card.choices.findIndex((id) => id !== card.word.id && !card.group.some((g) => g.id === id));

  if (card.exam) {
    if (card.taskType === 'recognition') {
      await main.locator('fieldset label').nth(right ? card.choices.indexOf(card.word.id) : wrongIndex()).click();
      await go('Save answer and go on');
    } else if (right) {
      await page.locator('#exam-answer').fill(card.word.meanings[0]);
      await go('Save answer and go on');
    } else await go('Leave blank');
    return;
  }
  switch (card.format) {
    case 'teach':
      await go('I have read it');
      return;
    case 'notice':
      // Shown, with nothing to answer.
      await go('Continue');
      return;
    case 'typed-arabic':
    case 'cloze-en-ar-typed':
      // Written Arabic: shown instead of built here, which is saved as shown, never as a miss or a success.
      await go('Reveal');
      await go('Continue');
      return;
    case 'bank-arabic':
      // An entry of several words is built from word tiles in order; a single word is chosen like any other choice.
      if ((await options.count()) === 0) {
        // The words of the entry, without what the course writes between them (slashes, brackets, arrows, gaps).
        const own = card.word.arabic.normalize('NFC').match(/[\u0600-\u06DD\u06DF-\u06FF\u0750-\u077F\u08A0-\u08FF]+/g) ?? [];
        const words = right ? own : [...own].reverse();
        for (const w of words) await main.locator('button:not([disabled])').filter({ hasText: w }).first().click();
        await go('Check');
        await plain();
        await go('Continue');
        return;
      }
      await options.nth(right ? card.choices.indexOf(card.word.id) : wrongIndex()).click();
      await plain();
      await go('Continue');
      return;
    case 'mc-meaning':
      await options.nth(right ? card.choices.indexOf(card.word.id) : wrongIndex()).click();
      await go('Continue');
      return;
    case 'typed-meaning':
    case 'context-typed':
      if (card.group.length > 1) {
        for (const [i, w] of card.group.entries()) await page.locator(`#typed-${i}`).fill(right ? w.meanings[0] : 'zzz');
      } else await page.locator('#typed-answer').fill(right ? card.word.meanings[0] : 'zzz');
      await go('Check');
      await go('Continue');
      return;
    case 'flash-meaning':
    case 'say-arabic':
      await flipCard(page).click();
      await go(grade);
      return;
    case 'context-meaning':
      await go('Show answer');
      await go(grade);
      return;
    case 'match':
      for (const w of card.group) {
        await main.getByRole('list', { name: 'Arabic words' }).getByRole('button', { name: w.arabic, exact: true }).click();
        await main.getByRole('list', { name: 'Meanings' }).getByRole('button', { name: meaning(w), exact: true }).click();
      }
      await go('Continue');
      return;
    case 'spot-form': {
      const tokens = main.locator('.ayah-token');
      const n = await tokens.count();
      let target = -1;
      for (let i = 0; i < n; i += 1) if ((await tokens.nth(i).textContent()) === card.segmentText) target = i;
      await tokens.nth(right && target >= 0 ? target : target === 0 ? Math.min(1, n - 1) : 0).click();
      await go('Continue');
      return;
    }
    case 'ayah-typed':
    case 'ayah-self':
    case 'ayah-chosen': {
      // A whole ayah read in Arabic. Right: every studied word is found and its meaning given. Wrong: none is found.
      if (right) {
        for (const t of card.ayah?.targets ?? []) {
          await ayahWord(page, t.at).click();
          if (card.format === 'ayah-self') {
            await go('Show the meaning');
            await go('Knew it');
          } else {
            await page.locator('#ayah-meaning').fill(t.meaning);
            await go('Check');
          }
          await expect(page.locator('#ayah-meaning')).toHaveCount(0);
        }
      }
      await go('I have found them all');
      await go('Continue');
      return;
    }
    case 'ayah-fill':
    case 'ayah-fill-chosen':
      // A whole ayah filled in from the translation: shown instead of filled here, which is saved as shown, never as a miss or a success.
      await go('Show the rest');
      await go('Continue');
      return;
    case 'contrast':
      if (card.group.length > 1) {
        if (right) for (const g of card.group) await options.nth(card.choices.indexOf(g.id)).click();
        else await options.nth(wrongIndex()).click();
        await go('Check');
        await plain();
        await go('Continue');
        return;
      }
    // A look-alike drill with one right answer is a plain choice.
    // falls through
    default:
      await options.nth(right ? card.choices.indexOf(card.word.id) : wrongIndex()).click();
      await plain();
      await go('Continue');
  }
}

/**
 * The word of a whole-ayah card that starts at `at` in the ayah's text. The
 * ayah is drawn as its own words in order, so where each word starts can be
 * read off the page.
 */
export function ayahWord(page: Page, at: number) {
  return page.locator(`main .ayah-token[data-at="${at}"]`);
}

/** Wait until the session has moved on from a card (to the next one, or to its end). */
async function movedOn(page: Page, card: CurrentCard): Promise<void> {
  await expect.poll(async () => { const now = await currentCard(page); return !now || now.sessionId !== card.sessionId || now.key !== card.key; }, { timeout: 10_000 }).toBe(true);
}

/**
 * Answer every card until the session ends, whatever exercises it holds.
 * `grade` decides each answer after the reading cards: "Missed it" answers
 * wrongly in any exercise. A check is saved at its results page.
 * Returns how many cards were answered, not counting reading cards.
 */
export async function finishSession(page: Page, grade: (n: number, card: CurrentCard) => Grade = () => 'Good', before?: (card: CurrentCard) => Promise<void>): Promise<number> {
  let answered = 0;
  const done = page.getByRole('heading', { name: /Session complete|You stopped early|Exam saved/ });
  for (let i = 0; i < 300; i += 1) {
    const card = await currentCard(page);
    if (!card) break;
    if (card.status === 'grading') {
      await page.getByRole('button', { name: 'Save results' }).click();
      break;
    }
    await before?.(card);
    await answerCard(page, card, card.format === 'teach' ? 'Good' : grade(answered, card));
    if (card.format !== 'teach') answered += 1;
    await movedOn(page, card);
  }
  await expect(done).toBeVisible();
  return answered;
}

/** Start whatever the Path offers next from the summary of the session just finished, and finish it. */
export async function nextStage(page: Page, grade: (n: number, card: CurrentCard) => Grade = () => 'Good', before?: (card: CurrentCard) => Promise<void>): Promise<number> {
  expect(await currentCard(page)).toBeNull();
  await page.getByRole('region', { name: 'Next on your Path' }).getByRole('button').first().click();
  await expect.poll(async () => (await currentCard(page)) !== null).toBe(true);
  return finishSession(page, grade, before);
}

/** Flashcards on screen straight away: a flashcard practice session over words not yet started. */
export async function openFlashcards(page: Page): Promise<void> {
  await page.goto('/practice/');
  await page.getByRole('group', { name: 'How' }).getByText('Flashcards', { exact: true }).click();
  await page.getByRole('switch', { name: 'Include words I have not started' }).click();
  await page.getByRole('button', { name: 'Start practice' }).click();
  await expect(flipCard(page)).toBeVisible();
}

/** Introduce every word of one lesson the old way, by flashcard, so that it is on a schedule. */
export async function flashLesson(page: Page, lessonTitle: string): Promise<void> {
  await page.goto('/practice/');
  await page.getByRole('group', { name: 'How' }).getByText('Flashcards', { exact: true }).click();
  await page.getByLabel('On what').selectOption({ label: lessonTitle });
  await page.getByRole('switch', { name: 'Include words I have not started' }).click();
  await page.getByRole('button', { name: 'Start practice' }).click();
  await finishSession(page);
}

/**
 * Today's session (meeting the words of the next step), then the Recall
 * stage. After it the step's words are on a schedule. Returns how many cards
 * were answered in the two sessions, not counting reading cards.
 */
export async function meetAndRecall(page: Page, grade: (n: number, card: CurrentCard) => Grade = () => 'Good'): Promise<number> {
  await page.goto('/');
  await page.getByRole('button', { name: /Start today|Start another session/ }).click();
  await expect(page).toHaveURL(/\/session\/$/);
  const met = await finishSession(page);
  return met + (await nextStage(page, grade));
}

/**
 * Take the first step of the first lesson from nothing to ready: today's
 * session (meeting the words), then each stage in turn, then the check.
 * Leaves the summary of the check on screen.
 */
export async function learnFirstStep(page: Page): Promise<void> {
  await page.getByRole('button', { name: /Start today/ }).click();
  await expect(page).toHaveURL(/\/session\/$/);
  await finishSession(page);
  for (let stage = 0; stage < 6; stage += 1) await nextStage(page);
}

export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    // WebKit reports a same-origin request that a reload or navigation cut off
    // (a route prefetch still in flight) with this wording. It only happens on
    // a real network, never when the page is left alone, and the app makes no
    // cross-origin requests that a genuine access-control failure could come from.
    if (/due to access control checks\.$/.test(e.message)) return;
    errors.push(`pageerror: ${e.message}`);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  return errors;
}

/** What this browser keeps of the app itself: service workers, then stored shells. Both should be none. */
export async function keptInBrowser(page: Page): Promise<{ workers: number; shells: number }> {
  return page.evaluate(async () => ({
    workers: (await navigator.serviceWorker.getRegistrations()).length,
    shells: (await caches.keys()).filter((k) => k.startsWith('qcm-shell-')).length,
  }));
}

/** What the phone does when the app is brought back from behind another one. */
export async function bringToFront(page: Page): Promise<void> {
  await page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange'))).catch(() => undefined);
}

/** Interactive controls smaller than 44px in the direction a finger needs. Inline text links are exempt. */
export async function smallTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const nodes = document.querySelectorAll<HTMLElement>('button, [role="switch"], select, input:not([type="hidden"]), summary, nav a, a[class*="min-h-"]');
    for (const el of nodes) {
      const style = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || style.visibility === 'hidden' || style.display === 'none') continue;
      if (el.closest('[hidden], dialog:not([open])')) continue;
      // Visually hidden native inputs are operated through their 44px label.
      if (el.classList.contains('sr-only')) continue;
      let box = r;
      if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio' || el.type === 'range')) {
        const label = el.closest('label');
        if (label) box = label.getBoundingClientRect();
      }
      if (box.height < 43.5 || box.width < 43.5) out.push(`${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)}" ${Math.round(box.width)}x${Math.round(box.height)}`);
    }
    return out;
  });
}

/**
 * How a screen stands on a phone: nothing wider than the screen, every control
 * finger-sized, the automated accessibility checks passing, and Arabic marked
 * as Arabic. Returns what is wrong, each line starting with `label`.
 */
export async function phoneProblems(page: Page, label: string): Promise<string[]> {
  const problems: string[] = [];
  await page.waitForTimeout(300);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (overflow > 1) problems.push(`${label}: ${overflow}px wider than the screen`);
  for (const t of await smallTargets(page)) problems.push(`${label}: small target ${t}`);
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  for (const v of results.violations) problems.push(`${label}: ${v.id} (${v.impact}) x${v.nodes.length}: ${v.nodes[0].target.join(' ')}`);
  const arabic = await page.locator('main .arabic').evaluateAll((els) => els.map((el) => [el.getAttribute('lang'), el.getAttribute('dir')].join('/')));
  if (arabic.some((a) => a !== 'ar/rtl')) problems.push(`${label}: Arabic not marked lang="ar" dir="rtl"`);
  return problems;
}

const HOSTED = !!process.env.E2E_BASE_URL;
const STAND_IN = `http://localhost:${Number(process.env.E2E_CLOUD_PORT ?? 3047)}`;
/** A files-only code for the stand-in storage. It is registered there by the test and means nothing anywhere else. */
const STAND_IN_READER = `e2e-reader-${'r'.repeat(40)}`;

/**
 * Let the owner's own files (the verse translation, the course PDFs) reach this
 * browser, with a code that can read them and do nothing else. Sync stays off,
 * so nothing the test does is sent anywhere.
 *
 *   Against the live site: the files-only code in QCM_FILES_CODE (.env.local on the owner's Mac).
 *   Against the local build: the stand-in storage, stocked from what `npm run files:prepare` laid out on this Mac.
 *
 * Call before the first page is opened. False when the files cannot be had here, with the reason.
 */
export async function ownFiles(context: BrowserContext, request: APIRequestContext): Promise<{ ok: true } | { ok: false; why: string }> {
  if (HOSTED) {
    const code = process.env.QCM_FILES_CODE;
    if (!code) return { ok: false, why: 'QCM_FILES_CODE is not set. On the owner\u2019s Mac it is in .env.local (npm run files:reader).' };
    await context.addInitScript((c) => {
      (window as unknown as { __qcmFilesCode: string }).__qcmFilesCode = c;
    }, code);
    return { ok: true };
  }
  await request.post(`${STAND_IN}/__test/reset`);
  const staged = (await (await request.post(`${STAND_IN}/__test/own-files`)).json()) as { staged: boolean };
  if (!staged.staged) return { ok: false, why: 'The owner\u2019s files are not laid out on this machine (npm run files:prepare).' };
  await request.post(`${STAND_IN}/__test/reader?code=${STAND_IN_READER}`);
  await context.addInitScript(
    ([url, code]) => {
      const w = window as unknown as { __qcmCloud: { url: string; key: string }; __qcmFilesCode: string };
      w.__qcmCloud = { url, key: 'test-publishable-key' };
      w.__qcmFilesCode = code;
    },
    [STAND_IN, STAND_IN_READER],
  );
  return { ok: true };
}

/** An invented passphrase, long enough for the app to accept as a new one. */
export const PASSPHRASE = 'seven quiet lamps in the window';

/** Settings → Your profile, on a device that has not opened it: start the profile with a passphrase. */
export async function startProfile(page: Page, passphrase = PASSPHRASE): Promise<void> {
  await page.goto('/settings/#profile');
  const field = page.getByLabel('New passphrase', { exact: true });
  // The form is folded away until asked for, and may already have been unfolded by the test.
  await expect(page.getByText('No profile yet? Start one')).toBeVisible();
  if (!(await field.isVisible())) await page.getByText('No profile yet? Start one').click();
  await field.fill(passphrase);
  await page.getByLabel('The same again', { exact: true }).fill(passphrase);
  await page.getByRole('button', { name: 'Start my profile' }).click();
  await expect(page.getByText(/^Your profile is started, and open on this device\./)).toBeVisible();
}

/** Settings → Your profile, on a device that has not opened it: open the profile with its passphrase. */
export async function openProfile(page: Page, passphrase = PASSPHRASE): Promise<void> {
  await page.goto('/settings/#profile');
  await page.getByLabel('Your passphrase', { exact: true }).fill(passphrase);
  await page.getByRole('button', { name: 'Open my profile' }).click();
  await expect(page.getByText(/^Your profile is open on this device\./)).toBeVisible();
}

/**
 * Words ready for Word Rush: one lesson of six put on a schedule by flashcard on
 * `day1`, then reviewed on `day2`, after which none of them is due that day.
 * Leaves the clock fixed on `day2`.
 */
export async function wordsForGames(page: Page, day1: Date, day2: Date): Promise<void> {
  await page.clock.setFixedTime(day1);
  await setUp(page);
  await flashLesson(page, 'Part 1: Synthetic lesson 1');
  await page.clock.setFixedTime(day2);
  await flashLesson(page, 'Part 1: Synthetic lesson 1');
}

const exactly = (text: string) => new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);

/** Answer the Word Rush card on screen, rightly or not, and wait until its result has been shown and the next card is up. */
export async function answerRush(page: Page, right: boolean, whileShown?: () => Promise<void>): Promise<void> {
  const vocab = await rows<{ id: string; arabic: string; meanings: string[] }>(page, 'vocab');
  const group = page.getByRole('group', { name: /^Possible (meanings|words)$/ });
  const meaningWay = (await group.getAttribute('aria-label')) === 'Possible meanings';
  // Arabic to meaning shows the word; meaning to Arabic shows the meaning.
  const shown = ((await page.locator(meaningWay ? 'main .arabic-prompt' : 'main [data-rush-prompt]').textContent()) ?? '').trim();
  const asked = vocab.find((v) => (meaningWay ? v.arabic === shown : v.meanings.join(' / ') === shown));
  if (!asked) throw new Error(`No word is "${shown}"`);
  const label = exactly(meaningWay ? asked.meanings.join(' / ') : asked.arabic);
  const options = group.getByRole('button');
  await (right ? options.filter({ hasText: label }) : options.filter({ hasNotText: label }).first()).click();
  // Its result is on screen while the choices are closed; then the next card opens them again.
  await expect(options.first()).toBeDisabled();
  await whileShown?.();
  await expect(options.first()).toBeEnabled({ timeout: 5_000 });
}

/**
 * The learner's words in the Ayah Hunt ayah on screen, worked out from the
 * course and the answers as the game does: for each, where its first token
 * starts (a token's `data-at`).
 */
export async function huntTargets(page: Page): Promise<number[]> {
  const text = ((await page.locator('main p.arabic-ayah').textContent()) ?? '').trim();
  const examples = await rows<{ arabicText: string; segments: { vocabularyId: string; text: string; at?: number; linkStatus: string }[] }>(page, 'examples');
  const example = examples.find((e) => e.arabicText === text);
  if (!example) throw new Error('The ayah on screen is not one of the course examples');
  const met = new Set([...(await rows<{ vocabId: string }>(page, 'schedules')).map((s) => s.vocabId), ...(await rows<{ vocabId: string; taskType: string }>(page, 'events')).filter((e) => e.taskType === 'teach').map((e) => e.vocabId)]);
  const starts: number[] = [];
  for (const s of example.segments) {
    if ((s.linkStatus !== 'source-provided' && s.linkStatus !== 'source-checked') || !met.has(s.vocabularyId)) continue;
    const at = s.at ?? example.arabicText.indexOf(s.text);
    // The token the segment starts in.
    const before = example.arabicText.lastIndexOf(' ', at - 1) + 1;
    if (!starts.includes(before)) starts.push(before);
  }
  return starts.sort((a, b) => a - b);
}

/**
 * The owner's built-in course, told by its id rather than its size: from 2026.11.09-1 it holds the workbook's 467
 * entries in 35 lessons and, after them, the common words and phrases of the Top 500 lists.
 */
export const OWNERS_COURSE = { id: 'htu85-parts-1-3', words: 1028, usable: 1027, lessons: 92, workbookWords: 467, workbookLessons: 35 } as const;
export const isOwnersCourse = (m: { id?: string } | null | undefined): boolean => m?.id === OWNERS_COURSE.id;

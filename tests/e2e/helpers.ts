import { expect, type Page } from '@playwright/test';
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
            const item = live?.status === 'active' ? (live.items[live.position] as { key: string; vocabId: string; taskType: string; format?: string; stage?: string; group?: string[]; choices?: string[]; exampleId?: string; segmentIndex?: number }) : undefined;
            if (!live || !item) return resolve(live ? ({ sessionId: live.id, status: live.status, exam: live.exam, key: '', format: '', taskType: '', stage: null, word: { id: '', arabic: '', meanings: [] }, group: [], choices: [], segmentText: null }) : null);
            const byId = new Map(vocab.map((v) => [v.id, v]));
            const legacy: Record<string, string> = { teach: 'teach', flashcard: 'flash-meaning', typed: 'typed-meaning', recognition: 'mc-meaning', production: 'say-arabic', context: 'context-meaning' };
            const pick = (id: string): CardWord => { const v = byId.get(id) as CardWord; return { id: v.id, arabic: v.arabic, meanings: v.meanings }; };
            const example = item.exampleId ? examples.find((e) => e.id === item.exampleId) : undefined;
            resolve({ sessionId: live.id, status: live.status, exam: live.exam, key: item.key, format: item.format ?? legacy[item.taskType], taskType: item.taskType, stage: item.stage ?? null, word: pick(item.vocabId), group: (item.group ?? []).map(pick), choices: item.choices ?? [], segmentText: example?.segments[item.segmentIndex ?? 0]?.text ?? null });
          });
        };
      }),
  );
}

type Grade = 'Good' | 'Missed it' | 'Easy' | 'Hard';

/** Answer the card on screen, rightly or wrongly, whatever kind of exercise it is. */
export async function answerCard(page: Page, card: CurrentCard, grade: Grade = 'Good'): Promise<void> {
  const right = grade !== 'Missed it';
  const main = page.locator('main');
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
      await go(/show me$/);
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
        await go('Continue');
        return;
      }
      await options.nth(right ? card.choices.indexOf(card.word.id) : wrongIndex()).click();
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
    case 'contrast':
      if (card.group.length > 1) {
        if (right) for (const g of card.group) await options.nth(card.choices.indexOf(g.id)).click();
        else await options.nth(wrongIndex()).click();
        await go('Check');
        await go('Continue');
        return;
      }
    // A look-alike drill with one right answer is a plain choice.
    // falls through
    default:
      await options.nth(right ? card.choices.indexOf(card.word.id) : wrongIndex()).click();
      await go('Continue');
  }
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
  for (let stage = 0; stage < 5; stage += 1) await nextStage(page);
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

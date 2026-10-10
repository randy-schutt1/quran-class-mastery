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

/** Answer flashcards until the session ends. `grade` decides each answer. */
export async function finishSession(page: Page, grade: (n: number) => 'Good' | 'Missed it' | 'Easy' | 'Hard' = () => 'Good'): Promise<number> {
  let answered = 0;
  const done = page.getByRole('heading', { name: /Session complete|You stopped early|Exam saved/ });
  const visible = (name: string) => page.getByRole('button', { name, exact: true }).isVisible().catch(() => false);
  // Each step tolerates the card changing underneath it; the loop simply looks again.
  const tap = (name: string) => page.getByRole('button', { name, exact: true }).click({ timeout: 2_000 }).then(() => true, () => false);
  for (let i = 0; i < 200; i += 1) {
    if (await done.isVisible().catch(() => false)) break;
    if (await visible('I have read it')) await tap('I have read it');
    else if (await flipCard(page).isVisible().catch(() => false)) {
      // Turn the card over once, then grade it.
      const turned = await visible(grade(answered));
      if (turned || (await flipCard(page).click({ timeout: 2_000 }).then(() => true, () => false))) {
        if (await tap(grade(answered))) answered += 1;
      }
    } else if (await visible('Show answer')) {
      if ((await tap('Show answer')) && (await tap(grade(answered)))) answered += 1;
    } else if (await visible('Continue')) await tap('Continue');
    await page.waitForTimeout(120);
  }
  await expect(done).toBeVisible();
  return answered;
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

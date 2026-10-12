import { expect, test } from './fixtures';
import { collectErrors, count, finishSession, flipCard, meetAndRecall, openFlashcards, readNewWords, rows, setUp, shot } from './helpers';

test.describe('first launch and study', () => {
  test('first launch needs no account or env, shows no invented progress, and imports a course', async ({ page }, info) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await expect(page).toHaveURL(/\/welcome\/$/);
    await expect(page.getByRole('heading', { name: 'Set up your study' })).toBeVisible();
    await shot(page, info.project.name, '01-first-launch');
    // 5 minutes, default skills.
    await page.getByText('5 min', { exact: true }).click();
    await page.getByRole('button', { name: 'Save and continue' }).click();
    await expect(page.getByRole('heading', { name: 'No course is installed yet' })).toBeVisible();
    expect(await count(page, 'events')).toBe(0);
    expect(await count(page, 'schedules')).toBe(0);
    expect(await count(page, 'vocab')).toBe(0);
    const plan = (await rows<{ dailyMinutes: number }>(page, 'plans'))[0];
    expect(plan.dailyMinutes).toBe(5);

    const { packFile } = await import('./helpers');
    await page.locator('#pack-file').setInputFiles(packFile());
    await expect(page.getByRole('heading', { name: 'Preview: Synthetic test pack' })).toBeVisible();
    await expect(page.getByText('18 of 18')).toBeVisible();
    await page.getByRole('button', { name: 'Install this course' }).click();
    await expect(page.getByRole('button', { name: /Start today/ })).toBeVisible();
    await expect(page.getByText('Goal: 5 minutes')).toBeVisible();
    await expect(page.getByText('0 days studied, 0 with the goal met')).toBeVisible();
    await shot(page, info.project.name, '02-today-new');
    expect(errors).toEqual([]);
  });

  test('a session saves every answer, keeps outcomes distinct, survives a reload and reports honestly', async ({ page }, info) => {
    const errors = collectErrors(page);
    await setUp(page);
    // Today starts the Path: the first words are read, then picked out from choices. That is not recall, and moves no schedule.
    await page.getByRole('button', { name: /Start today/ }).click();
    await expect(page).toHaveURL(/\/session\/$/);
    await shot(page, info.project.name, '03-new-word');
    const taught = await readNewWords(page);
    expect(taught).toBeGreaterThanOrEqual(2);
    await finishSession(page);
    await expect(page.getByText('New words count as met, not as recalled or retained')).toBeVisible();
    expect(await count(page, 'schedules')).toBe(0);
    const met = await rows<{ taskType: string; scored: boolean; unitId: string | null; stage: string | null }>(page, 'events');
    expect(met.every((e) => !e.scored && e.unitId === 'syn-l01#1' && e.stage === 's1')).toBe(true);
    await expect(page.getByRole('region', { name: 'Next on your Path' })).toContainText('Recall');
    const before1 = met.length;

    // Flashcards: turn the card, then say honestly how it went.
    await openFlashcards(page);
    // Card 1: correct, unaided.
    await expect(page.getByText('What does this mean?')).toBeVisible();
    await shot(page, info.project.name, '04-recall-prompt');
    await flipCard(page).click();
    await shot(page, info.project.name, '05-recall-answer');
    await page.getByRole('button', { name: 'Good', exact: true }).click();
    await expect.poll(() => count(page, 'schedules')).toBe(1);

    // Card 2: missed. It will come back later in this session.
    await flipCard(page).click();
    await page.getByRole('button', { name: 'Missed it' }).click();
    await expect.poll(() => count(page, 'schedules')).toBe(2);

    // Card 3: with a hint. Only assisted grades are offered.
    await page.getByRole('button', { name: 'Give me a hint' }).click();
    await expect(page.getByText('saved as assisted')).toBeVisible();
    await flipCard(page).click();
    await expect(page.getByRole('button', { name: 'Good', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Got it with the hint' }).click();
    await expect.poll(() => count(page, 'schedules')).toBe(3);

    // Reload in the middle: nothing is lost and the position is kept.
    const before = await page.getByText(/^Card \d+ of \d+/).textContent();
    await page.reload();
    await expect(page.getByText(/^Card \d+ of \d+/)).toHaveText(before as string);
    expect(await count(page, 'events')).toBe(before1 + 3);

    // Card 4: turned over and missed.
    await flipCard(page).click();
    await page.getByRole('button', { name: 'Missed it' }).click();

    await finishSession(page);
    await shot(page, info.project.name, '06-summary');

    const events = await rows<{ taskType: string; outcome: string; rating: string | null; unaided: boolean; hintCount: number; revealed: boolean; repeatInSession: boolean; afterTeach: boolean; scored: boolean; practice?: boolean; commandId: string }>(page, 'events');
    const scored = events.filter((e) => e.scored);
    expect(new Set(events.map((e) => e.commandId)).size).toBe(events.length);
    expect(scored.filter((e) => e.outcome === 'incorrect').every((e) => e.rating === 'again')).toBe(true);
    expect(scored.filter((e) => e.hintCount > 0).every((e) => e.rating === 'again' && !e.unaided)).toBe(true);
    // A missed card came back in the same session; the repeat is practice and moved no schedule.
    const repeats = events.filter((e) => e.repeatInSession);
    expect(repeats.length).toBeGreaterThan(0);
    expect(repeats.every((e) => !e.scored && e.practice === true && e.rating === null)).toBe(true);
    // Nothing on day one is delayed evidence, however many answers were right.
    const schedules = await rows<{ stats: { delayedCorrect: number; milestoneAt: string | null } }>(page, 'schedules');
    expect(schedules.every((s) => s.stats.delayedCorrect === 0 && s.stats.milestoneAt === null)).toBe(true);

    await page.goto('/');
    await expect(page.getByText('1 day studied')).toBeVisible();
    await page.goto('/progress/');
    await expect(page.getByRole('heading', { name: 'Recall after a gap' })).toBeVisible();
    await expect(page.getByText('Not tested yet').first()).toBeVisible();
    await shot(page, info.project.name, '07-progress-day-one');
    expect(errors).toEqual([]);
  });

  test('double taps and replays save one answer', async ({ page }) => {
    await setUp(page);
    await openFlashcards(page);
    await flipCard(page).click();
    await expect(page.getByRole('button', { name: 'Good', exact: true })).toBeVisible();
    // Three clicks in the same instant, faster than any re-render.
    await page.evaluate(() => {
      const good = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Good') as HTMLButtonElement;
      good.click();
      good.click();
      good.click();
    });
    await expect(page.getByText('Card 2 of')).toBeVisible();
    await page.waitForTimeout(400);
    expect(await count(page, 'events')).toBe(1);
    expect(await count(page, 'schedules')).toBe(1);
    const day = (await rows<{ attempts: number }>(page, 'days'))[0];
    expect(day.attempts).toBe(1);
  });

  test('due reviews return after days pass, and a delayed recall is counted as such', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-10-05T15:00:00Z'));
    await setUp(page);
    await meetAndRecall(page);
    const introduced = await count(page, 'schedules');
    expect(introduced).toBe(3);

    // Three days later.
    await page.clock.setFixedTime(new Date('2026-10-08T15:00:00Z'));
    await page.goto('/');
    await expect(page.getByText(new RegExp(`${introduced} (overdue )?reviews?`)).first()).toBeVisible();
    // The session opens with one recall of each word of the step being worked on. Those are the delayed attempts.
    await page.getByRole('button', { name: /Start today/ }).click();
    await finishSession(page, (n) => (n === 0 ? 'Missed it' : 'Good'));
    await page.goto('/progress/');
    // One of the delayed attempts was missed: it stays in the denominator.
    await expect(page.getByText(`${introduced - 1} of ${introduced}`).first()).toBeVisible();
    await expect(page.getByText('small sample').first()).toBeVisible();
    const schedules = await rows<{ stats: { delayedCorrect: number; milestoneAt: string | null } }>(page, 'schedules');
    expect(schedules.filter((s) => s.stats.delayedCorrect === 1).length).toBeGreaterThanOrEqual(introduced - 1);
    expect(schedules.every((s) => s.stats.milestoneAt === null)).toBe(true);
    await page.goto('/');
    await expect(page.getByText('2 days studied')).toBeVisible();
  });

  test('the flashcard shows one side at a time and turns over and back', async ({ page }, info) => {
    await setUp(page);
    await openFlashcards(page);
    const card = flipCard(page);
    const prompt = (await page.locator('.flip-face .arabic-prompt').textContent()) as string;
    const word = (await rows<{ arabic: string; meanings: string[] }>(page, 'vocab')).find((v) => v.arabic === prompt)!;

    // Front: the Arabic only. The meaning is not on the page at all, and there is nothing to grade yet.
    await expect(card).toHaveAccessibleName('Flip card to see the answer');
    await expect(page.getByText(word.meanings[0], { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Good', exact: true })).toHaveCount(0);
    // What is actually painted in the middle of the card is the front face.
    const faceShown = () =>
      page.evaluate(() => {
        const box = (document.querySelector('.flip') as HTMLElement).getBoundingClientRect();
        const el = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        return el?.closest('.flip-face')?.classList.contains('flip-back') ? 'back' : el?.closest('.flip-face') ? 'front' : 'none';
      });
    expect(await faceShown()).toBe('front');
    await expect(page.locator('.flip-face .arabic-prompt')).toBeVisible();
    await shot(page, info.project.name, '08-flip-front');

    // Turn it over: the meaning shows and grading appears.
    await card.click();
    await expect(card).toHaveAccessibleName('Flip card back to the question');
    await expect(page.locator('.flip-inner')).toHaveAttribute('data-side', 'back');
    await expect(page.locator('.flip-back')).toContainText(word.meanings[0]);
    await expect(page.locator('.flip-back')).toHaveAttribute('aria-hidden', 'false');
    await expect(page.getByRole('button', { name: 'Good', exact: true })).toBeVisible();
    await page.waitForTimeout(500);
    expect(await faceShown()).toBe('back');
    await expect(page.locator('.flip-face .arabic-prompt')).toBeHidden();
    await shot(page, info.project.name, '09-flip-back');

    // Turn it back with the keyboard, and over again. Nothing is saved by flipping.
    await card.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.flip-inner')).toHaveAttribute('data-side', 'front');
    await expect(page.locator('.flip-back')).toHaveAttribute('aria-hidden', 'true');
    await page.keyboard.press('Enter');
    await expect(page.locator('.flip-inner')).toHaveAttribute('data-side', 'back');
    expect(await count(page, 'schedules')).toBe(0);

    // One grade, one saved answer, and the next card starts on its front.
    await page.getByRole('button', { name: 'Good', exact: true }).click();
    await expect.poll(() => count(page, 'schedules')).toBe(1);
    await expect(page.locator('.flip-inner')).toHaveAttribute('data-side', 'front');
    await expect(page.getByRole('button', { name: 'Good', exact: true })).toHaveCount(0);
  });

  test('a reference PDF is stored in this browser, survives a reload and opens', async ({ page, browserName }, info) => {
    const { mkdirSync, writeFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    mkdirSync(info.outputDir, { recursive: true });
    const pdf = join(info.outputDir, 'synthetic.pdf');
    writeFileSync(pdf, '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF');
    await setUp(page);
    await page.goto('/library/');
    await page.locator('#lib-files').setInputFiles([pdf]);
    await expect(page.getByText(/Added .synthetic\.pdf./)).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'In your library (1)' })).toBeVisible();
    // The WebKit these tests drive cannot draw a PDF: its page dies on any PDF in a frame, on any site (Safari itself
    // has a PDF viewer). Until 0.8.0 the app's own security header made WebKit refuse the frame, so nothing was drawn
    // and this step passed there without showing anything. The viewer is opened in the Chromium runs.
    if (browserName !== 'webkit') {
      await page.getByRole('button', { name: 'Open' }).click();
      await expect(page.getByRole('region', { name: 'Viewing synthetic.pdf' })).toBeVisible();
      await expect(page.locator('iframe')).toHaveAttribute('src', /^blob:.*#page=1$/);
    }
    // Stored as a Blob where the browser allows it, otherwise as raw bytes.
    const stored = await page.evaluate(
      () =>
        new Promise<{ size: number; kind: string }>((resolve, reject) => {
          const open = indexedDB.open('quran-class-mastery');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const req = open.result.transaction('libraryBlobs').objectStore('libraryBlobs').getAll();
            req.onsuccess = () => {
              const row = req.result[0] as { blob?: Blob; data?: ArrayBuffer };
              resolve({ size: row.blob?.size ?? row.data?.byteLength ?? 0, kind: row.blob ? 'blob' : 'bytes' });
              open.result.close();
            };
            req.onerror = () => reject(req.error);
          };
        }),
    );
    info.annotations.push({ type: 'storage', description: `library file kept as ${stored.kind}` });
    console.log(`MEASURE library-storage ${info.project.name}: ${stored.kind}, ${stored.size} bytes`);
    expect(stored.size).toBeGreaterThan(150);
  });
});

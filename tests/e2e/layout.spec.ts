import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { finishSession, flipCard, meetAndRecall, nextStage, openFlashcards, setUp, shot, type CurrentCard } from './helpers';

const ROUTES = ['/', '/ayahs/', '/path/', '/lesson/?id=syn-l01', '/practice/', '/words/', '/word/?id=syn-syn-l01-001', '/progress/', '/report/', '/plan/', '/library/', '/settings/', '/admin/'];
const WIDTHS = [360, 390, 430, 1440];

async function prepare(page: Page): Promise<void> {
  await setUp(page);
  await meetAndRecall(page, (n) => (n === 1 ? 'Missed it' : 'Good'));
}

/** Interactive controls smaller than 44px in the direction a finger needs. Inline text links are exempt. */
async function smallTargets(page: Page): Promise<string[]> {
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
  for (const name of ['Missed it', 'Hard', 'Good', 'Easy']) await expect(page.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 0.9 }).catch(async () => {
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
  for (let stage = 0; stage < 5; stage += 1) await nextStage(page, () => 'Good', before);
  await expect(page.getByText('This step is ready')).toBeVisible();
  expect([...seen].sort()).toEqual(expect.arrayContaining(['teach', 'mc-meaning', 'match', 'typed-meaning', 'mc-arabic', 'bank-arabic', 'spot-form', 'cloze-ar', 'check-typed-meaning']));
  expect(problems).toEqual([]);
});


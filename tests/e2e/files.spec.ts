import { createHash } from 'node:crypto';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { CLOUD_PORT } from './global-setup';
import { collectErrors, count, phoneProblems, rows, setUp, shot } from './helpers';

// The owner's course PDFs reaching a device from private storage. Two devices
// are two separate browser contexts. The storage is the stand-in started by
// global-setup.ts: it hands a file over only when the bucket's rule, from the
// real migration, shows it to the caller. Every file here is invented for the
// test and the course is the synthetic one.

const CLOUD = `http://localhost:${CLOUD_PORT}`;

test.skip(!!process.env.E2E_BASE_URL, 'Needs the stand-in storage, which only runs with the local build.');

const sha = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');
/** A small, valid PDF of blank pages. A browser that shows it in the Library must be able to read it. */
function pdf(label: string, pages: number): Uint8Array {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, i) => `${3 + i} 0 R`).join(' ')}] /Count ${pages} >>`, ...Array.from({ length: pages }, () => '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] >>')];
  let out = `%PDF-1.4\n% ${label}\n`;
  const offsets = objects.map((body, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

interface Listed {
  name: string;
  bytes: number;
  sha256: string;
  onRequest: boolean;
  parts: { path: string; bytes: number; sha256: string }[];
}

/** Three invented PDFs: the one the synthetic course names as its source, a second, and a large one kept for asking, in three pieces. */
function stock(): { list: { format: string; version: number; madeAt: string; translation: null; candidates: null; pdfs: Listed[] }; objects: Record<string, string> } {
  const objects: Record<string, string> = {};
  const one = (name: string, data: Uint8Array, onRequest: boolean, pieces: number): Listed => {
    const whole = sha(data);
    const size = Math.ceil(data.byteLength / pieces);
    const parts = [];
    for (let i = 0; i * size < data.byteLength; i += 1) {
      const piece = data.subarray(i * size, (i + 1) * size);
      const path = `v1/pdf/${whole}/${String(i).padStart(3, '0')}`;
      objects[path] = Buffer.from(piece).toString('base64');
      parts.push({ path, bytes: piece.byteLength, sha256: sha(piece) });
    }
    return { name, bytes: data.byteLength, sha256: whole, onRequest, parts };
  };
  const pdfs = [one('synthetic.pdf', pdf('the workbook', 14), false, 1), one('second-list.pdf', pdf('a second list', 3), false, 1), one('large-scan.pdf', pdf('a large scan', 60), true, 3)];
  return { list: { format: 'qcm-private-files', version: 1, madeAt: '2026-10-11T12:00:00.000Z', translation: null, candidates: null, pdfs }, objects };
}

async function device(browser: Browser, baseURL: string | undefined): Promise<{ context: BrowserContext; page: Page; errors: string[]; asked: string[] }> {
  const context = await browser.newContext({ baseURL, serviceWorkers: 'allow', timezoneId: 'America/New_York', locale: 'en-US', viewport: { width: 390, height: 800 } });
  await context.addInitScript((url) => {
    const w = window as unknown as { __qcmSkipBundledCourse: boolean; __qcmCloud: { url: string; key: string } };
    w.__qcmSkipBundledCourse = true;
    w.__qcmCloud = { url, key: 'test-publishable-key' };
  }, CLOUD);
  const page = await context.newPage();
  const errors = collectErrors(page);
  // Everything this device asks the database or the storage for.
  const asked: string[] = [];
  page.on('request', (r) => {
    if (r.url().startsWith(CLOUD) && r.method() !== 'OPTIONS') asked.push(new URL(r.url()).pathname);
  });
  await setUp(page);
  return { context, page, errors, asked };
}

test.beforeEach(async ({ request }) => {
  expect((await request.post(`${CLOUD}/__test/reset`)).ok()).toBe(true);
});

test('a device with no sync code is told what brings its course PDFs, asks the storage for nothing, and the screen fits a phone', async ({ browser, baseURL, request }, info) => {
  expect((await request.post(`${CLOUD}/__test/files`, { data: stock() })).ok()).toBe(true);
  const phone = await device(browser, baseURL);
  await phone.page.goto('/library/');
  const panel = phone.page.locator('section, div').filter({ has: phone.page.getByRole('heading', { name: 'Your course PDFs' }) }).last();
  await expect(panel).toContainText('arrive here by themselves once this device has your sync code');
  await expect(panel).toContainText('Nothing else can fetch them');
  await expect(phone.page.getByRole('heading', { name: 'In your library (0)' })).toBeVisible();
  expect(await phoneProblems(phone.page, 'library, sync off')).toEqual([]);
  await shot(phone.page, info.project.name, 'files-library-sync-off');

  // A source link says the same, and where to go.
  await phone.page.goto('/library/?source=synthetic-source&page=10');
  await expect(phone.page.getByText('Turn on sync in Settings and it arrives by itself, or add that PDF below.')).toBeVisible();
  await panel.getByRole('link', { name: 'Turn on sync in Settings' }).click();
  await expect(phone.page).toHaveURL(/\/settings\/#sync$/);
  await expect(phone.page.getByRole('heading', { name: 'Sync between your devices' })).toBeVisible();
  await expect(phone.page.getByText('brings your verse translation and course PDFs from your private storage')).toBeVisible();

  expect(phone.asked).toEqual([]);
  expect(await count(phone.page, 'libraryFiles')).toBe(0);
  expect(phone.errors).toEqual([]);
  await phone.context.close();
});

test('with sync on the course PDFs arrive by themselves, the large one waits to be asked for, a lesson opens the workbook at its page, and a second device gets the same', async ({ browser, browserName, baseURL, request }, info) => {
  test.setTimeout(120_000);
  // The WebKit that these tests drive cannot draw a PDF: its page dies on any PDF in a frame, on any site (Safari
  // itself has a PDF viewer). So there the link is followed as far as its address, and the frame is not opened.
  const drawsPdfs = browserName !== 'webkit';
  const stocked = stock();
  expect((await request.post(`${CLOUD}/__test/files`, { data: stocked })).ok()).toBe(true);
  const [workbook, second, large] = stocked.list.pdfs;

  const mac = await device(browser, baseURL);
  await mac.page.goto('/settings/#sync');
  await mac.page.getByRole('button', { name: 'Turn on sync on this device' }).click();
  await expect(mac.page.getByText('Sync is on. Copy the code below')).toBeVisible();
  const code = await mac.page.getByLabel('Your sync code').inputValue();
  await expect(mac.page.getByLabel('Your sync code')).toHaveAccessibleDescription(/and download your course files/);

  // The two that arrive by themselves do, each the very file that was stored; the large one does not.
  await expect.poll(() => count(mac.page, 'libraryFiles'), { timeout: 30_000 }).toBe(2);
  const arrived = await rows<{ name: string; sha256: string; size: number; sourceId: string | null }>(mac.page, 'libraryFiles');
  expect(arrived.map((f) => [f.name, f.sha256, f.size]).sort()).toEqual([[second.name, second.sha256, second.bytes], [workbook.name, workbook.sha256, workbook.bytes]].sort());
  expect(arrived.find((f) => f.name === workbook.name)?.sourceId).toBe('synthetic-source');
  await expect(mac.page.getByText('On this device: 2 course PDFs.')).toBeVisible();
  expect(await phoneProblems(mac.page, 'settings, sync on')).toEqual([]);
  expect(mac.asked.filter((p) => p.includes(large.sha256))).toEqual([]);

  await mac.page.goto('/library/');
  await expect(mac.page.getByRole('heading', { name: 'In your library (2)' })).toBeVisible();
  const offered = mac.page.getByRole('listitem').filter({ hasText: large.name });
  await expect(offered).toContainText('Fetched only when you ask');
  for (const name of [workbook.name, second.name]) await expect(mac.page.getByRole('listitem').filter({ hasText: `${name} (` }).filter({ hasText: 'In library' })).toHaveCount(1);
  expect(await phoneProblems(mac.page, 'library, files arrived')).toEqual([]);
  await shot(mac.page, info.project.name, 'files-library-arrived');

  // Asked for, the large one comes in its three pieces and is whole.
  await offered.getByRole('button', { name: 'Download' }).click();
  await expect(mac.page.getByRole('heading', { name: 'In your library (3)' })).toBeVisible();
  await expect(mac.page.getByText(`Added "${large.name}".`)).toBeVisible();
  expect(mac.asked.filter((p) => p.includes(large.sha256)).length).toBe(3);
  expect((await rows<{ name: string; sha256: string; size: number }>(mac.page, 'libraryFiles')).find((f) => f.name === large.name)).toMatchObject({ sha256: large.sha256, size: large.bytes });
  await expect(offered.getByText('In library')).toBeVisible();

  // A lesson opens the workbook at its first page. A word's own page cites no page.
  const first = (await rows<{ id: string; lessonId: string; courseOrder: number; sourceRef: { pdfPage: number } }>(mac.page, 'vocab')).sort((a, b) => a.courseOrder - b.courseOrder)[0];
  await mac.page.goto(`/word/?id=${first.id}`);
  await expect(mac.page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(mac.page.getByText(/PDF page/)).toHaveCount(0);
  await mac.page.goto(`/lesson/?id=${first.lessonId}`);
  const link = mac.page.getByRole('link', { name: 'Open this lesson in the workbook' });
  await expect(link).toHaveAttribute('href', new RegExp(`/library/\\?source=synthetic-source&page=${first.sourceRef.pdfPage}`));
  if (drawsPdfs) {
    await link.click();
    await expect(mac.page).toHaveURL(new RegExp(`/library/\\?source=synthetic-source&page=${first.sourceRef.pdfPage}`));
    await expect(mac.page.getByRole('region', { name: `Viewing ${workbook.name}` })).toBeVisible();
    await expect(mac.page.locator('iframe')).toHaveAttribute('src', new RegExp(`^blob:.*#page=${first.sourceRef.pdfPage}$`));
    expect(await phoneProblems(mac.page, 'library, a PDF open')).toEqual([]);
  }

  // Removed by the owner, a file does not come back by itself, and comes back when asked.
  await mac.page.goto('/library/');
  await mac.page.getByRole('listitem').filter({ hasText: second.name }).getByRole('button', { name: 'Remove' }).click();
  await mac.page.getByRole('dialog', { name: 'Remove this file?' }).getByRole('button', { name: 'Remove' }).click();
  await expect(mac.page.getByRole('heading', { name: 'In your library (2)' })).toBeVisible();
  await mac.page.reload();
  await expect(mac.page.getByRole('heading', { name: 'In your library (2)' })).toBeVisible();
  await mac.page.waitForTimeout(1500);
  expect(await count(mac.page, 'libraryFiles')).toBe(2);
  await mac.page.getByRole('listitem').filter({ hasText: `${second.name} (` }).getByRole('button', { name: 'Download' }).click();
  await expect(mac.page.getByRole('heading', { name: 'In your library (3)' })).toBeVisible();

  // The second device, linked with the code and nothing else.
  const phone = await device(browser, baseURL);
  await phone.page.goto('/settings/#sync');
  await phone.page.getByLabel('Already have a sync code?').fill(code);
  await phone.page.getByRole('button', { name: 'Link this device' }).click();
  await expect(phone.page.getByText(/^This device is linked\./)).toBeVisible();
  await expect.poll(() => count(phone.page, 'libraryFiles'), { timeout: 30_000 }).toBe(2);
  expect((await rows<{ name: string; sourceId: string | null }>(phone.page, 'libraryFiles')).find((f) => f.name === workbook.name)?.sourceId).toBe('synthetic-source');
  if (drawsPdfs) {
    await phone.page.goto('/library/?source=synthetic-source&page=12');
    await expect(phone.page.locator('iframe')).toHaveAttribute('src', /^blob:.*#page=12$/);
  }

  expect(mac.errors).toEqual([]);
  expect(phone.errors).toEqual([]);
  await mac.context.close();
  await phone.context.close();
});

test('someone who has the address but not the code gets no file and no list, whatever they ask for', async ({ request }) => {
  const stocked = stock();
  expect((await request.post(`${CLOUD}/__test/files`, { data: stocked })).ok()).toBe(true);
  const path = stocked.list.pdfs[0].parts[0].path;
  const headers = (code?: string) => ({ apikey: 'test-publishable-key', Authorization: 'Bearer test-publishable-key', ...(code ? { 'x-qcm-key': code } : {}) });
  for (const code of [undefined, 'Z'.repeat(43), 'short']) {
    const file = await request.get(`${CLOUD}/storage/v1/object/authenticated/quran-mastery/${path}`, { headers: headers(code) });
    expect(file.status()).toBe(400);
    const list = await request.post(`${CLOUD}/rest/v1/rpc/files`, { headers: { ...headers(code), 'Content-Profile': 'quran_mastery' }, data: {} });
    expect(await list.json()).toEqual({ allowed: false, list: null });
  }
});

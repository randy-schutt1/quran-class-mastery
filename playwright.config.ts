import { defineConfig, devices } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';

// Browser tests run against the exported production build served by the local
// launcher on a separate port. Committed tests use a synthetic course pack;
// the private course is never required and never read by these specs, except
// by real-pack.spec.ts, which skips itself when no private pack is present.

const PORT = Number(process.env.E2E_PORT ?? 3046);

// Set E2E_BASE_URL to run the same tests against a deployed copy instead, for
// example after a Vercel deploy. Everything the tests write stays in the test
// browser's own storage; nothing is sent to the host.
const HOSTED = process.env.E2E_BASE_URL;

// Sync tests talk to a stand-in database started by tests/e2e/global-setup.ts.
const CLOUD_PORT = Number(process.env.E2E_CLOUD_PORT ?? 3047);

// Against the live site, the tests that need the owner's own files (the verse
// translation, the course PDFs) read them with a code that can read those
// files and nothing else. On the owner's Mac it is in .env.local.
if (HOSTED && !process.env.QCM_FILES_CODE && existsSync('.env.local')) {
  const code = /^QCM_FILES_CODE=["']?([A-Za-z0-9_-]{40,128})/m.exec(readFileSync('.env.local', 'utf8'))?.[1];
  if (code) process.env.QCM_FILES_CODE = code;
}

export default defineConfig({
  testDir: 'tests/e2e',
  globalSetup: HOSTED ? undefined : './tests/e2e/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 8_000 },
  reporter: [['list']],
  outputDir: 'test-results',
  use: {
    baseURL: HOSTED ?? `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    serviceWorkers: 'allow',
    timezoneId: 'America/New_York',
    locale: 'en-US',
  },
  webServer: HOSTED
    ? undefined
    : {
        command: `node scripts/serve.mjs --port ${PORT} --connect http://localhost:${CLOUD_PORT}`,
        url: `http://localhost:${PORT}/health.json`,
        reuseExistingServer: !process.env.CI,
        timeout: 30_000,
      },
  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'phone-chromium', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } }, testMatch: /(core|evidence|reports|layout|updates|exercises|files|own-files|games)\.spec\.ts/ },
    { name: 'phone-webkit', use: { ...devices['iPhone 14'] }, testMatch: /(core|evidence|reports|layout|updates|profile|exercises|files|own-files|games)\.spec\.ts/ },
  ],
});

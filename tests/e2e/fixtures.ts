import { test as base, expect } from '@playwright/test';

// Browser tests study a synthetic course. This machine's build may have the
// owner's real course built in, so by default each test tells the app to
// ignore it (and the owner's local PDFs). real-pack.spec.ts opts back in.

export const test = base.extend<{ builtInCourse: boolean }>({
  builtInCourse: [false, { option: true }],
  context: async ({ context, builtInCourse }, provide) => {
    if (!builtInCourse) {
      await context.addInitScript(() => {
        (window as unknown as { __qcmSkipBundledCourse: boolean }).__qcmSkipBundledCourse = true;
      });
    }
    await provide(context);
  },
});

export { expect };

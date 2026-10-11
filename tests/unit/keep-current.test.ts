import { afterEach, describe, expect, it, vi } from 'vitest';
import { newerPageIsServed, PAGE_LOOKS_BEFORE_LOADING_ANYWAY } from '@/lib/keep-current';

// Before an open copy loads itself again for a newer build, it checks that the
// page the server now sends is a different build from the one running. These
// tests stand in for the browser with the three things that check reads: the
// scripts of the running page, the page's own address, and the server's answer.

const script = (src: string | null) => ({ getAttribute: (name: string) => (name === 'src' ? src : null) });

function browser(running: (string | null)[], served: { ok: boolean; html: string } | 'unreachable') {
  const asked: { url: string; init: RequestInit | undefined }[] = [];
  vi.stubGlobal('document', { scripts: running.map(script) });
  vi.stubGlobal('window', { location: { pathname: '/path/', search: '?x=1' } });
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    asked.push({ url, init });
    if (served === 'unreachable') throw new Error('offline');
    return { ok: served.ok, text: async () => served.html };
  });
  return asked;
}

afterEach(() => vi.unstubAllGlobals());

describe('is the newer page really being served?', () => {
  const mine = ['/_next/static/chunks/app-aaa.js', '/_next/static/chunks/shell-bbb.js'];
  const page = (srcs: string[]) => `<html><head>${srcs.map((s) => `<script src="${s}" async></script>`).join('')}</head><body></body></html>`;

  it('no, while the server still answers with the page this copy is running', async () => {
    const asked = browser(mine, { ok: true, html: page(mine) });
    expect(await newerPageIsServed()).toBe(false);
    // It asks for its own page, afresh, never from a cache.
    expect(asked).toHaveLength(1);
    expect(asked[0].url).toBe('/path/?x=1');
    expect(asked[0].init?.cache).toBe('no-store');
  });

  it('yes, once the page names a script this copy is not running', async () => {
    browser(mine, { ok: true, html: page(['/_next/static/chunks/app-ccc.js', '/_next/static/chunks/shell-bbb.js']) });
    expect(await newerPageIsServed()).toBe(true);
  });

  it('no, when the server cannot be reached or answers with an error: there is nothing to load', async () => {
    browser(mine, 'unreachable');
    expect(await newerPageIsServed()).toBe(false);
    browser(mine, { ok: false, html: '' });
    expect(await newerPageIsServed()).toBe(false);
  });

  it('yes, when the running page has no scripts of the app to compare: it must not wait for ever', async () => {
    const asked = browser([null, 'https://example.invalid/other.js'], { ok: true, html: page(mine) });
    expect(await newerPageIsServed()).toBe(true);
    expect(asked).toHaveLength(0);
  });

  it('the wait is bounded: a few looks, then the copy loads itself again regardless', () => {
    expect(PAGE_LOOKS_BEFORE_LOADING_ANYWAY).toBeGreaterThanOrEqual(2);
    expect(PAGE_LOOKS_BEFORE_LOADING_ANYWAY).toBeLessThanOrEqual(5);
  });
});

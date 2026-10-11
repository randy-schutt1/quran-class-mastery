// Keeps the app current with nothing for the learner to do.
//
// Nothing of the app is kept in the browser any more: every opening loads it
// from the server, so an opening always gets the published version. What is
// left is a copy that stays open. On an iPhone an app on the Home Screen is
// hardly ever closed, only sent to the back, and a page that is brought back
// is not loaded again. So each time the app comes to the front it asks the
// server which build is published; AppShell loads the page again, once, when
// that is not the build that is running and nothing would be lost by it.

/** The name of the build this page was loaded from (scripts/build-app.mjs). */
export const RUNNING_BUILD: string | undefined = process.env.NEXT_PUBLIC_BUILD || undefined;

/** True when the server publishes a build other than the one running. False when it cannot be reached. */
export async function newerBuildIsPublished(): Promise<boolean> {
  if (!RUNNING_BUILD) return false;
  try {
    const res = await fetch('/version.json', { cache: 'no-store' });
    if (!res.ok) return false;
    const published: unknown = ((await res.json()) as { build?: unknown }).build;
    return typeof published === 'string' && published !== RUNNING_BUILD;
  } catch {
    return false;
  }
}

/**
 * Is the page the server sends now a different build from the one running?
 *
 * For a few seconds after a deployment the host can announce the new build in
 * version.json while still answering with the old page. Loading the page again
 * in that window brings back the old build, and the app would then load itself
 * a second time at its next look. So before it loads itself again it asks for
 * its own page afresh and checks that the page no longer names the scripts
 * this copy is running: every build's scripts carry new names.
 * False when the server cannot be reached; true when there is nothing to compare.
 */
export async function newerPageIsServed(): Promise<boolean> {
  try {
    const running = [...document.scripts].map((s) => s.getAttribute('src')).filter((src): src is string => !!src && src.includes('/_next/static/'));
    if (running.length === 0) return true;
    const res = await fetch(`${window.location.pathname}${window.location.search}`, { cache: 'no-store', headers: { accept: 'text/html' } });
    if (!res.ok) return false;
    const page = await res.text();
    return running.some((src) => !page.includes(src));
  } catch {
    return false;
  }
}

/** How many looks at the page are allowed to say "still the old one" before the app loads itself again regardless. */
export const PAGE_LOOKS_BEFORE_LOADING_ANYWAY = 3;

/**
 * Removes the offline shell that versions up to 0.5.0 kept in this browser,
 * and the service worker that served it. out/sw.js does the same from the
 * other side, for a copy that is still being served from the browser.
 * IndexedDB, where the course and all progress live, is not touched.
 */
export function dropOfflineShell(): void {
  if (typeof navigator === 'undefined') return;
  void navigator.serviceWorker
    ?.getRegistrations()
    .then((found) => Promise.all(found.map((registration) => registration.unregister())))
    .catch(() => undefined);
  if (typeof caches === 'undefined') return;
  void caches
    .keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('qcm-shell-')).map((k) => caches.delete(k))))
    .catch(() => undefined);
}

const TEXT_TYPES = ['text', 'search', 'number', 'date', 'time', 'email', 'url', 'password'];
let typedInto: HTMLInputElement | HTMLTextAreaElement | null = null;
let watching = false;

/** Remembers the last field the learner typed into. React keeps a field's default in step with its value, so this cannot be read off the page afterwards. */
export function watchTyping(): void {
  if (watching || typeof document === 'undefined') return;
  watching = true;
  document.addEventListener(
    'input',
    (event) => {
      const field = event.target;
      if (field instanceof HTMLTextAreaElement || (field instanceof HTMLInputElement && TEXT_TYPES.includes(field.type))) typedInto = field;
    },
    true,
  );
}

/**
 * Whether loading the page again right now would cost the learner anything:
 * a dialog that is open, or text typed into a field that is still on screen.
 * Answers, sessions and settings are saved as they are made and survive a
 * reload; text in a field may not have been saved yet, so the page waits
 * until the field is emptied or its screen is left.
 */
export function somethingUnsavedOnScreen(): boolean {
  if (document.querySelector('dialog[open], [aria-modal="true"]')) return true;
  return !!typedInto && typedInto.isConnected && typedInto.value !== '';
}

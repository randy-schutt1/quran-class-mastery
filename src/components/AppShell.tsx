'use client';

import { BookA, BookOpen, ChartColumn, Ellipsis, FileText, Gamepad2, House, Languages, Layers, Library, Route, Search, Settings, Target, WifiOff, Wrench } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Arabic } from '@/components/arabic';
import { Button, Dialog, IconButton, inputClass, Loading, Notice } from '@/components/ui';
import { useStudyData, type StudyData } from '@/features/data';
import { buildSearchIndex, searchRows } from '@/features/search';
import { useAutoSync } from '@/features/shared/useAutoSync';
import { dropOfflineShell, newerBuildIsPublished, somethingUnsavedOnScreen, watchTyping, newerPageIsServed, PAGE_LOOKS_BEFORE_LOADING_ANYWAY } from '@/lib/keep-current';
import { bootApp } from '@/services/bootstrap';
import { probeLocalSeed } from '@/services/content-admin';
import { autoAddLocalMaterials } from '@/services/library';
import { logError } from '@/services/logs';
import { filesAreRunning, refreshPrivateFiles } from '@/services/private-files';
import { currentSyncCode, syncIsRunning } from '@/services/sync';
import { describeStorageError } from '@/storage/db';
import { somethingOnScreen } from '@/lib/on-screen';
import { useLive } from '@/lib/use-live';

const TABS = [
  { href: '/', label: 'Today', Icon: House },
  { href: '/path/', label: 'Path', Icon: Route },
  { href: '/practice/', label: 'Practice', Icon: Layers },
  { href: '/words/', label: 'Words', Icon: BookA },
  { href: '/progress/', label: 'Progress', Icon: ChartColumn },
] as const;

const MORE = [
  { href: '/plan/', label: 'Study plan', hint: 'Minutes, days, class date', Icon: Target },
  { href: '/ayahs/', label: 'Words in ayahs', hint: 'Ayahs open up as you learn', Icon: BookOpen },
  { href: '/translate/', label: 'Translate ayahs', hint: 'Whole ayahs, both ways', Icon: Languages },
  { href: '/play/', label: 'Games', hint: 'Word Rush and Ayah Hunt, for points', Icon: Gamepad2 },
  { href: '/library/', label: 'Library', hint: 'Your reference PDFs', Icon: Library },
  { href: '/report/', label: 'Weekly report', hint: 'Print or export', Icon: FileText },
  { href: '/settings/', label: 'Settings', hint: 'Display, scheduling, backup', Icon: Settings },
  { href: '/admin/', label: 'Owner tools', hint: 'Course content, diagnostics', Icon: Wrench },
] as const;

function isActive(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/';
  return pathname.startsWith(href.replace(/\/$/, ''));
}

function useOnline(): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}

/**
 * Keeps an open copy of the app current (src/lib/keep-current.ts). When the app
 * comes to the front and the server publishes a newer build, the page loads
 * itself again, once. It waits while a session or a game round is on screen, a sync is under
 * way, a dialog is open or typed text is still on screen, and goes as soon as
 * that is over.
 * It asks only when brought to the front, never while loading, so it cannot loop.
 */
function useLatestBuild(studying: boolean): void {
  const [stale, setStale] = useState(false);
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return;
    dropOfflineShell();
    watchTyping();
    const look = () => void newerBuildIsPublished().then((newer) => newer && setStale(true));
    const onVisible = () => {
      if (document.visibilityState === 'visible') look();
    };
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) look();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pageshow', onShow);
    window.addEventListener('online', look);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pageshow', onShow);
      window.removeEventListener('online', look);
    };
  }, []);
  useEffect(() => {
    if (!stale || studying) return;
    let done = false;
    let looking = false;
    let looks = 0;
    const go = async () => {
      // A game round under way waits too: reloading would end it.
      if (done || looking || syncIsRunning() || filesAreRunning() || somethingUnsavedOnScreen() || somethingOnScreen()) return;
      // Only once the server is really sending the new page; otherwise the old build would come straight back.
      // A few looks that still see the old page are enough waiting: after them it loads itself again regardless.
      looking = true;
      const served = await newerPageIsServed();
      looking = false;
      looks += 1;
      if (done || (!served && looks < PAGE_LOOKS_BEFORE_LOADING_ANYWAY)) return;
      // What was true before the look may have changed while it was under way.
      if (syncIsRunning() || filesAreRunning() || somethingUnsavedOnScreen() || somethingOnScreen()) return;
      done = true;
      window.location.reload();
    };
    void go();
    const timer = window.setInterval(() => void go(), 2_000);
    return () => {
      done = true;
      window.clearInterval(timer);
    };
  }, [stale, studying]);
}

function applyDisplaySettings(data: StudyData | null): void {
  if (!data) return;
  const root = document.documentElement;
  const { theme, arabicScale, celebrations } = data.settings;
  if (theme === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', theme);
  root.style.setProperty('--arabic-scale', String(arabicScale));
  root.setAttribute('data-motion', celebrations ? 'on' : 'off');
  try {
    localStorage.setItem('qcm-theme', theme);
  } catch {
    // Theme mirror is a convenience only.
  }
}

function SearchDialog({ open, onClose, data }: { open: boolean; onClose: () => void; data: StudyData }) {
  const [query, setQuery] = useState('');
  const index = useMemo(() => (open ? buildSearchIndex(data) : []), [open, data]);
  const results = useMemo(() => searchRows(index, query), [index, query]);
  const inputRef = useRef<HTMLInputElement>(null);
  const examOpen = !!data.openSession?.exam && data.openSession.status === 'active';
  useEffect(() => {
    if (open) window.setTimeout(() => inputRef.current?.focus(), 30);
  }, [open]);
  const groups = (['word', 'lesson', 'note', 'source'] as const).map((kind) => ({ kind, rows: results.filter((r) => r.kind === kind) })).filter((g) => g.rows.length > 0);
  const LABEL = { word: 'Words', lesson: 'Lessons', note: 'Your notes', source: 'Sources' };
  return (
    <Dialog open={open} onClose={onClose} title="Search" wide sheet>
      {examOpen ? (
        <Notice tone="warn" title="Search is off during an exam">
          Looking words up would reveal answers. Finish the exam, or leave it from the session screen, then search.
        </Notice>
      ) : (
        <>
          <label htmlFor="global-search" className="sr-only">
            Search words, meanings, lessons, sources and your notes
          </label>
          <input ref={inputRef} id="global-search" type="search" inputMode="search" autoComplete="off" spellCheck={false} dir="auto" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Arabic or English" className={inputClass} />
          <p className="mt-2 text-sm text-ink-soft" role="status" aria-live="polite">
            {query.trim() === '' ? 'Searches words, meanings, lessons, source labels and your notes. Arabic matches with or without vowel marks.' : `${results.length} ${results.length === 1 ? 'result' : 'results'}`}
          </p>
          {query.trim() !== '' && results.length === 0 ? (
            <div className="mt-4 rounded-[var(--radius-control)] border border-dashed border-line p-4 text-sm">
              <p className="font-semibold">Nothing matches &ldquo;{query}&rdquo;.</p>
              <p className="mt-1 text-ink-soft">Try fewer letters, the English meaning, or a lesson name. Ayah text is not searched.</p>
              <Button className="mt-3" onClick={() => setQuery('')}>
                Clear search
              </Button>
            </div>
          ) : null}
          {groups.map((g) => (
            <section key={g.kind} className="mt-4" aria-label={LABEL[g.kind]}>
              <h3 className="text-sm font-semibold text-ink-soft">
                {LABEL[g.kind]} ({g.rows.length})
              </h3>
              <ul className="mt-1 divide-y divide-line">
                {g.rows.slice(0, 30).map((r) => (
                  <li key={r.key}>
                    <Link href={r.href} onClick={onClose} className="flex min-h-11 items-center justify-between gap-3 py-2 hover:bg-surface-2">
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{r.title}</span>
                        <span className="block truncate text-sm text-ink-soft">{r.sub}</span>
                      </span>
                      {r.arabic ? <Arabic size="row">{r.arabic}</Arabic> : null}
                    </Link>
                  </li>
                ))}
              </ul>
              {g.rows.length > 30 ? <p className="mt-1 text-sm text-ink-soft">Showing the first 30. Use Words for the full filtered list.</p> : null}
            </section>
          ))}
        </>
      )}
    </Dialog>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? '/';
  const router = useRouter();
  const [bootError, setBootError] = useState<string | null>(null);
  const [booted, setBooted] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const { data, error } = useStudyData();
  const online = useOnline();

  useEffect(() => {
    bootApp()
      .then(() => setBooted(true))
      .catch((err) => {
        void logError('bootstrap', err);
        setBootError(describeStorageError(err));
      });
  }, []);

  useEffect(() => applyDisplaySettings(data), [data]);
  useAutoSync(booted);

  // The session screen is opened by buttons, which the router does not fetch
  // ahead of time as it does links. Fetch it once the app is up, so a copy
  // that is already open can still start studying if the connection drops:
  // nothing of the app is kept in the browser any more.
  useEffect(() => {
    if (booted) router.prefetch('/session/');
  }, [booted, router]);

  // The reference PDFs and the verse translation, without the owner adding
  // anything by hand. On the owner's Mac the local launcher offers the PDFs,
  // once. On every device that has the sync code, the owner's private storage
  // offers them and the translation; that is asked again when sync is turned
  // on and when the connection comes back. The Mac's own copies go first, so
  // that the same file is never added from both.
  const packId = data?.pack?.id;
  const linked = useLive(async () => !!(await currentSyncCode()), []).data;
  useEffect(() => {
    if (!packId || !data?.pack) return;
    const sources = data.pack.sources;
    const fromThisMac = (window as unknown as { __qcmSkipBundledCourse?: boolean }).__qcmSkipBundledCourse
      ? Promise.resolve(0)
      : probeLocalSeed()
          .then((seed) => (seed.materials.length ? autoAddLocalMaterials(seed.materials, sources) : 0))
          .catch((err) => void logError('library.auto-add', err));
    const fromStorage = () => void refreshPrivateFiles(sources);
    void fromThisMac.then(fromStorage);
    window.addEventListener('online', fromStorage);
    return () => window.removeEventListener('online', fromStorage);
    // Once per installed course, and again when this device is linked or unlinked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [packId, linked]);

  const onWelcome = pathname.startsWith('/welcome');
  const onHealth = pathname.startsWith('/health');
  const inSession = pathname.startsWith('/session');
  useLatestBuild(inSession);
  const needsOnboarding = !!data && !data.profile.onboardedAt;

  useEffect(() => {
    if (needsOnboarding && !onWelcome && !onHealth) router.replace('/welcome/');
  }, [needsOnboarding, onWelcome, onHealth, router]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (onHealth) return <main className="mx-auto max-w-2xl px-4 py-8">{children}</main>;

  if (bootError || error) {
    return (
      <main className="mx-auto max-w-xl px-4 py-12">
        <h1 className="text-2xl font-bold">The app cannot store data in this browser</h1>
        <Notice tone="error" className="mt-4" title="Nothing has been saved or lost">
          {bootError ?? describeStorageError(error)}
        </Notice>
        <p className="mt-4 text-sm text-ink-soft">
          Study progress is kept in this browser&rsquo;s own storage. Open the app in a normal (not private) window, allow site data for this address, then reload. If you have a backup file, you can restore it after storage works again.
        </p>
        <Button className="mt-4" variant="primary" onClick={() => window.location.reload()}>
          Reload
        </Button>
      </main>
    );
  }

  if (!booted || !data || (needsOnboarding && !onWelcome)) {
    return (
      <main className="mx-auto max-w-xl px-4">
        <Loading />
      </main>
    );
  }

  if (onWelcome) return <main className="mx-auto w-full max-w-xl px-4 pb-16 pt-8">{children}</main>;

  const showTabs = !inSession;

  return (
    <div className="min-h-dvh lg:pl-56">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2">
        Skip to content
      </a>

      {/* Desktop rail */}
      <nav aria-label="Main" className="no-print fixed inset-y-0 left-0 z-30 hidden w-56 flex-col border-r border-line bg-surface px-3 py-5 lg:flex">
        <Link href="/" className="flex min-h-11 items-center px-2 text-lg font-bold">
          Quran Class Mastery
        </Link>
        <button type="button" onClick={() => setSearchOpen(true)} className="mt-4 flex min-h-11 items-center gap-2 rounded-[var(--radius-control)] border border-line px-3 text-left text-sm text-ink-soft hover:border-ink-soft">
          <Search aria-hidden className="h-4 w-4" />
          <span className="flex-1">Search</span>
          <kbd className="rounded border border-line px-1 text-xs">⌘K</kbd>
        </button>
        <ul className="mt-4 space-y-1">
          {TABS.map(({ href, label, Icon }) => (
            <li key={href}>
              <Link href={href} aria-current={isActive(pathname, href) ? 'page' : undefined} className={`flex min-h-11 items-center gap-3 rounded-[var(--radius-control)] px-3 text-sm font-medium ${isActive(pathname, href) ? 'bg-emerald-wash text-emerald-strong' : 'text-ink hover:bg-surface-2'}`}>
                <Icon aria-hidden className="h-5 w-5" />
                {label}
              </Link>
            </li>
          ))}
        </ul>
        <p className="mb-1 mt-6 px-3 text-xs font-semibold text-ink-soft">More</p>
        <ul className="space-y-1">
          {MORE.map(({ href, label, Icon }) => (
            <li key={href}>
              <Link href={href} aria-current={isActive(pathname, href) ? 'page' : undefined} className={`flex min-h-11 items-center gap-3 rounded-[var(--radius-control)] px-3 text-sm font-medium ${isActive(pathname, href) ? 'bg-emerald-wash text-emerald-strong' : 'text-ink hover:bg-surface-2'}`}>
                <Icon aria-hidden className="h-5 w-5" />
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {/* Mobile header */}
      <header className="no-print safe-top sticky top-0 z-20 flex items-center justify-between border-b border-line bg-paper/95 px-2 backdrop-blur lg:hidden">
        <Link href="/" className="flex min-h-11 items-center px-2 text-base font-bold">
          Quran Class Mastery
        </Link>
        <div className="flex items-center">
          <IconButton label="Search" onClick={() => setSearchOpen(true)}>
            <Search aria-hidden className="h-5 w-5" />
          </IconButton>
          <IconButton label="More: plan, library, settings, owner tools" onClick={() => setMoreOpen(true)} aria-haspopup="dialog">
            <Ellipsis aria-hidden className="h-5 w-5" />
          </IconButton>
        </div>
      </header>

      {!online ? (
        <p role="status" className="no-print flex items-center justify-center gap-2 border-b border-line bg-surface-2 px-3 py-1.5 text-center text-sm">
          <WifiOff aria-hidden className="h-4 w-4" />
          Offline. Keep the app open: study still works and saves on this device.
        </p>
      ) : null}

      <main id="main" className={`mx-auto w-full max-w-2xl px-4 pt-5 ${showTabs ? 'pb-28 lg:pb-12' : 'pb-10'}`}>
        {children}
      </main>

      {showTabs ? (
        <nav aria-label="Main" className="no-print safe-bottom fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface lg:hidden">
          <ul className="mx-auto grid max-w-2xl grid-cols-5">
            {TABS.map(({ href, label, Icon }) => {
              const active = isActive(pathname, href);
              return (
                <li key={href}>
                  <Link href={href} aria-current={active ? 'page' : undefined} className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-[0.7rem] font-semibold ${active ? 'text-emerald-strong' : 'text-ink-soft'}`}>
                    <Icon aria-hidden className="h-5 w-5" strokeWidth={active ? 2.4 : 1.8} />
                    {label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      ) : null}

      <Dialog open={moreOpen} onClose={() => setMoreOpen(false)} title="More" sheet>
        <ul className="divide-y divide-line">
          {MORE.map(({ href, label, hint, Icon }) => (
            <li key={href}>
              <Link href={href} onClick={() => setMoreOpen(false)} className="flex min-h-14 items-center gap-3 py-2 hover:bg-surface-2">
                <Icon aria-hidden className="h-5 w-5 text-ink-soft" />
                <span>
                  <span className="block font-semibold">{label}</span>
                  <span className="block text-sm text-ink-soft">{hint}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Dialog>
      <SearchDialog open={searchOpen} onClose={() => setSearchOpen(false)} data={data} />
    </div>
  );
}

'use client';

import { useEffect, useRef } from 'react';
import { useLive } from '@/lib/use-live';
import { docsFingerprint } from '@/services/profile-docs';
import { syncQuietly } from '@/services/sync';
import { storedDecisions } from '@/services/translation';
import { getDb } from '@/storage/db';

const MIN_GAP_MS = 30_000;
const AFTER_ANSWER_MS = 5_000;
/** While the page is on screen, what other devices did is fetched this often. */
const EVERY_MS = 120_000;

/**
 * Runs sync in the background when the profile is open on this device: at
 * launch, when the connection or the tab comes back, every two minutes while
 * the page is on screen, and shortly after new answers, decisions about
 * translation links, settings or notes are saved.
 * It does nothing, and makes no request, on a device where it is not open.
 */
export function useAutoSync(ready: boolean): void {
  const lastRun = useRef(0);
  // Answers only ever grow in number; a decision, a setting or a note can also be changed, which shows in its time.
  const answers = useLive(async () => `${await getDb().events.count()}:${(await storedDecisions()).map((d) => d.reviewedAt).sort().pop() ?? ''}:${await docsFingerprint()}`, []).data;

  useEffect(() => {
    if (!ready) return;
    const run = () => {
      if (Date.now() - lastRun.current < MIN_GAP_MS) return;
      lastRun.current = Date.now();
      void syncQuietly();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') run();
    };
    run();
    const timer = window.setInterval(onVisible, EVERY_MS);
    window.addEventListener('online', run);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', run);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [ready]);

  const seen = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!ready || answers === undefined) return;
    // The count at launch is covered by the run above; only a change counts.
    const first = seen.current === undefined;
    seen.current = answers;
    if (first) return;
    const timer = window.setTimeout(() => {
      lastRun.current = Date.now();
      void syncQuietly();
    }, AFTER_ANSWER_MS);
    return () => window.clearTimeout(timer);
  }, [ready, answers]);
}

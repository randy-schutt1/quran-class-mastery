'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { logError } from '@/services/logs';
import { ActiveSessionExistsError } from '@/services/study';
import { describeStorageError } from '@/storage/db';

/** Start a session and move to it. If one is already open, ask before replacing it. */
export function useStart() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<((replace: boolean) => Promise<unknown>) | null>(null);

  const run = async (start: (replace: boolean) => Promise<unknown>, replace = false) => {
    setBusy(true);
    setError(null);
    try {
      await start(replace);
      setPending(null);
      router.push('/session/');
    } catch (err) {
      setBusy(false);
      if (err instanceof ActiveSessionExistsError) setPending(() => start);
      else {
        void logError('session.start', err);
        setError(describeStorageError(err));
      }
    }
  };

  return {
    busy,
    error,
    start: (fn: (replace: boolean) => Promise<unknown>) => void run(fn),
    conflict: pending !== null,
    replaceOpen: () => pending && void run(pending, true),
    resumeOpen: () => router.push('/session/'),
    dismiss: () => setPending(null),
  };
}

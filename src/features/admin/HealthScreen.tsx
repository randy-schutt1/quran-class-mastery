'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { APP_VERSION } from '@/services/backup';
import { useLive } from '@/lib/use-live';
import { probeStorage, type StorageHealth } from '@/services/library';
import { syncStatus } from '@/services/sync';
import { SCHEMA_VERSION } from '@/storage/db';

/** Minimal status page: build facts plus a real storage probe in this browser. */
export function HealthScreen() {
  const [health, setHealth] = useState<StorageHealth | null>(null);
  const sync = useLive(() => syncStatus(), []).data;
  useEffect(() => {
    void probeStorage().then(setHealth);
  }, []);
  return (
    <div>
      <h1 className="text-2xl font-bold">Health</h1>
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-ink-soft">App</dt>
        <dd>Quran Class Mastery {APP_VERSION}</dd>
        <dt className="text-ink-soft">Mode</dt>
        <dd>
          {sync?.on
            ? 'Your profile is open on this device: answers, study plans, settings and notes are kept in your own database. No account.'
            : sync?.available
              ? 'Local. Your profile is not open on this device, so nothing is sent. No account.'
              : 'Local. No account, no server-side data, no cloud connection configured.'}
        </dd>
        <dt className="text-ink-soft">Data schema</dt>
        <dd>Version {SCHEMA_VERSION}</dd>
        <dt className="text-ink-soft">Storage in this browser</dt>
        <dd data-testid="health-storage" role="status">
          {health === null ? 'Checking…' : health.ok ? `Working. ${health.detail} (${health.probeMs} ms)` : `Not working. ${health.detail}`}
        </dd>
      </dl>
      <p className="mt-4 text-sm text-ink-soft">
        The static file <a className="underline" href="/health.json">/health.json</a> reports the build only. It cannot check a browser&rsquo;s storage; the line above does that here, in this browser. No course content or personal data is shown on this page.
      </p>
      <p className="mt-3 text-sm">
        <Link className="underline" href="/">Open the app</Link>
      </p>
    </div>
  );
}

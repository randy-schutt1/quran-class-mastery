'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { logError } from '@/services/logs';

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    void logError('route', error);
  }, [error]);
  return (
    <div className="py-10">
      <h1 className="text-2xl font-bold">This screen hit a problem</h1>
      <p className="mt-2 max-w-prose text-sm text-ink-soft">
        Answers you already submitted are saved; each one is written before the next card appears. Nothing on this screen was saved after the error. The problem was noted in Owner tools, under Error log, without any course text.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" onClick={reset} className="inline-flex min-h-11 items-center rounded-[10px] bg-emerald px-4 font-semibold text-on-emerald">
          Try again
        </button>
        <Link href="/" className="inline-flex min-h-11 items-center rounded-[10px] border border-line bg-surface px-4 font-semibold">
          Go to Today
        </Link>
      </div>
    </div>
  );
}

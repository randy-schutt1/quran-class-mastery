'use client';

import { liveQuery } from 'dexie';
import { useEffect, useRef, useState } from 'react';

export interface LiveState<T> {
  data: T | undefined;
  error: unknown;
  loading: boolean;
}

/** Subscribe to an IndexedDB query and re-run it whenever its tables change. */
export function useLive<T>(query: () => Promise<T>, deps: unknown[] = []): LiveState<T> {
  const [state, setState] = useState<LiveState<T>>({ data: undefined, error: null, loading: true });
  const queryRef = useRef(query);
  useEffect(() => {
    queryRef.current = query;
  });
  useEffect(() => {
    const sub = liveQuery(() => queryRef.current()).subscribe({
      next: (data) => setState({ data, error: null, loading: false }),
      error: (error) => setState({ data: undefined, error, loading: false }),
    });
    return () => sub.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

/**
 * A stable id for this browser tab, used for session ownership. Kept in
 * sessionStorage so a reload of the same tab is still the same tab. (A
 * duplicated tab can inherit the id; the per-answer revision check still
 * stops two tabs from overwriting each other.)
 */
export function tabId(): string {
  if (typeof window === 'undefined') return 'server';
  const w = window as unknown as { __qcmTab?: string };
  if (w.__qcmTab) return w.__qcmTab;
  let id: string | null = null;
  try {
    id = sessionStorage.getItem('qcm-tab');
  } catch {
    id = null;
  }
  if (!id) {
    id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    try {
      sessionStorage.setItem('qcm-tab', id);
    } catch {
      // Without sessionStorage the id lasts until this page is reloaded.
    }
  }
  w.__qcmTab = id;
  return id;
}

/** Current time that refreshes on an interval and when the tab becomes visible. */
export function useNow(intervalMs = 60_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => setNow(new Date());
    const id = window.setInterval(tick, intervalMs);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [intervalMs]);
  return now;
}

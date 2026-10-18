'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * A countdown for a game round. It runs only while `running`, keeps what is
 * left when it stops, and calls `onDone` once when it reaches nothing. Time is
 * read from the clock, not counted in ticks, so a slow or throttled page loses
 * nothing.
 */
export function useCountdown(running: boolean, onDone: () => void): { left: number; reset: (ms: number) => void; take: (ms: number) => void } {
  const [left, setLeft] = useState(0);
  // Bumped by each reset, so that a clock that had run out starts again.
  const [armed, setArmed] = useState(0);
  const leftRef = useRef(0);
  const endsAt = useRef<number | null>(null);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);

  useEffect(() => {
    if (!running || leftRef.current <= 0) return;
    endsAt.current = Date.now() + leftRef.current;
    const id = window.setInterval(() => {
      const now = Math.max(0, (endsAt.current ?? 0) - Date.now());
      leftRef.current = now;
      setLeft(now);
      if (now <= 0) {
        window.clearInterval(id);
        endsAt.current = null;
        done.current();
      }
    }, 200);
    return () => {
      window.clearInterval(id);
      if (endsAt.current !== null) leftRef.current = Math.max(0, endsAt.current - Date.now());
      endsAt.current = null;
    };
  }, [running, armed]);

  const reset = useCallback((ms: number) => {
    leftRef.current = ms;
    if (endsAt.current !== null) endsAt.current = Date.now() + ms;
    setLeft(ms);
    setArmed((n) => n + 1);
  }, []);

  /** Take time off what is left, as a penalty. */
  const take = useCallback((ms: number) => {
    if (endsAt.current !== null) endsAt.current -= ms;
    leftRef.current = Math.max(0, leftRef.current - ms);
    setLeft(leftRef.current);
  }, []);

  return { left, reset, take };
}

/** "0:42" */
export function formatClock(ms: number): string {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

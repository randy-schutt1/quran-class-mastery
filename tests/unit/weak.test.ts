import { describe, expect, it } from 'vitest';
import { isWeak, needsAnotherApproach } from '@/domain/mastery';
import { applyAttempt, type AttemptForSchedule } from '@/domain/scheduler';
import type { Rating, ScheduleRow } from '@/domain/types';
import { studyDateOf } from '@/lib/time';
import { at, TZ } from './fixtures';

const POLICY = { minDays: 3, minGapDays: 7 };
let seq = 0;

function answer(prev: ScheduleRow | null, date: string, rating: Rating): ScheduleRow {
  seq += 1;
  const when = at(date, '12:00:00');
  const a: AttemptForSchedule = { eventId: `w${seq}`, cardId: 'w1|recall', vocabId: 'w1', skill: 'recall', rating, at: when.toISOString(), studyDate: studyDateOf(when, TZ), retention: 0.9, unaided: rating !== 'again', assisted: false, leaked: false };
  return applyAttempt(prev, a, POLICY);
}

const history = (steps: [string, Rating][]): ScheduleRow => steps.reduce<ScheduleRow | null>((row, [d, r]) => answer(row, d, r), null) as ScheduleRow;

describe('a weak word stops being weak once it has been answered right again', () => {
  it('is weak after two recent misses', () => {
    expect(isWeak(history([['2026-10-01', 'good'], ['2026-10-03', 'again'], ['2026-10-04', 'again']]))).toBe(true);
  });

  it('is no longer weak after two correct answers on later days', () => {
    const row = history([['2026-10-01', 'good'], ['2026-10-03', 'again'], ['2026-10-04', 'again'], ['2026-10-05', 'good'], ['2026-10-08', 'good']]);
    expect(row.stats.recent).toBe('sffss');
    expect(isWeak(row)).toBe(false);
  });

  it('stays weak after a single correct answer following two misses', () => {
    expect(isWeak(history([['2026-10-01', 'good'], ['2026-10-03', 'again'], ['2026-10-04', 'again'], ['2026-10-05', 'good']]))).toBe(true);
  });

  it('is weak again when a miss follows the recovery', () => {
    expect(isWeak(history([['2026-10-01', 'again'], ['2026-10-02', 'again'], ['2026-10-03', 'good'], ['2026-10-05', 'good'], ['2026-10-09', 'again']]))).toBe(true);
  });
});

describe('"needs another approach" does not outlive a recovery', () => {
  const limits = { misses: 4, lapses: 2 };
  const lapsed = [['2026-10-01', 'good'], ['2026-10-03', 'good'], ['2026-10-10', 'again'], ['2026-10-11', 'good'], ['2026-10-20', 'again']] as [string, Rating][];

  it('is flagged by lapses while the word is still failing', () => {
    expect(needsAnotherApproach(history(lapsed), limits)).toBe(true);
  });

  it('is cleared by two correct answers in a row, however many lapses it has had', () => {
    const row = history([...lapsed, ['2026-10-21', 'good'], ['2026-10-25', 'good']]);
    expect(row.fsrs.lapses).toBeGreaterThanOrEqual(limits.lapses);
    expect(needsAnotherApproach(row, limits)).toBe(false);
  });
});

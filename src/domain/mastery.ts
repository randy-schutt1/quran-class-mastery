import { diffDays, studyDateOf } from '@/lib/time';
import { meetsRetentionPolicy, type MasteryPolicy } from './scheduler';
import type { ScheduleRow } from './types';

// Visible learning stages. They describe evidence, not hope:
//  new            never shown
//  met            shown as a new word; not yet asked to recall, so nothing is known about memory
//  learning       recall started, no delayed unaided success yet
//  strengthening  at least one unaided success after a gap of a day or more
//  maintaining    the retention policy is met and the review is not badly late
//  refresh        was strengthening or better, then lapsed or went well overdue

export type Stage = 'new' | 'met' | 'learning' | 'strengthening' | 'maintaining' | 'refresh';

export const STAGE_LABEL: Record<Stage, string> = {
  new: 'New',
  met: 'Met',
  learning: 'Learning',
  strengthening: 'Strengthening',
  maintaining: 'Maintaining',
  refresh: 'Needs refresh',
};

export const STAGE_HELP: Record<Stage, string> = {
  new: 'Not met yet.',
  met: 'Shown to you as a new word. Not yet asked to recall, so nothing is known about whether it is remembered.',
  learning: 'Recall started. Not yet recalled unaided after a day or more.',
  strengthening: 'Recalled unaided after at least a day. Still building spacing.',
  maintaining: 'Recalled unaided on several separate days with a long latest gap.',
  refresh: 'Was holding, then missed or left well past its review date.',
};

/** Days past due on the study calendar (0 if not yet due). */
export function overdueDays(row: ScheduleRow, now: Date, tz: string): number {
  if (new Date(row.due).getTime() > now.getTime()) return 0;
  return Math.max(0, diffDays(studyDateOf(row.due, tz), studyDateOf(now, tz)));
}

export function isBadlyOverdue(row: ScheduleRow, now: Date, tz: string): boolean {
  const late = overdueDays(row, now, tz);
  return late > Math.max(2, Math.ceil(row.fsrs.scheduled_days * 0.5));
}

/**
 * `met`: the word has been shown as new. It only matters for a word with no
 * recall answer yet, which is then "met" rather than "new". A word with a
 * recall answer has been met whatever is passed.
 */
export function stageOf(row: ScheduleRow | undefined, now: Date, tz: string, policy: MasteryPolicy, met = false): Stage {
  if (!row || row.stats.attempts === 0) return met ? 'met' : 'new';
  const s = row.stats;
  const hadDelayedSuccess = s.delayedCorrect >= 1;
  if (hadDelayedSuccess && (s.lastResult !== 'success' || isBadlyOverdue(row, now, tz))) return 'refresh';
  if (meetsRetentionPolicy(s, policy)) return 'maintaining';
  if (hadDelayedSuccess) return 'strengthening';
  return 'learning';
}

export interface StageCounts {
  new: number;
  met: number;
  learning: number;
  strengthening: number;
  maintaining: number;
  refresh: number;
}

export const emptyStageCounts = (): StageCounts => ({ new: 0, met: 0, learning: 0, strengthening: 0, maintaining: 0, refresh: 0 });

/**
 * A card is weak when its recent record shows repeated misses and it has not
 * since been answered right twice running. The misses stay in the window of
 * four for three more answers, so without the second condition a word kept
 * being pulled in as "weak" well after it had been recovered.
 */
export function isWeak(row: ScheduleRow): boolean {
  const recent = row.stats.recent.slice(-4);
  const misses = [...recent].filter((c) => c !== 's').length;
  return row.stats.attempts >= 2 && misses >= 2 && !recent.endsWith('ss');
}

/**
 * A word that keeps being missed however often it returns. More of the same
 * drill is not the answer: it is flagged so the learner can look at it another
 * way, and it no longer holds a Path step back. It is still reviewed.
 */
export function needsAnotherApproach(row: ScheduleRow | undefined, limits: { misses: number; lapses: number }): boolean {
  if (!row) return false;
  // Lapses are for life; a word answered right twice running since its last miss is no longer one that keeps failing.
  if (row.stats.recent.endsWith('ss')) return false;
  return (row.stats.recent.match(/[fh]/g) ?? []).length >= limits.misses || row.fsrs.lapses >= limits.lapses;
}

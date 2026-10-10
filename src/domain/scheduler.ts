import { createEmptyCard, fsrs, generatorParameters, Rating as FsrsRating, type Card, type FSRS } from 'ts-fsrs';
import { diffDays } from '@/lib/time';
import type { CardStats, EventRow, FsrsState, Rating, ScheduleRow, Skill } from './types';

// The one scheduler. FSRS-6 through the pinned ts-fsrs library, with fuzz off
// so that replaying the same events always rebuilds the same schedule.
// A schedule predicts when to review; it is not a measurement of recall.

export const ALGORITHM = 'FSRS-6 (ts-fsrs 5.4.2)';
export const DEFAULT_RETENTION = 0.9;
export const MIN_RETENTION = 0.8;
export const MAX_RETENTION = 0.95;

const engines = new Map<number, FSRS>();

function engine(retention: number): FSRS {
  const r = Math.min(MAX_RETENTION, Math.max(MIN_RETENTION, Math.round(retention * 100) / 100));
  let f = engines.get(r);
  if (!f) {
    f = fsrs(generatorParameters({ request_retention: r, enable_fuzz: false, enable_short_term: true }));
    engines.set(r, f);
  }
  return f;
}

const RATING: Record<Rating, FsrsRating.Again | FsrsRating.Hard | FsrsRating.Good | FsrsRating.Easy> = {
  again: FsrsRating.Again,
  hard: FsrsRating.Hard,
  good: FsrsRating.Good,
  easy: FsrsRating.Easy,
};

function toCard(state: FsrsState): Card {
  return {
    ...state,
    due: new Date(state.due),
    last_review: state.last_review ? new Date(state.last_review) : undefined,
  } as Card;
}

function fromCard(card: Card): FsrsState {
  return {
    due: card.due.toISOString(),
    stability: card.stability,
    difficulty: card.difficulty,
    elapsed_days: card.elapsed_days,
    scheduled_days: card.scheduled_days,
    reps: card.reps,
    lapses: card.lapses,
    learning_steps: card.learning_steps,
    state: card.state as number,
    last_review: card.last_review ? new Date(card.last_review).toISOString() : undefined,
  };
}

export const EMPTY_STATS: CardStats = {
  attempts: 0,
  unaidedCorrect: 0,
  delayedAttempts: 0,
  delayedCorrect: 0,
  successDates: [],
  lastSuccessGapDays: null,
  lastAttemptAt: null,
  lastAttemptDate: null,
  lastResult: null,
  recent: '',
  milestoneAt: null,
};

export interface MasteryPolicy {
  minDays: number;
  minGapDays: number;
}

export interface AttemptForSchedule {
  eventId: string;
  cardId: string;
  vocabId: string;
  skill: Skill;
  rating: Rating;
  at: string;
  studyDate: string;
  retention: number;
  unaided: boolean;
  /** Correct, but only after a hint. Carries the Again rating. */
  assisted: boolean;
  /** Same card already attempted in this session, or answer shown just before. */
  leaked: boolean;
}

export function gapDaysSince(prev: ScheduleRow | null, studyDate: string): number | null {
  if (!prev?.stats.lastAttemptDate) return null;
  return Math.max(0, diffDays(prev.stats.lastAttemptDate, studyDate));
}

/**
 * Pure transition: previous schedule + one scored attempt -> next schedule.
 * Evidence counters are kept apart from the FSRS memory state so that mastery
 * is judged from what actually happened, not from a predicted interval.
 */
export function applyAttempt(prev: ScheduleRow | null, a: AttemptForSchedule, policy: MasteryPolicy): ScheduleRow {
  const at = new Date(a.at);
  const card = prev ? toCard(prev.fsrs) : createEmptyCard(at);
  const next = engine(a.retention).next(card, at, RATING[a.rating]).card;

  const stats: CardStats = prev ? { ...prev.stats, successDates: [...prev.stats.successDates] } : { ...EMPTY_STATS, successDates: [] };
  const gap = gapDaysSince(prev, a.studyDate);
  const delayed = gap !== null && gap >= 1 && !a.leaked;
  const eligibleSuccess = a.unaided && !a.leaked && a.rating !== 'again';

  stats.attempts += 1;
  if (a.unaided && a.rating !== 'again') stats.unaidedCorrect += 1;
  if (delayed) {
    stats.delayedAttempts += 1;
    if (eligibleSuccess) stats.delayedCorrect += 1;
  }
  if (eligibleSuccess) {
    if (!stats.successDates.includes(a.studyDate)) stats.successDates.push(a.studyDate);
    stats.lastSuccessGapDays = gap;
  }
  // A hinted answer is "assisted" and a wrong or revealed one is a failure.
  // Both carry the Again rating and neither is an unaided success.
  const result: 's' | 'h' | 'f' = a.rating !== 'again' ? 's' : a.assisted ? 'h' : 'f';
  stats.lastResult = result === 's' ? 'success' : result === 'h' ? 'assisted' : 'fail';
  stats.recent = (stats.recent + result).slice(-8);
  stats.lastAttemptAt = a.at;
  stats.lastAttemptDate = a.studyDate;
  if (!stats.milestoneAt && meetsRetentionPolicy(stats, policy)) stats.milestoneAt = a.at;

  return {
    cardId: a.cardId,
    vocabId: a.vocabId,
    skill: a.skill,
    algorithm: ALGORITHM,
    retention: a.retention,
    due: next.due.toISOString(),
    fsrs: fromCard(next),
    introducedAt: prev?.introducedAt ?? a.at,
    lastEventId: a.eventId,
    stats,
    revision: (prev?.revision ?? 0) + 1,
  };
}

/**
 * App policy for a retention milestone: unaided successes on at least
 * `minDays` separate study days, the latest coming at least `minGapDays`
 * after the attempt before it. Immediate repeats can never satisfy it.
 */
export function meetsRetentionPolicy(stats: CardStats, policy: MasteryPolicy): boolean {
  return stats.successDates.length >= policy.minDays && (stats.lastSuccessGapDays ?? 0) >= policy.minGapDays && stats.lastResult === 'success';
}

export const eventLeaked = (e: Pick<EventRow, 'repeatInSession' | 'afterTeach'>): boolean => e.repeatInSession || e.afterTeach;

/** Rebuild every schedule from immutable events. Order: time, then id. */
export function rebuildSchedules(events: EventRow[], policy: MasteryPolicy): Map<string, ScheduleRow> {
  const out = new Map<string, ScheduleRow>();
  const ordered = events
    .filter((e) => e.scored && e.rating)
    .sort((a, b) => (a.happenedAt === b.happenedAt ? a.id.localeCompare(b.id) : a.happenedAt.localeCompare(b.happenedAt)));
  // One schedule-moving attempt per card per study day, for answers saved
  // under that rule (rules: 2). Two devices can each save a "first" answer for
  // the same card on the same day before they sync; replaying keeps the
  // earlier one, and one later miss. Answers from before the rule all apply,
  // exactly as they did when they were saved.
  const day = new Map<string, { moved: boolean; missed: boolean }>();
  for (const e of ordered) {
    const key = `${e.cardId}|${e.studyDate}`;
    const seen = day.get(key) ?? { moved: false, missed: false };
    const miss = e.rating === 'again';
    if (e.rules === 2 && seen.moved && !(miss && !seen.missed)) continue;
    day.set(key, { moved: true, missed: seen.missed || miss });
    out.set(
      e.cardId,
      applyAttempt(
        out.get(e.cardId) ?? null,
        { eventId: e.id, cardId: e.cardId, vocabId: e.vocabId, skill: e.skill, rating: e.rating as Rating, at: e.happenedAt, studyDate: e.studyDate, retention: e.retention, unaided: e.unaided, assisted: e.outcome === 'correct' && !e.unaided, leaked: eventLeaked(e) },
        policy,
      ),
    );
  }
  return out;
}

/** Scheduler's own estimate of recall probability now (a prediction, labelled as such in the UI). */
export function predictedRecall(row: ScheduleRow, now: Date): number | null {
  if (row.fsrs.state === 0 || !row.fsrs.last_review) return null;
  const r = engine(row.retention).get_retrievability(toCard(row.fsrs), now, false);
  return typeof r === 'number' ? r : null;
}

export function isDue(row: ScheduleRow, now: Date): boolean {
  return new Date(row.due).getTime() <= now.getTime();
}

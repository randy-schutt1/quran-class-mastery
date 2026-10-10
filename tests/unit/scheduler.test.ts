import { describe, expect, it } from 'vitest';
import { stageOf } from '@/domain/mastery';
import { ALGORITHM, applyAttempt, meetsRetentionPolicy, predictedRecall, rebuildSchedules, type AttemptForSchedule } from '@/domain/scheduler';
import type { EventRow, Rating, ScheduleRow } from '@/domain/types';
import { computeStreaks, isPlannedDay, summarizeWeek } from '@/domain/streaks';
import { totalXp, XP, xpForEvents } from '@/domain/xp';
import { studyDateOf } from '@/lib/time';
import { at, testPlan, TZ } from './fixtures';

const POLICY = { minDays: 3, minGapDays: 7 };

let seq = 0;
function attempt(date: string, rating: Rating, over: Partial<AttemptForSchedule> = {}, time = '12:00:00'): AttemptForSchedule {
  seq += 1;
  const when = at(date, time);
  return { eventId: `e${seq}`, cardId: 'w1|recall', vocabId: 'w1', skill: 'recall', rating, at: when.toISOString(), studyDate: studyDateOf(when, TZ), retention: 0.9, unaided: rating !== 'again', assisted: false, leaked: false, ...over };
}

function run(steps: AttemptForSchedule[]): ScheduleRow {
  let row: ScheduleRow | null = null;
  for (const s of steps) row = applyAttempt(row, s, POLICY);
  return row as ScheduleRow;
}

describe('FSRS scheduling through the pinned library', () => {
  it('names the algorithm it actually uses', () => {
    expect(ALGORITHM).toContain('FSRS-6');
    expect(ALGORITHM).toContain('ts-fsrs 5.4.2');
  });

  it('is deterministic: the same attempts always give the same schedule', () => {
    const steps = () => [attempt('2026-10-01', 'good'), attempt('2026-10-01', 'good', {}, '12:10:00'), attempt('2026-10-05', 'good'), attempt('2026-10-17', 'again', { unaided: false }), attempt('2026-10-17', 'good', {}, '12:10:00')];
    seq = 0;
    const a = run(steps());
    seq = 0;
    const b = run(steps());
    expect(a).toEqual(b);
  });

  it('follows the library’s learning steps and grows intervals on success', () => {
    const first = run([attempt('2026-10-01', 'good')]);
    expect(first.fsrs.state).toBe(1); // Learning
    expect(new Date(first.due).getTime() - at('2026-10-01').getTime()).toBe(10 * 60_000);

    const graduated = applyAttempt(first, attempt('2026-10-01', 'good', {}, '12:10:00'), POLICY);
    expect(graduated.fsrs.state).toBe(2); // Review
    expect(graduated.fsrs.scheduled_days).toBe(2);

    const later = applyAttempt(graduated, attempt('2026-10-05', 'good'), POLICY);
    expect(later.fsrs.scheduled_days).toBeGreaterThan(graduated.fsrs.scheduled_days);
    expect(later.fsrs.stability).toBeGreaterThan(graduated.fsrs.stability);
  });

  it('orders next intervals Again < Hard < Good < Easy for the same card', () => {
    const base = run([attempt('2026-10-01', 'good'), attempt('2026-10-01', 'good', {}, '12:10:00'), attempt('2026-10-05', 'good')]);
    const due = (r: Rating) => new Date(applyAttempt(base, attempt('2026-10-21', r, { unaided: r !== 'again' }), POLICY).due).getTime();
    expect(due('again')).toBeLessThan(due('hard'));
    expect(due('hard')).toBeLessThan(due('good'));
    expect(due('good')).toBeLessThan(due('easy'));
  });

  it('a lapse shortens the schedule, counts a lapse and lowers stability', () => {
    const base = run([attempt('2026-10-01', 'good'), attempt('2026-10-01', 'good', {}, '12:10:00'), attempt('2026-10-05', 'good')]);
    const lapsed = applyAttempt(base, attempt('2026-10-21', 'again', { unaided: false }), POLICY);
    expect(lapsed.fsrs.lapses).toBe(base.fsrs.lapses + 1);
    expect(lapsed.fsrs.stability).toBeLessThan(base.fsrs.stability);
    expect(lapsed.fsrs.state).toBe(3); // Relearning
    expect(lapsed.stats.lastResult).toBe('fail');
  });

  it('a higher retention target schedules the same history sooner', () => {
    const steps = (retention: number) => [attempt('2026-10-01', 'good', { retention }), attempt('2026-10-01', 'good', { retention }, '12:10:00'), attempt('2026-10-05', 'good', { retention })];
    expect(new Date(run(steps(0.95)).due).getTime()).toBeLessThan(new Date(run(steps(0.85)).due).getTime());
  });

  it('reports a recall prediction only for cards with review history', () => {
    const row = run([attempt('2026-10-01', 'good'), attempt('2026-10-01', 'good', {}, '12:10:00')]);
    const soon = predictedRecall(row, at('2026-10-02')) as number;
    const late = predictedRecall(row, at('2026-10-20')) as number;
    expect(soon).toBeGreaterThan(late);
    expect(late).toBeGreaterThan(0);
    expect(soon).toBeLessThanOrEqual(1);
  });
});

describe('mastery evidence', () => {
  it('never reaches the retention milestone from immediate repeats', () => {
    // Twenty perfect answers in a row on one day.
    const steps = Array.from({ length: 20 }, (_, i) => attempt('2026-10-01', 'easy', { leaked: i > 0 }, `12:${String(i).padStart(2, '0')}:00`));
    const row = run(steps);
    expect(row.stats.successDates).toEqual(['2026-10-01']);
    expect(row.stats.delayedCorrect).toBe(0);
    expect(meetsRetentionPolicy(row.stats, POLICY)).toBe(false);
    expect(row.stats.milestoneAt).toBeNull();
    expect(stageOf(row, at('2026-10-01', '13:00:00'), TZ, POLICY)).toBe('learning');
  });

  it('does not count a same-session repeat on a later day as delayed evidence', () => {
    const row = run([attempt('2026-10-01', 'good'), attempt('2026-10-03', 'again', { unaided: false }), attempt('2026-10-03', 'good', { leaked: true }, '12:05:00')]);
    expect(row.stats.delayedAttempts).toBe(1);
    expect(row.stats.delayedCorrect).toBe(0);
    expect(row.stats.successDates).toEqual(['2026-10-01']);
  });

  it('needs unaided successes on three separate days with a latest gap of seven days', () => {
    const twoDays = run([attempt('2026-10-01', 'good'), attempt('2026-10-02', 'good'), attempt('2026-10-12', 'good')]);
    expect(twoDays.stats.successDates.length).toBe(3);
    expect(twoDays.stats.lastSuccessGapDays).toBe(10);
    expect(meetsRetentionPolicy(twoDays.stats, POLICY)).toBe(true);
    expect(twoDays.stats.milestoneAt).toBe(at('2026-10-12').toISOString());

    const shortGap = run([attempt('2026-10-01', 'good'), attempt('2026-10-02', 'good'), attempt('2026-10-06', 'good')]);
    expect(meetsRetentionPolicy(shortGap.stats, POLICY)).toBe(false);
    expect(stageOf(shortGap, at('2026-10-06', '13:00:00'), TZ, POLICY)).toBe('strengthening');
  });

  it('does not count hinted answers as unaided successes', () => {
    const row = run([attempt('2026-10-01', 'good'), attempt('2026-10-03', 'again', { unaided: false, assisted: true }), attempt('2026-10-13', 'again', { unaided: false, assisted: true })]);
    expect(row.stats.successDates).toEqual(['2026-10-01']);
    expect(row.stats.delayedAttempts).toBe(2);
    expect(row.stats.delayedCorrect).toBe(0);
    expect(row.stats.recent).toBe('shh');
    expect(row.stats.lastResult).toBe('assisted');
  });

  it('a lapse moves the skill to refresh without erasing the milestone or history', () => {
    const held = run([attempt('2026-10-01', 'good'), attempt('2026-10-02', 'good'), attempt('2026-10-12', 'good')]);
    expect(stageOf(held, at('2026-10-12', '13:00:00'), TZ, POLICY)).toBe('maintaining');
    const lapsed = applyAttempt(held, attempt('2026-11-20', 'again', { unaided: false }), POLICY);
    expect(stageOf(lapsed, at('2026-11-20', '13:00:00'), TZ, POLICY)).toBe('refresh');
    expect(lapsed.stats.milestoneAt).toBe(held.stats.milestoneAt);
    expect(lapsed.stats.successDates).toEqual(held.stats.successDates);
  });

  it('marks a held word as needing refresh when it is left well past its review date', () => {
    const held = run([attempt('2026-10-01', 'good'), attempt('2026-10-02', 'good'), attempt('2026-10-12', 'good')]);
    const farFuture = new Date(new Date(held.due).getTime() + 200 * 86_400_000);
    expect(stageOf(held, farFuture, TZ, POLICY)).toBe('refresh');
  });

  it('rebuilds identical schedules from the event log, whatever order the events arrive in', () => {
    const events: EventRow[] = [];
    let row: ScheduleRow | null = null;
    const push = (date: string, rating: Rating, time = '12:00:00', repeat = false) => {
      const a = attempt(date, rating, { unaided: rating !== 'again', leaked: repeat }, time);
      row = applyAttempt(row, a, POLICY);
      events.push({ id: a.eventId, commandId: `c-${a.eventId}`, sessionId: null, cardId: a.cardId, vocabId: a.vocabId, skill: 'recall', taskType: 'flashcard', outcome: rating === 'again' ? 'incorrect' : 'correct', rating, hintCount: 0, revealed: false, unaided: a.unaided, scored: true, repeatInSession: repeat, afterTeach: false, manualOverride: false, exam: false, exampleId: null, response: null, confidence: null, startedAt: a.at, happenedAt: a.at, studyDate: a.studyDate, timezone: TZ, activeMs: 5000, activeByDate: { [a.studyDate]: 5000 }, gapDays: null, contentRev: 1, retention: 0.9 });
    };
    push('2026-10-01', 'good');
    push('2026-10-03', 'again');
    push('2026-10-03', 'good', '12:10:00', true);
    push('2026-10-06', 'hard');
    push('2026-10-20', 'good');
    const rebuilt = rebuildSchedules([...events].reverse(), POLICY).get('w1|recall');
    expect(rebuilt).toEqual(row);
  });
});

describe('streaks', () => {
  const everyDay = [testPlan()];
  const weekdaysOnly = [testPlan({ weekdays: [1, 2, 3, 4, 5] })];

  it('counts consecutive study days and does not break on a day still in progress', () => {
    const s = computeStreaks(['2026-10-06', '2026-10-07', '2026-10-08'], everyDay, '2026-10-09');
    expect(s.current).toBe(3);
    expect(s.todayDone).toBe(false);
    expect(computeStreaks(['2026-10-06', '2026-10-07', '2026-10-08', '2026-10-09'], everyDay, '2026-10-09').current).toBe(4);
  });

  it('ends the streak after a missed planned day but keeps the best', () => {
    const s = computeStreaks(['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-06'], everyDay, '2026-10-06');
    expect(s.current).toBe(1);
    expect(s.best).toBe(3);
    const gone = computeStreaks(['2026-10-01', '2026-10-02'], everyDay, '2026-10-06');
    expect(gone.current).toBe(0);
    expect(gone.missedSinceLast).toBe(3);
  });

  it('scheduled rest days neither break nor extend a planned-day streak', () => {
    // Thu 8, Fri 9, [Sat 10, Sun 11 rest], Mon 12.
    expect(isPlannedDay(weekdaysOnly, '2026-10-10')).toBe(false);
    const s = computeStreaks(['2026-10-08', '2026-10-09', '2026-10-12'], weekdaysOnly, '2026-10-12');
    expect(s.current).toBe(3);
    // Studying on a rest day still counts as a study day.
    expect(computeStreaks(['2026-10-08', '2026-10-09', '2026-10-10', '2026-10-12'], weekdaysOnly, '2026-10-12').current).toBe(4);
  });

  it('applies each plan only from its effective date, so plan edits do not rewrite earlier days', () => {
    const plans = [testPlan({ id: 'a', version: 1, effectiveDate: '2026-10-01' }), testPlan({ id: 'b', version: 2, effectiveDate: '2026-10-08', weekdays: [1, 2, 3, 4, 5] })];
    // Sat Oct 3 was a planned day under the old plan: missing it broke the streak then.
    const s = computeStreaks(['2026-10-01', '2026-10-02', '2026-10-05'], plans, '2026-10-05');
    expect(s.best).toBe(2);
    // Sat Oct 10 is a rest day under the new plan.
    expect(computeStreaks(['2026-10-09', '2026-10-12'], plans, '2026-10-12').current).toBe(2);
  });

  it('summarises a week with planned-day adherence so far', () => {
    const days = new Map(
      ['2026-10-05', '2026-10-06'].map((d) => [d, { studyDate: d, timezone: TZ, goalMinutes: 10, planVersion: 1, plannedDay: true, firstEventAt: '', activeMs: d === '2026-10-05' ? 600_000 : 120_000, teachMs: 0, attempts: 5, goalMetAt: d === '2026-10-05' ? 'x' : null }]),
    );
    const w = summarizeWeek(days, weekdaysOnly, '2026-10-08', '2026-10-08');
    expect(w.weekStart).toBe('2026-10-05');
    expect(w.studiedDays).toBe(2);
    expect(w.goalDays).toBe(1);
    expect(w.plannedDays).toBe(5);
    expect(w.adherence).toBe(2 / 4);
  });
});

describe('XP', () => {
  const ev = (id: string, over: Partial<EventRow>): EventRow =>
    ({ id, commandId: id, cardId: 'w1|recall', vocabId: 'w1', skill: 'recall', taskType: 'flashcard', outcome: 'correct', unaided: true, scored: true, repeatInSession: false, afterTeach: false, studyDate: '2026-10-09', happenedAt: `2026-10-09T12:00:${id.padStart(2, '0')}Z`, ...over }) as EventRow;

  it('caps points for immediate repeats of one card', () => {
    const events = [ev('1', {}), ...['2', '3', '4', '5', '6'].map((id) => ev(id, { repeatInSession: true }))];
    const xp = xpForEvents(events);
    expect(xp.get('1')).toBe(XP.unaidedRecall);
    expect([...xp.values()].reduce((a, b) => a + b, 0)).toBe(XP.unaidedRecall + XP.repeat * XP.repeatCapPerCardPerDay);
  });

  it('gives no points for viewing a word and fewer for assisted answers', () => {
    const xp = xpForEvents([ev('1', { taskType: 'teach', outcome: 'viewed', unaided: false, scored: false }), ev('2', { unaided: false }), ev('3', { taskType: 'recognition', scored: false })]);
    expect(xp.get('1')).toBe(0);
    expect(xp.get('2')).toBe(XP.assistedOrMissed);
    expect(xp.get('3')).toBe(XP.recognitionCorrect);
  });

  it('is a pure function of the log, so counting twice changes nothing', () => {
    const events = [ev('1', {}), ev('2', { cardId: 'w2|recall' })];
    const days = [{ goalMetAt: 'x' }, { goalMetAt: null }] as never[];
    expect(totalXp(events, days)).toEqual(totalXp(events, days));
    expect(totalXp(events, days).total).toBe(2 * XP.unaidedRecall + XP.dailyGoal);
  });
});

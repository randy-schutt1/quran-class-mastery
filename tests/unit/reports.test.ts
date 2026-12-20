import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { isVocabEligible, parsePack } from '@/domain/content';
import { FRESH_HOURS, recentlySeen, tierOf } from '@/domain/evidence';
import { itemShape } from '@/domain/formats';
import { stageOf } from '@/domain/mastery';
import { buildQuranIndex, corpusCoverage, heldSet, LINK_KIND, quranOverview, readAyah, startedSet, type LinksFile } from '@/domain/quran';
import { buildProgressReport, byExercise, delayedEvidence, exposureOf, learningMeasures, lessonProgress, recognitionAccuracy, splitTries, translatingFigures, tryCounts } from '@/domain/reports';
import { applyAttempt } from '@/domain/scheduler';
import { studyStart, summarizeWeek } from '@/domain/streaks';
import type { DayRow, EventRow, Format, PlanRow, ScheduleRow, SessionItem, SessionRow, VocabRow } from '@/domain/types';
import { saveGameAnswers } from '@/services/games';
import { firstDayDetail, refreshMilestones } from '@/services/plans';
import { policyOf, startSession, submitAnswer } from '@/services/study';
import type { AppDb } from '@/storage/db';
import { at, freshDb, testPlan, testSettings, TZ } from './fixtures';
import { COURSE_FILES } from '../../scripts/course-files.mjs';

// What the reports say, and what they are careful not to say. Synthetic words
// throughout; the last block counts the real text, and reads only numbers.

let db: AppDb;
let words: VocabRow[];
const POLICY = policyOf(testSettings());

beforeEach(async () => {
  ({ db } = await freshDb({ lessons: 3, wordsPerLesson: 6, withExamples: true }));
  words = await db.vocab.orderBy('courseOrder').toArray();
});

/** Answer every card of a session; `wrong` picks the cards to miss. */
async function play(items: SessionItem[], now: Date, wrong: (item: SessionItem, n: number) => boolean = () => false): Promise<SessionRow> {
  let s = await startSession({ kind: 'stage', title: 'T', exam: false, items, budgetMinutes: null, scope: null }, 'tab', now);
  let n = 0;
  while (s.status === 'active') {
    const item = s.items[s.position];
    const when = new Date(now.getTime() + (n + 1) * 20_000);
    const miss = wrong(item, n);
    s = (await submitAnswer({ commandId: `${s.id}:${item.key}`, sessionId: s.id, itemKey: item.key, expectedRevision: s.revision, tabId: 'tab', now: when, startedAt: new Date(when.getTime() - 5000), activeMs: 5000, outcome: item.taskType === 'teach' ? 'viewed' : miss ? 'incorrect' : 'correct', hintCount: 0, revealed: false, selfRating: 'good' })).session;
    n += 1;
  }
  return s;
}

/** The Meet stage of a four-word step, as the Path builds it: each word shown, then picked out from choices. */
function meet(ids: string[]): SessionItem[] {
  const base = { reason: 'step' as const, state: 'pending' as const, stage: 's1' as const, unitId: 'syn-l01#1', unitWords: ids };
  return [...ids.map((id, i) => ({ key: `t${i}`, ...itemShape(id, 'teach'), ...base })), ...ids.map((id, i) => ({ key: `c${i}`, ...itemShape(id, 'mc-meaning'), ...base, choices: ids }))];
}

async function reportAt(now: Date, met?: Set<string>) {
  const [vocab, schedules, events, days, plans, sessions] = await Promise.all([db.vocab.toArray(), db.schedules.toArray(), db.events.toArray(), db.days.toArray(), db.plans.toArray(), db.sessions.toArray()]);
  return buildProgressReport({ now, tz: TZ, policy: POLICY, vocab, schedules, events, days, plans, sessions, met });
}

const shownAsNew = async () => new Set((await db.events.toArray()).filter((e) => e.taskType === 'teach' && e.format !== 'notice').map((e) => e.vocabId));

describe('met is not recall started, and neither is remembered', () => {
  it('four words met and picked out, one of them wrongly at first: met 4, recall attempted 0, delayed 0, retained 0, everywhere', async () => {
    const ids = words.slice(0, 4).map((v) => v.id);
    // The first choice is missed. It comes back, is got right, and is confirmed once more: two right retries.
    await play(meet(ids), at('2026-10-11', '10:00:00'), (item) => item.taskType === 'recognition' && item.vocabId === ids[0] && !item.requeueOf);
    const events = await db.events.toArray();
    const met = await shownAsNew();

    // Nothing was recalled, so no schedule exists. None is made up from reading or choosing.
    expect(await db.schedules.count()).toBe(0);
    expect(met.size).toBe(4);

    const report = await reportAt(at('2026-10-11', '11:00:00'), met);
    expect(report.coverage).toMatchObject({ eligible: 18, met: 4, recallStarted: 0 });
    expect(report.stages).toMatchObject({ new: 14, met: 4, learning: 0, strengthening: 0, maintaining: 0, refresh: 0 });
    expect(report.delayedTested).toBe(0);
    expect(report.milestones).toEqual({ retention: 0, currentlyMaintaining: 0 });
    expect(report.recall.allTime.checked.attempts + report.recall.allTime.self.attempts + report.recall.allTime.corrected + report.recall.allTime.recent.attempts).toBe(0);

    // The lesson and the word say the same.
    const lesson = (await db.lessons.toArray()).find((l) => l.id === words[0].lessonId)!;
    expect(lessonProgress(lesson, words, new Map(), at('2026-10-11', '11:00:00'), TZ, POLICY, met)).toMatchObject({ eligible: 6, met: 4, recallStarted: 0, delayedTested: 0, maintaining: 0, covered: false });
    expect(stageOf(undefined, at('2026-10-11', '11:00:00'), TZ, POLICY, met.has(ids[0]))).toBe('met');
    expect(stageOf(undefined, at('2026-10-11', '11:00:00'), TZ, POLICY, met.has(words[5].id))).toBe('new');

    // The first day's milestone says what was done, and it was not recall.
    const [first] = await refreshMilestones({ today: '2026-10-11', now: at('2026-10-11', '11:00:00'), studyDates: ['2026-10-11'], plans: await db.plans.toArray(), introduced: 0, retentionCards: 0, coveredLessons: [], firstDelayedSuccess: false, recallAttempted: false });
    expect(first).toMatchObject({ id: 'start', title: 'First study day' });
    expect(first.detail).toBe(firstDayDetail(false));
    expect(first.detail).not.toMatch(/recall attempt/);
    expect(firstDayDetail(true)).toMatch(/first recall attempt/);

    // Four original choices, one missed, two right retries: first tries 3 of 4, repeats 2 of 2. The log itself is untouched.
    const chosen = events.filter((e) => e.taskType === 'recognition');
    expect(chosen.map((e) => e.outcome).sort()).toEqual(['correct', 'correct', 'correct', 'correct', 'correct', 'incorrect']);
    expect(chosen.every((e) => e.repeatInSession === false)).toBe(true);
    const line = byExercise(events).find((x) => x.format === 'mc-meaning')!;
    expect([line.first.correct, line.first.attempts, line.repeat.correct, line.repeat.attempts]).toEqual([3, 4, 2, 2]);
    expect(report.recognition.first).toMatchObject({ correct: 3, attempts: 4 });
    expect(report.recognition.repeat).toMatchObject({ correct: 2, attempts: 2 });
    expect(recognitionAccuracy(events, null)).toEqual(tryCounts(chosen));
    expect((await db.events.toArray()).map((e) => e.id).sort()).toEqual(events.map((e) => e.id).sort());
  });

  it('a word on a schedule counts as met with no introduction on record, and a held word counts nowhere', async () => {
    // Answered in a quiz, the old way: no card ever showed it as new.
    await play([{ key: 'a', ...itemShape(words[0].id, 'typed-meaning'), reason: 'quiz', state: 'pending' }], at('2026-10-10', '10:00:00'));
    // Shown as new, then held back for review by the owner.
    await play([{ key: 't', ...itemShape(words[1].id, 'teach'), reason: 'new', state: 'pending' }], at('2026-10-10', '11:00:00'));
    await db.vocab.update(words[1].id, { status: 'needs-review' });
    const report = await reportAt(at('2026-10-10', '12:00:00'), await shownAsNew());
    expect(report.coverage).toMatchObject({ eligible: 17, met: 1, recallStarted: 1, quarantined: 1 });
    expect(report.stages.met).toBe(0);
    expect(report.stages.learning).toBe(1);
  });

  it('a card with several words on it is counted once for each word, and a planned second ask is a repeat', () => {
    const ev = (id: string, vocabId: string, format: Format, outcome: EventRow['outcome'], minute: number, sessionId: string | null = 's1'): EventRow =>
      ({ id, commandId: id, sessionId, vocabId, cardId: `${vocabId}|recall`, skill: 'recall', taskType: itemShape(vocabId, format).taskType, format, outcome, repeatInSession: false, afterTeach: false, scored: false, unaided: outcome === 'correct', manualOverride: false, happenedAt: `2026-10-11T10:${String(minute).padStart(2, '0')}:00.000Z`, studyDate: '2026-10-11', timezone: TZ }) as EventRow;
    const events = [
      // One matching board of three pairs: three answers, one slipped.
      ev('m1', 'a', 'match', 'correct', 1), ev('m2', 'b', 'match', 'incorrect', 1), ev('m3', 'c', 'match', 'correct', 1),
      // The same board again later in the session.
      ev('m4', 'a', 'match', 'correct', 9), ev('m5', 'b', 'match', 'correct', 9), ev('m6', 'c', 'match', 'correct', 9),
      // Another session: first tries again.
      ev('m7', 'a', 'match', 'correct', 20, 's2'),
      // No session at all (the first development build): its own first try.
      ev('m8', 'a', 'match', 'correct', 30, null), ev('m9', 'a', 'match', 'incorrect', 31, null),
    ];
    const { first, repeat } = splitTries(events);
    expect(first.map((e) => e.id)).toEqual(['m1', 'm2', 'm3', 'm7', 'm8', 'm9']);
    expect(repeat.map((e) => e.id)).toEqual(['m4', 'm5', 'm6']);
    expect(byExercise(events)[0]).toMatchObject({ format: 'match', first: { correct: 4, attempts: 6 }, repeat: { correct: 3, attempts: 3 } });
  });

  it('a card that came back is a repeat even when every answer carries the same time', () => {
    // A clock that does not move, as in a test, or two answers inside one millisecond: time cannot order them.
    const ev = (id: string, commandId: string, vocabId: string, outcome: EventRow['outcome'], more: Partial<EventRow> = {}): EventRow =>
      ({ id, commandId, sessionId: 's1', vocabId, cardId: `${vocabId}|recall`, skill: 'recall', taskType: 'recognition', format: 'mc-meaning', outcome, repeatInSession: false, afterTeach: false, scored: false, unaided: outcome === 'correct', manualOverride: false, happenedAt: '2026-10-11T15:00:00.000Z', studyDate: '2026-10-11', timezone: TZ, ...more }) as EventRow;
    // Ids are random, so they are given here in an order that would mislead if they were used.
    const events = [
      ev('a9', 's1:i4r2', 'w1', 'correct', { returned: 'confirm' }),
      ev('a1', 's1:i4r1', 'w1', 'correct'),
      ev('a5', 's1:i4', 'w1', 'incorrect'),
      ev('a2', 's1:i5', 'w2', 'correct'),
      ev('a3', 's1:i6', 'w3', 'correct'),
      ev('a4', 's1:i7', 'w4', 'correct'),
      // Two words on one board that came back: each is a repeat.
      ev('a0', 's1:i8r1', 'w2', 'correct', { format: 'match' }),
      ev('a8', 's1:i8r1#w3', 'w3', 'correct', { format: 'match' }),
    ];
    const { first, repeat } = splitTries(events);
    expect(first.map((e) => e.commandId)).toEqual(['s1:i4', 's1:i5', 's1:i6', 's1:i7']);
    expect(repeat.map((e) => e.commandId).sort()).toEqual(['s1:i4r1', 's1:i4r2', 's1:i8r1', 's1:i8r1#w3']);
    const line = byExercise(events).find((x) => x.format === 'mc-meaning')!;
    expect([line.first.correct, line.first.attempts, line.repeat.correct, line.repeat.attempts]).toEqual([3, 4, 2, 2]);
  });
});

describe('days before the learner started are not missed and not planned', () => {
  const day = (studyDate: string, over: Partial<DayRow> = {}): DayRow => ({ studyDate, timezone: TZ, goalMinutes: 10, planVersion: 1, plannedDay: true, firstEventAt: '', activeMs: 60_000, teachMs: 0, attempts: 3, goalMetAt: null, ...over });
  const weekOf = (plans: PlanRow[], days: DayRow[], today: string) => summarizeWeek(new Map(days.map((d) => [d.studyDate, d])), plans, today, today);

  it('a profile started on a Sunday has no earlier days against it', async () => {
    // 2026-10-11 is a Sunday. The plan begins that day; nothing has been studied.
    const plans = [testPlan({ effectiveDate: '2026-10-11' })];
    expect(studyStart(plans, [])).toBe('2026-10-11');
    const week = weekOf(plans, [], '2026-10-11');
    expect(week.days.map((d) => [d.date, d.beforeStart, d.planned])).toEqual([
      ['2026-10-05', true, false], ['2026-10-06', true, false], ['2026-10-07', true, false], ['2026-10-08', true, false], ['2026-10-09', true, false], ['2026-10-10', true, false], ['2026-10-11', false, true],
    ]);
    expect(week.plannedDays).toBe(1);
    expect(week.studiedDays).toBe(0);
    // One planned day so far, today, not yet studied: nothing earlier is in the count.
    expect(week.adherence).toBe(0);

    await db.plans.clear();
    await db.plans.put(plans[0]);
    const report = await reportAt(at('2026-10-11', '09:00:00'));
    expect(report.goalDays30).toEqual({ met: 0, studied: 0, planned: 1, from: '2026-10-11', days: 1, sinceStart: true });
    expect(report.week.plannedDays).toBe(1);
    expect(report.streak).toMatchObject({ current: 0, best: 0, missedSinceLast: 0 });
  });

  it('history brought in from before the plan moves the start back, and none of it is dropped', () => {
    // A new device: its own plan begins today, but the profile's answers and first plan are older.
    const plans = [testPlan({ id: 'old', version: 1, effectiveDate: '2026-09-20' }), testPlan({ id: 'here', version: 1, effectiveDate: '2026-10-11', createdAt: '2026-10-11T12:00:00.000Z' })];
    const days = [day('2026-09-14'), day('2026-10-06'), day('2026-10-08', { goalMetAt: 'x' })];
    expect(studyStart(plans, days)).toBe('2026-09-14');
    const week = weekOf(plans, days, '2026-10-11');
    expect(week.days.every((d) => !d.beforeStart)).toBe(true);
    expect(week.studiedDays).toBe(2);
    expect(week.goalDays).toBe(1);
    expect(week.plannedDays).toBe(7);
    expect(week.adherence).toBeCloseTo(2 / 7);
  });

  it('rest days stay rest days, a plan change does not move the start, and the last 30 days are capped at the start', async () => {
    // Weekdays only, from Wednesday the 7th. Changed on the 9th to every day.
    const plans = [testPlan({ id: 'p1', version: 1, effectiveDate: '2026-10-07', weekdays: [1, 2, 3, 4, 5] }), testPlan({ id: 'p2', version: 2, effectiveDate: '2026-10-09', createdAt: '2026-10-09T12:00:00.000Z' })];
    expect(studyStart(plans, [])).toBe('2026-10-07');
    const week = weekOf(plans, [day('2026-10-08')], '2026-10-11');
    expect(week.days.map((d) => `${d.date.slice(8)}${d.beforeStart ? ' before' : d.planned ? ' planned' : ' rest'}${d.studied ? ' studied' : ''}`)).toEqual(['05 before', '06 before', '07 planned', '08 planned studied', '09 planned', '10 planned', '11 planned']);
    await db.plans.clear();
    await db.plans.bulkPut(plans);
    await db.days.put(day('2026-10-08'));
    const report = await reportAt(at('2026-10-11', '09:00:00'));
    expect(report.goalDays30).toMatchObject({ planned: 5, studied: 1, from: '2026-10-07', days: 5, sinceStart: true });

    // An older start: the window is the plain last 30 days again, and a weekend before the change is still rest.
    await db.plans.put(testPlan({ id: 'p0', version: 0, effectiveDate: '2026-08-01', weekdays: [1, 2, 3, 4, 5] }));
    const older = await reportAt(at('2026-10-11', '09:00:00'));
    expect(older.goalDays30).toMatchObject({ from: '2026-09-12', days: 30, sinceStart: false });
    expect(older.goalDays30.planned).toBeLessThan(30);
  });

  it('the week is seven calendar days whatever the clock does, and the boundary is exact', () => {
    // In New York the clocks go back on Sunday 1 November 2026: that day is 25 hours long.
    const plans = [testPlan({ effectiveDate: '2026-10-29' })];
    const week = weekOf(plans, [], '2026-11-01');
    expect(week.days.map((d) => d.date)).toEqual(['2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01']);
    expect(week.days.map((d) => d.beforeStart)).toEqual([true, true, true, false, false, false, false]);
    // And forward on Sunday 8 March 2026: 23 hours.
    const spring = weekOf([testPlan({ effectiveDate: '2026-03-08' })], [], '2026-03-08');
    expect(spring.days.map((d) => d.beforeStart)).toEqual([true, true, true, true, true, true, false]);
    // A learner in another timezone: study dates are plain dates, compared as dates.
    expect(studyStart([testPlan({ effectiveDate: '2026-10-12' })], [day('2026-10-11', { timezone: 'Asia/Karachi' })])).toBe('2026-10-11');
  });
});

describe('who says an answer was right, and how long the word had been out of sight', () => {
  let n = 0;
  const ev = (vocabId: string, format: Format, whenIso: string, over: Partial<EventRow> = {}): EventRow => {
    n += 1;
    const shape = itemShape(vocabId, format);
    const scoring = shape.taskType !== 'recognition' && shape.taskType !== 'teach';
    return { id: `e${n}`, commandId: `e${n}`, sessionId: `s-${whenIso.slice(0, 13)}`, ...shape, outcome: 'correct', rating: scoring ? 'good' : null, hintCount: 0, revealed: false, unaided: true, scored: scoring, repeatInSession: false, afterTeach: false, manualOverride: false, exam: false, exampleId: null, response: null, confidence: null, startedAt: whenIso, happenedAt: whenIso, studyDate: new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(whenIso)), timezone: TZ, activeMs: 5000, activeByDate: {}, gapDays: scoring ? 1 : null, contentRev: 1, retention: 0.9, guard: 1, ...over } as EventRow;
  };
  // Noon in New York is 16:00 UTC in October.
  const d = (date: string, time = '16:00:00') => `${date}T${time}.000Z`;

  it('each kind of exercise has one tier, and a correction is a tier of its own', () => {
    expect(tierOf(ev('w', 'typed-meaning', d('2026-10-02')))).toBe('checked');
    expect(tierOf(ev('w', 'typed-arabic', d('2026-10-02')))).toBe('checked');
    expect(tierOf(ev('w', 'context-typed', d('2026-10-02')))).toBe('checked');
    expect(tierOf(ev('w', 'flash-meaning', d('2026-10-02')))).toBe('self');
    expect(tierOf(ev('w', 'say-arabic', d('2026-10-02')))).toBe('self');
    expect(tierOf(ev('w', 'context-meaning', d('2026-10-02')))).toBe('self');
    expect(tierOf(ev('w', 'typed-meaning', d('2026-10-02'), { manualOverride: true }))).toBe('corrected');
    // An answer from before formats were recorded is read from its task type.
    expect(tierOf({ taskType: 'flashcard', manualOverride: false })).toBe('self');
    expect(tierOf({ taskType: 'typed', manualOverride: false })).toBe('checked');
  });

  it('checked, self-marked and corrected answers are counted apart, and a miss stays in', () => {
    const events = [
      ev('a', 'typed-meaning', d('2026-10-01'), { gapDays: null }), ev('b', 'typed-meaning', d('2026-10-01'), { gapDays: null }), ev('c', 'typed-meaning', d('2026-10-01'), { gapDays: null }), ev('f', 'flash-meaning', d('2026-10-01'), { gapDays: null }),
      ev('a', 'typed-meaning', d('2026-10-03')),
      ev('b', 'typed-meaning', d('2026-10-03'), { outcome: 'incorrect', unaided: false, rating: 'again' }),
      ev('c', 'typed-meaning', d('2026-10-03'), { manualOverride: true }),
      ev('f', 'flash-meaning', d('2026-10-03')),
    ];
    const got = delayedEvidence(events, 'recall', null);
    expect(got.checked).toMatchObject({ correct: 1, attempts: 2 });
    expect(got.self).toMatchObject({ correct: 1, attempts: 1 });
    expect(got.corrected).toBe(1);
    expect(got.recent.attempts).toBe(0);
    // Two days since the last card about each word; none under a day.
    expect(got.underADay).toBe(0);
    expect(got.medianHours).toBe(48);
    expect(got.unguarded).toBe(0);
    // The correction is still a saved, right, schedule-moving answer: nothing about the answer changed.
    expect(events[6]).toMatchObject({ outcome: 'correct', scored: true, manualOverride: true });
  });

  it('a word on screen earlier the same day, in another session, is not recall after a gap', () => {
    const events = [
      ev('a', 'typed-meaning', d('2026-10-01'), { gapDays: null }),
      // Two days on: picked from choices in the morning session, typed in the evening one. The card's own last scored answer was two days ago.
      ev('a', 'mc-meaning', d('2026-10-03', '13:00:00')),
      ev('a', 'typed-meaning', d('2026-10-03', '23:00:00'), { gapDays: 2 }),
      ev('b', 'typed-meaning', d('2026-10-01'), { gapDays: null }),
      ev('b', 'typed-meaning', d('2026-10-03', '23:00:00'), { gapDays: 2 }),
    ];
    const exposure = exposureOf(events);
    expect(exposure.get(events[2].id)).toMatchObject({ lastSeenAt: events[1].happenedAt, hoursSince: 10, recent: true, cardsBefore: 2 });
    expect(exposure.get(events[4].id)).toMatchObject({ lastSeenAt: events[3].happenedAt, recent: false, cardsBefore: 1 });
    expect(exposure.get(events[0].id)).toMatchObject({ lastSeenAt: null, hoursSince: null, recent: false, cardsBefore: 0 });
    const got = delayedEvidence(events, 'recall', null, exposure);
    expect(got.checked).toMatchObject({ correct: 1, attempts: 1 });
    expect(got.recent).toMatchObject({ correct: 1, attempts: 1 });
  });

  it('a later study date is not a day: an answer just after midnight is kept out, and the hours are reported', () => {
    // Answered at 23:50 New York time, and again at 00:10: the next study date, twenty minutes on.
    const late = ev('a', 'typed-meaning', '2026-10-03T03:50:00.000Z', { gapDays: null });
    const early = ev('a', 'typed-meaning', '2026-10-03T04:10:00.000Z', { gapDays: 1 });
    expect([late.studyDate, early.studyDate]).toEqual(['2026-10-02', '2026-10-03']);
    expect(recentlySeen(early, late.happenedAt)).toBe(true);
    expect(delayedEvidence([late, early], 'recall', null)).toMatchObject({ checked: { attempts: 0 }, recent: { correct: 1, attempts: 1 } });

    // The next morning instead, fourteen hours on: counted, and disclosed as under a day.
    const morning = ev('a', 'typed-meaning', '2026-10-03T17:50:00.000Z', { gapDays: 1 });
    expect(recentlySeen(morning, late.happenedAt)).toBe(false);
    const got = delayedEvidence([late, morning], 'recall', null);
    expect(got.checked).toMatchObject({ correct: 1, attempts: 1 });
    expect(got.underADay).toBe(1);
    expect(got.medianHours).toBe(14);
    expect(FRESH_HOURS).toBe(12);

    // What an answer itself recorded reads the same way; an answer that recorded nothing is "not known", not "clean".
    expect(recentlySeen(early, undefined)).toBeNull();
    expect(recentlySeen(early, null)).toBe(false);
  });

  it('answers from before the protection are counted as they were saved, and their number is shown', async () => {
    const old = [ev('a', 'typed-meaning', d('2026-10-01'), { gapDays: null, guard: undefined }), ev('a', 'typed-meaning', d('2026-10-03'), { guard: undefined }), ev('b', 'typed-meaning', d('2026-10-01'), { gapDays: null }), ev('b', 'typed-meaning', d('2026-10-03'))];
    const got = delayedEvidence(old, 'recall', null);
    expect(got.checked).toMatchObject({ correct: 2, attempts: 2 });
    expect(got.unguarded).toBe(1);
    await db.events.bulkAdd(old);
    const report = await reportAt(at('2026-10-04'));
    expect(report.protection).toEqual({ guarded: 2, before: 2 });
    expect(report.recall.allTime.checked).toMatchObject({ correct: 2, attempts: 2 });
  });

  it('"a week on" says what it rests on: practice in between, and the last recorded card', () => {
    const teach = (id: string, when: string) => ev(id, 'teach', when, { outcome: 'viewed', unaided: false, stage: 's1', unitId: 'u#1' });
    const events = [
      // Left alone for nine days after being shown and answered once.
      teach('a', d('2026-10-01')), ev('a', 'typed-meaning', d('2026-10-01', '16:05:00'), { gapDays: null, afterTeach: true }), ev('a', 'typed-meaning', d('2026-10-10'), { gapDays: 9 }),
      // Practised on the 3rd and the 6th, then asked on the 9th.
      teach('b', d('2026-10-01')), ev('b', 'typed-meaning', d('2026-10-01', '16:05:00'), { gapDays: null, afterTeach: true }), ev('b', 'typed-meaning', d('2026-10-03'), { gapDays: 2 }), ev('b', 'typed-meaning', d('2026-10-06'), { gapDays: 3 }), ev('b', 'typed-meaning', d('2026-10-09'), { gapDays: 3 }),
    ];
    const m = learningMeasures(events, []);
    expect(m.weekLater.steps).toMatchObject({ correct: 2, attempts: 2 });
    // Both had an answer on the day they were shown, so both count as practised in between; the gap since the last card differs.
    expect(m.weekLaterBasis.words).toBe(2);
    expect(m.weekLaterBasis.practisedBetween).toBe(2);
    expect(m.weekLaterBasis.shortestDaysSinceSeen).toBeCloseTo(3, 1);
    expect(m.weekLaterBasis.medianDaysSinceSeen).toBeCloseTo(9, 1);
  });
});

describe('links into the Qur’an are links, not knowledge', () => {
  const TEXT = ['1|1|open one two three', '1|2|four ۖ five', '2|1|open one two three six seven', '2|2|eight nine', ''].join('\n');
  const links: LinksFile = {
    format: 'qcm-ayah-links',
    version: 1,
    sources: { course: { id: 'course-x' }, text: { sha256: 'x' } },
    counts: { ayahs: 4, ayahsLinked: 3, words: 10, wordsLinked: 5, entries: 4, entriesLinked: 4 },
    vocab: ['v-and', 'v-one', 'v-two', 'v-six'],
    ayahs: [
      [0, [[1, 1, LINK_KIND.lemma], [2, 2, LINK_KIND.form]]],
      [0, [[2, 0, LINK_KIND.attached]]],
      [4, [[4, 3, LINK_KIND.lemma], [4, 0, LINK_KIND.attached], [5, 1, LINK_KIND.shared], [5, 2, LINK_KIND.shared]]],
      [0, []],
    ],
  };
  const index = buildQuranIndex(TEXT, links);

  it('a word is counted once, a particle written onto a word is counted apart, and unlinked ayahs stay in the total', () => {
    const all = corpusCoverage(index);
    // Ten words in all. 1:1 has two linked words; 1:2 only a particle on a word; 2:1 two words, one with a particle as well and one listed under two entries; 2:2 nothing.
    expect(all).toEqual({ ayahs: 4, words: 10, wholeLinked: 4, anyLinked: 5, ayahsWholeLinked: 2, ayahsEveryWordLinked: 1, wordsInUnlinkedAyahs: 2 });
    // The particle alone never makes a word count as linked.
    expect(readAyah(index.ayahs[1], () => true)).toMatchObject({ readable: 0, attachedOnly: 1 });
    // A word with its own link and a particle is one word, not two.
    expect(readAyah(index.ayahs[2], () => true)).toMatchObject({ readable: 2, attachedOnly: 0 });
    // Leaving an entry out (a held entry) lowers the count; it never raises it.
    const without = corpusCoverage(index, (id) => id !== 'v-six');
    expect(without).toMatchObject({ words: 10, wholeLinked: 3, anyLinked: 5 });
    expect(quranOverview(index, (id) => id === 'v-and')).toMatchObject({ readableWords: 0, attachedOnlyWords: 2, open: [], words: 10 });
  });

  it('a word answered wrongly once is started, and is not in the recalled-after-a-gap set; a lapsed word leaves that set', () => {
    const vocab = (id: string, status: VocabRow['status'] = 'source-provided') => ({ id, status, retired: false }) as VocabRow;
    const byId = new Map([vocab('v-one'), vocab('v-two'), vocab('v-six'), vocab('v-and', 'needs-review')].map((v) => [v.id, v]));
    const attempt = (prev: ScheduleRow | null, vocabId: string, date: string, right: boolean): ScheduleRow =>
      applyAttempt(prev, { eventId: `${vocabId}-${date}`, cardId: `${vocabId}|recall`, vocabId, skill: 'recall', rating: right ? 'good' : 'again', at: at(date).toISOString(), studyDate: date, retention: 0.9, unaided: right, assisted: false, leaked: false }, POLICY);
    // v-one: one answer, wrong. v-two: right on two days. v-six: right on two days, then missed.
    const one = attempt(null, 'v-one', '2026-10-01', false);
    const two = attempt(attempt(null, 'v-two', '2026-10-01', true), 'v-two', '2026-10-03', true);
    const six = attempt(attempt(attempt(null, 'v-six', '2026-10-01', true), 'v-six', '2026-10-03', true), 'v-six', '2026-10-04', false);
    // v-and is on a schedule too, but held back for review.
    const and = attempt(attempt(null, 'v-and', '2026-10-01', true), 'v-and', '2026-10-03', true);
    const recall = new Map([one, two, six, and].map((r) => [r.vocabId, r]));
    const now = at('2026-10-04', '18:00:00');

    const started = startedSet(byId, recall);
    const held = heldSet(byId, recall, now, TZ, POLICY);
    expect(['v-one', 'v-two', 'v-six', 'v-and', 'v-none'].map(started)).toEqual([true, true, true, false, false]);
    expect(['v-one', 'v-two', 'v-six', 'v-and', 'v-none'].map(held)).toEqual([false, true, false, false, false]);
    expect([stageOf(one, now, TZ, POLICY), stageOf(two, now, TZ, POLICY), stageOf(six, now, TZ, POLICY)]).toEqual(['learning', 'strengthening', 'refresh']);

    // Lit as started: forms of three entries. Lit as recalled after a gap: forms of one.
    expect(quranOverview(index, started).readableWords).toBe(4);
    expect(quranOverview(index, held).readableWords).toBe(2);
  });

  it('the counts in the links file are the counts the app works out from the same files', () => {
    const file = JSON.parse(readFileSync(COURSE_FILES.links, 'utf8')) as LinksFile;
    const real = buildQuranIndex(readFileSync('quran/text/quran-uthmani.txt', 'utf8'), file);
    const pack = parsePack(JSON.parse(readFileSync(COURSE_FILES.pack, 'utf8'))).parsed!;
    const all = corpusCoverage(real);
    // One denominator: every word of the text as shown, the ayahs the linker left out included.
    expect(file.counts).toMatchObject({ textWords: all.words, textWordsWholeLinked: all.wholeLinked, textWordsAnyLinked: all.anyLinked, ayahsWholeLinked: all.ayahsWholeLinked, ayahsEveryWordLinked: all.ayahsEveryWordLinked });
    expect(all).toMatchObject({ ayahs: 6236, words: 77433, wholeLinked: 55150, anyLinked: 59978, ayahsWholeLinked: 6104, ayahsEveryWordLinked: 356 });
    expect(file.counts.textWords! - file.counts.textWordsInSkippedAyahs!).toBe(file.counts.words);
    expect(all.wordsInUnlinkedAyahs).toBeGreaterThanOrEqual(file.counts.textWordsInSkippedAyahs!);

    // The workbook's own entries give exactly what they gave before the common words and phrases were added
    // (2026.11.09-1): those are linked only to words the workbook's entries leave, or laid over them.
    const workbookIds = new Set(pack.vocabulary.filter((v) => !v.linkAs).map((v) => v.id));
    const workbook = corpusCoverage(real, (id) => workbookIds.has(id));
    expect(workbookIds.size).toBe(467);
    expect(workbook).toMatchObject({ wholeLinked: 50605, anyLinked: 57796, ayahsWholeLinked: 6081, ayahsEveryWordLinked: 218 });
    // Neither figure is the 80 to 85 percent of the workbook's title. That is a statement about these files, not about the workbook.
    expect(workbook.wholeLinked / workbook.words).toBeLessThan(0.66);
    expect(workbook.anyLinked / workbook.words).toBeLessThan(0.75);

    // Usable entries only: the entry held back for review is left out, so the count can only be lower.
    const usableIds = new Set(pack.vocabulary.filter(isVocabEligible).map((v) => v.id));
    const usable = corpusCoverage(real, (id) => usableIds.has(id) && workbookIds.has(id));
    expect(pack.vocabulary.length - usableIds.size).toBe(1);
    expect(usable.words).toBe(all.words);
    expect(usable).toMatchObject({ wholeLinked: 50524, anyLinked: 57734 });
    expect(usable.wholeLinked).toBeLessThan(workbook.wholeLinked);
  });
});

describe('games and translating in the reports', () => {
  it('game answers count as study time and points, never in a figure about what the answers show; translating is counted on its own', async () => {
    const ids = words.slice(0, 4).map((v) => v.id);
    await play(meet(ids), at('2026-10-11', '10:00:00'));
    const before = await reportAt(at('2026-10-11', '18:00:00'), await shownAsNew());
    const when = at('2026-10-11', '12:00:00');
    await saveGameAnswers(ids.map((vocabId, n) => ({ roundId: 'game-r1', n, format: 'game-meaning' as const, vocabId, outcome: n === 0 ? ('incorrect' as const) : ('correct' as const), response: null, again: false, startedAt: when, happenedAt: when, activeMs: 2000 })));
    const after = await reportAt(at('2026-10-11', '18:00:00'), await shownAsNew());
    expect(after.totals).toMatchObject({ attempts: before.totals.attempts, gameAnswers: 4, rounds: 1, activeMs: before.totals.activeMs + 8000 });
    expect(after.recognition).toEqual(before.recognition);
    expect(after.byExercise).toEqual(before.byExercise);
    expect(after.coverage).toEqual(before.coverage);
    expect(after.xp.fromGames).toBe(3 * 2);
    expect(after.xp.total).toBe(before.xp.total + 6);
    expect(after.translating.allTime.ar.words + after.translating.allTime.en.words).toBe(0);

    const ayah = (id: string, vocabId: string, format: Format, outcome: EventRow['outcome'], sessionId: string, exampleId: string, scored = false): EventRow =>
      ({ id, commandId: id, sessionId, vocabId, cardId: `${vocabId}|context`, skill: itemShape(vocabId, format).skill, taskType: itemShape(vocabId, format).taskType, format, outcome, scored, exampleId, happenedAt: '2026-10-11T15:00:00.000Z', studyDate: '2026-10-11', timezone: TZ }) as EventRow;
    const t = translatingFigures([
      ayah('a1', 'w1', 'ayah-typed', 'correct', 's1', 'quran:1:1'),
      ayah('a2', 'w2', 'ayah-typed', 'incorrect', 's1', 'quran:1:1'),
      ayah('a3', 'w1', 'ayah-typed', 'correct', 's2', 'quran:1:1', true),
      ayah('a4', 'w3', 'ayah-fill', 'correct', 's2', 'quran:2:5'),
      ayah('x1', 'w3', 'mc-meaning', 'correct', 's2', 'quran:2:5'),
    ]);
    expect(t.ar).toEqual({ ayahs: 2, different: 1, words: 3, right: 2, practice: 2 });
    expect(t.en).toEqual({ ayahs: 1, different: 1, words: 1, right: 1, practice: 1 });
  });
});

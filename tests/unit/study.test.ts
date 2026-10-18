import { beforeEach, describe, expect, it } from 'vitest';
import { buildDailyPlan, buildLessonSession, buildQuiz, chunkIntroductions, interleave, lessonAccess, pickDistractors } from '@/domain/planner';
import { meaningsOverlap } from '@/domain/grading';
import type { SessionItem, SessionRow } from '@/domain/types';
import { claimSession, closeExamForGrading, endSession, finalizeExam, saveExamAnswer, SessionConflictError, SessionOwnershipError, setExamOverride, startSession, submitAnswer, ActiveSessionExistsError, type AnswerInput } from '@/services/study';
import { savePlan } from '@/services/plans';
import type { AppDb } from '@/storage/db';
import { at, freshDb, testPlan, testProfile, testSettings } from './fixtures';

let db: AppDb;
const TAB = 'tab-a';

async function course() {
  return { lessons: await db.lessons.toArray(), vocab: await db.vocab.orderBy('courseOrder').toArray(), examples: await db.examples.toArray() };
}

function flashItems(vocabIds: string[]): SessionItem[] {
  return vocabIds.map((id, i) => ({ key: `k${i}`, cardId: `${id}|recall`, vocabId: id, skill: 'recall' as const, taskType: 'flashcard' as const, reason: 'due' as const, state: 'pending' as const }));
}

async function open(items: SessionItem[], now = at('2026-10-09'), exam = false): Promise<SessionRow> {
  return startSession({ kind: exam ? 'exam' : 'daily', title: 'Test', exam, items, budgetMinutes: 10, scope: null }, TAB, now);
}

function answer(s: SessionRow, over: Partial<AnswerInput> = {}): AnswerInput {
  const now = over.now ?? at('2026-10-09', '12:01:00');
  return { commandId: `cmd-${s.id}-${s.position}-${s.revision}`, sessionId: s.id, itemKey: s.items[s.position].key, expectedRevision: s.revision, tabId: TAB, now, startedAt: new Date(now.getTime() - 8000), activeMs: 8000, outcome: 'correct', hintCount: 0, revealed: false, selfRating: 'good', ...over };
}

beforeEach(async () => {
  ({ db } = await freshDb({ lessons: 3, wordsPerLesson: 6, withExamples: true }));
});

describe('answer command', () => {
  it('saves the event, schedule, session position and day total in one step', async () => {
    const words = (await course()).vocab.slice(0, 3).map((v) => v.id);
    const s = await open(flashItems(words));
    const r = await submitAnswer(answer(s));
    expect(r.duplicate).toBe(false);
    expect(await db.events.count()).toBe(1);
    const sched = await db.schedules.get(`${words[0]}|recall`);
    expect(sched?.lastEventId).toBe(r.event.id);
    expect(sched?.stats.attempts).toBe(1);
    const saved = await db.sessions.get(s.id);
    expect(saved?.position).toBe(1);
    expect(saved?.items[0].state).toBe('done');
    expect(saved?.revision).toBe(2);
    const day = await db.days.get('2026-10-09');
    expect(day?.attempts).toBe(1);
    expect(day?.activeMs).toBe(8000);
    expect(day?.goalMinutes).toBe(10);
  });

  it('a double tap or retry creates one event, one schedule advance and one day credit', async () => {
    const words = (await course()).vocab.slice(0, 2).map((v) => v.id);
    const s = await open(flashItems(words));
    const cmd = answer(s);
    const [a, b] = await Promise.all([submitAnswer(cmd), submitAnswer(cmd)]);
    const c = await submitAnswer(cmd);
    expect([a.duplicate, b.duplicate].filter(Boolean).length).toBe(1);
    expect(c.duplicate).toBe(true);
    expect(c.event.id).toBe(a.event.id);
    expect(await db.events.count()).toBe(1);
    expect((await db.schedules.get(`${words[0]}|recall`))?.stats.attempts).toBe(1);
    expect((await db.schedules.get(`${words[0]}|recall`))?.fsrs.reps).toBe(1);
    expect((await db.days.get('2026-10-09'))?.attempts).toBe(1);
    expect((await db.sessions.get(s.id))?.position).toBe(1);
  });

  it('rejects a stale write from a second tab instead of overwriting', async () => {
    const words = (await course()).vocab.slice(0, 3).map((v) => v.id);
    const s = await open(flashItems(words));
    await submitAnswer(answer(s));
    // The same item answered again from an out-of-date copy of the session.
    await expect(submitAnswer({ ...answer(s), commandId: 'another-command' })).rejects.toBeInstanceOf(SessionConflictError);
    expect(await db.events.count()).toBe(1);
  });

  it('a second tab is told the session is in use, and a takeover blocks the first tab', async () => {
    const words = (await course()).vocab.slice(0, 3).map((v) => v.id);
    const s = await open(flashItems(words));
    const peek = await claimSession(s.id, 'tab-b', false, at('2026-10-09', '12:00:05'));
    expect(peek.owned).toBe(false);
    const taken = await claimSession(s.id, 'tab-b', true, at('2026-10-09', '12:00:06'));
    expect(taken.owned).toBe(true);
    await expect(submitAnswer(answer(s))).rejects.toBeInstanceOf(SessionOwnershipError);
    expect(await db.events.count()).toBe(0);
    const s2 = taken.session as SessionRow;
    const ok = await submitAnswer({ ...answer(s2), tabId: 'tab-b' });
    expect(ok.duplicate).toBe(false);
  });

  it('lets an idle session be picked up by another tab without force', async () => {
    const s = await open(flashItems((await course()).vocab.slice(0, 2).map((v) => v.id)));
    const later = await claimSession(s.id, 'tab-b', false, at('2026-10-09', '12:05:00'));
    expect(later.owned).toBe(true);
  });

  it('keeps wrong, hinted, revealed and correct outcomes distinct', async () => {
    const words = (await course()).vocab.slice(0, 4).map((v) => v.id);
    let s = await open(flashItems(words));
    s = (await submitAnswer(answer(s, { outcome: 'correct', selfRating: 'easy' }))).session;
    s = (await submitAnswer(answer(s, { outcome: 'correct', hintCount: 1, selfRating: 'easy' }))).session;
    s = (await submitAnswer(answer(s, { outcome: 'revealed', revealed: true, selfRating: 'good' }))).session;
    await submitAnswer(answer(s, { outcome: 'incorrect', selfRating: 'hard' }));
    const events = (await db.events.toArray()).sort((a, b) => words.indexOf(a.vocabId) - words.indexOf(b.vocabId));
    // "Easy" on a word's first day is saved as Good: nothing can be easy to keep before a day has passed.
    expect(events.map((e) => [e.outcome, e.rating, e.unaided, e.hintCount, e.revealed])).toEqual([
      ['correct', 'good', true, 0, false],
      ['correct', 'again', false, 1, false],
      ['revealed', 'again', false, 0, true],
      ['incorrect', 'again', false, 0, false],
    ]);
    const hinted = await db.schedules.get(`${words[1]}|recall`);
    expect(hinted?.stats.unaidedCorrect).toBe(0);
    expect(hinted?.stats.lastResult).toBe('assisted');
  });

  it('brings a missed card back later in the session and flags the repeat', async () => {
    const words = (await course()).vocab.slice(0, 6).map((v) => v.id);
    let s = await open(flashItems(words));
    const miss = await submitAnswer(answer(s, { outcome: 'incorrect' }));
    expect(miss.requeued).toBe(true);
    s = miss.session;
    expect(s.items.length).toBe(7);
    const requeueIndex = s.items.findIndex((i) => i.requeueOf === 'i0');
    expect(requeueIndex).toBe(4);
    for (let i = 0; i < 3; i += 1) s = (await submitAnswer(answer(s))).session;
    expect(s.items[s.position].requeueOf).toBe('i0');
    const before = await db.schedules.get(`${words[0]}|recall`);
    const again = await submitAnswer(answer(s));
    expect(again.event.repeatInSession).toBe(true);
    // The repeat is practice: it is saved, and it leaves the schedule where the miss put it.
    expect(again.event.scored).toBe(false);
    expect(again.event.practice).toBe(true);
    expect(again.event.rating).toBeNull();
    const sched = await db.schedules.get(`${words[0]}|recall`);
    expect(sched).toEqual(before);
    expect(sched?.stats.attempts).toBe(1);
    expect(sched?.stats.successDates).toEqual([]);
    expect(sched?.stats.delayedCorrect).toBe(0);
    // Got right on its return, the card is asked once more further on.
    expect(again.requeued).toBe(true);
    expect(again.session.items.filter((i) => i.requeueOf === 'i0').map((i) => i.returnKind)).toEqual(['retry', 'confirm']);
  });

  it('stops requeueing after two repeats so a session always ends', async () => {
    const words = (await course()).vocab.slice(0, 1).map((v) => v.id);
    let s = await open(flashItems(words));
    let guard = 0;
    while (s.status === 'active' && guard < 10) {
      s = (await submitAnswer(answer(s, { outcome: 'incorrect' }))).session;
      guard += 1;
    }
    expect(s.status).toBe('completed');
    expect(await db.events.count()).toBe(3);
  });

  it('recognition and teaching never create or move a recall schedule', async () => {
    const c = await course();
    const v = c.vocab[0];
    const items: SessionItem[] = [
      { key: 'a', cardId: `${v.id}|recall`, vocabId: v.id, skill: 'recall', taskType: 'teach', reason: 'new', state: 'pending' },
      { key: 'b', cardId: `${v.id}|recall`, vocabId: v.id, skill: 'recall', taskType: 'recognition', reason: 'new', state: 'pending', choices: [v.id, c.vocab[1].id] },
      { key: 'c', cardId: `${v.id}|recall`, vocabId: v.id, skill: 'recall', taskType: 'flashcard', reason: 'new', state: 'pending' },
    ];
    let s = await open(items);
    s = (await submitAnswer(answer(s, { outcome: 'viewed' }))).session;
    s = (await submitAnswer(answer(s, { outcome: 'correct' }))).session;
    expect(await db.schedules.count()).toBe(0);
    const day = await db.days.get('2026-10-09');
    expect(day?.teachMs).toBe(8000);
    expect(day?.attempts).toBe(1);
    const r = await submitAnswer(answer(s, { outcome: 'correct' }));
    expect(r.event.afterTeach).toBe(true);
    expect(r.event.repeatInSession).toBe(false);
    const sched = await db.schedules.get(`${v.id}|recall`);
    // Recalled right after being shown: introduced, but no success evidence yet.
    expect(sched?.stats.attempts).toBe(1);
    expect(sched?.stats.successDates).toEqual([]);
  });

  it('keeps per-skill state: a context success does not touch the recall card', async () => {
    const c = await course();
    const v = c.vocab[0];
    const ex = c.examples.find((e) => e.segments.some((seg) => seg.vocabularyId === v.id));
    const items: SessionItem[] = [{ key: 'a', cardId: `${v.id}|context`, vocabId: v.id, skill: 'context', taskType: 'context', reason: 'transfer', state: 'pending', exampleId: ex?.id, segmentIndex: 0 }];
    const s = await open(items);
    const r = await submitAnswer(answer(s));
    expect(r.event.skill).toBe('context');
    expect(r.event.exampleId).toBe(ex?.id);
    expect(await db.schedules.get(`${v.id}|context`)).toBeTruthy();
    expect(await db.schedules.get(`${v.id}|recall`)).toBeUndefined();
  });

  it('resumes after a reload from committed records only', async () => {
    const words = (await course()).vocab.slice(0, 4).map((v) => v.id);
    let s = await open(flashItems(words));
    s = (await submitAnswer(answer(s))).session;
    s = (await submitAnswer(answer(s))).session;
    // "Reload": drop every in-memory reference and read the session back.
    const reloaded = (await db.sessions.get(s.id)) as SessionRow;
    expect(reloaded.position).toBe(2);
    expect(reloaded.items.filter((i) => i.state === 'done').length).toBe(2);
    expect(reloaded.status).toBe('active');
    const claimed = await claimSession(reloaded.id, 'tab-after-reload', false, at('2026-10-09', '12:30:00'));
    expect(claimed.owned).toBe(true);
    const next = await submitAnswer({ ...answer(claimed.session as SessionRow), tabId: 'tab-after-reload' });
    expect(next.session.position).toBe(3);
    expect(await db.events.count()).toBe(3);
  });

  it('allows only one open session and keeps answers when one is ended early', async () => {
    const words = (await course()).vocab.slice(0, 3).map((v) => v.id);
    const s = await open(flashItems(words));
    await expect(open(flashItems(words))).rejects.toBeInstanceOf(ActiveSessionExistsError);
    await submitAnswer(answer(s));
    const ended = await endSession(s.id);
    expect(ended?.status).toBe('completed');
    expect(await db.events.count()).toBe(1);
    const again = await open(flashItems(words));
    expect(again.status).toBe('active');
  });

  it('rolls back completely when the save fails part-way (no half-written answer)', async () => {
    const words = (await course()).vocab.slice(0, 2).map((v) => v.id);
    const s = await open(flashItems(words));
    const original = db.days.put.bind(db.days);
    db.days.put = (() => {
      const e = new Error('Quota exceeded');
      e.name = 'QuotaExceededError';
      return Promise.reject(e);
    }) as unknown as typeof db.days.put;
    await expect(submitAnswer(answer(s))).rejects.toThrow();
    db.days.put = original;
    expect(await db.events.count()).toBe(0);
    expect(await db.schedules.count()).toBe(0);
    expect((await db.sessions.get(s.id))?.position).toBe(0);
    // The same command can be retried once storage works again.
    const ok = await submitAnswer(answer(s));
    expect(ok.duplicate).toBe(false);
    expect(await db.events.count()).toBe(1);
  });
});

describe('dates, goals and plan changes', () => {
  it('stamps each event with the study date and timezone at the time it happened', async () => {
    const words = (await course()).vocab.slice(0, 2).map((v) => v.id);
    let s = await open(flashItems(words), at('2026-10-09', '23:58:00'));
    expect(s.status).toBe('active');
    // 23:59:50 local on Oct 9, then 00:00:20 on Oct 10.
    s = (await submitAnswer(answer(s, { now: at('2026-10-09', '23:59:50'), startedAt: at('2026-10-09', '23:59:45'), activeMs: 5000 }))).session;
    const r = await submitAnswer(answer(s, { now: at('2026-10-10', '00:00:20'), startedAt: at('2026-10-09', '23:59:50'), activeMs: 30_000 }));
    expect(r.event.studyDate).toBe('2026-10-10');
    expect(r.event.timezone).toBe('America/New_York');
    expect(r.event.activeByDate).toEqual({ '2026-10-09': 10_000, '2026-10-10': 20_000 });
    const d9 = await db.days.get('2026-10-09');
    const d10 = await db.days.get('2026-10-10');
    expect(d9?.activeMs).toBe(15_000);
    expect(d9?.attempts).toBe(1);
    expect(d10?.activeMs).toBe(20_000);
    expect(d10?.attempts).toBe(1);
  });

  it('keeps old events on their original date when the timezone changes later', async () => {
    const words = (await course()).vocab.slice(0, 2).map((v) => v.id);
    let s = await open(flashItems(words), at('2026-10-09', '22:00:00'));
    s = (await submitAnswer(answer(s, { now: at('2026-10-09', '22:30:00') }))).session;
    await db.profile.put(testProfile({ timezone: 'Asia/Tokyo' }));
    const r = await submitAnswer(answer(s, { now: at('2026-10-09', '22:31:00') }));
    const events = await db.events.orderBy('happenedAt').toArray();
    expect(events[0].studyDate).toBe('2026-10-09');
    expect(events[0].timezone).toBe('America/New_York');
    expect(r.event.studyDate).toBe('2026-10-10');
    expect(r.event.timezone).toBe('Asia/Tokyo');
  });

  it('caps active time per task so an idle tab cannot inflate the day', async () => {
    const s = await open(flashItems((await course()).vocab.slice(0, 2).map((v) => v.id)));
    const r = await submitAnswer(answer(s, { activeMs: 3_600_000 }));
    expect(r.event.activeMs).toBe(120_000);
  });

  it('marks the daily goal once and never revokes it when the plan is raised later', async () => {
    await db.plans.clear();
    await db.plans.put(testPlan({ dailyMinutes: 1 }));
    const words = (await course()).vocab.slice(0, 3).map((v) => v.id);
    let s = await open(flashItems(words));
    s = (await submitAnswer(answer(s, { activeMs: 40_000 }))).session;
    expect((await db.days.get('2026-10-09'))?.goalMetAt).toBeNull();
    const r = await submitAnswer(answer(s, { activeMs: 40_000 }));
    expect(r.goalJustMet).toBe(true);
    const met = (await db.days.get('2026-10-09'))?.goalMetAt;
    expect(met).toBeTruthy();
    await savePlan({ dailyMinutes: 30, weekdays: [1, 2, 3], scope: { mode: 'course', partIds: [], lessonIds: [] }, classDate: null, assignmentLessonIds: [], newPerDay: 5, preferredTime: null }, at('2026-10-09', '13:00:00'));
    const day = await db.days.get('2026-10-09');
    expect(day?.goalMetAt).toBe(met);
    expect(day?.goalMinutes).toBe(1);
    expect((await db.plans.count())).toBe(2);
  });

  it('applies a plan edit to today only while today’s goal is still open', async () => {
    const words = (await course()).vocab.slice(0, 3).map((v) => v.id);
    const s = await open(flashItems(words));
    await submitAnswer(answer(s, { activeMs: 90_000 }));
    expect((await db.days.get('2026-10-09'))?.goalMinutes).toBe(10);
    await savePlan({ dailyMinutes: 1, weekdays: [0, 1, 2, 3, 4, 5, 6], scope: { mode: 'course', partIds: [], lessonIds: [] }, classDate: null, assignmentLessonIds: [], newPerDay: 5, preferredTime: null }, at('2026-10-09', '13:00:00'));
    const day = await db.days.get('2026-10-09');
    expect(day?.goalMinutes).toBe(1);
    expect(day?.goalMetAt).toBeTruthy();
  });

  it('rejects impossible plans with a reason', async () => {
    const bad = { dailyMinutes: 0, weekdays: [], scope: { mode: 'parts' as const, partIds: [], lessonIds: [] }, classDate: '2020-01-01', assignmentLessonIds: [], newPerDay: 5, preferredTime: null };
    await expect(savePlan(bad, at('2026-10-09'))).rejects.toThrow(/between 1 and 120/);
    expect(await db.plans.count()).toBe(1);
  });
});

describe('exam mode', () => {
  it('saves answers without grading, then commits each answered item exactly once', async () => {
    const c = await course();
    const [a, b, d] = c.vocab;
    const items: SessionItem[] = [
      { key: 'x', cardId: `${a.id}|recall`, vocabId: a.id, skill: 'recall', taskType: 'typed', reason: 'quiz', state: 'pending' },
      { key: 'y', cardId: `${b.id}|recall`, vocabId: b.id, skill: 'recall', taskType: 'recognition', reason: 'quiz', state: 'pending', choices: [b.id, a.id, d.id] },
      { key: 'z', cardId: `${d.id}|recall`, vocabId: d.id, skill: 'recall', taskType: 'typed', reason: 'quiz', state: 'pending' },
    ];
    let s = await open(items, at('2026-10-09'), true);
    const base = { sessionId: s.id, tabId: TAB, startedAt: at('2026-10-09', '12:00:10'), activeMs: 6000 };
    s = await saveExamAnswer({ ...base, itemKey: 'i0', expectedRevision: s.revision, now: at('2026-10-09', '12:00:20'), text: a.meanings[0], choiceId: null });
    expect(await db.events.count()).toBe(0);
    expect(await db.schedules.count()).toBe(0);
    s = await saveExamAnswer({ ...base, itemKey: 'i1', expectedRevision: s.revision, now: at('2026-10-09', '12:00:30'), text: null, choiceId: a.id });
    s = await saveExamAnswer({ ...base, itemKey: 'i2', expectedRevision: s.revision, now: at('2026-10-09', '12:00:40'), text: 'something else', choiceId: null });
    expect(s.status).toBe('grading');
    expect(await db.events.count()).toBe(0);

    // The learner judges the third answer equivalent before saving results.
    await setExamOverride(s.id, 'i2', 'correct');
    const done = await finalizeExam(s.id, at('2026-10-09', '12:02:00'));
    expect(done.grades.map((g) => g.correct)).toEqual([true, false, true]);
    expect(done.grades[2].overridden).toBe(true);
    const events = await db.events.orderBy('happenedAt').toArray();
    expect(events.length).toBe(3);
    expect(events.every((e) => e.exam)).toBe(true);
    expect(events[2].manualOverride).toBe(true);
    expect(events[0].happenedAt).toBe(at('2026-10-09', '12:00:20').toISOString());
    // Typed recall moves the schedule; recognition does not.
    expect(await db.schedules.get(`${a.id}|recall`)).toBeTruthy();
    expect(await db.schedules.get(`${b.id}|recall`)).toBeUndefined();

    await finalizeExam(s.id, at('2026-10-09', '12:03:00'));
    expect(await db.events.count()).toBe(3);
    expect((await db.schedules.get(`${a.id}|recall`))?.stats.attempts).toBe(1);
  });

  it('records no attempt for exam items that were never answered', async () => {
    const c = await course();
    const items: SessionItem[] = c.vocab.slice(0, 3).map((v, i) => ({ key: `k${i}`, cardId: `${v.id}|recall`, vocabId: v.id, skill: 'recall' as const, taskType: 'typed' as const, reason: 'quiz' as const, state: 'pending' as const }));
    const s = await open(items, at('2026-10-09'), true);
    const s2 = await saveExamAnswer({ sessionId: s.id, tabId: TAB, itemKey: 'i0', expectedRevision: s.revision, startedAt: at('2026-10-09'), now: at('2026-10-09', '12:00:20'), activeMs: 5000, text: 'wrong', choiceId: null });
    await finalizeExam(s2.id, at('2026-10-09', '12:05:00'));
    const events = await db.events.toArray();
    expect(events.length).toBe(1);
    expect(events[0].outcome).toBe('incorrect');
    expect(events[0].rating).toBe('again');
    // A sitting with questions unanswered is study, not a check taken.
    expect(events[0].partial).toBe(true);
  });

  async function twoOfFive(): Promise<{ s: SessionRow; ids: string[] }> {
    const c = await course();
    const words = c.vocab.slice(0, 5);
    const items: SessionItem[] = words.map((v, i) => ({ key: `k${i}`, cardId: `${v.id}|recall`, vocabId: v.id, skill: 'recall' as const, taskType: 'typed' as const, reason: 'quiz' as const, state: 'pending' as const }));
    let s = await open(items, at('2026-10-09'), true);
    const base = { sessionId: s.id, tabId: TAB, startedAt: at('2026-10-09', '12:00:10'), activeMs: 6000, choiceId: null };
    s = await saveExamAnswer({ ...base, itemKey: 'i0', expectedRevision: s.revision, now: at('2026-10-09', '12:00:20'), text: words[0].meanings[0] });
    s = await saveExamAnswer({ ...base, itemKey: 'i1', expectedRevision: s.revision, now: at('2026-10-09', '12:00:30'), text: 'not it' });
    return { s, ids: words.map((w) => w.id) };
  }

  it('ending an exam with questions left saves the answers given, marked as a sitting left unfinished, and only once', async () => {
    const { s, ids } = await twoOfFive();
    const ended = await endSession(s.id, at('2026-10-09', '12:01:00'));
    expect(ended?.status).toBe('completed');
    const events = await db.events.orderBy('happenedAt').toArray();
    expect(events.map((e) => [e.vocabId, e.outcome, e.partial, e.exam])).toEqual([
      [ids[0], 'correct', true, true],
      [ids[1], 'incorrect', true, true],
    ]);
    // Typed answers move their schedules as any answer does.
    expect((await db.schedules.get(`${ids[0]}|recall`))?.stats.attempts).toBe(1);
    expect((await db.days.get('2026-10-09'))?.attempts).toBe(2);
    await endSession(s.id, at('2026-10-09', '12:02:00'));
    await finalizeExam(s.id, at('2026-10-09', '12:03:00'));
    expect(await db.events.count()).toBe(2);
  });

  it('ending an exam from its results page saves its answers, with the corrections made there', async () => {
    const { s } = await twoOfFive();
    await closeExamForGrading(s.id);
    await setExamOverride(s.id, 'i1', 'correct');
    await endSession(s.id, at('2026-10-09', '12:01:00'));
    const events = await db.events.orderBy('happenedAt').toArray();
    expect(events.map((e) => [e.outcome, e.manualOverride, e.partial])).toEqual([
      ['correct', false, true],
      ['correct', true, true],
    ]);
  });

  it('starting another session in place of an open exam saves the exam’s answers first', async () => {
    const { s, ids } = await twoOfFive();
    const next = await startSession({ kind: 'daily', title: 'Next', exam: false, items: flashItems([ids[4]]), budgetMinutes: 10, scope: null }, TAB, at('2026-10-09', '12:05:00'), true);
    expect(next.status).toBe('active');
    expect((await db.sessions.get(s.id))?.status).toBe('abandoned');
    const events = await db.events.toArray();
    expect(events.length).toBe(2);
    expect(events.every((e) => e.partial && e.sessionId === s.id)).toBe(true);
  });

  it('an exam with every question answered is not marked unfinished', async () => {
    const c = await course();
    const [a] = c.vocab;
    let s = await open([{ key: 'x', cardId: `${a.id}|recall`, vocabId: a.id, skill: 'recall', taskType: 'typed', reason: 'quiz', state: 'pending' }], at('2026-10-09'), true);
    s = await saveExamAnswer({ sessionId: s.id, tabId: TAB, itemKey: 'i0', expectedRevision: s.revision, startedAt: at('2026-10-09'), now: at('2026-10-09', '12:00:20'), activeMs: 5000, text: a.meanings[0], choiceId: null });
    await finalizeExam(s.id, at('2026-10-09', '12:05:00'));
    const [e] = await db.events.toArray();
    expect(e.partial).toBeUndefined();
  });
});

describe('session planning', () => {
  const base = async (over: Record<string, unknown> = {}) => ({
    now: at('2026-10-09'),
    seed: 'seed-1',
    course: await course(),
    plan: testPlan({ newPerDay: 5 }),
    profile: testProfile(),
    settings: testSettings(),
    schedules: await db.schedules.toArray(),
    introducedToday: 0,
    observedSeconds: null,
    ...over,
  });

  it('starts a new learner with a small batch from the first lesson, teaching before testing', async () => {
    const plan = buildDailyPlan(await base());
    expect(plan.info.newIncluded).toBe(5);
    const firstLesson = (await course()).lessons[0].vocabularyIds;
    expect(plan.items.every((i) => firstLesson.includes(i.vocabId))).toBe(true);
    for (const vocabId of new Set(plan.items.map((i) => i.vocabId))) {
      const teach = plan.items.findIndex((i) => i.vocabId === vocabId && i.taskType === 'teach');
      const test = plan.items.findIndex((i) => i.vocabId === vocabId && i.taskType === 'flashcard');
      expect(teach).toBeGreaterThanOrEqual(0);
      // At least two other items sit between seeing a word and being tested on it.
      expect(test - teach).toBeGreaterThanOrEqual(3);
    }
  });

  it('adds an unscored recognition step for learners new to the script', async () => {
    const plan = buildDailyPlan(await base({ profile: testProfile({ readingComfort: 'new' }) }));
    const v = plan.items[0].vocabId;
    expect(plan.items.filter((i) => i.vocabId === v).map((i) => i.taskType)).toEqual(['teach', 'recognition', 'flashcard']);
  });

  it('puts due reviews first and holds new words back while there is a backlog', async () => {
    const c = await course();
    // 12 of 18 words introduced and due long ago; a 1-minute budget fits 5 reviews at the default pace.
    let s = await open(flashItems(c.vocab.slice(0, 12).map((v) => v.id)), at('2026-09-01'));
    for (let i = 0; i < 12; i += 1) s = (await submitAnswer(answer(s, { now: at('2026-09-01', '12:01:00') }))).session;
    const plan = buildDailyPlan(await base({ plan: testPlan({ dailyMinutes: 1 }), schedules: await db.schedules.toArray() }));
    expect(plan.info.dueTotal).toBe(12);
    expect(plan.info.dueIncluded).toBe(5);
    expect(plan.info.backlog).toBe(7);
    expect(plan.info.backlogSessions).toBe(3);
    expect(plan.info.newAvailable).toBe(6);
    expect(plan.info.newIncluded).toBe(0);
    expect(plan.info.newHeldBack).toMatch(/Reviews come first/);
    expect(plan.items.every((i) => i.reason === 'overdue')).toBe(true);
  });

  it('never puts two cards for the same word in one session', async () => {
    const c = await course();
    const v = c.vocab[0];
    let s = await open([
      { key: 'a', cardId: `${v.id}|recall`, vocabId: v.id, skill: 'recall', taskType: 'flashcard', reason: 'due', state: 'pending' },
    ], at('2026-09-01'));
    s = (await submitAnswer(answer(s, { now: at('2026-09-01', '12:01:00') }))).session;
    expect(s.status).toBe('completed');
    const s2 = await open([{ key: 'b', cardId: `${v.id}|context`, vocabId: v.id, skill: 'context', taskType: 'context', reason: 'due', state: 'pending', exampleId: c.examples[0].id, segmentIndex: 0 }], at('2026-09-02'));
    await submitAnswer(answer(s2, { now: at('2026-09-02', '12:01:00') }));
    const plan = buildDailyPlan(await base({ profile: testProfile({ enabledSkills: ['recall', 'context'] }), schedules: await db.schedules.toArray() }));
    expect(plan.items.filter((i) => i.vocabId === v.id && i.taskType !== 'teach').length).toBe(1);
  });

  it('respects the daily new-word limit and reports why none were added', async () => {
    const plan = buildDailyPlan(await base({ introducedToday: 5 }));
    expect(plan.info.newIncluded).toBe(0);
    expect(plan.info.newHeldBack).toMatch(/limit of 5/);
    expect(plan.info.empty).toBe('nothing-due');
  });

  it('reports an empty course instead of inventing a session', async () => {
    const plan = buildDailyPlan(await base({ course: { lessons: [], vocab: [], examples: [] } }));
    expect(plan.items).toEqual([]);
    expect(plan.info.empty).toBe('no-content');
  });

  it('prioritises the class assignment over course order without unlocking mastery', async () => {
    const c = await course();
    const third = c.lessons[2];
    const plan = buildDailyPlan(await base({ plan: testPlan({ newPerDay: 3, assignmentLessonIds: [third.id] }) }));
    expect(plan.items.filter((i) => i.taskType === 'teach').every((i) => third.vocabularyIds.includes(i.vocabId))).toBe(true);
    expect(plan.items.find((i) => i.taskType === 'teach')?.reason).toBe('class');
    const access = lessonAccess(c, [], testProfile());
    expect(access.get(third.id)?.unlocked).toBe(false);
    expect(access.get(c.lessons[0].id)?.covered).toBe(false);
  });

  it('gates later lessons on coverage and records a class jump as a jump', async () => {
    const c = await course();
    const access = lessonAccess(c, [], testProfile());
    expect(access.get(c.lessons[0].id)?.reason).toBe('first');
    expect(access.get(c.lessons[1].id)?.unlocked).toBe(false);
    const jumped = lessonAccess(c, [], testProfile({ unlocks: [{ lessonId: c.lessons[1].id, at: 'x', reason: 'class' }] }));
    expect(jumped.get(c.lessons[1].id)?.reason).toBe('class-jump');
    expect(jumped.get(c.lessons[0].id)?.covered).toBe(false);
  });

  it('builds answer choices that cannot also be correct', async () => {
    const c = await course();
    c.vocab[1] = { ...c.vocab[1], meanings: [c.vocab[0].meanings[0]] };
    c.vocab[2] = { ...c.vocab[2], arabic: c.vocab[0].arabic };
    const ids = pickDistractors(c, c.vocab[0], 'seed');
    expect(ids.length).toBe(3);
    expect(ids).not.toContain(c.vocab[1].id);
    expect(ids).not.toContain(c.vocab[2].id);
    const chosen = ids.map((id) => c.vocab.find((v) => v.id === id)!);
    for (const x of chosen) expect(meaningsOverlap(x.meanings, c.vocab[0].meanings)).toBe(false);
  });

  it('builds lesson sessions in small batches and quizzes only from introduced words', async () => {
    const c = await course();
    const lesson = buildLessonSession({ now: at('2026-10-09'), seed: 's', course: c, profile: testProfile(), settings: testSettings({ batchSize: 3 }), schedules: [], lessonId: c.lessons[0].id });
    expect(lesson.mode).toBe('learn');
    expect(lesson.newWords).toBe(3);
    expect(buildQuiz({ seed: 's', course: c, schedules: [], mode: 'typed', count: 10, lessonIds: null, includeNew: false })).toEqual([]);
    const all = buildQuiz({ seed: 's', course: c, schedules: [], mode: 'mixed', count: 6, lessonIds: [c.lessons[0].id], includeNew: true });
    expect(all.length).toBe(6);
    expect(new Set(all.map((i) => i.vocabId)).size).toBe(6);
    const ctx = buildQuiz({ seed: 's', course: c, schedules: [], mode: 'context', count: 20, lessonIds: null, includeNew: true });
    expect(ctx.length).toBe(9);
    expect(ctx.every((i) => i.taskType === 'context' && i.exampleId)).toBe(true);
  });

  it('interleaves without ever testing a word before it has been shown', () => {
    const mk = (id: string, taskType: SessionItem['taskType']): SessionItem => ({ key: id + taskType, cardId: `${id}|recall`, vocabId: id, skill: 'recall', taskType, reason: 'new', state: 'pending' });
    const out = interleave([mk('r1', 'flashcard')], ['a', 'b', 'c', 'd'].map((id) => [mk(id, 'teach'), mk(id, 'flashcard')]));
    expect(out.length).toBe(9);
    for (const id of ['a', 'b', 'c', 'd']) {
      const t = out.findIndex((i) => i.vocabId === id && i.taskType === 'teach');
      const f = out.findIndex((i) => i.vocabId === id && i.taskType === 'flashcard');
      expect(f - t).toBeGreaterThanOrEqual(3);
    }
    // Larger sets are split into groups of three to five, never a lone word.
    expect([3, 5, 6, 7, 9, 11, 14].map((n) => chunkIntroductions(Array.from({ length: n }, (_, i) => i)).map((c) => c.length))).toEqual([[3], [5], [3, 3], [4, 3], [5, 4], [4, 4, 3], [5, 5, 4]]);
    // Reviews are used as spacing between a group being shown and tested.
    const spaced = interleave(['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7'].map((id) => mk(id, 'flashcard')), ['a', 'b', 'c'].map((id) => [mk(id, 'teach'), mk(id, 'flashcard')]));
    expect(spaced.map((i) => `${i.vocabId}${i.taskType === 'teach' ? '+' : ''}`).join(' ')).toBe('r1 r2 r3 a+ b+ c+ r4 r5 a b c r6 r7');
  });
});

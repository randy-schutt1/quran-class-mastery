import { beforeEach, describe, expect, it } from 'vitest';
import { formatOf } from '@/domain/formats';
import { buildPath, planSteps, STAGES, type PathState, type StepState } from '@/domain/path';
import { PATH } from '@/domain/path-config';
import { buildDailyPlan, type CourseData } from '@/domain/planner';
import { byExercise, firstLaterRecall } from '@/domain/reports';
import { rebuildSchedules } from '@/domain/scheduler';
import { buildStage, type StageKind } from '@/domain/stages';
import type { EventRow, SessionItem, SessionRow, VocabRow } from '@/domain/types';
import { compareWritten, sameLetters } from '@/lib/arabic-match';
import { finalizeExam, policyOf, saveExamAnswer, startSession, submitAnswer } from '@/services/study';
import { unlockLesson } from '@/services/plans';
import type { AppDb } from '@/storage/db';
import { at, freshDb, testSettings, TZ } from './fixtures';

// The Path is read from the answer log. These tests give answers through the
// real write path and check what the Path then says.

let db: AppDb;
const TAB = 'tab-a';

async function course(): Promise<CourseData> {
  return { lessons: await db.lessons.orderBy('order').toArray(), vocab: await db.vocab.orderBy('courseOrder').toArray(), examples: await db.examples.toArray() };
}

async function pathAt(now: Date): Promise<PathState> {
  const c = await course();
  const [events, schedules, profile, settings, plans] = await Promise.all([db.events.toArray(), db.schedules.toArray(), db.profile.get('local'), db.settings.get('local'), db.plans.toArray()]);
  return buildPath({ lessons: c.lessons, vocab: c.vocab, events, schedules, profile: profile!, settings: settings!, plan: plans.sort((a, b) => b.version - a.version)[0], now });
}

const stepsOf = (path: PathState): StepState[] => [...path.lessons.values()].flatMap((l) => l.steps).filter((s) => s.kind === 'step');

async function build(path: PathState, unitId: string, stage: StageKind, now: Date) {
  const c = await course();
  const [events, schedules, settings] = await Promise.all([db.events.toArray(), db.schedules.toArray(), db.settings.get('local')]);
  const steps = stepsOf(path);
  const i = steps.findIndex((s) => s.unitId === unitId);
  const known = new Set<string>([...schedules.filter((s) => s.skill === 'recall').map((s) => s.vocabId), ...events.filter((e) => e.taskType === 'teach').map((e) => e.vocabId)]);
  return buildStage({ course: c, step: steps[i], stage, schedules, unitEvents: events.filter((e) => e.unitId === unitId), recentWords: steps.slice(Math.max(0, i - 2), i).flatMap((s) => s.words), known, settings: settings!, now, tz: TZ, seed: `${unitId}:${stage}:${now.getTime()}` });
}

/** Answer every card of an ordinary session. `miss` picks the cards to get wrong. */
async function play(items: SessionItem[], now: Date, miss: (i: SessionItem) => boolean = () => false, kind: SessionRow['kind'] = 'stage'): Promise<SessionRow> {
  let s = await startSession({ kind, title: 'T', exam: false, items, budgetMinutes: null, scope: null }, TAB, now, true);
  let t = now.getTime();
  for (let guard = 0; s.status === 'active' && guard < 300; guard += 1) {
    const item = s.items[s.position];
    t += 5000;
    const outcome = item.taskType === 'teach' ? 'viewed' : miss(item) ? 'incorrect' : 'correct';
    s = (
      await submitAnswer({
        commandId: `${s.id}:${item.key}`,
        sessionId: s.id,
        itemKey: item.key,
        expectedRevision: s.revision,
        tabId: TAB,
        now: new Date(t),
        startedAt: new Date(t - 4000),
        activeMs: 4000,
        outcome,
        hintCount: 0,
        revealed: false,
        selfRating: item.taskType === 'teach' ? null : 'good',
        also: (item.group ?? []).filter((id) => id !== item.vocabId).map((vocabId) => ({ vocabId, outcome })),
      })
    ).session;
  }
  return s;
}

/** Sit a check. `wrong` holds the words to get wrong. */
async function sit(items: SessionItem[], now: Date, wrong: Set<string> = new Set()): Promise<void> {
  let s = await startSession({ kind: 'check', title: 'C', exam: true, items, budgetMinutes: null, scope: null }, TAB, now, true);
  const byId = new Map((await db.vocab.toArray()).map((v) => [v.id, v] as [string, VocabRow]));
  let t = now.getTime();
  while (s.status === 'active') {
    const item = s.items[s.position];
    t += 5000;
    const bad = wrong.has(item.vocabId);
    const typed = item.taskType !== 'recognition';
    s = await saveExamAnswer({ sessionId: s.id, itemKey: item.key, expectedRevision: s.revision, tabId: TAB, now: new Date(t), startedAt: new Date(t - 4000), activeMs: 4000, text: typed ? (bad ? 'not it' : byId.get(item.vocabId)!.meanings[0]) : null, choiceId: typed ? null : bad ? (item.choices ?? []).find((c) => c !== item.vocabId)! : item.vocabId });
  }
  await finalizeExam(s.id, new Date(t + 1000));
}

/** Take a step from wherever it stands to ready, answering everything correctly. */
async function finishStep(unitId: string, now: Date): Promise<void> {
  let t = now.getTime();
  for (let guard = 0; guard < 12; guard += 1) {
    const path = await pathAt(new Date(t));
    const step = stepsOf(path).find((s) => s.unitId === unitId)!;
    if (step.ready || !step.nextStage) return;
    const built = await build(path, unitId, step.nextStage, new Date(t));
    if (built.exam) await sit(built.items, new Date(t));
    else await play(built.items, new Date(t));
    t += 10 * 60_000;
  }
}

beforeEach(async () => {
  ({ db } = await freshDb({ lessons: 3, wordsPerLesson: 6, withExamples: true }));
});

describe('splitting a lesson into steps', () => {
  const word = (n: number, over: Partial<VocabRow> = {}): VocabRow => ({ id: `w${n}`, lessonId: 'l', order: n, courseOrder: n, arabic: String.fromCodePoint(0x628 + n, 0x64e, 0x62a + n), meanings: [`meaning ${n}`], category: 'c', exampleIds: [], sourceRef: { sourceId: 's', pdfPage: 1, printedPage: 1, label: null }, inheritedVerified: true, status: 'source-provided', spellingNotes: [], evidence: [], rev: 1, ...over });

  it('keeps steps even, in order, and never leaves a step of one', () => {
    const sizes = (n: number, size: number) => planSteps(Array.from({ length: n }, (_, i) => word(i)), size).map((c) => c.length);
    expect(sizes(12, 5)).toEqual([4, 4, 4]);
    expect(sizes(6, 5)).toEqual([3, 3]);
    expect(sizes(11, 5)).toEqual([4, 4, 3]);
    expect(sizes(5, 5)).toEqual([5]);
    expect(sizes(0, 5)).toEqual([]);
    const steps = planSteps(Array.from({ length: 11 }, (_, i) => word(i)), 5);
    expect(steps.flat().map((v) => v.id)).toEqual(Array.from({ length: 11 }, (_, i) => `w${i}`));
  });

  it('cuts a lesson into smaller steps when a step would hold entries that are easily confused', () => {
    const plain = Array.from({ length: 10 }, (_, i) => word(i));
    expect(planSteps(plain, 5).map((c) => c.length)).toEqual([5, 5]);
    // Two entries listed with the same meaning land in one step of five: the lesson is cut into steps of four or fewer.
    const shared = plain.map((v, i) => (i === 1 ? { ...v, meanings: ['meaning 0'] } : v));
    expect(Math.max(...planSteps(shared, 5).map((c) => c.length))).toBeLessThanOrEqual(PATH.confusableStepSize);
    expect(planSteps(shared, 5).flat().length).toBe(10);
  });
});

describe('the Path, read from the answers', () => {
  it('starts with the first step of the first lesson open and everything else closed', async () => {
    const path = await pathAt(at('2026-10-09'));
    const lessons = [...path.lessons.values()];
    expect(lessons.map((l) => l.unlocked)).toEqual([true, false, false]);
    expect(lessons[0].steps.map((s) => s.words.length)).toEqual([3, 3]);
    expect(path.current?.step.unitId).toBe('syn-l01#1');
    expect(path.current?.stage).toBe('s1');
    expect(lessons[0].steps[0].stages).toEqual({ s1: 'open', s2: 'locked', s3: 'locked', s4: 'locked', s5: 'locked', s6: 'locked' });
    expect(lessons[0].steps[1].stages.s1).toBe('locked');
    expect(path.hold).toBeNull();
    expect([path.stepsReady, path.stepsTotal]).toEqual([0, 6]);
  });

  it('opens each stage only when the one before it is done, and the next step only when the check is passed', async () => {
    let now = at('2026-10-09', '09:00:00');
    const seen: string[] = [];
    for (let guard = 0; guard < 10; guard += 1) {
      const path = await pathAt(now);
      const step = stepsOf(path)[0];
      if (step.ready) break;
      seen.push(step.nextStage as string);
      // Until the check is passed the second step stays closed.
      expect(stepsOf(path)[1].stages.s1).toBe('locked');
      const built = await build(path, step.unitId, step.nextStage as StageKind, now);
      expect(built.items.length).toBeGreaterThan(0);
      if (built.exam) await sit(built.items, now);
      else await play(built.items, now);
      now = new Date(now.getTime() + 10 * 60_000);
    }
    expect(seen).toEqual(['s1', 's2', 's3', 's4', 's5', 's6']);
    const after = await pathAt(now);
    expect(stepsOf(after)[0].ready).toBe(true);
    expect(stepsOf(after)[0].stages).toEqual({ s1: 'done', s2: 'done', s3: 'done', s4: 'done', s5: 'done', s6: 'done' });
    expect(after.current?.step.unitId).toBe('syn-l01#2');
    // The lesson after is still closed: one of this lesson's two steps is not ready.
    expect(after.lessons.get('syn-l02')?.unlocked).toBe(false);
    await finishStep('syn-l01#2', new Date(now.getTime() + 3600_000));
    const done = await pathAt(new Date(now.getTime() + 2 * 3600_000));
    expect(done.lessons.get('syn-l01')?.ready).toBe(true);
    expect(done.lessons.get('syn-l02')?.unlocked).toBe(true);
    expect(done.lessons.get('syn-l02')?.reason).toBe('earlier-lessons-ready');
  });

  it('meeting a word is not recalling it: the first stage alone moves no schedule and opens nothing but the second', async () => {
    const now = at('2026-10-09');
    const path = await pathAt(now);
    const s1 = await build(path, 'syn-l01#1', 's1', now);
    // Each word is shown, then asked about one word later, never straight away.
    expect(s1.items.slice(0, 3).map((i) => formatOf(i))).toEqual(['teach', 'teach', 'mc-meaning']);
    expect(s1.items[2].vocabId).toBe(s1.items[0].vocabId);
    await play(s1.items, now);
    expect(await db.schedules.count()).toBe(0);
    const after = stepsOf(await pathAt(now))[0];
    expect([after.stages.s1, after.stages.s2, after.stages.s3]).toEqual(['done', 'open', 'locked']);
    expect(after.started).toBe(true);
  });

  it('a recall counts toward readiness only when other cards stood between it and the answer', async () => {
    const now = at('2026-10-09');
    const words = (await course()).vocab.slice(0, 3);
    const tags = { unitId: 'syn-l01#1', stage: 's2' as const };
    const teach = (v: VocabRow): SessionItem => ({ key: '', cardId: `${v.id}|recall`, vocabId: v.id, skill: 'recall', taskType: 'teach', format: 'teach', reason: 'step', state: 'pending', unitId: 'syn-l01#1', stage: 's1', unitWords: words.map((w) => w.id) });
    const typed = (v: VocabRow): SessionItem => ({ key: '', cardId: `${v.id}|recall`, vocabId: v.id, skill: 'recall', taskType: 'typed', format: 'typed-meaning', reason: 'step', state: 'pending', ...tags });
    // Shown and asked at once: correct, but not evidence.
    await play([teach(words[0]), typed(words[0])], now);
    expect(stepsOf(await pathAt(now))[0].unmet.s2).toContain(words[0].id);
    // Asked again in a later session with nothing shown first: that counts.
    await play([typed(words[0])], new Date(now.getTime() + 600_000));
    expect(stepsOf(await pathAt(now))[0].unmet.s2).not.toContain(words[0].id);
  });

  it('asks for each word twice in the recall stage, with other cards between the two', async () => {
    ({ db } = await freshDb({ lessons: 2, wordsPerLesson: 5 }));
    const now = at('2026-10-09');
    let path = await pathAt(now);
    await play((await build(path, 'syn-l01#1', 's1', now)).items, now);
    path = await pathAt(now);
    const s2 = await build(path, 'syn-l01#1', 's2', now);
    const step = stepsOf(path)[0];
    expect(step.words.length).toBe(5);
    for (const w of step.words) {
      const where = s2.items.map((it, i) => (it.vocabId === w ? i : -1)).filter((i) => i >= 0);
      expect(where.length).toBe(2);
      expect(where[1] - where[0] - 1).toBeGreaterThanOrEqual(PATH.recallSpacing);
    }
    // Not in the order the words were taught.
    expect(s2.items.slice(0, 5).map((i) => i.vocabId)).not.toEqual(step.words);
  });

  it('a word missed in the check gets another look and a re-check before the step is ready', async () => {
    let now = at('2026-10-09', '09:00:00');
    for (const stage of ['s1', 's2', 's3', 's4', 's5'] as StageKind[]) {
      await play((await build(await pathAt(now), 'syn-l01#1', stage, now)).items, now);
      now = new Date(now.getTime() + 600_000);
    }
    let path = await pathAt(now);
    const missed = stepsOf(path)[0].words[1];
    const check = await build(path, 'syn-l01#1', 's6', now);
    expect(check.exam).toBe(true);
    expect(check.items.every((i) => i.runSize === check.items.length && i.stage === 's6')).toBe(true);
    await sit(check.items, now, new Set([missed]));
    path = await pathAt(now);
    let step = stepsOf(path)[0];
    expect(step.ready).toBe(false);
    expect(step.check).toMatchObject({ runs: 1, missed: [missed], needsRepair: true });
    expect(stepsOf(path)[1].stages.s1).toBe('locked');

    now = new Date(now.getTime() + 600_000);
    const repair = await build(path, 'syn-l01#1', 'repair', now);
    expect(repair.items[0]).toMatchObject({ taskType: 'teach', vocabId: missed, stage: 'repair' });
    expect(repair.items.filter((i) => i.vocabId === missed && i.taskType !== 'teach').length).toBe(2);
    await play(repair.items, now);
    step = stepsOf(await pathAt(now))[0];
    expect(step.check.needsRepair).toBe(false);
    expect(step.ready).toBe(false);

    now = new Date(now.getTime() + 600_000);
    const again = await build(await pathAt(now), 'syn-l01#1', 's6r', now);
    expect(again.items.map((i) => i.vocabId)).toEqual([missed]);
    await sit(again.items, now);
    step = stepsOf(await pathAt(now))[0];
    expect(step.ready).toBe(true);
    expect(step.carried).toEqual([]);
  });

  it('an answer corrected by hand on the results page is saved as correct but does not pass a step check', async () => {
    let now = at('2026-10-09', '09:00:00');
    for (const stage of ['s1', 's2', 's3', 's4', 's5'] as StageKind[]) {
      await play((await build(await pathAt(now), 'syn-l01#1', stage, now)).items, now);
      now = new Date(now.getTime() + 600_000);
    }
    const check = await build(await pathAt(now), 'syn-l01#1', 's6', now);
    const s = await startSession({ kind: 'check', title: 'C', exam: true, items: check.items, budgetMinutes: null, scope: null }, TAB, now, true);
    const byId = new Map((await db.vocab.toArray()).map((v) => [v.id, v] as [string, VocabRow]));
    let live = s;
    const typed = live.items.filter((i) => i.taskType !== 'recognition');
    const corrected = typed[0];
    while (live.status === 'active') {
      const item = live.items[live.position];
      const t = new Date(now.getTime() + live.position * 5000 + 5000);
      const text = item.taskType === 'recognition' ? null : item.key === corrected.key ? 'my own wording' : byId.get(item.vocabId)!.meanings[0];
      live = await saveExamAnswer({ sessionId: live.id, itemKey: item.key, expectedRevision: live.revision, tabId: TAB, now: t, startedAt: new Date(t.getTime() - 4000), activeMs: 4000, text, choiceId: item.taskType === 'recognition' ? item.vocabId : null });
    }
    const { setExamOverride } = await import('@/services/study');
    await setExamOverride(live.id, corrected.key, 'correct');
    await finalizeExam(live.id, new Date(now.getTime() + 120_000));
    const saved = (await db.events.toArray()).find((e) => e.sessionId === live.id && e.vocabId === corrected.vocabId && e.taskType !== 'recognition')!;
    expect([saved.outcome, saved.manualOverride]).toEqual(['correct', true]);
    const step = stepsOf(await pathAt(new Date(now.getTime() + 180_000)))[0];
    expect(step.ready).toBe(false);
    expect(step.check.missed).toEqual([corrected.vocabId]);
  });

  it('after three check runs a step goes forward with its missed words carried, rather than blocking for ever', async () => {
    let now = at('2026-10-09', '09:00:00');
    for (const stage of ['s1', 's2', 's3', 's4', 's5'] as StageKind[]) {
      await play((await build(await pathAt(now), 'syn-l01#1', stage, now)).items, now);
      now = new Date(now.getTime() + 600_000);
    }
    const missed = stepsOf(await pathAt(now))[0].words[0];
    await sit((await build(await pathAt(now), 'syn-l01#1', 's6', now)).items, now, new Set([missed]));
    for (let run = 0; run < 2; run += 1) {
      now = new Date(now.getTime() + 600_000);
      expect(stepsOf(await pathAt(now))[0].ready).toBe(false);
      await sit((await build(await pathAt(now), 'syn-l01#1', 's6r', now)).items, now, new Set([missed]));
    }
    const path = await pathAt(now);
    const step = stepsOf(path)[0];
    expect(step.check.runs).toBe(PATH.maxCheckRuns);
    expect(step.ready).toBe(true);
    expect(step.carried).toEqual([missed]);
    expect(path.current?.step.unitId).toBe('syn-l01#2');
  });

  it('words introduced before steps existed are never taught again and lock nothing', async () => {
    const c = await course();
    const flash = (v: VocabRow): SessionItem => ({ key: '', cardId: `${v.id}|recall`, vocabId: v.id, skill: 'recall', taskType: 'flashcard', reason: 'new', state: 'pending' });
    // The whole first lesson and two words of the second, answered the old way.
    await play([...c.vocab.slice(0, 8)].map(flash), at('2026-10-01'), () => false, 'lesson');
    const path = await pathAt(at('2026-10-09'));
    const first = path.lessons.get('syn-l01')!;
    expect(first.steps.map((s) => [s.kind, s.words.length, s.ready])).toEqual([['earlier', 6, true]]);
    expect(first.ready).toBe(true);
    const second = path.lessons.get('syn-l02')!;
    expect(second.unlocked).toBe(true);
    expect(second.steps.map((s) => [s.kind, s.words.length, s.ready])).toEqual([['earlier', 2, true], ['step', 4, false]]);
    // Going on means the remaining four words, as a step.
    expect(path.current?.step.words).toEqual(c.vocab.slice(8, 12).map((v) => v.id));
    expect(path.lessons.get('syn-l03')?.unlocked).toBe(false);
  });

  it('holds a new step while too many words wait for their first later-day recall, and never holds a class lesson', async () => {
    const c = await course();
    await db.settings.update('local', { maxUnconfirmed: 4 });
    const flash = (v: VocabRow): SessionItem => ({ key: '', cardId: `${v.id}|recall`, vocabId: v.id, skill: 'recall', taskType: 'flashcard', reason: 'new', state: 'pending' });
    await play(c.vocab.slice(0, 6).map(flash), at('2026-10-09', '09:00:00'), () => false, 'lesson');
    let path = await pathAt(at('2026-10-09', '10:00:00'));
    expect(path.unconfirmed).toBe(6);
    expect(path.current?.lesson.id).toBe('syn-l02');
    expect(path.hold?.kind).toBe('unconfirmed');
    // A step already begun is never held.
    await db.settings.update('local', { maxUnconfirmed: 15 });
    path = await pathAt(at('2026-10-09', '10:00:00'));
    expect(path.hold).toBeNull();
    await play((await build(path, 'syn-l02#1', 's1', at('2026-10-09', '10:05:00'))).items, at('2026-10-09', '10:05:00'));
    await db.settings.update('local', { maxUnconfirmed: 4 });
    expect((await pathAt(at('2026-10-09', '10:30:00'))).hold).toBeNull();
    // A lesson opened for class is not held either.
    await unlockLesson('syn-l03', 'class', at('2026-10-09', '10:40:00'));
    await db.plans.toCollection().modify({ assignmentLessonIds: ['syn-l03'] });
    path = await pathAt(at('2026-10-09', '10:45:00'));
    expect(path.current?.lesson.id).toBe('syn-l03');
    expect(path.lessons.get('syn-l03')?.reason).toBe('class');
    expect(path.hold).toBeNull();
  });

  it('applies the daily new-word limit to the Path', async () => {
    await db.plans.toCollection().modify({ newPerDay: 4 });
    const now = at('2026-10-09', '09:00:00');
    await finishStep('syn-l01#1', now);
    const later = at('2026-10-09', '15:00:00');
    const path = await pathAt(later);
    expect(path.current?.step.unitId).toBe('syn-l01#2');
    // Three words entered today; three more would pass the limit of four.
    expect(path.hold?.kind).toBe('daily-limit');
    expect((await pathAt(at('2026-10-10', '09:00:00'))).hold).toBeNull();
  });

  it('is the same on a second device that has only the answers', async () => {
    await finishStep('syn-l01#1', at('2026-10-09', '09:00:00'));
    await play((await build(await pathAt(at('2026-10-09', '11:00:00')), 'syn-l01#2', 's1', at('2026-10-09', '11:00:00'))).items, at('2026-10-09', '11:00:00'));
    const here = await pathAt(at('2026-10-09', '12:00:00'));
    const events = await db.events.toArray();
    // Another device: same course, no sessions, schedules rebuilt from the answers that arrived.
    ({ db } = await freshDb({ lessons: 3, wordsPerLesson: 6, withExamples: true }));
    await db.events.bulkAdd(events);
    await db.schedules.bulkPut([...rebuildSchedules(events, policyOf(testSettings())).values()]);
    const there = await pathAt(at('2026-10-09', '12:00:00'));
    expect(JSON.stringify([...there.lessons.values()])).toBe(JSON.stringify([...here.lessons.values()]));
    expect(there.current?.step.unitId).toBe(here.current?.step.unitId);
    expect(there.current?.stage).toBe('s2');
  });

  it('coming back on a later day starts with one recall of each word, and that recall is delayed evidence', async () => {
    const day1 = at('2026-10-09', '09:00:00');
    for (const stage of ['s1', 's2'] as StageKind[]) await play((await build(await pathAt(day1), 'syn-l01#1', stage, day1)).items, day1);
    const day2 = at('2026-10-10', '09:00:00');
    const path = await pathAt(day2);
    const s3 = await build(path, 'syn-l01#1', 's3', day2);
    const warm = s3.items.filter((i) => i.stage === 'warmup');
    expect(warm.map((i) => i.vocabId).sort()).toEqual([...stepsOf(path)[0].words].sort());
    expect(s3.items.slice(0, warm.length).every((i) => i.stage === 'warmup')).toBe(true);
    await play(s3.items, day2);
    const rows = (await db.schedules.toArray()).filter((s) => stepsOf(path)[0].words.includes(s.vocabId));
    expect(rows.every((s) => s.stats.delayedCorrect === 1)).toBe(true);
    // The same day's later stages do not warm up again.
    const s4 = await build(await pathAt(day2), 'syn-l01#1', 's4', new Date(day2.getTime() + 600_000));
    expect(s4.items.some((i) => i.stage === 'warmup')).toBe(false);
  });

  it('reports the first later-day recall of words learned in steps apart from words introduced earlier, and accuracy by exercise', async () => {
    const c = await course();
    const flash = (v: VocabRow): SessionItem => ({ key: '', cardId: `${v.id}|recall`, vocabId: v.id, skill: 'recall', taskType: 'flashcard', reason: 'new', state: 'pending' });
    // Lesson 3's first two words the old way, lesson 1's first step through its stages. Both on day one.
    await play(c.vocab.slice(12, 14).map(flash), at('2026-10-09', '08:00:00'), () => false, 'lesson');
    for (const stage of ['s1', 's2'] as StageKind[]) await play((await build(await pathAt(at('2026-10-09', '09:00:00')), 'syn-l01#1', stage, at('2026-10-09', '09:00:00'))).items, at('2026-10-09', '09:00:00'));
    // Day two: the step's warm-up (one word missed), and the two older words by flashcard.
    const day2 = at('2026-10-10', '09:00:00');
    const step = stepsOf(await pathAt(day2))[0];
    await play((await build(await pathAt(day2), 'syn-l01#1', 's3', day2)).items, day2, (i) => i.stage === 'warmup' && i.vocabId === step.words[0] && !i.requeueOf);
    await play(c.vocab.slice(12, 14).map(flash), at('2026-10-10', '10:00:00'), () => false, 'extra');
    const events = await db.events.toArray();
    const first = firstLaterRecall(events);
    expect(first.steps).toMatchObject({ correct: 2, attempts: 3 });
    expect(first.earlier).toMatchObject({ correct: 2, attempts: 2 });
    const rows = byExercise(events);
    expect(rows.find((r) => r.format === 'mc-meaning')?.r).toMatchObject({ correct: 3, attempts: 3 });
    // The step's words were typed on day one and again in the warm-up; same-session repeats are left out.
    expect(rows.find((r) => r.format === 'typed-meaning')?.r.attempts).toBeGreaterThanOrEqual(6);
    expect(rows.every((r) => r.label.length > 0)).toBe(true);
  });

  it('mixes earlier words into a step’s stages, and never the step’s own words twice as reviews', async () => {
    await finishStep('syn-l01#1', at('2026-10-08', '09:00:00'));
    await finishStep('syn-l01#2', at('2026-10-08', '13:00:00'));
    const now = at('2026-10-09', '09:00:00');
    let path = await pathAt(now);
    expect(path.current?.step.unitId).toBe('syn-l02#1');
    await play((await build(path, 'syn-l02#1', 's1', now)).items, now);
    path = await pathAt(now);
    const step = stepsOf(path).find((s) => s.unitId === 'syn-l02#1')!;
    for (const stage of ['s2', 's5'] as StageKind[]) {
      const built = await build(path, 'syn-l02#1', stage, now);
      const outside = built.items.filter((i) => !step.words.includes(i.vocabId));
      expect(outside.length).toBeGreaterThan(0);
      expect(outside.every((i) => i.stage === 'review' && ['weak', 'due', 'recent', 'older'].includes(i.reason))).toBe(true);
      expect(new Set(outside.map((i) => i.vocabId)).size).toBe(outside.length);
    }
  });

  it('today’s session is the due reviews followed by the next stage, and never includes the check', async () => {
    await finishStep('syn-l01#1', at('2026-10-08', '09:00:00'));
    const now = at('2026-10-10', '09:00:00');
    const c = await course();
    const path = await pathAt(now);
    const [schedules, profile, settings, plans] = await Promise.all([db.schedules.toArray(), db.profile.get('local'), db.settings.get('local'), db.plans.toArray()]);
    const stage = await build(path, path.current!.step.unitId, path.current!.stage as StageKind, now);
    const plan = buildDailyPlan({ now, seed: 'x', course: c, plan: plans[0], profile: profile!, settings: settings!, schedules, introducedToday: 0, observedSeconds: null, path: { items: stage.items, held: null } });
    const firstStage = plan.items.findIndex((i) => i.unitId === 'syn-l01#2');
    expect(firstStage).toBeGreaterThan(0);
    expect(plan.items.slice(0, firstStage).every((i) => !i.unitId)).toBe(true);
    expect(plan.items.slice(firstStage).every((i) => i.unitId === 'syn-l01#2')).toBe(true);
    expect(plan.info.counts.step).toBe(3);
    // With the Path given, no word is introduced the old way.
    expect(plan.items.filter((i) => i.taskType === 'teach' && !i.unitId)).toEqual([]);
    const held = buildDailyPlan({ now, seed: 'x', course: c, plan: plans[0], profile: profile!, settings: settings!, schedules, introducedToday: 0, observedSeconds: null, path: { items: [], held: 'Your step check is ready.' } });
    expect(held.items.every((i) => !i.unitId)).toBe(true);
  });

  it('every stage of every step of the built-in course can be built', async () => {
    const { readFileSync } = await import('node:fs');
    const { parsePack } = await import('@/domain/content');
    const parsed = parsePack(JSON.parse(readFileSync('course/pack.json', 'utf8'))).parsed!;
    const real: CourseData = { lessons: parsed.lessons, vocab: parsed.vocabulary, examples: parsed.examples };
    const now = at('2026-10-09');
    const path = buildPath({ lessons: real.lessons, vocab: real.vocab, events: [], schedules: [], profile: { unlocks: [], timezone: TZ }, settings: testSettings(), plan: { assignmentLessonIds: [], newPerDay: 8, dailyMinutes: 10 }, now });
    const steps = stepsOf(path);
    expect(path.stepsTotal).toBe(steps.length);
    expect(steps.flatMap((s) => s.words).length).toBe(466);
    expect(Math.max(...steps.map((s) => s.words.length))).toBeLessThanOrEqual(PATH.stepSize);
    expect(steps.filter((s) => s.words.length < 2).length).toBe(0);
    for (const step of steps) {
      for (const stage of [...STAGES, 'repair', 's6r'] as StageKind[]) {
        const built = buildStage({ course: real, step, stage, schedules: [], unitEvents: [], recentWords: [], known: new Set(), settings: testSettings(), now, tz: TZ, seed: `${step.unitId}:${stage}` });
        expect(built.items.length).toBeGreaterThan(0);
        for (const it of built.items) {
          // A card with choices always offers the right answer, once, among at least two.
          if (it.choices) {
            expect(it.choices.length).toBeGreaterThanOrEqual(2);
            expect(new Set(it.choices).size).toBe(it.choices.length);
            for (const id of it.group ?? [it.vocabId]) if (formatOf(it) !== 'match') expect(it.choices).toContain(id);
          }
        }
        // Every word of the step is asked about in every stage.
        const asked = new Set(built.items.flatMap((i) => [i.vocabId, ...(i.group ?? [])]));
        const spelled = (id: string) => real.vocab.find((v) => v.id === id)!.arabic.normalize('NFC');
        for (const w of step.words) expect([...asked].some((a) => spelled(a) === spelled(w))).toBe(true);
      }
    }
  });
});

describe('comparing written Arabic', () => {
  // Invented letter sequences, built from code points. No course word appears here.
  const cp = (...points: number[]) => String.fromCodePoint(...points);
  const BA = 0x628, TA = 0x62a, KAF = 0x643, ALEF = 0x627, LAM = 0x644, MEEM = 0x645;
  const FATHA = 0x64e, KASRA = 0x650, SUKUN = 0x652, SMALL_SUKUN = 0x6e1, SMALL_ALEF = 0x670;
  // ba, a small alef after it, ta, alef: the small alef may be written out as a full one.
  const word = cp(BA, FATHA, SMALL_ALEF, TA, FATHA, ALEF);

  it('needs the letters and never the marks', () => {
    expect(compareWritten(word, word)).toBe('exact');
    expect(compareWritten(cp(BA, TA, ALEF), word)).toBe('letters');
    // The small alef written out as a full one is the same word.
    expect(compareWritten(cp(BA, ALEF, TA, ALEF), word)).toBe('letters');
    expect(compareWritten(cp(BA, TA), word)).toBe('near');
    expect(compareWritten(cp(KAF, LAM, MEEM), word)).toBe('wrong');
    expect(compareWritten('   ', word)).toBe('wrong');
  });

  it('treats the two ways of writing a mark as one, and a different vowel as a different spelling of the same letters', () => {
    const a = cp(BA, KASRA, TA, SMALL_SUKUN, KAF, FATHA);
    const b = cp(BA, KASRA, TA, SUKUN, KAF, FATHA);
    expect(compareWritten(b, a)).toBe('exact');
    expect(compareWritten(cp(BA, FATHA, TA, SUKUN, KAF, FATHA), a)).toBe('letters');
    expect(sameLetters(a, b)).toBe(true);
  });
});

export type { EventRow };

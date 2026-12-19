import { beforeEach, describe, expect, it } from 'vitest';
import { formatOf, itemShape } from '@/domain/formats';
import { buildPath, planSteps, STAGES, type PathState, type StepState } from '@/domain/path';
import { PATH } from '@/domain/path-config';
import { buildDailyPlan, type CourseData } from '@/domain/planner';
import { byExercise, firstLaterRecall } from '@/domain/reports';
import { rebuildSchedules } from '@/domain/scheduler';
import { buildStage, spread, type StageKind } from '@/domain/stages';
import type { EventRow, SessionItem, SessionRow, VocabRow } from '@/domain/types';
import { compareWritten, sameLetters } from '@/lib/arabic-match';
import { endSession, finalizeExam, policyOf, saveExamAnswer, startSession, submitAnswer } from '@/services/study';
import { unlockLesson } from '@/services/plans';
import type { AppDb } from '@/storage/db';
import { studyDateOf } from '@/lib/time';
import { at, freshDb, testSettings, TZ } from './fixtures';
import { COURSE_FILES } from '../../scripts/course-files.mjs';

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

/** Sit a check. `wrong` holds the words to get wrong; `only` narrows that to their typed or their chosen questions. */
async function sit(items: SessionItem[], now: Date, wrong: Set<string> = new Set(), only?: 'typed' | 'chosen'): Promise<void> {
  let s = await startSession({ kind: 'check', title: 'C', exam: true, items, budgetMinutes: null, scope: null }, TAB, now, true);
  const byId = new Map((await db.vocab.toArray()).map((v) => [v.id, v] as [string, VocabRow]));
  let t = now.getTime();
  while (s.status === 'active') {
    const item = s.items[s.position];
    t += 5000;
    const typed = item.taskType !== 'recognition';
    const bad = wrong.has(item.vocabId) && (!only || (only === 'typed') === typed);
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
    expect(lessons[0].steps[0].stages).toEqual({ s1: 'open', s2: 'locked', s3: 'locked', s4: 'locked', st: 'locked', s5: 'locked', s6: 'locked' });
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
    expect(seen).toEqual(['s1', 's2', 's3', 's4', 'st', 's5', 's6']);
    const after = await pathAt(now);
    expect(stepsOf(after)[0].ready).toBe(true);
    expect(stepsOf(after)[0].stages).toEqual({ s1: 'done', s2: 'done', s3: 'done', s4: 'done', st: 'done', s5: 'done', s6: 'done' });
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

  it('a word missed twice in a stage does not hold it: the stage is done, and the next one opens with that word', async () => {
    const now = at('2026-10-09', '09:00:00');
    await play((await build(await pathAt(now), 'syn-l01#1', 's1', now)).items, now);
    let path = await pathAt(now);
    const hard = stepsOf(path)[0].words[1];
    // Recall: every card for one word is missed, its easier return included.
    await play((await build(path, 'syn-l01#1', 's2', now)).items, new Date(now.getTime() + 600_000), (i) => i.vocabId === hard);
    const later = new Date(now.getTime() + 1_200_000);
    path = await pathAt(later);
    let step = stepsOf(path)[0];
    expect(step.unmet.s2).toEqual([hard]);
    expect(step.stageCarried.s2).toEqual([hard]);
    // The stage does not wait for it. The next stage is open, and is where "continue" goes.
    expect([step.stages.s2, step.stages.s3, step.nextStage]).toEqual(['done', 'open', 's3']);

    // Arabic from meaning opens with a recall of that word, credited to the stage it is still owed in.
    const third = await build(path, 'syn-l01#1', 's3', later);
    expect(third.items[0]).toMatchObject({ vocabId: hard, format: 'typed-meaning', stage: 's2' });
    expect(third.items.filter((i) => i.stage === 's2').length).toBe(1);
    await play(third.items, later);
    step = stepsOf(await pathAt(new Date(later.getTime() + 600_000)))[0];
    // Recalled there with nothing in front of it: the recall stage is now met in full, and nothing is carried.
    expect([step.unmet.s2, step.stageCarried.s2, step.stages.s3]).toEqual([[], [], 'done']);
  });

  it('one miss in a stage is not enough to carry a word on: the stage stays open for it', async () => {
    const now = at('2026-10-09', '09:00:00');
    await play((await build(await pathAt(now), 'syn-l01#1', 's1', now)).items, now);
    const path = await pathAt(now);
    const hard = stepsOf(path)[0].words[1];
    const second = await build(path, 'syn-l01#1', 's2', now);
    // Missed on its first card only, and its second planned recall is never reached.
    const firstCard = second.items.find((i) => i.vocabId === hard)!;
    let s = await startSession({ kind: 'stage', title: 'T', exam: false, items: second.items, budgetMinutes: null, scope: null }, TAB, new Date(now.getTime() + 600_000), true);
    let t = now.getTime() + 600_000;
    for (let guard = 0; s.status === 'active' && guard < 300; guard += 1) {
      const item = s.items[s.position];
      if (item.vocabId === hard && item.key !== s.items.find((i) => i.cardId === firstCard.cardId)?.key) break;
      t += 5000;
      s = (await submitAnswer({ commandId: `${s.id}:${item.key}`, sessionId: s.id, itemKey: item.key, expectedRevision: s.revision, tabId: TAB, now: new Date(t), startedAt: new Date(t - 4000), activeMs: 4000, outcome: item.vocabId === hard ? 'incorrect' : 'correct', hintCount: 0, revealed: false, selfRating: 'good' })).session;
    }
    const step = stepsOf(await pathAt(new Date(t + 60_000)))[0];
    expect(step.unmet.s2).toContain(hard);
    expect(step.stageCarried.s2).toEqual([]);
    expect([step.stages.s2, step.stages.s3]).toEqual(['open', 'locked']);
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
    // Its typed question alone is missed: the check as a whole stays within the pass mark.
    await sit(check.items, now, new Set([missed]), 'typed');
    path = await pathAt(now);
    let step = stepsOf(path)[0];
    expect(step.ready).toBe(false);
    expect(step.check).toMatchObject({ runs: 1, missed: [missed], needsRepair: true, needTyped: [missed], needArabic: [], lowScore: null });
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
    expect(again.items.map((i) => [i.vocabId, formatOf(i)])).toEqual([[missed, 'typed-meaning']]);
    await sit(again.items, now);
    step = stepsOf(await pathAt(now))[0];
    expect(step.ready).toBe(true);
    expect(step.carried).toEqual([]);
  });

  it('passing the check takes the pass mark as well as every word typed: under it, words missed from the meaning are re-checked from the meaning', async () => {
    const start = at('2026-10-01');
    let t = start.getTime();
    for (let guard = 0; guard < 8; guard += 1) {
      const path = await pathAt(new Date(t));
      const step = stepsOf(path)[0];
      if (step.nextStage === 's6') break;
      await play((await build(path, step.unitId, step.nextStage!, new Date(t))).items, new Date(t));
      t += 10 * 60_000;
    }
    let path = await pathAt(new Date(t));
    let step = stepsOf(path)[0];
    const check = await build(path, step.unitId, 's6', new Date(t));
    const chosen = check.items.filter((i) => i.taskType === 'recognition' && step.words.includes(i.vocabId));
    expect(chosen.length).toBeGreaterThanOrEqual(2);
    // Every meaning typed correctly, but two of the questions asked from the meaning are missed.
    const missed = new Set(chosen.slice(0, 2).map((i) => i.vocabId));
    await sit(check.items, new Date(t), missed, 'chosen');
    t += 10 * 60_000;
    path = await pathAt(new Date(t));
    step = stepsOf(path)[0];
    const score = (check.items.length - 2) / check.items.length;
    expect(score).toBeLessThan(0.8);
    expect(step.ready).toBe(false);
    expect(step.check.needTyped).toEqual([]);
    expect(new Set(step.check.needArabic)).toEqual(missed);
    expect(step.check.lowScore).toBeCloseTo(score, 5);
    expect(new Set(step.check.missed)).toEqual(missed);

    // Another look. Because these words were missed from the meaning, it also asks for each of them from the meaning,
    // after its two recalls: first among four, then in the word bank.
    const look = await build(path, step.unitId, 'repair', new Date(t));
    for (const w of missed) {
      const forms = look.items.filter((i) => i.vocabId === w).map((i) => formatOf(i));
      expect(forms.slice(0, 3)).toEqual(['teach', 'typed-meaning', 'typed-meaning']);
      expect(forms.slice(3)).toEqual(['mc-arabic', 'bank-arabic']);
    }
    // A word that was not missed is not asked for from the meaning again.
    expect(look.items.filter((i) => !missed.has(i.vocabId) && formatOf(i) !== 'typed-meaning')).toEqual([]);
    await play(look.items, new Date(t));
    t += 10 * 60_000;
    path = await pathAt(new Date(t));
    const again = await build(path, step.unitId, 's6r', new Date(t));
    expect(again.items.map((i) => [i.taskType, formatOf(i)])).toEqual([...missed].map(() => ['recognition', 'mc-arabic']));
    expect(new Set(again.items.map((i) => i.vocabId))).toEqual(missed);
    await sit(again.items, new Date(t));
    step = stepsOf(await pathAt(new Date(t + 60_000)))[0];
    expect([step.ready, step.carried, step.check.needArabic]).toEqual([true, [], []]);
  });

  it('within the pass mark, one slip on a question asked from the meaning does not hold the step; a lower pass mark in Settings lets more through', async () => {
    let t = at('2026-10-01').getTime();
    for (let guard = 0; guard < 8; guard += 1) {
      const path = await pathAt(new Date(t));
      const step = stepsOf(path)[0];
      if (step.nextStage === 's6') break;
      await play((await build(path, step.unitId, step.nextStage!, new Date(t))).items, new Date(t));
      t += 10 * 60_000;
    }
    const path = await pathAt(new Date(t));
    const step = stepsOf(path)[0];
    const check = await build(path, step.unitId, 's6', new Date(t));
    const chosen = check.items.filter((i) => i.taskType === 'recognition' && step.words.includes(i.vocabId));
    await sit(check.items, new Date(t), new Set([chosen[0].vocabId]), 'chosen');
    const after = stepsOf(await pathAt(new Date(t + 60_000)))[0];
    expect((check.items.length - 1) / check.items.length).toBeGreaterThanOrEqual(0.8);
    expect([after.ready, after.check.lowScore, after.check.needArabic]).toEqual([true, null, []]);

    // The same answers read with a pass mark of 90% do not pass.
    const c = await course();
    const [events, schedules, profile, settings, plans] = await Promise.all([db.events.toArray(), db.schedules.toArray(), db.profile.get('local'), db.settings.get('local'), db.plans.toArray()]);
    const strict = buildPath({ lessons: c.lessons, vocab: c.vocab, events, schedules, profile: profile!, settings: { ...settings!, checkPassPct: 90 }, plan: plans.sort((a, b) => b.version - a.version)[0], now: new Date(t + 60_000) });
    const strictStep = [...strict.lessons.values()].flatMap((l) => l.steps)[0];
    expect([strictStep.ready, strictStep.check.needArabic]).toEqual([false, [chosen[0].vocabId]]);
  });

  it('after a check under the hard-step mark, the first three stages open again for the missed words from the next day', async () => {
    let t = at('2026-10-01', '09:00:00').getTime();
    for (let guard = 0; guard < 8; guard += 1) {
      const path = await pathAt(new Date(t));
      const step = stepsOf(path)[0];
      if (step.nextStage === 's6') break;
      await play((await build(path, step.unitId, step.nextStage!, new Date(t))).items, new Date(t));
      t += 10 * 60_000;
    }
    let path = await pathAt(new Date(t));
    let step = stepsOf(path)[0];
    const check = await build(path, step.unitId, 's6', new Date(t));
    // Two of the step's words are missed every way they are asked.
    const missed = new Set(step.words.slice(0, 2));
    await sit(check.items, new Date(t), missed);
    const wrong = check.items.filter((i) => missed.has(i.vocabId)).length;
    expect((check.items.length - wrong) / check.items.length).toBeLessThan(PATH.hardStepBelow);

    // The same day: the stages stay as they were, and the short look is on offer.
    t += 10 * 60_000;
    path = await pathAt(new Date(t));
    step = stepsOf(path)[0];
    expect([step.reopened, step.stages.s1, step.stages.s2, step.stages.s3, step.check.needsRepair, step.nextStage]).toEqual([false, 'done', 'done', 'done', true, 's6']);

    // The next day: Meet, Recall and Arabic from meaning are open again, for those two words, and the check waits for them.
    const day2 = at('2026-10-02', '09:00:00');
    path = await pathAt(day2);
    step = stepsOf(path)[0];
    expect(step.reopened).toBe(true);
    expect([step.stages.s1, step.stages.s2, step.stages.s3, step.stages.s4, step.stages.s5, step.stages.s6]).toEqual(['open', 'locked', 'locked', 'done', 'done', 'locked']);
    expect(new Set(step.unmet.s1)).toEqual(missed);
    expect([step.nextStage, step.check.needsRepair]).toEqual(['s1', false]);
    // Opening a stage again is not opening a new step: nothing holds it, and those words are not new words of the day.
    expect(path.hold).toBeNull();
    expect(path.current?.step.unitId).toBe(step.unitId);

    let now = day2.getTime();
    for (const stage of ['s1', 's2', 's3'] as StageKind[]) {
      path = await pathAt(new Date(now));
      step = stepsOf(path)[0];
      expect(step.nextStage).toBe(stage);
      const built = await build(path, step.unitId, stage, new Date(now));
      // Only the missed words are worked again (the matching board alone may show others).
      expect(built.items.filter((i) => formatOf(i) !== 'match' && !i.stage?.startsWith('review') && i.stage === stage).every((i) => missed.has(i.vocabId))).toBe(true);
      if (stage === 's1') expect(new Set(built.items.filter((i) => i.taskType === 'teach').map((i) => i.vocabId))).toEqual(missed);
      await play(built.items, new Date(now));
      now += 10 * 60_000;
    }
    path = await pathAt(new Date(now));
    step = stepsOf(path)[0];
    expect([step.stages.s1, step.stages.s2, step.stages.s3, step.stages.s6, step.nextStage, step.check.needsRepair]).toEqual(['done', 'done', 'done', 'open', 's6', false]);
    // Then the re-check, and the step is ready.
    const again = await build(path, step.unitId, 's6r', new Date(now));
    expect(new Set(again.items.map((i) => i.vocabId))).toEqual(missed);
    await sit(again.items, new Date(now));
    step = stepsOf(await pathAt(new Date(now + 60_000)))[0];
    expect([step.ready, step.reopened]).toEqual([true, false]);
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

  it('a check left with questions unanswered is not a check taken: its answers are saved, but only a whole sitting makes the step ready', async () => {
    let now = at('2026-10-09', '09:00:00');
    for (const stage of ['s1', 's2', 's3', 's4', 's5'] as StageKind[]) {
      await play((await build(await pathAt(now), 'syn-l01#1', stage, now)).items, now);
      now = new Date(now.getTime() + 600_000);
    }
    const check = await build(await pathAt(now), 'syn-l01#1', 's6', now);
    let live = await startSession({ kind: 'check', title: 'C', exam: true, items: check.items, budgetMinutes: null, scope: null }, TAB, now, true);
    const byId = new Map((await db.vocab.toArray()).map((v) => [v.id, v] as [string, VocabRow]));
    // Every typed question right, then the check is ended before the questions from the meaning.
    while (live.status === 'active' && live.items[live.position].taskType !== 'recognition') {
      const item = live.items[live.position];
      const t = new Date(now.getTime() + live.position * 5000 + 5000);
      live = await saveExamAnswer({ sessionId: live.id, itemKey: item.key, expectedRevision: live.revision, tabId: TAB, now: t, startedAt: new Date(t.getTime() - 4000), activeMs: 4000, text: byId.get(item.vocabId)!.meanings[0], choiceId: null });
    }
    expect(live.items.some((i) => !i.response)).toBe(true);
    await endSession(live.id, new Date(now.getTime() + 60_000));
    const saved = (await db.events.toArray()).filter((e) => e.sessionId === live.id);
    expect(saved.length).toBeGreaterThan(0);
    expect(saved.every((e) => e.partial && e.outcome === 'correct')).toBe(true);
    let step = stepsOf(await pathAt(new Date(now.getTime() + 120_000)))[0];
    expect([step.ready, step.check.runs]).toEqual([false, 0]);
    expect(step.unmet.s6.length).toBe(step.words.length);

    // Answers saved before 0.13.0 carry no such mark and keep counting as they always did: nothing ready goes back.
    const unmarked = (await db.events.toArray()).map((e) => (e.partial ? { ...e, partial: undefined } : e));
    const c = await course();
    const [schedules, profile, settings, plans] = await Promise.all([db.schedules.toArray(), db.profile.get('local'), db.settings.get('local'), db.plans.toArray()]);
    const older = buildPath({ lessons: c.lessons, vocab: c.vocab, events: unmarked, schedules, profile: profile!, settings: settings!, plan: plans.sort((a, b) => b.version - a.version)[0], now: new Date(now.getTime() + 120_000) });
    expect(stepsOf(older)[0].unmet.s6).toEqual([]);

    // A whole sitting passes.
    now = new Date(now.getTime() + 600_000);
    await sit((await build(await pathAt(now), 'syn-l01#1', 's6', now)).items, now);
    step = stepsOf(await pathAt(new Date(now.getTime() + 600_000)))[0];
    expect([step.ready, step.check.runs]).toEqual([true, 1]);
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
    expect(first.steps[0].placement).toBe('unknown');
    expect(first.ready).toBe(true);
    const second = path.lessons.get('syn-l02')!;
    expect(second.unlocked).toBe(true);
    expect(second.steps.map((s) => [s.kind, s.words.length, s.ready])).toEqual([['earlier', 2, true], ['step', 4, false]]);
    // Going on means the remaining four words, as a step.
    expect(path.current?.step.words).toEqual(c.vocab.slice(8, 12).map((v) => v.id));
    expect(path.lessons.get('syn-l03')?.unlocked).toBe(false);
  });

  it('a note about the translation’s wording comes last in the ayah stage, asks nothing and earns nothing', async () => {
    // Take the first step as far as the ayah stage.
    let t = at('2026-10-01').getTime();
    for (let guard = 0; guard < 8; guard += 1) {
      const path = await pathAt(new Date(t));
      const step = stepsOf(path)[0];
      if (step.nextStage === 's4') break;
      await play((await build(path, step.unitId, step.nextStage!, new Date(t))).items, new Date(t));
      t += 10 * 60_000;
    }
    const path = await pathAt(new Date(t));
    const step = stepsOf(path)[0];
    expect(step.nextStage).toBe('s4');
    const c = await course();
    const [events, schedules, settings] = await Promise.all([db.events.toArray(), db.schedules.toArray(), db.settings.get('local')]);
    const noteFor = (v: VocabRow): SessionItem => ({ key: '', state: 'pending', reason: 'step', practiceOnly: true, mappingId: `link-${v.id}`, exampleId: 'quran:1:1', segmentIndex: 0, ...itemShape(v.id, 'notice') });
    const built = buildStage({ course: c, step, stage: 's4', schedules, unitEvents: events.filter((e) => e.unitId === step.unitId), recentWords: [], known: new Set(schedules.map((x) => x.vocabId)), settings: settings!, now: new Date(t), tz: TZ, seed: 'notes', bilingual: (v, _seed, kind) => (kind === 'notice' ? noteFor(v) : null) });
    const notes = built.items.filter((i) => formatOf(i) === 'notice');
    // Every word of the step has one on offer; only a couple are shown, after everything that is asked.
    expect(step.words.length).toBeGreaterThan(PATH.maxNotices);
    expect(notes.length).toBe(PATH.maxNotices);
    expect(built.items.slice(-notes.length)).toEqual(notes);
    expect(notes.every((i) => i.stage === 's4' && i.unitId === step.unitId && i.taskType === 'teach')).toBe(true);

    // Shown on their own, the notes leave the stage, the schedules and the day's count of answers where they were.
    const before = { unmet: step.unmet.s4, schedules: await db.schedules.toArray(), attempts: (await db.days.toArray()).reduce((n, d) => n + d.attempts, 0) };
    await play(notes, new Date(t));
    const saved = (await db.events.toArray()).filter((e) => e.format === 'notice');
    expect(saved.map((e) => [e.taskType, e.outcome, e.scored, e.rating, e.stage])).toEqual(notes.map(() => ['teach', 'viewed', false, null, 's4']));
    const after = stepsOf(await pathAt(new Date(t + 60_000)))[0];
    expect(after.unmet.s4).toEqual(before.unmet);
    expect(after.unmet.s1).toEqual([]);
    expect(await db.schedules.toArray()).toEqual(before.schedules);
    expect((await db.days.toArray()).reduce((n, d) => n + d.attempts, 0)).toBe(before.attempts);
  });

  describe('placement check for words introduced before steps', () => {
    const flash = (v: VocabRow): SessionItem => ({ key: '', cardId: `${v.id}|recall`, vocabId: v.id, skill: 'recall', taskType: 'flashcard', reason: 'new', state: 'pending' });
    const earlierOf = (path: PathState, lessonId: string): StepState => path.lessons.get(lessonId)!.steps.find((s) => s.kind === 'earlier')!;
    async function placement(unitId: string, stage: StageKind, now: Date) {
      const c = await course();
      const path = await pathAt(now);
      const [events, schedules, settings] = await Promise.all([db.events.toArray(), db.schedules.toArray(), db.settings.get('local')]);
      const step = [...path.lessons.values()].flatMap((l) => l.steps).find((x) => x.unitId === unitId)!;
      return buildStage({ course: c, step, stage, schedules, unitEvents: events.filter((e) => e.unitId === unitId), recentWords: [], known: new Set(schedules.map((x) => x.vocabId)), settings: settings!, now, tz: TZ, seed: `${unitId}:${stage}` });
    }

    it('their readiness is unknown until it is taken, and one sitting confirms every word recalled', async () => {
      const c = await course();
      await play(c.vocab.slice(0, 6).map(flash), at('2026-10-01'), () => false, 'lesson');
      const before = await pathAt(at('2026-10-09'));
      const step = earlierOf(before, 'syn-l01');
      expect([step.placement, step.ready, step.stages.s6, step.unmet.s6.length]).toEqual(['unknown', true, 'open', 6]);
      expect(before.placementsWaiting).toEqual(['syn-l01']);
      // Nothing waits on it: the next lesson is open and is where "continue" goes.
      expect(before.lessons.get('syn-l02')?.unlocked).toBe(true);
      expect(before.current?.lesson.id).toBe('syn-l02');

      const built = await placement('syn-l01#earlier', 'placement', at('2026-10-09'));
      expect(built.exam).toBe(true);
      expect(built.kind).toBe('check');
      // Each word once, typed, and none is taught.
      expect(built.items.map((i) => formatOf(i))).toEqual(Array(6).fill('typed-meaning'));
      expect(new Set(built.items.map((i) => i.vocabId))).toEqual(new Set(step.words));
      expect(built.items.every((i) => i.stage === 'placement' && i.unitId === 'syn-l01#earlier' && i.runSize === 6)).toBe(true);
      await sit(built.items, at('2026-10-09'));

      const after = await pathAt(at('2026-10-09', '13:00:00'));
      const done = earlierOf(after, 'syn-l01');
      expect([done.placement, done.stages.s6, done.unmet.s6, done.carried, done.check.runs]).toEqual(['confirmed', 'done', [], [], 1]);
      expect(after.placementsWaiting).toEqual([]);
      // No word of the lesson was shown as new again.
      expect((await db.events.toArray()).filter((e) => e.taskType === 'teach')).toEqual([]);
    });

    it('only the words it missed are shown again, then re-checked; nothing is held meanwhile', async () => {
      const c = await course();
      await play(c.vocab.slice(0, 6).map(flash), at('2026-10-01'), () => false, 'lesson');
      const missed = c.vocab[2].id;
      await sit((await placement('syn-l01#earlier', 'placement', at('2026-10-09'))).items, at('2026-10-09'), new Set([missed]));

      let path = await pathAt(at('2026-10-09', '13:00:00'));
      let step = earlierOf(path, 'syn-l01');
      expect([step.placement, step.check.missed, step.check.needsRepair, step.ready]).toEqual(['open', [missed], true, true]);
      expect(path.lessons.get('syn-l02')?.unlocked).toBe(true);
      expect(path.hold).toBeNull();

      // Another look: the missed word alone is shown again, then recalled twice among other cards.
      const look = await placement('syn-l01#earlier', 'repair', at('2026-10-09', '13:00:00'));
      expect(look.items.filter((i) => i.taskType === 'teach').map((i) => i.vocabId)).toEqual([missed]);
      await play(look.items, at('2026-10-09', '13:00:00'));
      // A word shown again in another look is not a new word of the day, so it uses none of the day's allowance.
      path = await pathAt(at('2026-10-09', '14:00:00'));
      expect(path.hold).toBeNull();
      step = earlierOf(path, 'syn-l01');
      expect([step.placement, step.check.needsRepair]).toEqual(['open', false]);

      // The re-check asks only for what was missed.
      const again = await placement('syn-l01#earlier', 'placement', at('2026-10-09', '14:00:00'));
      expect(again.items.map((i) => i.vocabId)).toEqual([missed]);
      await sit(again.items, at('2026-10-09', '14:00:00'));
      step = earlierOf(await pathAt(at('2026-10-09', '15:00:00')), 'syn-l01');
      expect([step.placement, step.carried, step.check.runs]).toEqual(['confirmed', [], 2]);
    });

    it('a word still missed after the last sitting is carried, and an answer corrected by hand does not confirm a word', async () => {
      const c = await course();
      await play(c.vocab.slice(0, 6).map(flash), at('2026-10-01'), () => false, 'lesson');
      const missed = c.vocab[4].id;
      for (let run = 0; run < PATH.maxCheckRuns; run += 1) {
        const built = await placement('syn-l01#earlier', 'placement', at('2026-10-09', `${10 + run}:00:00`));
        await sit(built.items, at('2026-10-09', `${10 + run}:00:00`), new Set([missed]));
      }
      const path = await pathAt(at('2026-10-09', '16:00:00'));
      const step = earlierOf(path, 'syn-l01');
      expect([step.placement, step.carried]).toEqual(['confirmed', [missed]]);
      expect(path.carried).toContain(missed);

      // Corrected by hand on the results page: kept as correct in the log, but the placement check does not take it.
      const events = await db.events.toArray();
      const wrong = events.find((e) => e.stage === 'placement' && e.vocabId === missed)!;
      const corrected = events.map((e) => (e.id === wrong.id ? { ...e, outcome: 'correct' as const, manualOverride: true } : e));
      const cc = await course();
      const [schedules, profile, settings, plans] = await Promise.all([db.schedules.toArray(), db.profile.get('local'), db.settings.get('local'), db.plans.toArray()]);
      const reread = buildPath({ lessons: cc.lessons, vocab: cc.vocab, events: corrected, schedules, profile: profile!, settings: settings!, plan: plans.sort((a, b) => b.version - a.version)[0], now: at('2026-10-09', '16:00:00') });
      expect(earlierOf(reread, 'syn-l01').unmet.s6).toEqual([missed]);
    });

    it('a lesson partly introduced earlier keeps its own steps apart from the placement check', async () => {
      const c = await course();
      await play(c.vocab.slice(0, 8).map(flash), at('2026-10-01'), () => false, 'lesson');
      const path = await pathAt(at('2026-10-09'));
      const second = path.lessons.get('syn-l02')!;
      expect(second.steps.map((s) => [s.kind, s.placement])).toEqual([['earlier', 'unknown'], ['step', null]]);
      // The placement check of that lesson asks only for the two words introduced earlier.
      const built = await placement('syn-l02#earlier', 'placement', at('2026-10-09'));
      expect(built.items.map((i) => i.vocabId).sort()).toEqual(c.vocab.slice(6, 8).map((v) => v.id).sort());
      await sit(built.items, at('2026-10-09'));
      const after = await pathAt(at('2026-10-09', '13:00:00'));
      expect(earlierOf(after, 'syn-l02').placement).toBe('confirmed');
      // A lesson check waits on steps only, so confirming earlier words can never queue one up.
      expect(after.lessonChecksWaiting).toEqual([]);
      expect(after.placementsWaiting).toEqual(['syn-l01']);
    });
  });

  describe('a lesson introduced before steps, then worked in steps', () => {
    const flash = (v: VocabRow): SessionItem => ({ key: '', cardId: `${v.id}|recall`, vocabId: v.id, skill: 'recall', taskType: 'flashcard', reason: 'new', state: 'pending' });
    const shape = (path: PathState, lessonId: string) => path.lessons.get(lessonId)!.steps.map((x) => [x.kind, x.index, x.words.length, x.again, x.ready]);
    const recallRows = async () => new Map((await db.schedules.toArray()).filter((r) => r.skill === 'recall').map((r) => [r.vocabId, r]));
    async function looking(now: Date, lessonId: string): Promise<PathState> {
      const c = await course();
      const [events, schedules, profile, settings, plans] = await Promise.all([db.events.toArray(), db.schedules.toArray(), db.profile.get('local'), db.settings.get('local'), db.plans.toArray()]);
      return buildPath({ lessons: c.lessons, vocab: c.vocab, events, schedules, profile: profile!, settings: settings!, plan: plans.sort((a, b) => b.version - a.version)[0], now, workInSteps: [lessonId] });
    }
    /** The first lesson answered the old way on two days, so that every word has been recalled after a gap. */
    async function oldLesson(count = 6): Promise<VocabRow[]> {
      const words = (await course()).vocab.filter((v) => v.lessonId === 'syn-l01').slice(0, count);
      await play(words.map(flash), at('2026-10-01'), () => false, 'lesson');
      await play(words.map(flash), at('2026-10-03'), () => false, 'lesson');
      return words;
    }

    it('until it is chosen, the lesson offers the placement check only, and no stage of it can be built', async () => {
      await oldLesson();
      const path = await pathAt(at('2026-10-09'));
      expect(shape(path, 'syn-l01')).toEqual([['earlier', 0, 6, false, true]]);
      expect(path.lessons.get('syn-l01')?.stepsIfWorked).toBe(2);
      // The row says "holding" because the words were recalled after a gap. It holds nothing back.
      expect(path.lessons.get('syn-l01')?.steps[0].holding).toBe(true);
      expect(path.current?.lesson.id).toBe('syn-l02');
      expect(stepsOf(path).some((x) => x.lessonId === 'syn-l01')).toBe(false);
      // A lesson with nothing introduced earlier has nothing to offer.
      expect(path.lessons.get('syn-l02')?.stepsIfWorked).toBe(0);
    });

    it('looking at it in steps changes nothing; the first answer of the first step is what makes it so', async () => {
      await oldLesson();
      const now = at('2026-10-09');
      const seen = await looking(now, 'syn-l01');
      expect(shape(seen, 'syn-l01')).toEqual([['step', 1, 3, true, false], ['step', 2, 3, true, false]]);
      expect(seen.lessons.get('syn-l01')?.current?.stages).toMatchObject({ s1: 'open', s2: 'locked', s6: 'locked' });
      // Later lessons stay open, and nothing holds the step: none of its words is new.
      expect(seen.lessons.get('syn-l02')?.unlocked).toBe(true);
      expect(seen.current?.step.unitId).toBe('syn-l01#1');
      expect(seen.hold).toBeNull();
      // Nothing was written by looking.
      expect(shape(await pathAt(now), 'syn-l01')).toEqual([['earlier', 0, 6, false, true]]);

      const before = await recallRows();
      const meet = await build(seen, 'syn-l01#1', 's1', now);
      expect(meet.items.filter((i) => i.taskType === 'teach').length).toBe(3);
      expect(meet.items.some((i) => formatOf(i) === 'match')).toBe(true);
      await play(meet.items, now);
      // Meeting the words again moves no schedule: every row is exactly as it was.
      expect(await recallRows()).toEqual(before);

      const after = await pathAt(at('2026-10-09', '13:00:00'));
      expect(shape(after, 'syn-l01')).toEqual([['step', 1, 3, true, false], ['step', 2, 3, true, false]]);
      expect(after.lessons.get('syn-l01')?.steps[0].stages).toMatchObject({ s1: 'done', s2: 'open' });
      expect(after.lessons.get('syn-l01')?.stepsIfWorked).toBe(0);
      expect(after.placementsWaiting).toEqual([]);
      expect(after.lessons.get('syn-l02')?.unlocked).toBe(true);
      expect(after.lessons.get('syn-l01')).toMatchObject({ ready: false, opensNext: true });
      expect(after.current?.step.unitId).toBe('syn-l01#1');
      expect(after.current?.stage).toBe('s2');
    });

    it('each of the seven stages is then worked as in a new lesson, and nothing the words had earned is lost', async () => {
      const words = await oldLesson();
      const before = await recallRows();
      const oldEvents = (await db.events.toArray()).map((e) => e.id);
      let t = at('2026-10-09', '09:00:00').getTime();
      const formats = new Map<string, Set<string>>();
      await play((await build(await looking(new Date(t), 'syn-l01'), 'syn-l01#1', 's1', new Date(t))).items, new Date(t));
      for (const stage of ['s2', 's3', 's4', 'st', 's5', 's6'] as const) {
        t += 10 * 60_000;
        const path = await pathAt(new Date(t));
        const step = stepsOf(path).find((x) => x.unitId === 'syn-l01#1')!;
        expect(step.nextStage).toBe(stage);
        const built = await build(path, 'syn-l01#1', stage, new Date(t));
        formats.set(stage, new Set(built.items.filter((i) => i.unitId === 'syn-l01#1' && i.stage === stage).map((i) => formatOf(i))));
        if (built.exam) await sit(built.items, new Date(t));
        else await play(built.items, new Date(t));
      }
      // The exercises a new learner gets: the word bank, finding the word in an ayah, the gap-fill, the typed check.
      expect([...formats.get('s3')!]).toEqual(expect.arrayContaining(['mc-arabic', 'bank-arabic']));
      expect([...formats.get('s4')!]).toEqual(expect.arrayContaining(['spot-form']));
      expect([...formats.get('s6')!]).toEqual(expect.arrayContaining(['typed-meaning']));

      t += 10 * 60_000;
      let path = await pathAt(new Date(t));
      expect(shape(path, 'syn-l01')).toEqual([['step', 1, 3, true, true], ['step', 2, 3, true, false]]);
      expect(path.current?.step.unitId).toBe('syn-l01#2');
      // The second step is not held by any limit on new words, however low.
      await db.plans.toCollection().modify({ newPerDay: 1 });
      await db.settings.update('local', { maxUnconfirmed: 1 });
      path = await pathAt(new Date(t));
      expect(path.hold).toBeNull();
      await finishStep('syn-l01#2', new Date(t));

      const done = await pathAt(at('2026-10-09', '15:00:00'));
      expect(shape(done, 'syn-l01')).toEqual([['step', 1, 3, true, true], ['step', 2, 3, true, true]]);
      expect(done.lessons.get('syn-l01')).toMatchObject({ ready: true, opensNext: true });
      expect(done.current?.lesson.id).toBe('syn-l02');
      // The lesson check follows on a later day, as after any lesson worked in steps.
      expect((await pathAt(at('2026-10-10', '09:00:00'))).lessons.get('syn-l01')?.check.available).toBe(true);

      // Every old answer is still there, and no word lost anything it had: when it was introduced, the days it was
      // recalled on, its recalls after a gap. All six were recalled correctly today, so each is due later than before.
      const events = await db.events.toArray();
      expect(oldEvents.every((id) => events.some((e) => e.id === id))).toBe(true);
      const now = await recallRows();
      for (const v of words) {
        const was = before.get(v.id)!;
        const is = now.get(v.id)!;
        expect(is.introducedAt).toBe(was.introducedAt);
        expect(is.stats.delayedCorrect).toBeGreaterThanOrEqual(was.stats.delayedCorrect);
        expect(is.stats.successDates).toEqual(expect.arrayContaining(was.stats.successDates));
        expect(is.stats.attempts).toBeGreaterThan(was.stats.attempts);
        expect(is.due >= was.due).toBe(true);
      }
      // At most one answer a day moved each word's schedule, as everywhere else.
      for (const v of words) expect(events.filter((e) => e.cardId === `${v.id}|recall` && e.studyDate === '2026-10-09' && e.scored).length).toBeLessThanOrEqual(1);
    });

    it('is the same on a second device that has only the answers', async () => {
      await oldLesson();
      const now = at('2026-10-09', '09:00:00');
      await play((await build(await looking(now, 'syn-l01'), 'syn-l01#1', 's1', now)).items, now);
      await play((await build(await pathAt(at('2026-10-09', '09:20:00')), 'syn-l01#1', 's2', at('2026-10-09', '09:20:00'))).items, at('2026-10-09', '09:20:00'));
      const here = await pathAt(at('2026-10-09', '12:00:00'));
      const events = await db.events.toArray();
      ({ db } = await freshDb({ lessons: 3, wordsPerLesson: 6, withExamples: true }));
      await db.events.bulkAdd(events);
      await db.schedules.bulkPut([...rebuildSchedules(events, policyOf(testSettings())).values()]);
      const there = await pathAt(at('2026-10-09', '12:00:00'));
      expect(JSON.stringify([...there.lessons.values()])).toBe(JSON.stringify([...here.lessons.values()]));
      expect(shape(there, 'syn-l01')).toEqual([['step', 1, 3, true, false], ['step', 2, 3, true, false]]);
      expect(there.current?.step.unitId).toBe('syn-l01#1');
      expect(there.current?.stage).toBe('s3');
    });

    it('no hold on new words stands in front of such a step: none of its words is new', async () => {
      // Introduced the old way and never yet recalled on a later day, with the cap on such words already passed.
      const words = (await course()).vocab.filter((v) => v.lessonId === 'syn-l01');
      await play(words.map(flash), at('2026-10-08'), () => false, 'lesson');
      await db.settings.update('local', { maxUnconfirmed: 4 });
      const now = at('2026-10-09');
      expect((await pathAt(now)).hold?.kind).toBe('unconfirmed');
      const seen = await looking(now, 'syn-l01');
      expect(seen.unconfirmed).toBe(6);
      expect(seen.current?.step.unitId).toBe('syn-l01#1');
      expect(seen.hold).toBeNull();
    });

    it('twelve words introduced earlier become three steps of four', async () => {
      ({ db } = await freshDb({ lessons: 2, wordsPerLesson: 12, withExamples: true }));
      await oldLesson(12);
      const now = at('2026-10-09');
      expect((await pathAt(now)).lessons.get('syn-l01')?.stepsIfWorked).toBe(3);
      expect(shape(await looking(now, 'syn-l01'), 'syn-l01').map((x) => x[2])).toEqual([4, 4, 4]);
    });

    it('a lesson only partly introduced earlier: its new words still wait their turn and still lock the next lesson', async () => {
      await oldLesson(4);
      const now = at('2026-10-09');
      let path = await pathAt(now);
      expect(shape(path, 'syn-l01')).toEqual([['earlier', 0, 4, false, true], ['step', 1, 2, false, false]]);
      expect(path.lessons.get('syn-l02')?.unlocked).toBe(false);
      path = await looking(now, 'syn-l01');
      expect(shape(path, 'syn-l01')).toEqual([['step', 1, 3, true, false], ['step', 2, 3, false, false]]);
      expect(path.lessons.get('syn-l01')?.opensNext).toBe(false);
      expect(path.lessons.get('syn-l02')?.unlocked).toBe(false);
    });

    it('a placement check already taken does not stand in the way, and its answers are kept', async () => {
      await oldLesson();
      const now = at('2026-10-09', '09:00:00');
      const c = await course();
      const [schedules, settings] = await Promise.all([db.schedules.toArray(), db.settings.get('local')]);
      const earlier = (await pathAt(now)).lessons.get('syn-l01')!.steps[0];
      const check = buildStage({ course: c, step: earlier, stage: 'placement', schedules, unitEvents: [], recentWords: [], known: new Set(schedules.map((x) => x.vocabId)), settings: settings!, now, tz: TZ, seed: 'p' });
      await sit(check.items, now);
      const confirmed = await pathAt(at('2026-10-09', '10:00:00'));
      expect(confirmed.lessons.get('syn-l01')?.steps[0].placement).toBe('confirmed');
      expect(confirmed.lessons.get('syn-l01')?.stepsIfWorked).toBe(2);
      const later = at('2026-10-10', '09:00:00');
      await play((await build(await looking(later, 'syn-l01'), 'syn-l01#1', 's1', later)).items, later);
      const after = await pathAt(at('2026-10-10', '10:00:00'));
      expect(shape(after, 'syn-l01')).toEqual([['step', 1, 3, true, false], ['step', 2, 3, true, false]]);
      expect((await db.events.toArray()).filter((e) => e.stage === 'placement').length).toBe(6);
    });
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

  it('a held step says what clears the hold, and starting it anyway begins it, after which nothing holds it', async () => {
    // Found 2026-10-18: a lesson whose earlier lessons were ready showed only "This step is waiting", with no button.
    const c = await course();
    await db.settings.update('local', { maxUnconfirmed: 4 });
    const flash = (v: VocabRow): SessionItem => ({ key: '', cardId: `${v.id}|recall`, vocabId: v.id, skill: 'recall', taskType: 'flashcard', reason: 'new', state: 'pending' });
    await play(c.vocab.slice(0, 6).map(flash), at('2026-10-09', '09:00:00'), () => false, 'lesson');
    const now = at('2026-10-09', '10:00:00');
    let path = await pathAt(now);
    expect(path.hold?.kind).toBe('unconfirmed');
    // The hold counts the reviews due now, so the screen can offer them; when none is due it says when the first comes due.
    const recall = (await db.schedules.toArray()).filter((r) => r.skill === 'recall');
    const dueNow = recall.filter((r) => new Date(r.due) <= now).length;
    expect(path.hold?.due).toBe(dueNow);
    expect(path.hold?.nextDue).toBe(dueNow > 0 ? null : studyDateOf(recall.map((r) => r.due).sort()[0], TZ));
    const ahead = await pathAt(at('2026-10-09', '09:00:30'));
    expect(ahead.hold?.due).toBe(0);
    expect(ahead.hold?.nextDue).toBe(studyDateOf(recall.map((r) => r.due).sort()[0], TZ));
    // Starting the held step: the stage builds as usual, and once its first card is answered the step is begun.
    const unitId = path.current!.step.unitId;
    const s1 = await build(path, unitId, 's1', now);
    expect(s1.items.length).toBeGreaterThan(0);
    await play(s1.items, at('2026-10-09', '10:05:00'));
    path = await pathAt(at('2026-10-09', '10:30:00'));
    expect(path.current?.step.unitId).toBe(unitId);
    expect(path.current?.step.started).toBe(true);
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

  it('the ayah stage asks about ayahs only: no warm-up recall, no carried word, earlier words in an ayah; mixed practice still opens with both', async () => {
    const day1 = at('2026-10-09', '09:00:00');
    await play((await build(await pathAt(day1), 'syn-l01#1', 's1', day1)).items, day1);
    let path = await pathAt(day1);
    const hard = stepsOf(path)[0].words[1];
    // One word is missed every time in recall, so it is carried out of that stage.
    await play((await build(path, 'syn-l01#1', 's2', day1)).items, new Date(day1.getTime() + 600_000), (i) => i.vocabId === hard);
    const day2 = at('2026-10-10', '09:00:00');
    path = await pathAt(day2);
    const first = stepsOf(path)[0];
    expect(first.stageCarried.s2).toEqual([hard]);
    const c = await course();
    const hasAyah = (id: string) => c.examples.some((e) => e.segments.some((seg) => seg.vocabularyId === id));

    // The first step's ayah stage, on a later day and with a word carried: neither a warm-up nor the carried recall.
    const s4 = await build(path, 'syn-l01#1', 's4', day2);
    expect(s4.items.some((i) => i.stage === 'warmup' || i.stage === 's2')).toBe(false);
    expect(s4.items.every((i) => i.stage === 's4' || i.stage === 'review')).toBe(true);
    for (const w of first.words) {
      const cards = s4.items.filter((i) => i.vocabId === w);
      // A word with an ayah is asked in it, twice. A word with none keeps one card of another kind, so that the stage can be finished.
      if (hasAyah(w)) expect(cards.map((i) => [formatOf(i), !!i.exampleId])).toEqual([['spot-form', true], ['cloze-ar', true]]);
      else expect(cards.filter((i) => !i.exampleId)).toHaveLength(1);
    }
    // Mixed practice is where the later-day recall and the carried word are asked.
    const s5 = await build(path, 'syn-l01#1', 's5', day2);
    expect(s5.items.filter((i) => i.stage === 'warmup').map((i) => i.vocabId).sort()).toEqual([...first.words].sort());
    expect(s5.items.some((i) => i.stage === 's2' && i.vocabId === hard)).toBe(true);

    // The second step's ayah stage: the first step's words are mixed in, each in an ayah, never as a typed recall.
    const second = stepsOf(path)[1];
    const next = await build(path, second.unitId, 's4', day2);
    const mixedIn = next.items.filter((i) => i.stage === 'review');
    expect(mixedIn.length).toBeGreaterThan(0);
    expect(mixedIn.every((i) => first.words.includes(i.vocabId) && !!i.exampleId && formatOf(i) === 'spot-form' && hasAyah(i.vocabId))).toBe(true);
    expect(next.items.filter((i) => !i.exampleId).every((i) => second.words.includes(i.vocabId) && !hasAyah(i.vocabId))).toBe(true);
    // Nothing a find-the-word card does moves a schedule.
    const before = JSON.stringify(await db.schedules.toArray());
    await play(mixedIn, day2);
    expect(JSON.stringify(await db.schedules.toArray())).toBe(before);
  });

  it('measures whether the practice is working: recall a week on, misses at later reviews, time spent per word, and what the checks say', async () => {
    const { learningMeasures } = await import('@/domain/reports');
    const { checkMeasures } = await import('@/domain/path');
    const c = await course();
    const flash = (v: VocabRow): SessionItem => ({ key: '', cardId: `${v.id}|recall`, vocabId: v.id, skill: 'recall', taskType: 'flashcard', reason: 'new', state: 'pending' });
    const recallOf = (id: string): SessionItem => ({ key: '', cardId: `${id}|recall`, vocabId: id, skill: 'recall', taskType: 'flashcard', reason: 'due', state: 'pending' });
    // Lesson 2's six words the old way; lesson 1's first step through the Path. Both on the 1st.
    const old = c.vocab.slice(6, 12);
    await play(old.map(flash), at('2026-10-01', '08:00:00'), () => false, 'lesson');
    await finishStep('syn-l01#1', at('2026-10-01', '09:00:00'));
    const stepWords = stepsOf(await pathAt(at('2026-10-01', '20:00:00')))[0].words;

    // Nothing has been asked on a later day yet.
    let m = learningMeasures(await db.events.toArray(), await db.schedules.toArray());
    expect([m.weekLater.steps.attempts, m.weekLater.earlier.attempts, m.lapses.steps.attempts, m.toFirstLaterRecall.steps.words]).toEqual([0, 0, 0, 0]);

    // The 3rd: every word asked again; one of each group is missed. (Not yet a week on.)
    const missOn = new Set([stepWords[0], old[0].id]);
    await play([...stepWords, ...old.map((v) => v.id)].map(recallOf), at('2026-10-03'), (i) => missOn.has(i.vocabId) && !i.requeueOf, 'daily');
    m = learningMeasures(await db.events.toArray(), await db.schedules.toArray());
    expect([m.weekLater.steps.attempts, m.weekLater.earlier.attempts]).toEqual([0, 0]);
    expect([m.lapses.steps.correct, m.lapses.steps.attempts]).toEqual([1, stepWords.length]);
    expect([m.lapses.earlier.correct, m.lapses.earlier.attempts]).toEqual([1, old.length]);
    // Words recalled that day have a cost: all the active time spent on them so far. A step's words took far more of it.
    expect(m.toFirstLaterRecall.steps.words).toBe(stepWords.length - 1);
    expect(m.toFirstLaterRecall.earlier.words).toBe(old.length - 1);
    expect(m.toFirstLaterRecall.steps.minutesPerWord!).toBeGreaterThan(m.toFirstLaterRecall.earlier.minutesPerWord! * 2);
    expect(m.toMilestone.steps).toEqual({ words: 0, minutesPerWord: null });

    // The 12th: more than a week after they were introduced. The first such answer for each word is what counts.
    await play([...stepWords, ...old.map((v) => v.id)].map(recallOf), at('2026-10-12'), (i) => i.vocabId === old[1].id && !i.requeueOf, 'daily');
    m = learningMeasures(await db.events.toArray(), await db.schedules.toArray());
    expect([m.weekLater.steps.correct, m.weekLater.steps.attempts]).toEqual([stepWords.length, stepWords.length]);
    expect([m.weekLater.earlier.correct, m.weekLater.earlier.attempts]).toEqual([old.length - 1, old.length]);

    // What the checks say: one step sat and passed at the first sitting, nothing carried or flagged, no lesson check yet.
    const checks = checkMeasures(await pathAt(at('2026-10-12', '13:00:00')), await db.schedules.toArray());
    expect(checks).toMatchObject({ stepsSat: 1, passedFirst: 1, stepsReady: 1, carried: 0, flagged: 0, lessons: [] });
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
    expect(rows.find((r) => r.format === 'mc-meaning')?.first).toMatchObject({ correct: 3, attempts: 3 });
    // The step's words were typed on day one and again in the warm-up: a first try in each session. A second ask in the same session is a repeat, counted apart.
    expect(rows.find((r) => r.format === 'typed-meaning')?.first.attempts).toBeGreaterThanOrEqual(6);
    expect(rows.find((r) => r.format === 'typed-meaning')?.repeat.attempts).toBeGreaterThan(0);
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

  it('in the ayah stage of the built-in course: the gap-fill is in a different ayah and names the word by its meaning; shorter ayahs come first; a joined-on particle is known', async () => {
    const { readFileSync } = await import('node:fs');
    const { parsePack } = await import('@/domain/content');
    const { attachedAt, buildQuranIndex, mainLinks, MARK_ONLY } = await import('@/domain/quran');
    const { cardMaker, exampleOf } = await import('@/domain/cards');
    const parsed = parsePack(JSON.parse(readFileSync(COURSE_FILES.pack, 'utf8'))).parsed!;
    const quran = buildQuranIndex(readFileSync('quran/text/quran-uthmani.txt', 'utf8'), JSON.parse(readFileSync(COURSE_FILES.links, 'utf8')));
    const real: CourseData = { lessons: parsed.lessons, vocab: parsed.vocabulary, examples: parsed.examples, quran };
    const now = at('2026-10-09');
    const path = buildPath({ lessons: real.lessons, vocab: real.vocab, events: [], schedules: [], profile: { unlocks: [], timezone: TZ }, settings: testSettings(), plan: { assignmentLessonIds: [], newPerDay: 8, dailyMinutes: 10 }, now });
    const wordsIn = (exampleId: string) => exampleOf(real, exampleId)!.arabicText.split(' ').filter((t) => t && !MARK_ONLY.test(t)).length;

    let both = 0;
    let other = 0;
    let same = 0;
    for (const step of stepsOf(path).slice(0, 40)) {
      const built = buildStage({ course: real, step, stage: 's4', schedules: [], unitEvents: [], recentWords: [], known: new Set(), settings: testSettings(), now, tz: TZ, seed: `${step.unitId}:s4` });
      for (const gap of built.items.filter((i) => formatOf(i) === 'cloze-ar')) {
        const spot = built.items.find((i) => formatOf(i) === 'spot-form' && i.vocabId === gap.vocabId);
        expect(spot).toBeDefined();
        both += 1;
        if (gap.exampleId !== spot!.exampleId) {
          // Another ayah: the card must say which word is meant, or the gap could not be worked out.
          expect(gap.cue).toBe('meaning');
          other += 1;
        } else {
          // The ayah just read: nothing more is given.
          expect(gap.cue).toBeUndefined();
          same += 1;
        }
        // Every choice is a word as it stands in the text, and the right one is the word left out.
        const left = exampleOf(real, gap.exampleId!)!.segments[gap.segmentIndex!].text;
        expect(gap.options![gap.choices!.indexOf(gap.vocabId)]).toBe(left);
      }
    }
    expect(both).toBeGreaterThan(40);
    // Most words have more than one short ayah, so most gap-fills are in a different ayah.
    expect(other).toBeGreaterThan(same);

    // Shorter ayahs first for a new word; the longer of its short ayahs first once it has been recalled on a later day.
    const fresh = cardMaker({ course: real, seed: 'order', known: () => true, recallInput: 'typed' });
    const held = cardMaker({ course: real, seed: 'order', known: () => true, recallInput: 'typed', seasoned: () => true });
    let compared = 0;
    const plainAt = (v: VocabRow, o: { exampleId: string; segmentIndex: number }) => sameLetters(exampleOf(real, o.exampleId)!.segments[o.segmentIndex].text, v.arabic);
    for (const v of real.vocab.slice(0, 160)) {
      const a = fresh.ayahsFor(v);
      const b = held.ayahsFor(v);
      expect(new Set(b.map((o) => o.exampleId))).toEqual(new Set(a.map((o) => o.exampleId)));
      // Ayahs where the word stands in its plain form always come before the others.
      const firstOther = a.findIndex((o) => !plainAt(v, o));
      if (firstOther >= 0) expect(a.slice(firstOther).some((o) => plainAt(v, o))).toBe(false);
      const plain = a.filter((o) => plainAt(v, o));
      if (plain.length < 2) continue;
      const lengths = plain.map((o) => wordsIn(o.exampleId));
      if (Math.max(...lengths) === Math.min(...lengths)) continue;
      compared += 1;
      const half = Math.ceil(plain.length / 2);
      // New word: nothing in the first half is longer than anything in the second.
      expect(Math.max(...lengths.slice(0, half))).toBeLessThanOrEqual(Math.min(...(lengths.slice(half).length ? lengths.slice(half) : [99])));
      // Held word: the longer ones lead.
      const heldLengths = b.filter((o) => plainAt(v, o)).map((o) => wordsIn(o.exampleId));
      const long = plain.length - half;
      if (long > 0) expect(Math.min(...heldLengths.slice(0, long))).toBeGreaterThanOrEqual(Math.max(...heldLengths.slice(long)));
    }
    expect(compared).toBeGreaterThan(20);

    // Where the links say a particle is written onto the word, it can be named; a course example carries none.
    let named = 0;
    for (const y of quran.ayahs.slice(0, 300)) {
      const main = mainLinks(y);
      main.forEach((l, n) => {
        const parts = attachedAt(quran, `quran:${y.surah}:${y.ayah}`, n);
        const expected = [...new Set(y.links.filter((x) => x.kind === 3 && x.token === l.token).map((x) => x.vocabId))];
        expect(parts).toEqual(expected);
        named += parts.length;
      });
    }
    expect(named).toBeGreaterThan(50);
    expect(attachedAt(quran, parsed.examples[0].id, 0)).toEqual([]);
    expect(attachedAt(null, 'quran:2:2', 0)).toEqual([]);
  });

  it('two cards about one word stand four cards apart in a stage long enough to allow it, and never swap places', async () => {
    const card = (vocabId: string, n: number, group?: string[]): SessionItem => ({ key: `${vocabId}-${n}`, cardId: `${vocabId}|recall`, vocabId, skill: 'recall', taskType: 'typed', reason: 'step', state: 'pending', ...(group ? { group } : {}) });
    // Five words, two cards each, given word by word: the worst order to start from.
    const bunched = ['a', 'b', 'c', 'd', 'e'].flatMap((w) => [card(w, 1), card(w, 2)]);
    const apart = spread(bunched, 4);
    expect(apart.length).toBe(10);
    for (const w of ['a', 'b', 'c', 'd', 'e']) {
      const at = apart.map((it, i) => (it.vocabId === w ? i : -1)).filter((i) => i >= 0);
      expect(at[1] - at[0] - 1).toBeGreaterThanOrEqual(4);
      expect(apart[at[0]].key).toBe(`${w}-1`);
    }
    // Too short for four: as far apart as it allows, and nothing is dropped.
    const tight = spread([card('a', 1), card('a', 2), card('b', 1), card('b', 2)], 4);
    expect(tight.map((i) => i.vocabId)).toEqual(['a', 'b', 'a', 'b']);
    // A card that asks about two words keeps its distance from cards about either; a warm-up ahead of the stage counts.
    const pair = spread([card('a', 1, ['a', 'b']), card('b', 1), card('c', 1), card('d', 1), card('e', 1), card('f', 1)], 4);
    expect(pair.findIndex((i) => i.key === 'b-1') - pair.findIndex((i) => i.key === 'a-1') - 1).toBeGreaterThanOrEqual(4);
    const afterWarmUp = spread([card('a', 2), card('b', 2), card('c', 2), card('d', 2), card('e', 2)], 4, [card('e', 1), card('d', 1), card('c', 1), card('b', 1), card('a', 1)]);
    expect(afterWarmUp[0].vocabId).toBe('e');

    // The real course: in every full-size step, the stages that ask about a word more than once keep the distance.
    const { readFileSync } = await import('node:fs');
    const { parsePack } = await import('@/domain/content');
    const { buildQuranIndex } = await import('@/domain/quran');
    const parsed = parsePack(JSON.parse(readFileSync(COURSE_FILES.pack, 'utf8'))).parsed!;
    const quran = buildQuranIndex(readFileSync('quran/text/quran-uthmani.txt', 'utf8'), JSON.parse(readFileSync(COURSE_FILES.links, 'utf8')));
    const real: CourseData = { lessons: parsed.lessons, vocab: parsed.vocabulary, examples: parsed.examples, quran };
    const now = at('2026-10-09');
    const path = buildPath({ lessons: real.lessons, vocab: real.vocab, events: [], schedules: [], profile: { unlocks: [], timezone: TZ }, settings: testSettings(), plan: { assignmentLessonIds: [], newPerDay: 8, dailyMinutes: 10 }, now });
    let pairs = 0;
    const close: string[] = [];
    for (const step of stepsOf(path).filter((s) => s.words.length >= 5)) {
      for (const stage of ['s3', 's4', 's5'] as StageKind[]) {
        const items = buildStage({ course: real, step, stage, schedules: [], unitEvents: [], recentWords: [], known: new Set(), settings: testSettings(), now, tz: TZ, seed: `${step.unitId}:${stage}` }).items;
        const last = new Map<string, number>();
        items.forEach((it, i) => {
          for (const w of [it.vocabId, ...(it.group ?? [])]) {
            if (last.has(w)) {
              pairs += 1;
              if (i - last.get(w)! - 1 < PATH.siblingGap) close.push(`${step.unitId} ${stage}`);
            }
            last.set(w, i);
          }
        });
      }
    }
    expect(pairs).toBeGreaterThan(300);
    expect(close).toEqual([]);
  });

  it('holding is told apart from ready: a step holds once four in five of its words are recalled on a later day, and a held word since missed needs a refresh', async () => {
    await finishStep('syn-l01#1', at('2026-10-01', '09:00:00'));
    let step = stepsOf(await pathAt(at('2026-10-01', '20:00:00')))[0];
    expect([step.ready, step.holding, step.needRefresh]).toEqual([true, false, []]);
    // Each stage carries the day it was last worked on.
    expect(Object.values(step.stageDate)).toEqual(Array(7).fill('2026-10-01'));

    const c = await course();
    const recallOf = (id: string): SessionItem => ({ key: '', cardId: `${id}|recall`, vocabId: id, skill: 'recall', taskType: 'flashcard', reason: 'due', state: 'pending' });
    // Two days on, all but one of its words are recalled: that is four in five or better only when the step has five words.
    const words = step.words;
    await play(words.slice(0, -1).map(recallOf), at('2026-10-03'), () => false, 'daily');
    step = stepsOf(await pathAt(at('2026-10-03', '13:00:00')))[0];
    expect(step.holding).toBe((words.length - 1) / words.length >= 0.8);
    await play([recallOf(words[words.length - 1])], at('2026-10-03', '14:00:00'), () => false, 'daily');
    step = stepsOf(await pathAt(at('2026-10-03', '15:00:00')))[0];
    expect([step.ready, step.holding, step.needRefresh]).toEqual([true, true, []]);

    // The next day one of them is missed: every word was still recalled after a gap once, so the step holds, and that word needs a refresh.
    // (Cards borrowed to keep the missed one at a distance are answered correctly.)
    await play([recallOf(words[0])], at('2026-10-04'), (i) => i.vocabId === words[0], 'daily');
    step = stepsOf(await pathAt(at('2026-10-04', '13:00:00')))[0];
    expect(step.needRefresh).toEqual([words[0]]);
    expect([step.ready, step.holding]).toEqual([true, true]);
    // Left alone for weeks, the rest fall badly overdue and need a refresh as well.
    step = stepsOf(await pathAt(at('2026-11-20')))[0];
    expect(step.needRefresh.length).toBe(words.length);
    expect(c.vocab.length).toBeGreaterThan(0);
  });

  it('a review is asked in the form that suits how well the word is held', async () => {
    await finishStep('syn-l01#1', at('2026-10-01', '09:00:00'));
    const c = await course();
    const words = stepsOf(await pathAt(at('2026-10-01', '20:00:00')))[0].words;
    const recallOf = (id: string): SessionItem => ({ key: '', cardId: `${id}|recall`, vocabId: id, skill: 'recall', taskType: 'flashcard', reason: 'due', state: 'pending' });
    // All three recalled two days on (strengthening). Then one is missed the day after: it needs a refresh.
    await play(words.map(recallOf), at('2026-10-03'), () => false, 'daily');
    await play([recallOf(words[0])], at('2026-10-04'), (i) => i.vocabId === words[0], 'daily');

    // The other two were recalled again on the 4th (borrowed to keep the missed card at a distance), so they fall due about two weeks on.
    const now = at('2026-10-20', '09:00:00');
    const daily = async (bilingual?: (v: VocabRow, seed: string, kind: string) => SessionItem | null, over: Partial<{ masteryMinDays: number; masteryMinGapDays: number }> = {}) => {
      const [schedules, profile, settings, plans] = await Promise.all([db.schedules.toArray(), db.profile.get('local'), db.settings.get('local'), db.plans.toArray()]);
      // Asking for the Arabic from the meaning is switched on, as it is once a learner opens that skill.
      return buildDailyPlan({ now, seed: 'forms', course: c, plan: plans[0], profile: { ...profile!, enabledSkills: ['recall', 'produce'] }, settings: { ...settings!, ...over }, schedules, introducedToday: 0, observedSeconds: null, path: { items: [], held: null }, bilingual });
    };
    const plan = await daily();
    const of = (id: string) => plan.items.filter((i) => i.vocabId === id).map((i) => formatOf(i));

    // Needs refresh: shown again, then chosen from four, then recalled. The reading cards open the session and its recall closes the reviews.
    expect(of(words[0])).toEqual(['teach', 'mc-meaning', 'typed-meaning']);
    expect(plan.items[0]).toMatchObject({ vocabId: words[0], taskType: 'teach', reason: 'relearn' });
    expect(plan.items.find((i) => i.vocabId === words[0] && formatOf(i) === 'mc-meaning')!.choices!.length).toBe(4);
    const recalls = plan.items.filter((i) => formatOf(i) === 'typed-meaning');
    expect(recalls[recalls.length - 1].vocabId).toBe(words[0]);
    expect(plan.info.counts.relearn).toBe(1);

    // Strengthening: the recall, and one more card in another form: from the meaning, found in an ayah, or filled into a gap, in turn.
    for (const w of words.slice(1)) {
      const forms = of(w);
      expect(forms[0]).toBe('typed-meaning');
      expect(forms.length).toBe(2);
      expect(['bank-arabic', 'spot-form', 'cloze-ar', 'contrast', 'say-arabic']).toContain(forms[1]);
    }
    // A gap-fill among the reviews names the word by its meaning: the ayah has not just been read.
    for (const gap of plan.items.filter((i) => formatOf(i) === 'cloze-ar')) expect(gap.cue).toBe('meaning');

    // At the milestone, with a link a person confirmed: the recall itself is asked in the ayah, on the word's own schedule,
    // and a miss brings back the word on its own.
    const inAyah = (v: VocabRow, _seed: string, kind: string): SessionItem | null => (kind === 'meaning' ? { key: '', state: 'pending', reason: 'step', exampleId: 'quran:1:1', segmentIndex: 0, mappingId: `link-${v.id}`, ...itemShape(v.id, 'context-typed') } : null);
    const kept = await daily(inAyah, { masteryMinDays: 1, masteryMinGapDays: 1 });
    const asked = kept.items.filter((i) => i.vocabId === words[1]);
    expect(asked.length).toBe(1);
    expect(asked[0]).toMatchObject({ format: 'context-typed', cardId: `${words[1]}|recall`, skill: 'recall', taskType: 'typed', mappingId: `link-${words[1]}`, stepDown: { format: 'typed-meaning', bare: true } });

    // With no translation at all, an ayah whose link to the entry the owner has approved serves the same way; and a
    // word with no reviewed link is never asked in an ayah for its schedule.
    const held = words.slice(1).find((w) => c.examples.some((e) => e.segments.some((seg) => seg.vocabularyId === w)))!;
    const example = c.examples.find((e) => e.segments.some((seg) => seg.vocabularyId === held))!;
    const [schedules2, profile2, settings2, plans2] = await Promise.all([db.schedules.toArray(), db.profile.get('local'), db.settings.get('local'), db.plans.toArray()]);
    const at2 = (reviewedLinks: Set<string>) => buildDailyPlan({ now, seed: 'forms', course: { ...c, reviewedLinks }, plan: plans2[0], profile: profile2!, settings: { ...settings2!, masteryMinDays: 1, masteryMinGapDays: 1 }, schedules: schedules2, introducedToday: 0, observedSeconds: null, path: { items: [], held: null } });
    const approved = at2(new Set([`${example.id}|${held}`])).items.filter((i) => i.vocabId === held);
    expect(approved.length).toBe(1);
    expect(approved[0]).toMatchObject({ format: 'context-typed', cardId: `${held}|recall`, skill: 'recall', taskType: 'typed', exampleId: example.id, stepDown: { bare: true } });
    expect(approved[0].mappingId).toBeUndefined();
    const unreviewed = at2(new Set()).items.filter((i) => i.vocabId === held);
    expect(unreviewed.filter((i) => i.cardId === `${held}|recall`).map((i) => formatOf(i))).toEqual(['typed-meaning']);
    expect(unreviewed.every((i) => formatOf(i) === 'typed-meaning' || i.taskType === 'recognition')).toBe(true);

    let session = await startSession({ kind: 'daily', title: 'T', exam: false, items: [asked[0]], budgetMinutes: null, scope: null }, TAB, now, true);
    session = (await submitAnswer({ commandId: 'miss-in-ayah', sessionId: session.id, itemKey: session.items[0].key, expectedRevision: session.revision, tabId: TAB, now: new Date(now.getTime() + 5000), startedAt: now, activeMs: 4000, outcome: 'incorrect', hintCount: 0, revealed: false, selfRating: null })).session;
    const back = session.items.find((i) => i.requeueOf && i.vocabId === words[1])!;
    expect(back).toMatchObject({ format: 'typed-meaning', taskType: 'typed', cardId: `${words[1]}|recall`, returnKind: 'step-down' });
    expect([back.exampleId, back.mappingId, back.choices]).toEqual([undefined, undefined, undefined]);
    // The miss was saved against the word's own schedule, as a recall in an ayah.
    const saved = (await db.events.toArray()).find((e) => e.commandId === 'miss-in-ayah')!;
    expect([saved.cardId, saved.skill, saved.taskType, saved.format, saved.scored]).toEqual([`${words[1]}|recall`, 'recall', 'typed', 'context-typed', true]);
  });

  it('every stage of every step of the built-in course can be built', async () => {
    const { readFileSync } = await import('node:fs');
    const { parsePack } = await import('@/domain/content');
    const parsed = parsePack(JSON.parse(readFileSync(COURSE_FILES.pack, 'utf8'))).parsed!;
    const real: CourseData = { lessons: parsed.lessons, vocab: parsed.vocabulary, examples: parsed.examples };
    const now = at('2026-10-09');
    const path = buildPath({ lessons: real.lessons, vocab: real.vocab, events: [], schedules: [], profile: { unlocks: [], timezone: TZ }, settings: testSettings(), plan: { assignmentLessonIds: [], newPerDay: 8, dailyMinutes: 10 }, now });
    const steps = stepsOf(path);
    expect(path.stepsTotal).toBe(steps.length);
    // The workbook’s 466 usable words, and from 2026.11.09-1 the common words (75) and phrases (486).
    expect(steps.flatMap((s) => s.words).length).toBe(1027);
    expect(steps.flatMap((s) => s.words).filter((id) => !id.startsWith('yq-')).length).toBe(466);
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
  }, 240_000);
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

import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { parsePack } from '@/domain/content';
import { acceptedAnswers, meaningsOverlap, sameListedMeaning } from '@/domain/grading';
import { PATH } from '@/domain/path-config';
import { cardMaker, entryParts, entryWords } from '@/domain/cards';
import { buildDailyPlan, buildQuiz, pickDistractors, sameSpelling, spellingKey, type CourseData } from '@/domain/planner';
import { applyAttempt, rebuildSchedules } from '@/domain/scheduler';
import { baseLetters } from '@/lib/arabic';
import { letterDistance, sameLetters } from '@/lib/arabic-match';
import type { EventRow, ScheduleRow, SessionItem, SessionRow } from '@/domain/types';
import { xpForEvents, XP } from '@/domain/xp';
import { inspectBackup } from '@/services/backup';
import { policyOf, startSession, submitAnswer, type AnswerInput } from '@/services/study';
import type { AppDb } from '@/storage/db';
import { at, freshDb, syntheticPackJson, testPlan, testProfile, testSettings } from './fixtures';
import { COURSE_FILES } from '../../scripts/course-files.mjs';

// The rules that keep hard practice honest: repetition must not stretch a
// schedule, a question must have one right answer, and a missed card must
// come back with other cards in front of it.

let db: AppDb;
const TAB = 'tab-a';

const flash = (ids: string[]): SessionItem[] => ids.map((id, i) => ({ key: `k${i}`, cardId: `${id}|recall`, vocabId: id, skill: 'recall' as const, taskType: 'flashcard' as const, reason: 'due' as const, state: 'pending' as const }));

async function open(items: SessionItem[], now: Date): Promise<SessionRow> {
  return startSession({ kind: 'daily', title: 'Test', exam: false, items, budgetMinutes: 10, scope: null }, TAB, now, true);
}

function answer(s: SessionRow, now: Date, over: Partial<AnswerInput> = {}): AnswerInput {
  return { commandId: `cmd-${s.id}-${s.position}-${s.revision}`, sessionId: s.id, itemKey: s.items[s.position].key, expectedRevision: s.revision, tabId: TAB, now, startedAt: new Date(now.getTime() - 6000), activeMs: 6000, outcome: 'correct', hintCount: 0, revealed: false, selfRating: 'good', ...over };
}

const words = async (n: number) => (await db.vocab.orderBy('courseOrder').toArray()).slice(0, n).map((v) => v.id);

beforeEach(async () => {
  ({ db } = await freshDb({ lessons: 3, wordsPerLesson: 6, withExamples: true }));
});

describe('one schedule-moving attempt per card per study day', () => {
  it('ten correct answers in a day leave the schedule exactly where the first one put it', async () => {
    const [w] = await words(1);
    let s = await open(flash([w]), at('2026-10-09', '09:00:00'));
    await submitAnswer(answer(s, at('2026-10-09', '09:00:10')));
    const first = await db.schedules.get(`${w}|recall`);
    for (let i = 0; i < 9; i += 1) {
      s = await open(flash([w]), at('2026-10-09', `1${i}:00:00`));
      const r = await submitAnswer(answer(s, at('2026-10-09', `1${i}:00:10`), { selfRating: 'easy' }));
      expect(r.event.scored).toBe(false);
      expect(r.event.practice).toBe(true);
      expect(r.schedule).toBeNull();
    }
    expect(await db.schedules.get(`${w}|recall`)).toEqual(first);
    expect(await db.events.count()).toBe(10);
    // Every one of them still counts as study that day.
    expect((await db.days.get('2026-10-09'))?.attempts).toBe(10);
  });

  it('a miss later the same day still pulls the card in, once', async () => {
    const [w] = await words(1);
    let s = await open(flash([w]), at('2026-10-09', '09:00:00'));
    await submitAnswer(answer(s, at('2026-10-09', '09:00:10')));
    const afterSuccess = await db.schedules.get(`${w}|recall`);
    s = await open(flash([w]), at('2026-10-09', '15:00:00'));
    const miss = await submitAnswer(answer(s, at('2026-10-09', '15:00:10'), { outcome: 'incorrect' }));
    expect(miss.event.scored).toBe(true);
    expect(miss.event.rating).toBe('again');
    const afterMiss = await db.schedules.get(`${w}|recall`);
    expect(afterMiss?.stats.lastResult).toBe('fail');
    expect(new Date(afterMiss!.due).getTime()).toBeLessThan(new Date(afterSuccess!.due).getTime() + 6 * 3600_000);
    s = await open(flash([w]), at('2026-10-09', '18:00:00'));
    const second = await submitAnswer(answer(s, at('2026-10-09', '18:00:10'), { outcome: 'incorrect' }));
    expect(second.event.scored).toBe(false);
    expect(await db.schedules.get(`${w}|recall`)).toEqual(afterMiss);
  });

  it('the next day’s first answer moves the schedule again and counts as delayed recall', async () => {
    const [w] = await words(1);
    let s = await open(flash([w]), at('2026-10-09'));
    await submitAnswer(answer(s, at('2026-10-09', '12:00:10')));
    s = await open(flash([w]), at('2026-10-10'));
    const next = await submitAnswer(answer(s, at('2026-10-10', '12:00:10'), { selfRating: 'easy' }));
    expect(next.event.scored).toBe(true);
    // Easy is available again once a day has passed.
    expect(next.event.rating).toBe('easy');
    expect(next.schedule?.stats.delayedCorrect).toBe(1);
    expect(next.schedule?.stats.successDates).toEqual(['2026-10-09', '2026-10-10']);
  });

  it('"Easy" on the day a word is introduced is saved as Good, so one tap cannot push it a week out', async () => {
    const [w] = await words(1);
    const s = await open(flash([w]), at('2026-10-09'));
    const r = await submitAnswer(answer(s, at('2026-10-09', '12:00:10'), { selfRating: 'easy' }));
    expect(r.event.rating).toBe('good');
    const hours = (new Date(r.schedule!.due).getTime() - at('2026-10-09', '12:00:10').getTime()) / 3600_000;
    expect(hours).toBeLessThan(24);
  });

  it('rebuilding from the answers gives the schedules the device already has', async () => {
    const ids = await words(3);
    let s = await open(flash(ids), at('2026-10-09'));
    s = (await submitAnswer(answer(s, at('2026-10-09', '12:00:10')))).session;
    s = (await submitAnswer(answer(s, at('2026-10-09', '12:00:20'), { outcome: 'incorrect' }))).session;
    while (s.status === 'active') s = (await submitAnswer(answer(s, at('2026-10-09', '12:01:00')))).session;
    s = await open(flash(ids), at('2026-10-11'));
    while (s.status === 'active') s = (await submitAnswer(answer(s, at('2026-10-11', '12:01:00')))).session;
    const live = new Map((await db.schedules.toArray()).map((r) => [r.cardId, r]));
    const rebuilt = rebuildSchedules(await db.events.toArray(), policyOf(testSettings()));
    expect(rebuilt.size).toBe(live.size);
    for (const [id, row] of rebuilt) expect({ ...row, revision: 0 }).toEqual({ ...live.get(id), revision: 0 });
  });

  it('answers saved before the rule are replayed exactly as they were', () => {
    const policy = policyOf(testSettings());
    const base = { sessionId: 's', cardId: 'w|recall', vocabId: 'w', skill: 'recall' as const, taskType: 'flashcard' as const, hintCount: 0, revealed: false, repeatInSession: false, afterTeach: false, manualOverride: false, exam: false, exampleId: null, response: null, confidence: null, timezone: 'America/New_York', activeMs: 1000, activeByDate: {}, gapDays: null, contentRev: 1, retention: 0.9 };
    const old: EventRow[] = ['12:00:00', '12:05:00', '12:10:00'].map((t, i) => ({ ...base, id: `e${i}`, commandId: `c${i}`, outcome: 'correct', rating: 'good', unaided: true, scored: true, startedAt: at('2026-10-09', t).toISOString(), happenedAt: at('2026-10-09', t).toISOString(), studyDate: '2026-10-09' }));
    let expected: ScheduleRow | null = null;
    for (const e of old) expected = applyAttempt(expected, { eventId: e.id, cardId: e.cardId, vocabId: e.vocabId, skill: e.skill, rating: 'good', at: e.happenedAt, studyDate: e.studyDate, retention: 0.9, unaided: true, assisted: false, leaked: false }, policy);
    expect(rebuildSchedules(old, policy).get('w|recall')).toEqual(expected);
    // The same three answers saved under the rule (as two devices might before syncing) count once.
    const ruled = old.map((e) => ({ ...e, rules: 2 }));
    expect(rebuildSchedules(ruled, policy).get('w|recall')?.fsrs.reps).toBe(1);
    expect(rebuildSchedules(ruled, policy).get('w|recall')?.stats.attempts).toBe(1);
  });

  it('gives a same-day repeat, or an answer straight after reading, only the repeat rate in points', () => {
    const e = (over: Partial<EventRow>): EventRow => ({ id: Math.random().toString(36), commandId: Math.random().toString(36), sessionId: 's', cardId: 'w|recall', vocabId: 'w', skill: 'recall', taskType: 'flashcard', outcome: 'correct', rating: 'good', hintCount: 0, revealed: false, unaided: true, scored: true, repeatInSession: false, afterTeach: false, manualOverride: false, exam: false, exampleId: null, response: null, confidence: null, startedAt: '2026-10-09T16:00:00.000Z', happenedAt: '2026-10-09T16:00:00.000Z', studyDate: '2026-10-09', timezone: 'America/New_York', activeMs: 1, activeByDate: {}, gapDays: null, contentRev: 1, retention: 0.9, ...over });
    const points = (ev: EventRow) => [...xpForEvents([ev]).values()][0];
    expect(points(e({}))).toBe(XP.unaidedRecall);
    expect(points(e({ afterTeach: true }))).toBe(XP.repeat);
    expect(points(e({ practice: true, scored: false, rating: null }))).toBe(XP.repeat);
  });
});

describe('a missed card comes back with other cards in front of it', () => {
  it('a miss on the last card borrows review cards so that three stand before its return', async () => {
    const ids = await words(8);
    // Six words already known, so there is something to borrow.
    let s = await open(flash(ids.slice(0, 6)), at('2026-10-08'));
    while (s.status === 'active') s = (await submitAnswer(answer(s, at('2026-10-08', '12:01:00')))).session;
    s = await open(flash([ids[6], ids[7]]), at('2026-10-09'));
    s = (await submitAnswer(answer(s, at('2026-10-09', '12:00:10')))).session;
    const miss = await submitAnswer(answer(s, at('2026-10-09', '12:00:20'), { outcome: 'incorrect' }));
    s = miss.session;
    expect(miss.requeued).toBe(true);
    const back = s.items.findIndex((i) => i.requeueOf === 'i1');
    const between = s.items.slice(2, back);
    expect(between.length).toBe(PATH.returnDistance);
    expect(between.every((i) => i.returnKind === 'filler' && i.reason === 'filler')).toBe(true);
    // Borrowed cards are other words, each once.
    expect(new Set(between.map((i) => i.vocabId)).size).toBe(3);
    expect(between.some((i) => i.vocabId === ids[6] || i.vocabId === ids[7])).toBe(false);
  });

  it('with nothing to borrow the card still returns, and the session still ends', async () => {
    const [w] = await words(1);
    let s = await open(flash([w]), at('2026-10-09'));
    let guard = 0;
    while (s.status === 'active' && guard < 12) {
      s = (await submitAnswer(answer(s, at('2026-10-09', '12:00:10'), { outcome: 'incorrect' }))).session;
      guard += 1;
    }
    expect(s.status).toBe('completed');
    // The card and its two returns; a third miss ends it.
    expect(await db.events.count()).toBe(1 + PATH.maxMissReturns);
  });

  it('a card with an easier form returns in that form first, then as it was, then once to confirm', async () => {
    const ids = await words(14);
    const typed: SessionItem[] = ids.map((id, i) => ({ key: `k${i}`, cardId: `${id}|recall`, vocabId: id, skill: 'recall', taskType: 'typed', format: 'typed-meaning', reason: 'step', state: 'pending', stepDown: { format: 'mc-meaning', choices: [id, ids[(i + 1) % 14], ids[(i + 2) % 14], ids[(i + 3) % 14]] } }));
    let s = await open(typed, at('2026-10-09'));
    s = (await submitAnswer(answer(s, at('2026-10-09', '12:00:10'), { outcome: 'incorrect' }))).session;
    const down = s.items.find((i) => i.requeueOf === 'i0')!;
    expect([down.returnKind, down.format, down.taskType, down.choices?.length]).toEqual(['step-down', 'mc-meaning', 'recognition', 4]);
    const at_ = (key: string) => s.items.findIndex((i) => i.key === key);
    expect(at_(down.key)).toBe(1 + PATH.returnDistance);
    while (s.items[s.position].key !== down.key) s = (await submitAnswer(answer(s, at('2026-10-09', '12:00:30')))).session;
    s = (await submitAnswer(answer(s, at('2026-10-09', '12:00:40')))).session;
    const retry = s.items.find((i) => i.returnKind === 'retry')!;
    expect([retry.format, retry.taskType]).toEqual(['typed-meaning', 'typed']);
    while (s.items[s.position].key !== retry.key) s = (await submitAnswer(answer(s, at('2026-10-09', '12:00:50')))).session;
    s = (await submitAnswer(answer(s, at('2026-10-09', '12:01:00')))).session;
    const confirm = s.items.find((i) => i.returnKind === 'confirm')!;
    expect(at_(confirm.key) - at_(retry.key)).toBe(PATH.confirmDistance + 1);
    while (s.status === 'active') s = (await submitAnswer(answer(s, at('2026-10-09', '12:02:00')))).session;
    expect(s.items.filter((i) => i.requeueOf === 'i0').length).toBe(3);
  });

  it('records how many cards passed since the answer was last on screen', async () => {
    const ids = await words(5);
    const teach: SessionItem = { key: 'k0', cardId: `${ids[0]}|recall`, vocabId: ids[0], skill: 'recall', taskType: 'teach', format: 'teach', reason: 'step', state: 'pending' };
    let s = await open([teach, ...flash(ids.slice(1, 4)), ...flash([ids[0]])], at('2026-10-09'));
    s = (await submitAnswer(answer(s, at('2026-10-09', '12:00:05'), { outcome: 'viewed', selfRating: null }))).session;
    for (let i = 0; i < 3; i += 1) {
      const r = await submitAnswer(answer(s, at('2026-10-09', `12:00:${10 + i}`)));
      expect(r.event.sinceExposure).toBeNull();
      s = r.session;
    }
    const last = await submitAnswer(answer(s, at('2026-10-09', '12:00:20')));
    expect(last.event.sinceExposure).toBe(3);
    expect(last.event.afterTeach).toBe(true);
    expect(last.event.format).toBe('flash-meaning');
    expect(last.event.rules).toBe(2);
  });

  it('a card that covers several words saves one answer for each, once', async () => {
    const ids = await words(4);
    const board: SessionItem = { key: 'k0', cardId: `${ids[0]}|recall`, vocabId: ids[0], skill: 'recall', taskType: 'recognition', format: 'match', group: ids, reason: 'step', state: 'pending', stage: 's1', unitId: 'syn-l01#1' };
    const s = await open([board], at('2026-10-09'));
    const cmd = answer(s, at('2026-10-09', '12:00:10'), { also: [{ vocabId: ids[1], outcome: 'correct' }, { vocabId: ids[2], outcome: 'incorrect' }, { vocabId: ids[3], outcome: 'correct' }] });
    await submitAnswer(cmd);
    await submitAnswer(cmd);
    const events = await db.events.toArray();
    expect(events.length).toBe(4);
    expect(events.every((e) => e.format === 'match' && e.taskType === 'recognition' && !e.scored && e.unitId === 'syn-l01#1')).toBe(true);
    expect(events.find((e) => e.vocabId === ids[2])?.outcome).toBe('incorrect');
    expect(await db.schedules.count()).toBe(0);
  });
});

describe('one right answer, one card per spelling', () => {
  const real = (): CourseData => {
    const parsed = parsePack(JSON.parse(readFileSync(COURSE_FILES.pack, 'utf8'))).parsed!;
    return { lessons: parsed.lessons, vocab: parsed.vocabulary, examples: parsed.examples };
  };

  it('no choice offered for any word of the built-in course could also be right, in either direction', () => {
    const course = real();
    const byId = new Map(course.vocab.map((v) => [v.id, v]));
    const usable = course.vocab.filter((v) => v.status !== 'needs-review' && v.status !== 'rejected');
    expect(usable.length).toBeGreaterThan(400);
    let checked = 0;
    for (const target of usable) {
      const acceptable = acceptedAnswers([...target.meanings, ...sameSpelling(course.vocab, target).flatMap((t) => t.meanings)]);
      const own = acceptedAnswers(target.meanings);
      const sharesMeaning = new Set(course.vocab.filter((v) => [...acceptedAnswers(v.meanings)].some((a) => own.has(a))).map((v) => baseLetters(v.arabic)));
      for (const mode of ['meaning', 'arabic'] as const) {
        for (const [count, harder] of [[3, false], [5, false], [3, true], [5, true]] as const) {
          const options = pickDistractors(course, target, `seed:${target.id}`, mode, count, harder).map((id) => byId.get(id)!);
          expect(options.length).toBe(count);
          for (const o of options) {
            // Not a meaning the course lists for this spelling, and not written with its letters.
            expect([...acceptedAnswers(o.meanings)].some((a) => acceptable.has(a))).toBe(false);
            // Nor one that could be taken for it: a step of an arrow, or the head of a comma phrase.
            expect(meaningsOverlap(o.meanings, target.meanings)).toBe(false);
            expect(baseLetters(o.arabic)).not.toBe(baseLetters(target.arabic));
            // Shown as Arabic, it must not be written like any entry that carries the target's meaning.
            if (mode === 'arabic') expect(sharesMeaning.has(baseLetters(o.arabic))).toBe(false);
            checked += 1;
          }
          // And no two choices read the same.
          expect(new Set(options.map((o) => baseLetters(o.arabic))).size).toBe(options.length);
        }
      }
    }
    expect(checked).toBeGreaterThan(14000);
  }, 120_000);

  it('only entries the course lists with the same whole meaning are ever both right, and each of those is also kept out of the other\'s wrong choices', () => {
    const course = real();
    const usable = course.vocab.filter((v) => v.status !== 'needs-review' && v.status !== 'rejected');
    let same = 0;
    let sameInWorkbook = 0;
    for (let i = 0; i < usable.length; i += 1) {
      for (let j = i + 1; j < usable.length; j += 1) {
        const [a, b] = [usable[i], usable[j]];
        if (a.arabic === b.arabic || !sameListedMeaning(a.meanings, b.meanings)) continue;
        same += 1;
        if (!a.linkAs && !b.linkAs) sameInWorkbook += 1;
        expect(meaningsOverlap(a.meanings, b.meanings)).toBe(true);
      }
    }
    // The pairs the course glosses identically (case, an attached plural and dots aside). A slash is never split here.
    expect(sameInWorkbook).toBe(18);
    // With the common words and phrases (2026.11.09-1): "that", "they", "which" and the like, glossed alike by the two books.
    expect(same).toBe(58);
  });

  it('every entry the course lists in more than one word is built from word tiles in the word bank: its own words in order, and a couple that do not belong', () => {
    const cp = (...points: number[]) => String.fromCodePoint(...points);
    const A = cp(0x628, 0x64e, 0x62a);
    const B = cp(0x62c, 0x64e, 0x62d);
    const ORNAMENT = cp(0x6de);
    expect(entryWords(`${A} ${B}`)).toEqual([A, B]);
    expect(entryWords(A)).toBeNull();
    // What the course writes between the words is the frame: it is given, and only the words are tiles.
    expect(entryParts(`${A} (${B})`)).toEqual([{ text: A, word: true }, { text: '(', word: false }, { text: B, word: true }, { text: ')', word: false }]);
    expect(entryParts(`${A} / ${B}`)!.map((p) => (p.word ? 'w' : p.text))).toEqual(['w', '/', 'w']);
    expect(entryParts(`${A} ... ${B}`)!.map((p) => (p.word ? 'w' : p.text))).toEqual(['w', '...', 'w']);
    expect(entryParts(`${A} \u2190 ${B}`)!.map((p) => (p.word ? 'w' : p.text))).toEqual(['w', '\u2190', 'w']);
    expect(entryParts(`${A} {${B} ${A}} / ${B}`)!.map((p) => (p.word ? 'w' : p.text))).toEqual(['w', '{', 'w', 'w', '} /', 'w']);
    expect(entryParts(`${A} ${ORNAMENT} ${B}`)!.map((p) => (p.word ? 'w' : p.text))).toEqual(['w', ORNAMENT, 'w']);

    const course = real();
    const make = cardMaker({ course, seed: 'tiles', known: () => false, recallInput: 'typed' });
    const usable = course.vocab.filter((v) => v.status !== 'needs-review' && v.status !== 'rejected');
    // Every usable entry with a space in it, whatever stands between its words.
    const listedInParts = usable.filter((v) => /\s/.test(v.arabic.trim()));
    expect(listedInParts.filter((v) => !v.linkAs).length).toBe(66);
    // And the common phrases and the few common words of more than one word (2026.11.09-1).
    expect(listedInParts.length).toBe(550);
    expect(listedInParts.every((v) => entryWords(v.arabic) !== null)).toBe(true);
    let built = 0;
    for (const v of listedInParts) {
      const card = make.chooseArabic(v, 'bank-arabic', 5, 'step');
      // Entries that share their meaning with another known entry are asked together instead; none is known here.
      expect(card.format).toBe('bank-arabic');
      built += 1;
      const own = entryWords(v.arabic)!;
      const tiles = [...card.options!];
      // Every word of the entry is among the tiles, as many times as the entry has it.
      for (const w of own) {
        const at = tiles.indexOf(w);
        expect(at).toBeGreaterThanOrEqual(0);
        tiles.splice(at, 1);
      }
      // What is left does not belong, and is never a word of the entry written another way.
      expect(tiles.length).toBeGreaterThanOrEqual(1);
      expect(tiles.length).toBeLessThanOrEqual(2);
      for (const d of tiles) for (const w of own) expect(sameLetters(d, w)).toBe(false);
      // A tile is a word: no slash, bracket, arrow or gap is ever a tile.
      for (const t of card.options!) expect(/[/(){}.\u2190\u2192\u06DE\s]/.test(t)).toBe(false);
      expect(card.choices).toContain(v.id);
      // The first choice of the Arabic, which comes before the bank, is still the whole entry among others.
      expect(make.chooseArabic(v, 'mc-arabic', 3, 'step').options).toBeUndefined();
    }
    expect(built).toBe(550);
  });

  it('choices get harder after a first success: words written nearly like the target come before words of its lesson', () => {
    const course = real();
    const byId = new Map(course.vocab.map((v) => [v.id, v]));
    const usable = course.vocab.filter((v) => v.status !== 'needs-review' && v.status !== 'rejected');
    let led = 0;
    let withNear = 0;
    for (const target of usable) {
      const easy = pickDistractors(course, target, `seed:${target.id}`, 'arabic', 5, false).map((id) => byId.get(id)!);
      const hard = pickDistractors(course, target, `seed:${target.id}`, 'arabic', 5, true).map((id) => byId.get(id)!);
      const near = (o: { arabic: string }) => {
        const d = letterDistance(target.arabic, o.arabic);
        return d > 0 && d <= (baseLetters(target.arabic).length <= 3 ? 1 : 2);
      };
      if (!hard.some(near)) continue;
      withNear += 1;
      // Every near look-alike on the harder card stands before every choice that is not one.
      const firstFar = hard.findIndex((o) => !near(o));
      expect(firstFar < 0 || !hard.slice(firstFar).some(near)).toBe(true);
      if (hard.filter(near).length > easy.filter(near).length) led += 1;
    }
    // Most entries have at least one such look-alike somewhere in the course, and the harder card uses more of them.
    expect(withNear).toBeGreaterThan(200);
    expect(led).toBeGreaterThan(withNear / 2);
  });

  it('entries spelled the same are asked as one card in a session', async () => {
    ({ db } = await freshDb({ lessons: 2, wordsPerLesson: 6 }));
    const vocab = await db.vocab.orderBy('courseOrder').toArray();
    // Make the second and fifth entries share the first entry's spelling.
    await db.vocab.update(vocab[1].id, { arabic: vocab[0].arabic });
    await db.vocab.update(vocab[4].id, { arabic: vocab[0].arabic });
    const course: CourseData = { lessons: await db.lessons.toArray(), vocab: await db.vocab.orderBy('courseOrder').toArray(), examples: [] };
    let s = await open(flash(vocab.slice(0, 6).map((v) => v.id)), at('2026-10-08'));
    while (s.status === 'active') s = (await submitAnswer(answer(s, at('2026-10-08', '12:01:00')))).session;
    const schedules = await db.schedules.toArray();
    const plan = buildDailyPlan({ now: at('2026-10-10'), seed: 'x', course, plan: testPlan({ newPerDay: 0 }), profile: testProfile(), settings: testSettings(), schedules, introducedToday: 0, observedSeconds: null });
    const keys = plan.items.map((i) => spellingKey(course.vocab.find((v) => v.id === i.vocabId)!));
    expect(new Set(keys).size).toBe(keys.length);
    expect(plan.items.length).toBe(4);
    const quiz = buildQuiz({ seed: 'q', course, schedules, mode: 'typed', count: 20, lessonIds: null, includeNew: false });
    expect(quiz.length).toBe(4);
  });
});

describe('answers from a newer copy of the app are kept', () => {
  it('a backup holding a kind of exercise this copy does not have still validates', async () => {
    const pack = syntheticPackJson();
    expect(pack).toBeTruthy();
    const [w] = await words(1);
    const s = await open(flash([w]), at('2026-10-09'));
    await submitAnswer(answer(s, at('2026-10-09', '12:00:10')));
    const { exportBackup } = await import('@/services/backup');
    const made = await exportBackup({ content: false, library: false }, at('2026-10-09', '13:00:00'));
    const envelope = JSON.parse(made.text);
    envelope.data.events.push({ ...envelope.data.events[0], id: 'future-1', commandId: 'future-cmd-1', taskType: 'some-future-exercise', format: 'not-invented-yet', scored: false, rating: null });
    const { sha256Hex } = await import('@/lib/hash');
    envelope.checksum = await sha256Hex(JSON.stringify(envelope.data));
    const inspection = await inspectBackup(JSON.stringify(envelope));
    expect(inspection.errors).toEqual([]);
    expect(inspection.counts?.events).toBe(2);
  });
});

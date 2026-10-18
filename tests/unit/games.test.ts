import { beforeEach, describe, expect, it } from 'vitest';
import { GAME, huntAyahs, huntSeconds, rushDeck, rushWords } from '@/domain/games';
import { meaningsOverlap } from '@/domain/grading';
import type { CourseData } from '@/domain/planner';
import { rebuildSchedules } from '@/domain/scheduler';
import type { Candidate } from '@/domain/translate';
import type { EventRow, SessionItem } from '@/domain/types';
import { comboOf, gameRounds, levelOf, personalBests, pointsForLevel, totalXp, xpForEvents, XP } from '@/domain/xp';
import { exportBackup, inspectBackup, restoreBackup } from '@/services/backup';
import { newRoundId, saveGameAnswers, type GameAnswerInput } from '@/services/games';
import { policyOf, startSession, submitAnswer } from '@/services/study';
import type { AppDb } from '@/storage/db';
import { at, freshDb, testSettings } from './fixtures';

let db: AppDb;

async function course(): Promise<CourseData> {
  return { lessons: await db.lessons.orderBy('order').toArray(), vocab: await db.vocab.orderBy('courseOrder').toArray(), examples: await db.examples.toArray() };
}

beforeEach(async () => {
  ({ db } = await freshDb({ lessons: 3, wordsPerLesson: 6, withExamples: true }));
});

/** A round of Word Rush: `pattern` says which answers are right, one character per answer. */
function rush(roundId: string, vocab: string[], pattern: string, when = at('2026-10-09', '12:00:00')): GameAnswerInput[] {
  return [...pattern].map((c, n) => ({
    roundId,
    n,
    format: 'game-meaning' as const,
    vocabId: vocab[n % vocab.length],
    outcome: c === '1' ? ('correct' as const) : ('incorrect' as const),
    response: null,
    again: n >= vocab.length,
    startedAt: when,
    // The same instant for every answer, as a test clock gives: order comes from the answer's place in the round.
    happenedAt: when,
    activeMs: 1500,
  }));
}

describe('a game answer', () => {
  it('is saved once, counts as study, and never moves a schedule', async () => {
    const ids = (await course()).vocab.slice(0, 6).map((v) => v.id);
    // One word already on a schedule, so that a game answer about it could be mistaken for a review.
    const s = await startSession({ kind: 'daily', title: 'T', exam: false, items: [{ key: 'k', cardId: `${ids[0]}|recall`, vocabId: ids[0], skill: 'recall', taskType: 'typed', reason: 'due', state: 'pending' } as SessionItem], budgetMinutes: 10, scope: null }, 'tab', at('2026-10-08'));
    await submitAnswer({ commandId: 'c1', sessionId: s.id, itemKey: s.items[0].key, expectedRevision: s.revision, tabId: 'tab', now: at('2026-10-08', '12:01:00'), startedAt: at('2026-10-08', '12:00:50'), activeMs: 9000, outcome: 'correct', hintCount: 0, revealed: false, selfRating: 'good' });
    const schedulesBefore = JSON.stringify(await db.schedules.toArray());

    const round = newRoundId();
    const input = rush(round, ids, '110');
    const first = await saveGameAnswers(input);
    const again = await saveGameAnswers(input);
    expect(again.events.map((e) => e.id)).toEqual(first.events.map((e) => e.id));
    const saved = await db.events.where('sessionId').equals(round).toArray();
    expect(saved.length).toBe(3);
    expect(saved.every((e) => !e.scored && e.rating === null && e.stage === 'game' && e.taskType === 'recognition' && e.format === 'game-meaning' && e.unitId === null)).toBe(true);
    expect(saved.map((e) => e.commandId).sort()).toEqual([`${round}:g0`, `${round}:g1`, `${round}:g2`]);
    // A round is not a session.
    expect(await db.sessions.get(round)).toBeUndefined();

    expect(JSON.stringify(await db.schedules.toArray())).toBe(schedulesBefore);
    const settings = testSettings();
    const all = await db.events.toArray();
    expect(rebuildSchedules(all, policyOf(settings))).toEqual(rebuildSchedules(all.filter((e) => e.stage !== 'game'), policyOf(settings)));

    const day = await db.days.get('2026-10-09');
    expect(day?.attempts).toBe(3);
    expect(day?.activeMs).toBe(4500);
  });

  it('is kept by a backup and its restore, with what makes it a game answer', async () => {
    const ids = (await course()).vocab.slice(0, 6).map((v) => v.id);
    await saveGameAnswers(rush(newRoundId(), ids, '10'));
    const { text } = await exportBackup({ content: false, library: false }, at('2026-10-09', '13:00:00'));
    await restoreBackup(await inspectBackup(text), 'replace', at('2026-10-09', '13:10:00'));
    const back = await db.events.toArray();
    expect(back.length).toBe(2);
    expect(back.every((e) => e.stage === 'game' && e.format === 'game-meaning' && !e.scored)).toBe(true);
  });
});

describe('game points', () => {
  const ids = Array.from({ length: 6 }, (_, i) => `w${i}`);
  const asEvents = (inputs: GameAnswerInput[], studyDate = '2026-10-09'): EventRow[] =>
    inputs.map((g) => ({
      id: `${g.roundId}-${g.n}`,
      commandId: `${g.roundId}:g${g.n}`,
      sessionId: g.roundId,
      cardId: `${g.vocabId}|recall`,
      vocabId: g.vocabId,
      skill: 'recall',
      taskType: 'recognition',
      outcome: g.outcome,
      rating: null,
      hintCount: 0,
      revealed: false,
      unaided: g.outcome === 'correct',
      scored: false,
      repeatInSession: g.again,
      afterTeach: false,
      manualOverride: false,
      exam: false,
      exampleId: g.exampleId ?? null,
      response: null,
      confidence: null,
      startedAt: g.startedAt.toISOString(),
      happenedAt: g.happenedAt.toISOString(),
      studyDate,
      timezone: 'America/New_York',
      activeMs: g.activeMs,
      activeByDate: { [studyDate]: g.activeMs },
      gapDays: null,
      contentRev: 1,
      retention: 0.9,
      format: g.format,
      stage: 'game',
      ...(g.runSize ? { runSize: g.runSize } : {}),
    }));

  it('Word Rush pays more for answers in a row, in the order they were given even when they share one time', () => {
    expect([1, 5, 6, 10, 11, 30].map(comboOf)).toEqual([1, 1, 2, 2, 3, 3]);
    // Twelve right, one wrong, two right: five at 2, five at 4, two at 6, then the run starts again.
    const events = asEvents(rush('r1', ids, '111111111111011'));
    const { rounds } = gameRounds([...events].reverse());
    expect(rounds).toHaveLength(1);
    expect(rounds[0]).toMatchObject({ game: 'rush', answers: 15, right: 14, bestRun: 12, score: 5 * 2 + 5 * 4 + 2 * 6 + 2 * 2 });
    const total = [...xpForEvents(events).values()].reduce((a, b) => a + b, 0);
    expect(total).toBe(46);
  });

  it('Ayah Hunt pays for each word found and a bonus for all of an ayah', () => {
    const when = at('2026-10-09');
    const hunt = (n: number, vocabId: string, exampleId: string, size: number, right: boolean): GameAnswerInput => ({ roundId: 'h1', n, format: 'game-find', vocabId, outcome: right ? 'correct' : 'incorrect', response: null, exampleId, runSize: size, again: false, startedAt: when, happenedAt: when, activeMs: 2000 });
    const events = asEvents([hunt(0, 'w0', 'a', 2, true), hunt(1, 'w1', 'a', 2, true), hunt(2, 'w2', 'b', 3, true), hunt(3, 'w3', 'b', 3, false), hunt(4, 'w4', 'b', 3, false)]);
    const { rounds } = gameRounds(events);
    expect(rounds[0]).toMatchObject({ game: 'hunt', right: 3, ayahs: 2, ayahsWhole: 1, score: 3 + 3 + XP.game.huntAllBonus + 3 });
  });

  it('the games earn at most the day’s limit, and study points are untouched by them', () => {
    const many = asEvents([...rush('r1', ids, '1'.repeat(60)), ...rush('r2', ids, '1'.repeat(60))]);
    const raw = gameRounds(many).rounds.reduce((n, r) => n + r.score, 0);
    expect(raw).toBeGreaterThan(XP.game.dailyCap);
    const xp = totalXp(many, []);
    expect(xp).toMatchObject({ fromGames: XP.game.dailyCap, fromAttempts: 0, total: XP.game.dailyCap });
    // The limit is per study day.
    const nextDay = asEvents(rush('r3', ids, '1'.repeat(60)), '2026-10-10');
    expect(totalXp([...many, ...nextDay], []).fromGames).toBe(2 * XP.game.dailyCap);
  });

  it('personal bests are the best round of each game', () => {
    const events = asEvents([...rush('r1', ids, '1110'), ...rush('r2', ids, '1111111')]);
    const best = personalBests(gameRounds(events).rounds);
    expect(best.rush?.id).toBe('r2');
    expect(best.hunt).toBeUndefined();
  });
});

describe('levels', () => {
  it('grow a little each time, from one total', () => {
    expect([1, 2, 3, 5, 10, 20].map(pointsForLevel)).toEqual([0, 100, 250, 700, 2700, 10450]);
    expect(levelOf(0)).toEqual({ level: 1, from: 0, to: 100, into: 0, toNext: 100 });
    expect(levelOf(99).level).toBe(1);
    expect(levelOf(100)).toMatchObject({ level: 2, into: 0, toNext: 150 });
    expect(levelOf(2699).level).toBe(9);
    expect(levelOf(2700).level).toBe(10);
  });
});

describe('what the games draw on', () => {
  it('Word Rush uses met words, one per spelling, and leaves out words due today or waiting in an open session', async () => {
    const c = await course();
    const ids = c.vocab.slice(0, 8).map((v) => v.id);
    const met = new Set(ids);
    const due = { cardId: `${ids[0]}|recall`, vocabId: ids[0], skill: 'recall', due: at('2026-10-09', '08:00:00').toISOString() };
    const open = { items: [{ vocabId: ids[1], state: 'pending' }] };
    const words = rushWords({ course: c, met, schedules: [due] as never, openSession: open as never, now: at('2026-10-09'), tz: 'America/New_York' });
    expect(words.heldBack).toBe(2);
    expect(words.ids).toEqual(ids.slice(2));
  });

  it('a Word Rush deck has one right answer on every card and never the same word twice in a row', async () => {
    const c = await course();
    const ids = c.vocab.slice(0, 6).map((v) => v.id);
    const byId = new Map(c.vocab.map((v) => [v.id, v]));
    const deck = rushDeck(c, ids, 'both', 'seed');
    expect(deck.length).toBe(GAME.rush.deck);
    expect(new Set(deck.map((d) => d.format))).toEqual(new Set(['game-meaning', 'game-arabic']));
    deck.forEach((card, i) => {
      expect(card.choices).toContain(card.vocabId);
      expect(card.choices).toHaveLength(GAME.rush.choices);
      for (const id of card.choices) if (id !== card.vocabId) expect(meaningsOverlap(byId.get(id)!.meanings, byId.get(card.vocabId)!.meanings)).toBe(false);
      if (i > 0) expect(card.vocabId).not.toBe(deck[i - 1].vocabId);
      expect(card.again).toBe(i >= ids.length);
    });
  });

  it('Ayah Hunt puts ayahs with two or more of the learner’s words first, never the same text twice, and allows longer for a longer ayah', () => {
    const cand = (id: string, text: string, targets: number): Candidate => ({ example: { id, arabicText: text } as never, targets: Array.from({ length: targets }, () => ({}) as never), words: 8, covered: targets });
    const pool = [cand('a', 'x', 1), cand('b', 'y', 2), cand('c', 'y', 3), cand('d', 'z', 2), cand('e', 'w', 1)];
    const picked = huntAyahs(pool, 'seed', 3);
    expect(picked).toHaveLength(3);
    expect(picked.slice(0, 2).every((c) => c.targets.length >= 2)).toBe(true);
    expect(new Set(picked.map((c) => c.example.arabicText)).size).toBe(3);
    expect([3, 10, 18, 40].map(huntSeconds)).toEqual([20, 30, 45, 45]);
  });
});

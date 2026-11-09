import { formatOf, isGameAnswer } from './formats';
import { inOrder } from './order';
import type { DayRow, EventRow } from './types';

// Modest points for real effort. Derived from the event log on demand and never
// stored, so a reload, retry or backup import cannot grant them twice. Points
// say nothing about mastery and are never converted into it.
//
// The games earn points of their own, with a bonus for answers in a row and for
// finding every word in an ayah, up to a limit a day. Their answers never move a
// schedule, so the points are all they give.

export const XP = {
  unaidedRecall: 10,
  assistedOrMissed: 3,
  recognitionCorrect: 2,
  recognitionMissed: 1,
  repeat: 2,
  /** Immediate repeats of one card earn points at most this many times a day. */
  repeatCapPerCardPerDay: 2,
  dailyGoal: 20,
  game: {
    /** Word Rush: each right answer, before the bonus for answers in a row. */
    rushRight: 2,
    /** From the sixth right answer in a row, twice the points. */
    comboX2After: 5,
    /** From the eleventh, three times. */
    comboX3After: 10,
    /** Ayah Hunt: each studied word found. */
    huntFound: 3,
    /** Ayah Hunt: finding every studied word of an ayah that holds at least two. */
    huntAllBonus: 5,
    /** The most the games can earn in one study day. */
    dailyCap: 200,
  },
} as const;

/** How many times its points a Word Rush answer earns, given how many right answers in a row it makes. */
export function comboOf(inARow: number): 1 | 2 | 3 {
  return inARow > XP.game.comboX3After ? 3 : inARow > XP.game.comboX2After ? 2 : 1;
}

export type GameKind = 'rush' | 'hunt';

export const gameOf = (e: Pick<EventRow, 'format' | 'taskType'>): GameKind => (formatOf(e) === 'game-find' ? 'hunt' : 'rush');

export interface GameRound {
  /** The round's id, which its answers carry as their session id. */
  id: string;
  game: GameKind;
  studyDate: string;
  startedAt: string;
  endedAt: string;
  answers: number;
  right: number;
  /** Points the round scored, before the daily limit. */
  score: number;
  bestRun: number;
  /** Ayah Hunt: ayahs in which every studied word was found. */
  ayahsWhole: number;
  ayahs: number;
}

/**
 * Every game round in the log with what it scored, and the points of each of
 * its answers before the daily limit. Rounds are told apart by the id their
 * answers carry; answers are taken in the order they were given.
 */
export function gameRounds(events: EventRow[]): { rounds: GameRound[]; raw: Map<string, number> } {
  const raw = new Map<string, number>();
  const byRound = new Map<string, EventRow[]>();
  for (const e of inOrder(events.filter((x) => isGameAnswer(x)))) {
    const key = e.sessionId ?? e.id;
    const list = byRound.get(key);
    if (list) list.push(e);
    else byRound.set(key, [e]);
  }
  const rounds: GameRound[] = [];
  for (const [id, answers] of byRound) {
    const game = gameOf(answers[0]);
    let score = 0;
    let run = 0;
    let bestRun = 0;
    const found = new Map<string, { found: number; size: number }>();
    for (const e of answers) {
      let points = 0;
      if (game === 'rush') {
        run = e.outcome === 'correct' ? run + 1 : 0;
        bestRun = Math.max(bestRun, run);
        if (e.outcome === 'correct') points = XP.game.rushRight * comboOf(run);
      } else {
        const key = e.exampleId ?? '';
        const ayah = found.get(key) ?? { found: 0, size: e.runSize ?? 0 };
        found.set(key, ayah);
        if (e.outcome === 'correct') {
          ayah.found += 1;
          points = XP.game.huntFound;
          if (ayah.size >= 2 && ayah.found === ayah.size) points += XP.game.huntAllBonus;
        }
      }
      raw.set(e.id, points);
      score += points;
    }
    rounds.push({
      id,
      game,
      studyDate: answers[0].studyDate,
      startedAt: answers[0].startedAt,
      endedAt: answers[answers.length - 1].happenedAt,
      answers: answers.length,
      right: answers.filter((e) => e.outcome === 'correct').length,
      score,
      bestRun,
      ayahsWhole: [...found.values()].filter((a) => a.size > 0 && a.found === a.size).length,
      ayahs: found.size,
    });
  }
  rounds.sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.id.localeCompare(b.id));
  return { rounds, raw };
}

/** The best score of each game, and the round that set it. */
export function personalBests(rounds: GameRound[]): Partial<Record<GameKind, GameRound>> {
  const out: Partial<Record<GameKind, GameRound>> = {};
  for (const r of rounds) if (!out[r.game] || r.score > out[r.game]!.score) out[r.game] = r;
  return out;
}

/** Game points per answer, after the daily limit: answers are credited in order until the day's games reach it. */
function gameXp(events: EventRow[]): Map<string, number> {
  const { raw } = gameRounds(events);
  const out = new Map<string, number>();
  const usedByDate = new Map<string, number>();
  for (const e of inOrder(events.filter((x) => isGameAnswer(x)))) {
    const used = usedByDate.get(e.studyDate) ?? 0;
    const points = Math.max(0, Math.min(raw.get(e.id) ?? 0, XP.game.dailyCap - used));
    usedByDate.set(e.studyDate, used + points);
    out.set(e.id, points);
  }
  return out;
}

export function xpForEvents(events: EventRow[]): Map<string, number> {
  const out = gameXp(events);
  const repeatCount = new Map<string, number>();
  for (const e of inOrder(events)) {
    if (isGameAnswer(e)) continue;
    let xp = 0;
    if (e.taskType === 'teach') xp = 0;
    else if (e.taskType === 'recognition') xp = e.outcome === 'correct' ? XP.recognitionCorrect : XP.recognitionMissed;
    else if (e.repeatInSession || e.afterTeach || e.practice) {
      // A repeat, an answer given straight after reading the word, or a second
      // go at a card the same day: effort, at the repeat rate and with its cap.
      const key = `${e.cardId}|${e.studyDate}`;
      const n = repeatCount.get(key) ?? 0;
      repeatCount.set(key, n + 1);
      xp = n < XP.repeatCapPerCardPerDay ? XP.repeat : 0;
    } else xp = e.unaided ? XP.unaidedRecall : XP.assistedOrMissed;
    out.set(e.id, xp);
  }
  return out;
}

export function totalXp(events: EventRow[], days: DayRow[]): { total: number; fromAttempts: number; fromGoals: number; fromGames: number } {
  let fromAttempts = 0;
  let fromGames = 0;
  const per = xpForEvents(events);
  for (const e of events) {
    const v = per.get(e.id) ?? 0;
    if (isGameAnswer(e)) fromGames += v;
    else fromAttempts += v;
  }
  const fromGoals = days.filter((d) => d.goalMetAt).length * XP.dailyGoal;
  return { total: fromAttempts + fromGames + fromGoals, fromAttempts, fromGoals, fromGames };
}

export function xpByDate(events: EventRow[], days: DayRow[]): Map<string, number> {
  const per = xpForEvents(events);
  const out = new Map<string, number>();
  for (const e of events) out.set(e.studyDate, (out.get(e.studyDate) ?? 0) + (per.get(e.id) ?? 0));
  for (const d of days) if (d.goalMetAt) out.set(d.studyDate, (out.get(d.studyDate) ?? 0) + XP.dailyGoal);
  return out;
}

// Levels: one total from study and games, in steps that grow a little each time.
// Level 2 at 100 points, 3 at 250, 5 at 700, 10 at 2,700, 20 at 10,450.
export const LEVELS = { first: 100, growth: 50 } as const;

/** Points needed to reach level `n` (level 1 needs none). */
export function pointsForLevel(n: number): number {
  const k = Math.max(0, Math.floor(n) - 1);
  return LEVELS.first * k + (LEVELS.growth / 2) * k * (k - 1);
}

export interface Level {
  level: number;
  /** Points needed for this level and for the next. */
  from: number;
  to: number;
  /** Points past this level, and still to go to the next. */
  into: number;
  toNext: number;
}

export function levelOf(total: number): Level {
  const points = Math.max(0, Math.floor(total));
  let level = 1;
  while (pointsForLevel(level + 1) <= points) level += 1;
  const from = pointsForLevel(level);
  const to = pointsForLevel(level + 1);
  return { level, from, to, into: points - from, toNext: to - points };
}

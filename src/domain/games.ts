import { shuffled } from '@/lib/random';
import { studyDateOf } from '@/lib/time';
import { pickDistractors, spellingKey } from './cards';
import { isVocabEligible } from './content';
import type { CourseData } from './planner';
import type { Candidate } from './translate';
import type { ScheduleRow, SessionRow } from './types';

// The two games (owner, 2026-10-18). Word Rush: a minute of words, a meaning
// chosen for an Arabic word or the other way round. Ayah Hunt: an ayah, and
// every word of it the learner has studied to be found before the time runs
// out. Both draw only on words the learner has met. Their answers are saved,
// count as study time and earn points, and never move a schedule (xp.ts,
// services/games.ts).

export const GAME = {
  rush: {
    seconds: 60,
    /** Fewer words than this and a minute would be the same few over and over. */
    minWords: 6,
    choices: 4,
    /** Cards dealt for one round: far more than a minute can use. */
    deck: 160,
    /** How long the right answer stays marked before the next word. */
    rightMs: 500,
    wrongMs: 1300,
    /** The most one answer counts toward study time. */
    answerCapMs: 20_000,
  },
  hunt: {
    ayahs: 5,
    /** Seconds for an ayah: a base, more for a longer ayah, within these bounds. */
    baseSec: 10,
    perWordSec: 2,
    minSec: 20,
    maxSec: 45,
    /** A tap on a word that is not one of the learner's costs this much time. */
    strayPenaltySec: 4,
    answerCapMs: 60_000,
  },
} as const;

export type RushWay = 'meaning' | 'arabic' | 'both';

export interface RushCard {
  vocabId: string;
  /** game-meaning: the Arabic is shown and a meaning chosen. game-arabic: the other way. */
  format: 'game-meaning' | 'game-arabic';
  /** Entry ids, the right one among them. */
  choices: string[];
  /** The word was dealt earlier in the round. */
  again: boolean;
}

export interface RushWordsInput {
  course: CourseData;
  met: Set<string>;
  schedules: ScheduleRow[];
  openSession: SessionRow | null;
  now: Date;
  tz: string;
}

/**
 * The words a Word Rush round may use: met, usable, one per spelling, and none
 * that is due for review today or waiting in an open session, so a game never
 * hands out the answer to a card still to come.
 */
export function rushWords(input: RushWordsInput): { ids: string[]; heldBack: number } {
  const today = studyDateOf(input.now, input.tz);
  const due = new Set(input.schedules.filter((s) => studyDateOf(s.due, input.tz) <= today).map((s) => s.vocabId));
  const waiting = new Set((input.openSession?.items ?? []).filter((i) => i.state === 'pending').flatMap((i) => [i.vocabId, ...(i.group ?? [])]));
  const seen = new Set<string>();
  const ids: string[] = [];
  let heldBack = 0;
  for (const v of input.course.vocab) {
    if (!input.met.has(v.id) || !isVocabEligible(v) || seen.has(spellingKey(v))) continue;
    seen.add(spellingKey(v));
    if (due.has(v.id) || waiting.has(v.id)) heldBack += 1;
    else ids.push(v.id);
  }
  return { ids, heldBack };
}

/** The cards of one round, dealt in laps: every word once in a shuffled order, then again in another. */
export function rushDeck(course: CourseData, ids: string[], way: RushWay, seed: string): RushCard[] {
  const byId = new Map(course.vocab.map((v) => [v.id, v]));
  const out: RushCard[] = [];
  for (let lap = 0; out.length < GAME.rush.deck && ids.length > 0; lap += 1) {
    let order = shuffled(ids, `${seed}:lap${lap}`);
    // Never the same word twice in a row across the turn of a lap.
    if (out.length > 0 && order[0] === out[out.length - 1].vocabId && order.length > 1) order = [...order.slice(1), order[0]];
    for (const id of order) {
      if (out.length >= GAME.rush.deck) break;
      const v = byId.get(id);
      if (!v) continue;
      const n = out.length;
      const format = way === 'meaning' ? 'game-meaning' : way === 'arabic' ? 'game-arabic' : n % 2 === 0 ? 'game-meaning' : 'game-arabic';
      const own = `${seed}:${n}:${id}`;
      const wrong = pickDistractors(course, v, own, format === 'game-meaning' ? 'meaning' : 'arabic', GAME.rush.choices - 1, lap > 0);
      out.push({ vocabId: id, format, choices: shuffled([id, ...wrong], `${own}:order`), again: lap > 0 });
    }
  }
  return out;
}

/** Seconds allowed for one ayah of Ayah Hunt. */
export function huntSeconds(words: number): number {
  const h = GAME.hunt;
  return Math.max(h.minSec, Math.min(h.maxSec, h.baseSec + h.perWordSec * words));
}

/**
 * Ayahs for one round of Ayah Hunt: ayahs that hold at least two of the
 * learner's words first, in an order that changes with the seed, never the
 * same text twice.
 */
export function huntAyahs(pool: Candidate[], seed: string, count: number = GAME.hunt.ayahs): Candidate[] {
  const order = [...shuffled(pool.filter((c) => c.targets.length >= 2), `${seed}:two`), ...shuffled(pool.filter((c) => c.targets.length < 2), `${seed}:one`)];
  const texts = new Set<string>();
  const out: Candidate[] = [];
  for (const c of order) {
    if (out.length >= count) break;
    if (texts.has(c.example.arabicText)) continue;
    texts.add(c.example.arabicText);
    out.push(c);
  }
  return out;
}

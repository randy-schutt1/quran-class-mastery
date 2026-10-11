import { addDays, studyDateOf } from '@/lib/time';
import { isVocabEligible } from './content';
import { isWeak } from './mastery';
import { PATH } from './path-config';
import { spellingKey } from './cards';
import type { CourseData } from './planner';
import { isDue } from './scheduler';
import type { ScheduleRow, VocabRow } from './types';

// Which earlier words are mixed into a stage. Four pools, drawn in an order
// the stage chooses. A word is only ever in one of them.
//
//   weak    missed more than once lately, missed last time, or carried forward
//   due     the scheduler says its review is due, most overdue first
//   recent  introduced in the last few days or steps, not yet recalled on a later day
//   older   everything else, shakiest first, one from each lesson before two from any

export type PoolName = 'weak' | 'due' | 'recent' | 'older';
export type Pools = Record<PoolName, VocabRow[]>;

export interface PoolInput {
  course: CourseData;
  schedules: ScheduleRow[];
  /** Words to leave out: the step being worked on. */
  exclude: Set<string>;
  /** Words of the previous steps, counted as recent whatever their date. */
  recentWords: Set<string>;
  carried: Set<string>;
  now: Date;
  tz: string;
}

export function buildPools(input: PoolInput): Pools {
  const { course, schedules, exclude, recentWords, carried, now, tz } = input;
  const byId = new Map(course.vocab.map((v) => [v.id, v]));
  const since = addDays(studyDateOf(now, tz), -PATH.recentDays);
  const pools: Pools = { weak: [], due: [], recent: [], older: [] };
  const rows = schedules.filter((s) => s.skill === 'recall' && !exclude.has(s.vocabId));
  const misses = (s: ScheduleRow) => (s.stats.recent.match(/[fh]/g) ?? []).length;
  const olderRows: ScheduleRow[] = [];
  for (const s of [...rows].sort((a, b) => a.vocabId.localeCompare(b.vocabId))) {
    const v = byId.get(s.vocabId);
    if (!v || !isVocabEligible(v)) continue;
    if (carried.has(v.id) || isWeak(s) || s.stats.lastResult === 'fail') pools.weak.push(v);
    else if (isDue(s, now)) pools.due.push(v);
    else if (s.stats.delayedCorrect === 0 && (recentWords.has(v.id) || studyDateOf(s.introducedAt, tz) >= since)) pools.recent.push(v);
    else olderRows.push(s);
  }
  const row = new Map(rows.map((s) => [s.vocabId, s]));
  pools.weak.sort((a, b) => misses(row.get(b.id) as ScheduleRow) - misses(row.get(a.id) as ScheduleRow) || a.courseOrder - b.courseOrder);
  pools.due.sort((a, b) => (row.get(a.id) as ScheduleRow).due.localeCompare((row.get(b.id) as ScheduleRow).due));
  pools.recent.sort((a, b) => (row.get(b.id) as ScheduleRow).introducedAt.localeCompare((row.get(a.id) as ScheduleRow).introducedAt));
  // Shakiest first, taking one word from each lesson before a second from any.
  const byLesson = new Map<string, VocabRow[]>();
  for (const s of olderRows.sort((a, b) => a.fsrs.stability - b.fsrs.stability || a.vocabId.localeCompare(b.vocabId))) {
    const v = byId.get(s.vocabId) as VocabRow;
    byLesson.set(v.lessonId, [...(byLesson.get(v.lessonId) ?? []), v]);
  }
  const queues = [...byLesson.values()];
  for (let round = 0; queues.some((q) => q.length > round); round += 1) for (const q of queues) if (q[round]) pools.older.push(q[round]);
  return pools;
}

export interface Drawn {
  vocab: VocabRow;
  from: PoolName;
}

/**
 * Take up to `count` words, trying the pools in the order given. `taken` holds
 * the words and spellings already in the session and is added to, so that no
 * word, and no two entries spelled the same, appear twice.
 */
export function draw(pools: Pools, order: PoolName[], count: number, taken: Set<string>): Drawn[] {
  const out: Drawn[] = [];
  for (const from of order) {
    for (const vocab of pools[from]) {
      if (out.length >= count) return out;
      if (taken.has(vocab.id) || taken.has(spellingKey(vocab))) continue;
      taken.add(vocab.id);
      taken.add(spellingKey(vocab));
      out.push({ vocab, from });
    }
  }
  return out;
}

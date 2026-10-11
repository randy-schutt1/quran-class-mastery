import { addDays, diffDays, studyDateOf, weekStartOf, weekdayOf } from '@/lib/time';
import { isVocabEligible } from './content';
import { formatOf, FORMATS, isIntroduction } from './formats';
import { isScoringTask } from './grading';
import { emptyStageCounts, isWeak, overdueDays, stageOf, type Stage, type StageCounts } from './mastery';
import { isDue, type MasteryPolicy } from './scheduler';
import { computeStreaks, isPlannedDay, summarizeWeek, type StreakSummary, type WeekSummary } from './streaks';
import type { DayRow, EventRow, Format, LessonRow, PlanRow, ScheduleRow, SessionRow, Skill, VocabRow } from './types';
import { totalXp, xpByDate } from './xp';

// Progress reporting. Every figure is a count over recorded events with its
// denominator; nothing is estimated from views, XP or predicted intervals.
// Hinted answers, same-session repeats and answers given right after seeing
// the word are excluded from unaided delayed recall. Wrong answers stay in.

export const SMALL_SAMPLE = 10;

export interface Ratio {
  correct: number;
  attempts: number;
  /** null when there are no attempts: untested, not zero. */
  rate: number | null;
  smallSample: boolean;
}

export const ratio = (correct: number, attempts: number): Ratio => ({ correct, attempts, rate: attempts > 0 ? correct / attempts : null, smallSample: attempts > 0 && attempts < SMALL_SAMPLE });

export const isDelayedEligible = (e: EventRow): boolean => e.scored && !e.repeatInSession && !e.afterTeach && e.gapDays !== null && e.gapDays >= 1;

export function delayedRecall(events: EventRow[], skill: Skill, sinceDate: string | null): Ratio {
  const pool = events.filter((e) => e.skill === skill && isDelayedEligible(e) && (!sinceDate || e.studyDate >= sinceDate));
  return ratio(pool.filter((e) => e.unaided).length, pool.length);
}

export function recognitionAccuracy(events: EventRow[], sinceDate: string | null): Ratio {
  const pool = events.filter((e) => e.taskType === 'recognition' && (!sinceDate || e.studyDate >= sinceDate));
  return ratio(pool.filter((e) => e.outcome === 'correct').length, pool.length);
}

/** Words introduced by the first stage of a Path step. A word shown again later (another look, a note) is not one of them for that. */
export function learnedInSteps(events: EventRow[]): Set<string> {
  return new Set(events.filter((e) => isIntroduction(e) && e.stage === 's1' && !!e.unitId).map((e) => e.vocabId));
}

/**
 * The first time each word was asked on a later day than it was introduced:
 * was it recalled, unaided? Words learned through the Path's steps are counted
 * apart from words introduced before steps existed, so the two can be compared.
 * One learner and small numbers: a trend to watch, not a proof.
 */
export function firstLaterRecall(events: EventRow[]): { steps: Ratio; earlier: Ratio } {
  const inSteps = learnedInSteps(events);
  const first = new Map<string, EventRow>();
  for (const e of [...events].sort((a, b) => a.happenedAt.localeCompare(b.happenedAt))) {
    if (e.skill !== 'recall' || !isDelayedEligible(e) || first.has(e.vocabId)) continue;
    first.set(e.vocabId, e);
  }
  const of = (want: boolean) => {
    const pool = [...first.values()].filter((e) => inSteps.has(e.vocabId) === want);
    return ratio(pool.filter((e) => e.unaided).length, pool.length);
  };
  return { steps: of(true), earlier: of(false) };
}

/**
 * First-try accuracy for each kind of exercise. Repeats within a session are
 * left out. `overridden` counts answers the learner corrected by hand: many of
 * those mean the exercise is checking the wrong thing.
 */
export function byExercise(events: EventRow[]): { format: Format; label: string; r: Ratio; overridden: number }[] {
  const tally = new Map<Format, { correct: number; attempts: number; overridden: number }>();
  for (const e of events) {
    if (e.taskType === 'teach' || e.repeatInSession) continue;
    const f = formatOf(e);
    const t = tally.get(f) ?? { correct: 0, attempts: 0, overridden: 0 };
    t.attempts += 1;
    if (e.outcome === 'correct') t.correct += 1;
    if (e.manualOverride) t.overridden += 1;
    tally.set(f, t);
  }
  return [...tally.entries()].map(([format, t]) => ({ format, label: FORMATS[format].label, r: ratio(t.correct, t.attempts), overridden: t.overridden })).sort((a, b) => b.r.attempts - a.r.attempts);
}

/** Two groups of words side by side: those learned through the Path's steps, and those introduced before steps existed. */
export interface Compared<T> {
  steps: T;
  earlier: T;
}

export interface Cost {
  /** Words that got there. */
  words: number;
  /** Mean active minutes spent on such a word up to that point; null when there are none. */
  minutesPerWord: number | null;
}

/**
 * What the answer log can say about whether the practice is working. One
 * learner, so every figure is a trend to watch and carries its own count.
 *   weekLater   the first time each word was asked seven or more days after it was introduced: recalled, unaided?
 *   lapses      of the reviews taken a day or more after the one before, how many were missed
 *   cost        active minutes spent on a word by the time it was first recalled on a later day, and by its milestone
 */
export interface LearningMeasures {
  weekLater: Compared<Ratio>;
  lapses: Compared<Ratio>;
  toFirstLaterRecall: Compared<Cost>;
  toMilestone: Compared<Cost>;
}

export function learningMeasures(events: EventRow[], schedules: ScheduleRow[]): LearningMeasures {
  const inSteps = learnedInSteps(events);
  const sorted = [...events].sort((a, b) => a.happenedAt.localeCompare(b.happenedAt));
  const introduced = new Map<string, string>();
  const weekFirst = new Map<string, EventRow>();
  const laterFirst = new Map<string, EventRow>();
  const delayed: EventRow[] = [];
  for (const e of sorted) {
    if (!introduced.has(e.vocabId)) introduced.set(e.vocabId, e.studyDate);
    if (e.skill !== 'recall' || !isDelayedEligible(e)) continue;
    delayed.push(e);
    if (!laterFirst.has(e.vocabId) && e.unaided) laterFirst.set(e.vocabId, e);
    if (!weekFirst.has(e.vocabId) && diffDays(introduced.get(e.vocabId) as string, e.studyDate) >= 7) weekFirst.set(e.vocabId, e);
  }
  const both = <T,>(of: (want: boolean) => T): Compared<T> => ({ steps: of(true), earlier: of(false) });
  // Active time on a word up to a moment: every card about it, reading cards included.
  const spentBy = new Map<string, { at: string; ms: number }[]>();
  for (const e of sorted) spentBy.set(e.vocabId, [...(spentBy.get(e.vocabId) ?? []), { at: e.happenedAt, ms: e.activeMs }]);
  const cost = (reached: Map<string, string>) => (want: boolean): Cost => {
    const words = [...reached.entries()].filter(([id]) => inSteps.has(id) === want);
    const total = words.reduce((n, [id, at]) => n + (spentBy.get(id) ?? []).filter((x) => x.at <= at).reduce((m, x) => m + x.ms, 0), 0);
    return { words: words.length, minutesPerWord: words.length ? total / words.length / 60_000 : null };
  };
  const milestone = new Map(schedules.filter((r) => r.skill === 'recall' && r.stats.milestoneAt).map((r) => [r.vocabId, r.stats.milestoneAt as string]));
  return {
    weekLater: both((want) => {
      const pool = [...weekFirst.values()].filter((e) => inSteps.has(e.vocabId) === want);
      return ratio(pool.filter((e) => e.unaided).length, pool.length);
    }),
    lapses: both((want) => {
      const pool = delayed.filter((e) => inSteps.has(e.vocabId) === want);
      return ratio(pool.filter((e) => e.rating === 'again').length, pool.length);
    }),
    toFirstLaterRecall: both(cost(new Map([...laterFirst.entries()].map(([id, e]) => [id, e.happenedAt])))),
    toMilestone: both(cost(milestone)),
  };
}

export interface LessonProgress {
  lessonId: string;
  total: number;
  eligible: number;
  quarantined: number;
  introduced: number;
  delayedTested: number;
  maintaining: number;
  refresh: number;
  due: number;
  covered: boolean;
}

export function lessonProgress(lesson: LessonRow, vocab: VocabRow[], recallByVocab: Map<string, ScheduleRow>, now: Date, tz: string, policy: MasteryPolicy): LessonProgress {
  const words = vocab.filter((v) => v.lessonId === lesson.id && !v.retired);
  const eligible = words.filter(isVocabEligible);
  let introduced = 0;
  let delayedTested = 0;
  let maintaining = 0;
  let refresh = 0;
  let due = 0;
  for (const v of eligible) {
    const row = recallByVocab.get(v.id);
    if (!row) continue;
    introduced += 1;
    const stage = stageOf(row, now, tz, policy);
    if (stage === 'strengthening' || stage === 'maintaining' || stage === 'refresh') delayedTested += 1;
    if (stage === 'maintaining') maintaining += 1;
    if (stage === 'refresh') refresh += 1;
    if (isDue(row, now)) due += 1;
  }
  return { lessonId: lesson.id, total: words.length, eligible: eligible.length, quarantined: words.length - eligible.length, introduced, delayedTested, maintaining, refresh, due, covered: eligible.length > 0 && introduced === eligible.length };
}

export interface WeakItem {
  vocabId: string;
  skill: Skill;
  misses: number;
  recent: string;
  lastAttemptAt: string | null;
}

export interface ProgressReport {
  generatedAt: string;
  today: string;
  coverage: { eligible: number; introduced: number; quarantined: number; total: number };
  stages: StageCounts;
  /** Introduced words whose recall has at least one delayed unaided success. */
  delayedTested: number;
  due: { now: number; overdue: number; laterToday: number; backlogMinutes: number; paceBasis: 'observed' | 'default' };
  recall: { allTime: Ratio; last30: Ratio; last7: Ratio };
  bySkill: Record<Skill, { delayed: Ratio; cards: number }>;
  recognition: Ratio;
  sameSession: Ratio;
  /** The first later-day recall of each word, for words learned in steps and for words introduced earlier. */
  firstLater: { steps: Ratio; earlier: Ratio };
  byExercise: { format: Format; label: string; r: Ratio; overridden: number }[];
  /** One-week recall, lapses and time spent per word, for words learned in steps beside words introduced earlier. */
  learning: LearningMeasures;
  hinted: number;
  milestones: { retention: number; currentlyMaintaining: number };
  streak: StreakSummary;
  week: WeekSummary;
  goalDays30: { met: number; studied: number; planned: number };
  xp: { total: number; fromAttempts: number; fromGoals: number; week: number };
  weak: WeakItem[];
  observedSecondsPerAttempt: number | null;
  totals: { attempts: number; activeMs: number; teachMs: number; sessions: number; studyDays: number };
}

export function observedSeconds(events: EventRow[]): number | null {
  const times = events
    .filter((e) => e.scored && e.activeMs > 0)
    .slice(-200)
    .map((e) => e.activeMs / 1000)
    .sort((a, b) => a - b);
  if (times.length < 20) return null;
  return Math.max(4, Math.round(times[Math.floor(times.length / 2)]));
}

export interface ReportInput {
  now: Date;
  tz: string;
  policy: MasteryPolicy;
  vocab: VocabRow[];
  schedules: ScheduleRow[];
  events: EventRow[];
  days: DayRow[];
  plans: PlanRow[];
  sessions: SessionRow[];
}

export function buildProgressReport(input: ReportInput): ProgressReport {
  const { now, tz, policy, vocab, schedules, events, days, plans } = input;
  const today = studyDateOf(now, tz);
  const eligible = vocab.filter(isVocabEligible);
  const eligibleIds = new Set(eligible.map((v) => v.id));
  const live = schedules.filter((s) => eligibleIds.has(s.vocabId));
  const recall = live.filter((s) => s.skill === 'recall');

  const stages = emptyStageCounts();
  const byVocab = new Map(recall.map((s) => [s.vocabId, s]));
  for (const v of eligible) stages[stageOf(byVocab.get(v.id), now, tz, policy)] += 1;

  const dueRows = live.filter((s) => isDue(s, now));
  const endOfToday = addDays(today, 1);
  const pace = observedSeconds(events);
  const dayMap = new Map(days.map((d) => [d.studyDate, d]));
  const studyDates = days.filter((d) => d.attempts > 0).map((d) => d.studyDate);

  const d30 = addDays(today, -29);
  const d7 = addDays(today, -6);
  let planned = 0;
  let met = 0;
  let studied = 0;
  for (let d = d30; d <= today; d = addDays(d, 1)) {
    const row = dayMap.get(d);
    const isPlanned = row ? row.plannedDay : isPlannedDay(plans, d);
    if (isPlanned) planned += 1;
    if (row?.goalMetAt) met += 1;
    if ((row?.attempts ?? 0) > 0) studied += 1;
  }

  const weak: WeakItem[] = live
    .filter((s) => isWeak(s) || s.stats.lastResult === 'fail')
    .map((s) => ({ vocabId: s.vocabId, skill: s.skill, misses: (s.stats.recent.match(/[fh]/g) ?? []).length, recent: s.stats.recent, lastAttemptAt: s.stats.lastAttemptAt }))
    .sort((a, b) => b.misses - a.misses || (b.lastAttemptAt ?? '').localeCompare(a.lastAttemptAt ?? ''))
    .slice(0, 20);

  // Recall answers given again in the same session or straight after the word was shown. They are practice whether or not they moved a schedule.
  const repeats = events.filter((e) => isScoringTask(e.taskType) && (e.repeatInSession || e.afterTeach));
  const xp = totalXp(events, days);
  const weekStart = weekStartOf(today);
  const perDate = xpByDate(events, days);
  let weekXp = 0;
  for (let i = 0; i < 7; i += 1) weekXp += perDate.get(addDays(weekStart, i)) ?? 0;

  const skillStats = (skill: Skill) => ({ delayed: delayedRecall(events, skill, null), cards: live.filter((s) => s.skill === skill).length });

  return {
    generatedAt: now.toISOString(),
    today,
    coverage: { eligible: eligible.length, introduced: recall.length, quarantined: vocab.filter((v) => !v.retired).length - eligible.length, total: vocab.filter((v) => !v.retired).length },
    stages,
    delayedTested: recall.filter((s) => s.stats.delayedCorrect >= 1).length,
    due: {
      now: dueRows.length,
      overdue: dueRows.filter((s) => overdueDays(s, now, tz) >= 1).length,
      laterToday: live.filter((s) => !isDue(s, now) && studyDateOf(s.due, tz) < endOfToday).length,
      backlogMinutes: Math.ceil((dueRows.length * (pace ?? 12)) / 60),
      paceBasis: pace ? 'observed' : 'default',
    },
    recall: { allTime: delayedRecall(events, 'recall', null), last30: delayedRecall(events, 'recall', d30), last7: delayedRecall(events, 'recall', d7) },
    bySkill: { recall: skillStats('recall'), produce: skillStats('produce'), context: skillStats('context') },
    recognition: recognitionAccuracy(events, null),
    sameSession: ratio(repeats.filter((e) => e.unaided).length, repeats.length),
    firstLater: firstLaterRecall(events),
    byExercise: byExercise(events),
    learning: learningMeasures(events, input.schedules),
    hinted: events.filter((e) => e.hintCount > 0).length,
    milestones: { retention: live.filter((s) => s.stats.milestoneAt).length, currentlyMaintaining: live.filter((s) => stageOf(s, now, tz, policy) === 'maintaining').length },
    streak: computeStreaks(studyDates, plans, today),
    week: summarizeWeek(dayMap, plans, today, today),
    goalDays30: { met, studied, planned },
    xp: { ...xp, week: weekXp },
    weak,
    observedSecondsPerAttempt: pace,
    totals: {
      attempts: events.filter((e) => e.taskType !== 'teach').length,
      activeMs: days.reduce((n, d) => n + d.activeMs, 0),
      teachMs: days.reduce((n, d) => n + d.teachMs, 0),
      sessions: input.sessions.filter((s) => s.status === 'completed').length,
      studyDays: studyDates.length,
    },
  };
}

export interface ClassReadiness {
  lessonIds: string[];
  eligible: number;
  introduced: number;
  delayedTested: number;
  untested: number;
  maintaining: number;
  lastCheck: { at: string; correct: number; answered: number } | null;
  daysLeft: number | null;
  /** New words per remaining planned day needed to cover the assignment; null without a date. */
  neededPerDay: number | null;
  feasible: boolean | null;
}

export function classReadiness(plan: PlanRow, vocab: VocabRow[], recallByVocab: Map<string, ScheduleRow>, sessions: SessionRow[], events: EventRow[], now: Date, tz: string, policy: MasteryPolicy): ClassReadiness | null {
  if (plan.assignmentLessonIds.length === 0) return null;
  const ids = new Set(plan.assignmentLessonIds);
  const words = vocab.filter((v) => ids.has(v.lessonId) && isVocabEligible(v));
  let introduced = 0;
  let delayedTested = 0;
  let maintaining = 0;
  for (const v of words) {
    const row = recallByVocab.get(v.id);
    if (!row) continue;
    introduced += 1;
    if (row.stats.delayedCorrect >= 1) delayedTested += 1;
    if (stageOf(row, now, tz, policy) === 'maintaining') maintaining += 1;
  }
  const check = sessions
    .filter((s) => s.kind === 'classprep' && s.status === 'completed' && s.exam)
    .sort((a, b) => (b.endedAt ?? '').localeCompare(a.endedAt ?? ''))[0];
  let lastCheck: ClassReadiness['lastCheck'] = null;
  if (check) {
    const evs = events.filter((e) => e.sessionId === check.id);
    lastCheck = { at: check.endedAt ?? check.updatedAt, correct: evs.filter((e) => e.outcome === 'correct').length, answered: evs.length };
  }
  const today = studyDateOf(now, tz);
  let daysLeft: number | null = null;
  let neededPerDay: number | null = null;
  let feasible: boolean | null = null;
  if (plan.classDate) {
    daysLeft = 0;
    for (let d = today; d < plan.classDate; d = addDays(d, 1)) if (plan.weekdays.includes(weekdayOf(d))) daysLeft += 1;
    const remaining = words.length - introduced;
    neededPerDay = daysLeft > 0 ? Math.ceil(remaining / daysLeft) : remaining;
    feasible = remaining === 0 ? true : daysLeft > 0 && neededPerDay <= plan.newPerDay;
  }
  return { lessonIds: [...ids], eligible: words.length, introduced, delayedTested, untested: words.length - delayedTested, maintaining, lastCheck, daysLeft, neededPerDay, feasible };
}

export type { Stage };

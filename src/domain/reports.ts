import { addDays, diffDays, studyDateOf, weekStartOf, weekdayOf } from '@/lib/time';
import { isVocabEligible } from './content';
import { recentlySeen, tierOf } from './evidence';
import { formatOf, FORMATS, isAyahCard, isGameAnswer, isIntroduction } from './formats';
import { isScoringTask } from './grading';
import { emptyStageCounts, isWeak, overdueDays, stageOf, type Stage, type StageCounts } from './mastery';
import { isDue, type MasteryPolicy } from './scheduler';
import { computeStreaks, isPlannedDay, studyStart, summarizeWeek, type StreakSummary, type WeekSummary } from './streaks';
import { inOrder, isReturn } from './order';
import type { DayRow, EventRow, Format, LessonRow, PlanRow, ScheduleRow, SessionRow, Skill, VocabRow } from './types';
import { gameRounds, totalXp, xpByDate } from './xp';

// Progress reporting. Every figure is a count over recorded events with its
// denominator; nothing is estimated from views, XP or predicted intervals.
// Hinted answers, same-session repeats and answers given right after seeing
// the word are excluded from unaided delayed recall. Wrong answers stay in.
//
// Three more things are kept apart here, and nowhere do they change a saved
// answer or a schedule:
//   - who says an answer was right: the app's check, the learner marking
//     themselves, or the learner correcting the app's check (evidence.ts, tierOf);
//   - whether the word's answer had been on screen recently, in any session,
//     which is read from the whole log (exposureOf);
//   - a first try at an exercise and a repeat of it in the same session.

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

export interface Exposure {
  /** When a card about the word was last saved before this one, by the whole log; null when none was. */
  lastSeenAt: string | null;
  /** Hours since then; null when there was none. */
  hoursSince: number | null;
  /** On the same study date as that card, or within evidence.ts FRESH_HOURS of it. */
  recent: boolean;
  /** Cards about the word saved between its first card and this one. */
  cardsBefore: number;
}

/**
 * For every answer, when the word was last on record before it. Worked out
 * from the whole log, so it covers answers saved before `lastSeenAt` existed
 * and cards that arrived later from another device. It knows only saved cards:
 * a card shown and never answered, or a device that has not synced, is not in
 * it, so this is the last *recorded* sight of a word and can be later than the
 * truth, never earlier.
 */
export function exposureOf(events: EventRow[]): Map<string, Exposure> {
  const out = new Map<string, Exposure>();
  const last = new Map<string, { at: string; n: number }>();
  for (const e of inOrder(events)) {
    const prev = last.get(e.vocabId);
    const lastSeenAt = prev?.at ?? null;
    out.set(e.id, {
      lastSeenAt,
      hoursSince: lastSeenAt ? (new Date(e.happenedAt).getTime() - new Date(lastSeenAt).getTime()) / 3_600_000 : null,
      recent: recentlySeen(e, lastSeenAt) === true,
      cardsBefore: prev?.n ?? 0,
    });
    last.set(e.vocabId, { at: e.happenedAt, n: (prev?.n ?? 0) + 1 });
  }
  return out;
}

export interface DelayedEvidence {
  /** Checked by the app, with the word not recently on screen. The figure to read first. */
  checked: Ratio;
  /** Marked by the learner (flashcards, said aloud, the word in an ayah), with the word not recently on screen. */
  self: Ratio;
  /** Counted as right by the learner's own correction of the check. In neither figure above. */
  corrected: number;
  /** Asked with the word recently on screen in another session. In none of the above. */
  recent: Ratio;
  /** Of `checked` and `self` together: answers given less than a day after the last recorded card. */
  underADay: number;
  /** Of `checked` and `self` together: the middle time since the last recorded card, in hours. */
  medianHours: number | null;
  /** Answers in this pool that were saved before first-response protection. */
  unguarded: number;
}

/**
 * Recall after a gap, with its evidence kept apart. The pool is every scored
 * answer on a later study date than the card's previous scored answer, not a
 * same-session repeat and not straight after the word was shown. A study date
 * is a date on the learner's calendar, not 24 hours: the times since the last
 * recorded card are reported beside the counts for that reason.
 */
export function delayedEvidence(events: EventRow[], skill: Skill, sinceDate: string | null, exposure: Map<string, Exposure> = exposureOf(events)): DelayedEvidence {
  const pool = events.filter((e) => e.skill === skill && isDelayedEligible(e) && (!sinceDate || e.studyDate >= sinceDate));
  const recent = pool.filter((e) => exposure.get(e.id)?.recent);
  const clean = pool.filter((e) => !exposure.get(e.id)?.recent);
  const of = (tier: 'checked' | 'self') => {
    const part = clean.filter((e) => tierOf(e) === tier);
    return ratio(part.filter((e) => e.unaided).length, part.length);
  };
  const counted = clean.filter((e) => tierOf(e) !== 'corrected');
  const hours = counted.map((e) => exposure.get(e.id)?.hoursSince).filter((h): h is number => typeof h === 'number').sort((a, b) => a - b);
  return {
    checked: of('checked'),
    self: of('self'),
    corrected: clean.filter((e) => tierOf(e) === 'corrected').length,
    recent: ratio(recent.filter((e) => e.unaided).length, recent.length),
    underADay: hours.filter((h) => h < 24).length,
    medianHours: hours.length ? hours[Math.floor(hours.length / 2)] : null,
    unguarded: pool.filter((e) => e.guard === undefined).length,
  };
}

/** Recall after a gap as it was reported before the evidence was kept apart: every eligible answer, whoever marked it. */
export function delayedRecall(events: EventRow[], skill: Skill, sinceDate: string | null): Ratio {
  const pool = events.filter((e) => e.skill === skill && isDelayedEligible(e) && (!sinceDate || e.studyDate >= sinceDate));
  return ratio(pool.filter((e) => e.unaided).length, pool.length);
}

export interface TryCounts {
  /** The first time each word was asked in this exercise in a session. */
  first: Ratio;
  /** Every later time in the same session: a missed card returning, its confirmation, a planned second ask. */
  repeat: Ratio;
}

/**
 * Splits answers into first tries and repeats. An answer is a first try when
 * it is the first one for its word, in its exercise, in its session. One card
 * can hold several words (a matching board, a spelling with several entries);
 * each word on it is counted once. An answer with no session (brought in from
 * the first development build) is its own first try unless it was flagged a repeat.
 */
export function splitTries(events: EventRow[]): { first: EventRow[]; repeat: EventRow[] } {
  const seen = new Set<string>();
  const first: EventRow[] = [];
  const repeat: EventRow[] = [];
  for (const e of inOrder(events)) {
    if (e.taskType === 'teach') continue;
    const key = `${e.sessionId ?? e.id}|${e.vocabId}|${formatOf(e)}`;
    if (e.repeatInSession || isReturn(e) || seen.has(key)) repeat.push(e);
    else first.push(e);
    seen.add(key);
  }
  return { first, repeat };
}

const correctOf = (list: EventRow[]): Ratio => ratio(list.filter((e) => e.outcome === 'correct').length, list.length);

export function tryCounts(events: EventRow[]): TryCounts {
  const { first, repeat } = splitTries(events);
  return { first: correctOf(first), repeat: correctOf(repeat) };
}

/** Answers chosen from options, first tries apart from repeats. */
export function recognitionAccuracy(events: EventRow[], sinceDate: string | null): TryCounts {
  return tryCounts(events.filter((e) => e.taskType === 'recognition' && (!sinceDate || e.studyDate >= sinceDate)));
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

export interface ExerciseLine {
  format: Format;
  label: string;
  first: Ratio;
  repeat: Ratio;
  /** Answers the learner corrected by hand: many of those mean the exercise is checking the wrong thing. */
  overridden: number;
}

/** First-try accuracy for each kind of exercise, with repeats in the same session counted apart. */
export function byExercise(events: EventRow[]): ExerciseLine[] {
  const { first, repeat } = splitTries(events);
  const formats = new Set<Format>([...first, ...repeat].map(formatOf));
  return [...formats]
    .map((format) => ({
      format,
      label: FORMATS[format].label,
      first: correctOf(first.filter((e) => formatOf(e) === format)),
      repeat: correctOf(repeat.filter((e) => formatOf(e) === format)),
      overridden: [...first, ...repeat].filter((e) => formatOf(e) === format && e.manualOverride).length,
    }))
    .sort((a, b) => b.first.attempts - a.first.attempts || a.label.localeCompare(b.label));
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
  /**
   * What the "week on" answers rest on: how many of those words had been
   * practised between being introduced and that answer, and how long before it
   * the last recorded card about each was. It is recall under ordinary
   * scheduled practice, not a test of words left alone for a week.
   */
  weekLaterBasis: { words: number; practisedBetween: number; medianDaysSinceSeen: number | null; shortestDaysSinceSeen: number | null };
  lapses: Compared<Ratio>;
  toFirstLaterRecall: Compared<Cost>;
  toMilestone: Compared<Cost>;
}

export function learningMeasures(events: EventRow[], schedules: ScheduleRow[], exposure: Map<string, Exposure> = exposureOf(events)): LearningMeasures {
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
  const weekSeen = [...weekFirst.values()].map((e) => exposure.get(e.id));
  const daysSince = weekSeen.map((x) => x?.hoursSince).filter((h): h is number => typeof h === 'number').map((h) => h / 24).sort((a, b) => a - b);
  return {
    // The card that introduced the word is the one card that is always there; anything more is practice in between.
    weekLaterBasis: { words: weekSeen.length, practisedBetween: weekSeen.filter((x) => (x?.cardsBefore ?? 0) > 1).length, medianDaysSinceSeen: daysSince.length ? daysSince[Math.floor(daysSince.length / 2)] : null, shortestDaysSinceSeen: daysSince.length ? daysSince[0] : null },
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
  /** Usable words that have been shown as new, or are on a recall schedule. */
  met: number;
  /** Usable words with at least one recall answer: on a schedule. */
  recallStarted: number;
  delayedTested: number;
  maintaining: number;
  refresh: number;
  due: number;
  covered: boolean;
}

export function lessonProgress(lesson: LessonRow, vocab: VocabRow[], recallByVocab: Map<string, ScheduleRow>, now: Date, tz: string, policy: MasteryPolicy, met: ReadonlySet<string> = new Set()): LessonProgress {
  const words = vocab.filter((v) => v.lessonId === lesson.id && !v.retired);
  const eligible = words.filter(isVocabEligible);
  const metCount = eligible.filter((v) => met.has(v.id) || recallByVocab.has(v.id)).length;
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
  return { lessonId: lesson.id, total: words.length, eligible: eligible.length, quarantined: words.length - eligible.length, met: metCount, recallStarted: introduced, delayedTested, maintaining, refresh, due, covered: eligible.length > 0 && introduced === eligible.length };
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
  /** `met`: shown as new, or on a recall schedule. `recallStarted`: at least one recall answer. Usable words only. */
  coverage: { eligible: number; met: number; recallStarted: number; quarantined: number; total: number };
  stages: StageCounts;
  /** Words whose recall has at least one delayed unaided success. */
  delayedTested: number;
  due: { now: number; overdue: number; laterToday: number; backlogMinutes: number; paceBasis: 'observed' | 'default' };
  recall: { allTime: DelayedEvidence; last30: DelayedEvidence; last7: DelayedEvidence };
  bySkill: Record<Skill, { delayed: DelayedEvidence; cards: number }>;
  recognition: TryCounts;
  sameSession: Ratio;
  /** The first later-day recall of each word, for words learned in steps and for words introduced earlier. */
  firstLater: { steps: Ratio; earlier: Ratio };
  byExercise: ExerciseLine[];
  /** Recall answers saved before first-response protection, of all recall answers. For those, an interruption between checking and saving left no record. */
  protection: { guarded: number; before: number };
  /** One-week recall, lapses and time spent per word, for words learned in steps beside words introduced earlier. */
  learning: LearningMeasures;
  hinted: number;
  milestones: { retention: number; currentlyMaintaining: number };
  streak: StreakSummary;
  week: WeekSummary;
  /** The last 30 days, or the days since the learner started when that is fewer. `from` is the first day counted. */
  goalDays30: { met: number; studied: number; planned: number; from: string; days: number; sinceStart: boolean };
  xp: { total: number; fromAttempts: number; fromGoals: number; fromGames: number; week: number };
  weak: WeakItem[];
  observedSecondsPerAttempt: number | null;
  /** `attempts` leaves out game answers, which are counted on their own. */
  totals: { attempts: number; activeMs: number; teachMs: number; sessions: number; studyDays: number; gameAnswers: number; rounds: number };
  /** Whole ayahs translated, this week and in all, each way. */
  translating: { week: Translating; allTime: Translating };
}

/** One direction of translating whole ayahs. */
export interface TranslatingLine {
  /** Ayah cards answered: each ayah once per session. */
  ayahs: number;
  /** Different ayahs among them. */
  different: number;
  /** Words asked on those cards, and how many were answered right. */
  words: number;
  right: number;
  /** Of the words, how many moved no schedule (practice: no person has confirmed the link yet). */
  practice: number;
}

/** `ar`: the Arabic read and the meanings given. `en`: the translation read and the Arabic filled in. */
export interface Translating {
  ar: TranslatingLine;
  en: TranslatingLine;
}

/** What has been translated on whole-ayah cards, in the Translate section and in the Path's translating stage. */
export function translatingFigures(events: EventRow[], sinceDate: string | null = null): Translating {
  const line = (list: EventRow[]): TranslatingLine => ({
    ayahs: new Set(list.map((e) => `${e.sessionId ?? ''}|${e.exampleId ?? e.id}`)).size,
    different: new Set(list.map((e) => e.exampleId ?? e.id)).size,
    words: list.length,
    right: list.filter((e) => e.outcome === 'correct').length,
    practice: list.filter((e) => !e.scored).length,
  });
  const cards = events.filter((e) => isAyahCard(e) && (!sinceDate || e.studyDate >= sinceDate));
  return { ar: line(cards.filter((e) => e.skill !== 'produce')), en: line(cards.filter((e) => e.skill === 'produce')) };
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
  /** Words shown as new, from the introduction cards on record. Words on a recall schedule count as met without it. */
  met?: ReadonlySet<string>;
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
  const { now, tz, policy, vocab, schedules, days, plans } = input;
  // Game answers are played against a clock and never move a schedule. They count as study time and earn points; they
  // are kept out of every figure about what the answers show, except that a word met in a game counts as seen recently.
  const all = input.events;
  const events = all.filter((e) => !isGameAnswer(e));
  const today = studyDateOf(now, tz);
  const eligible = vocab.filter(isVocabEligible);
  const eligibleIds = new Set(eligible.map((v) => v.id));
  const live = schedules.filter((s) => eligibleIds.has(s.vocabId));
  const recall = live.filter((s) => s.skill === 'recall');

  const stages = emptyStageCounts();
  const byVocab = new Map(recall.map((s) => [s.vocabId, s]));
  const metIds = new Set<string>([...(input.met ?? []), ...byVocab.keys()].filter((id) => eligibleIds.has(id)));
  for (const v of eligible) stages[stageOf(byVocab.get(v.id), now, tz, policy, metIds.has(v.id))] += 1;
  const exposure = exposureOf(all);

  const dueRows = live.filter((s) => isDue(s, now));
  const endOfToday = addDays(today, 1);
  const pace = observedSeconds(events);
  const dayMap = new Map(days.map((d) => [d.studyDate, d]));
  const studyDates = days.filter((d) => d.attempts > 0).map((d) => d.studyDate);

  const d30 = addDays(today, -29);
  const d7 = addDays(today, -6);
  // Days before the learner started were never planned: the window opens no earlier than that.
  const start = studyStart(plans, days);
  const from = start && start > d30 ? (start > today ? today : start) : d30;
  let planned = 0;
  let met = 0;
  let studied = 0;
  for (let d = from; d <= today; d = addDays(d, 1)) {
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
  const xp = totalXp(all, days);
  const weekStart = weekStartOf(today);
  const perDate = xpByDate(all, days);
  let weekXp = 0;
  for (let i = 0; i < 7; i += 1) weekXp += perDate.get(addDays(weekStart, i)) ?? 0;

  const skillStats = (skill: Skill) => ({ delayed: delayedEvidence(events, skill, null, exposure), cards: live.filter((s) => s.skill === skill).length });
  const recallAnswers = events.filter((e) => isScoringTask(e.taskType));

  return {
    generatedAt: now.toISOString(),
    today,
    coverage: { eligible: eligible.length, met: metIds.size, recallStarted: recall.length, quarantined: vocab.filter((v) => !v.retired).length - eligible.length, total: vocab.filter((v) => !v.retired).length },
    stages,
    delayedTested: recall.filter((s) => s.stats.delayedCorrect >= 1).length,
    due: {
      now: dueRows.length,
      overdue: dueRows.filter((s) => overdueDays(s, now, tz) >= 1).length,
      laterToday: live.filter((s) => !isDue(s, now) && studyDateOf(s.due, tz) < endOfToday).length,
      backlogMinutes: Math.ceil((dueRows.length * (pace ?? 12)) / 60),
      paceBasis: pace ? 'observed' : 'default',
    },
    recall: { allTime: delayedEvidence(events, 'recall', null, exposure), last30: delayedEvidence(events, 'recall', d30, exposure), last7: delayedEvidence(events, 'recall', d7, exposure) },
    bySkill: { recall: skillStats('recall'), produce: skillStats('produce'), context: skillStats('context') },
    // Words chosen on a whole-ayah card are counted with translating, not here.
    recognition: recognitionAccuracy(events.filter((e) => !isAyahCard(e)), null),
    sameSession: ratio(repeats.filter((e) => e.unaided).length, repeats.length),
    firstLater: firstLaterRecall(events),
    byExercise: byExercise(events),
    protection: { guarded: recallAnswers.filter((e) => e.guard !== undefined).length, before: recallAnswers.filter((e) => e.guard === undefined).length },
    learning: learningMeasures(events, input.schedules, exposure),
    hinted: events.filter((e) => e.hintCount > 0).length,
    milestones: { retention: live.filter((s) => s.stats.milestoneAt).length, currentlyMaintaining: live.filter((s) => stageOf(s, now, tz, policy) === 'maintaining').length },
    streak: computeStreaks(studyDates, plans, today),
    week: summarizeWeek(dayMap, plans, today, today),
    goalDays30: { met, studied, planned, from, days: diffDays(from, today) + 1, sinceStart: from !== d30 },
    xp: { ...xp, week: weekXp },
    weak,
    observedSecondsPerAttempt: pace,
    totals: {
      attempts: events.filter((e) => e.taskType !== 'teach').length,
      activeMs: days.reduce((n, d) => n + d.activeMs, 0),
      teachMs: days.reduce((n, d) => n + d.teachMs, 0),
      sessions: input.sessions.filter((s) => s.status === 'completed').length,
      studyDays: studyDates.length,
      gameAnswers: all.length - events.length,
      rounds: gameRounds(all).rounds.length,
    },
    translating: { week: translatingFigures(events, weekStart), allTime: translatingFigures(events) },
  };
}

export interface ClassReadiness {
  lessonIds: string[];
  eligible: number;
  /** Words with at least one recall answer. */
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

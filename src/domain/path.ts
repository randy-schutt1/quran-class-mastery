import { baseLetters } from '@/lib/arabic';
import { diffDays, studyDateOf } from '@/lib/time';
import { isVocabEligible } from './content';
import { isIntroduction, isRecallFormat } from './formats';
import { meaningsOverlap } from './grading';
import { needsAnotherApproach, stageOf } from './mastery';
import { PATH } from './path-config';
import { isDue } from './scheduler';
import { translateProgress } from './translate';
import type { EventRow, LessonRow, PlanRow, ProfileRow, ScheduleRow, SettingsRow, StageId, VocabRow } from './types';

// The Path: each lesson is worked through in small steps, and each step in seven
// short stages. Everything here is read off the answer log. Nothing about the
// Path is stored anywhere else, so it follows the learner to another device
// with the answers themselves, and survives a rebuild.
//
//   Ready    the step's check was passed. That opens the next step.
//   Holding  a later, separate thing: words recalled after a day or more.
//
// Being ready to go on today is never treated as having retained anything.
//
// Words introduced before lessons were worked in steps have no step answers.
// They are not taught again and they lock nothing. Each lesson that has some
// offers one placement check, which confirms the ones still held in one go.
//
// The learner can instead work such a lesson in steps, like a new one. That
// choice is not stored: it is read from the first answer of a step that holds
// words already on a schedule. From then on the lesson has no "earlier" row;
// every word of it stands in a step. Those steps lock nothing either.

export const STAGES: StageId[] = ['s1', 's2', 's3', 's4', 'st', 's5', 's6'];

export const STAGE_INFO: Record<StageId, { title: string; about: string }> = {
  s1: { title: 'Meet', about: 'Read each new word, then pick its meaning.' },
  s2: { title: 'Recall', about: 'Give each meaning from memory, with nothing to choose from.' },
  s3: { title: 'Arabic from meaning', about: 'See the meaning and find the Arabic.' },
  s4: { title: 'In the Qur’an', about: 'Find these words inside ayahs.' },
  st: { title: 'Translate', about: 'Whole ayahs: find the words you have studied and give their meanings, then fill ayahs in from the translation.' },
  s5: { title: 'Mixed practice', about: 'These words together with earlier ones.' },
  s6: { title: 'Step check', about: 'No hints, and results at the end. Passing opens the next step.' },
};

export type StageStatus = 'locked' | 'open' | 'done';

export interface StepState {
  /** `lessonId#n`, or `lessonId#earlier` for words introduced before steps existed. */
  unitId: string;
  lessonId: string;
  index: number;
  kind: 'step' | 'earlier';
  /** Usable words of the step, in course order. */
  words: string[];
  /** The step has been opened: its words are fixed by the answers that introduced them. */
  started: boolean;
  /**
   * Every word of the step was on a schedule before the step began: a lesson introduced before steps existed, now
   * worked in steps. Such a step is gone through like any other, but it holds nothing back: the lessons after it
   * stay open, and no limit on new words applies to it.
   */
  again: boolean;
  stages: Record<StageId, StageStatus>;
  /** Words that still have to meet each stage. */
  unmet: Record<StageId, string[]>;
  /**
   * Of the words that have not met one of the first three stages: those missed in it often enough that the stage no
   * longer waits for them. They are carried into the next stage, which opens with them in the form they missed.
   */
  stageCarried: Record<'s1' | 's2' | 's3', string[]>;
  nextStage: StageId | null;
  ready: boolean;
  /** Words still missed when the step went forward anyway. They keep coming back. */
  carried: string[];
  check: StepCheck;
  /**
   * Only for words introduced before steps existed (`kind: 'earlier'`); null for a step.
   * Their readiness is not known until a placement check has asked each of them once.
   *   unknown    not taken yet
   *   open       taken, and some were missed: another look at those, then a re-check of them
   *   confirmed  every word was recalled in it, or what is still missed is carried
   * It never holds anything: `ready` stays true for these words whatever this says.
   */
  placement: 'unknown' | 'open' | 'confirmed' | null;
  /** Study date of the latest answer in this step. */
  lastDate: string | null;
  /** How many whole-ayah cards the translating stage has had, of how many it was built with (null before its first). */
  translate: { done: number; size: number | null };
  /** Study date of the latest answer given in each stage, so a stage finished today can be told from one finished earlier. */
  stageDate: Record<StageId, string | null>;
  /**
   * After a check that went badly, the first three stages are open again for the words it missed, from the next
   * study day: they are met, recalled and asked for from the meaning afresh before the re-check.
   */
  reopened: boolean;
  /**
   * Holding is the later, separate state: at least four in five of the step's words have been recalled unaided
   * after a day or more. It says nothing about readiness and is never needed to go on.
   */
  holding: boolean;
  /** Words of the step that were held once and have since been missed or left badly overdue. */
  needRefresh: string[];
}

export interface StepCheck {
  /** Complete sittings of the check and its re-checks. */
  runs: number;
  lastRunAt: string | null;
  /** Words the check has not yet passed, once it has been sat. */
  missed: string[];
  needsRepair: boolean;
  firstScore: number | null;
  /** Of the missed words: those whose meaning has not yet been typed correctly in the check. */
  needTyped: string[];
  /** Of the missed words: those missed from the meaning in a check that scored under the pass mark, and not yet got right. */
  needArabic: string[];
  /** The score of the latest full check, when it was under the pass mark. */
  lowScore: number | null;
}

const noCheck = (): StepCheck => ({ runs: 0, lastRunAt: null, missed: [], needsRepair: false, firstScore: null, needTyped: [], needArabic: [], lowScore: null });

export interface LessonPath {
  lessonId: string;
  unlocked: boolean;
  reason: 'first' | 'earlier-lessons-ready' | 'class' | 'started' | 'locked';
  eligible: number;
  quarantined: number;
  steps: StepState[];
  ready: boolean;
  /** Later lessons may open: every step is ready, or is made only of words introduced before it began. */
  opensNext: boolean;
  /** How many steps the lesson would have if its words introduced before steps were worked in steps; 0 when it has none. */
  stepsIfWorked: number;
  /** The step to work on, when the lesson is open and not finished. */
  current: StepState | null;
  /** The check across the whole lesson, taken on a later day than its last step. Passing it is "holding". */
  check: LessonCheck;
}

export interface LessonCheck {
  /** Ready to be taken: every step is ready, a day has passed, and it has not been passed yet. */
  available: boolean;
  passed: boolean;
  lastScore: number | null;
  lastAt: string | null;
}

export const lessonCheckId = (lessonId: string): string => `${lessonId}#check`;
export const partCheckId = (partId: string): string => `${partId}#check`;
export const WEEKLY_ID = 'weekly#mix';

export interface CheckRun {
  /** The session the sitting was saved from. */
  id: string;
  answered: number;
  size: number;
  correct: number;
  at: string;
  /** Every question was answered. */
  complete: boolean;
}

/** The sittings of a check, oldest first. A sitting is all the answers saved from one session. */
export function checkRuns(events: EventRow[]): CheckRun[] {
  const runs = new Map<string, CheckRun>();
  for (const e of events) {
    const id = e.sessionId ?? e.id;
    const r = runs.get(id) ?? { id, answered: 0, size: e.runSize ?? Number.POSITIVE_INFINITY, correct: 0, at: e.happenedAt, complete: false };
    r.answered += 1;
    if (e.outcome === 'correct') r.correct += 1;
    if (e.happenedAt > r.at) r.at = e.happenedAt;
    r.complete = r.answered >= r.size;
    runs.set(id, r);
  }
  return [...runs.values()].sort((a, b) => a.at.localeCompare(b.at));
}

/**
 * Why a new step waits. A hold is advice, never a lock: the screens that show it always offer what clears it and a way
 * to start the step anyway (owner, 2026-10-18, after a held lesson showed no button at all). Once the step's first
 * answer is saved it is begun, and no hold applies to it again.
 */
export interface PathHold {
  kind: 'unconfirmed' | 'reviews' | 'away' | 'daily-limit' | 'lesson-checks';
  text: string;
  /** Reviews due now, which a review session clears. */
  due: number;
  /** The study date on which the next word still waiting for its later-day recall comes due; null when one is due now or none waits. */
  nextDue: string | null;
}

export interface PathState {
  lessons: Map<string, LessonPath>;
  /** Where "continue" goes. */
  current: { lesson: LessonRow; step: StepState; stage: StageId } | null;
  /** Why a new step cannot be opened right now. A step already begun is never held. */
  hold: PathHold | null;
  /** Introduced words that have not yet been recalled on a later day. */
  unconfirmed: number;
  stepsReady: number;
  stepsTotal: number;
  /** Words a step went forward without, until each has been recalled unaided on two separate days. */
  carried: string[];
  /** Lessons whose check is ready to be taken. */
  lessonChecksWaiting: string[];
  /** Lessons with words introduced before steps whose placement check is not yet settled. */
  placementsWaiting: string[];
}

export interface PathInput {
  lessons: LessonRow[];
  vocab: VocabRow[];
  /** Any answers; only those tagged with a step are read. */
  events: EventRow[];
  schedules: ScheduleRow[];
  profile: Pick<ProfileRow, 'unlocks' | 'timezone'>;
  settings: Pick<SettingsRow, 'batchSize' | 'maxUnconfirmed'> & Partial<Pick<SettingsRow, 'checkPassPct'>>;
  plan: Pick<PlanRow, 'assignmentLessonIds' | 'newPerDay' | 'dailyMinutes'>;
  now: Date;
  /**
   * Lessons to lay out in steps although no answer says so yet: the learner is looking at "work this lesson in
   * steps" before starting it. Nothing is kept of this; the first answer of the first step is what makes it so.
   */
  workInSteps?: string[];
}

export const unitIdOf = (lessonId: string, index: number): string => `${lessonId}#${index}`;
const EARLIER = 'earlier';

const spelling = (v: VocabRow): string => v.arabic.normalize('NFC');

/** Two entries a learner could mix up: the same spelling, the same letters, or the same listed meaning. */
export function confusable(a: VocabRow, b: VocabRow): boolean {
  return a.id !== b.id && (baseLetters(a.arabic) === baseLetters(b.arabic) || meaningsOverlap(a.meanings, b.meanings));
}

function chunkEven<T>(items: T[], size: number): T[][] {
  if (items.length === 0) return [];
  const count = Math.ceil(items.length / Math.max(1, size));
  const base = Math.floor(items.length / count);
  let extra = items.length % count;
  const out: T[][] = [];
  let at = 0;
  for (let c = 0; c < count; c += 1) {
    const n = base + (extra > 0 ? 1 : 0);
    extra -= 1;
    out.push(items.slice(at, at + n));
    at += n;
  }
  return out;
}

/**
 * Split a lesson's remaining words into steps, in course order. Steps are as
 * even as they can be, so there is no stray step of one. Where a step would
 * hold entries that are easily confused, the lesson is cut into smaller steps.
 */
export function planSteps(words: VocabRow[], size: number): VocabRow[][] {
  const chunks = chunkEven(words, size);
  const small = Math.min(size, PATH.confusableStepSize);
  const crowded = chunks.some((c) => c.length > small && c.some((a, i) => c.slice(i + 1).some((b) => confusable(a, b))));
  return crowded && small < size ? chunkEven(words, small) : chunks;
}

export function stepSizeFor(settings: Pick<SettingsRow, 'batchSize'>, afterHardStep: boolean): number {
  const base = Math.max(PATH.minStepSize, Math.min(settings.batchSize, PATH.stepSize));
  return afterHardStep ? Math.max(PATH.minStepSize, base - 1) : base;
}

const blankStages = (status: StageStatus): Record<StageId, StageStatus> => ({ s1: status, s2: status, s3: status, s4: status, st: status, s5: status, s6: status });
const blankUnmet = (words: string[]): Record<StageId, string[]> => ({ s1: [...words], s2: [...words], s3: [...words], s4: [...words], st: [...words], s5: [...words], s6: [...words] });
const noStageCarry = (): StepState['stageCarried'] => ({ s1: [], s2: [], s3: [] });
const noDates = (): Record<StageId, string | null> => ({ s1: null, s2: null, s3: null, s4: null, st: null, s5: null, s6: null });
/** The share of a step's words that must have been recalled after a gap for the step to be called holding. */
const HOLDING_SHARE = 0.8;

const RECOGNISED = new Set(['mc-meaning', 'match', 'contrast']);
const PRODUCED = new Set(['bank-arabic', 'typed-arabic', 'say-arabic', 'contrast']);

const recallAnswer = (e: EventRow) => e.skill === 'recall' && isRecallFormat(e);

/** Which of these words have an answer that passes `test`. Entries spelled alike are one prompt, so what one has earned the others have too. */
function earnedBy(words: string[], vocabById: Map<string, VocabRow>, events: EventRow[]): (test: (e: EventRow) => boolean) => Set<string> {
  const mates = new Map<string, string[]>();
  for (const w of words) mates.set(w, words.filter((o) => o !== w && vocabById.get(o) && vocabById.get(w) && spelling(vocabById.get(o) as VocabRow) === spelling(vocabById.get(w) as VocabRow)));
  return (test) => {
    const got = new Set<string>();
    for (const e of events) if (test(e)) got.add(e.vocabId);
    for (const w of words) if (!got.has(w) && (mates.get(w) ?? []).some((m) => got.has(m))) got.add(w);
    return got;
  };
}

/**
 * Words introduced before steps existed. One placement check asks each of them
 * once, typed, with no hints. The ones recalled are confirmed in one go; only
 * the ones missed are shown again, and then re-checked. A word still missed
 * after the last sitting is carried, like a word a step went forward without.
 */
function evaluatePlacement(step: StepState, vocabById: Map<string, VocabRow>, events: EventRow[], tz: string, stuck: Set<string>): void {
  const which = earnedBy(step.words, vocabById, events);
  // As in a step check, an answer corrected by hand on the results page does not confirm a word.
  const held = which((e) => e.stage === 'placement' && recallAnswer(e) && e.outcome === 'correct' && !e.manualOverride && !e.partial);
  const left = step.words.filter((w) => !held.has(w));
  const complete = checkRuns(events.filter((e) => e.stage === 'placement')).filter((r) => r.complete);
  const lastRunAt = complete.length ? complete[complete.length - 1].at : null;
  const repaired = new Set(events.filter((e) => e.stage === 'repair' && recallAnswer(e) && e.outcome === 'correct' && lastRunAt !== null && e.happenedAt > lastRunAt).map((e) => e.vocabId));
  const settled = complete.length > 0 && (left.length === 0 || left.every((w) => stuck.has(w)) || complete.length >= PATH.maxCheckRuns);
  const missed = complete.length ? left : [];
  step.unmet = { s1: [], s2: [], s3: [], s4: [], st: [], s5: [], s6: left };
  step.stages = { ...blankStages('done'), s6: settled ? 'done' : 'open' };
  step.placement = settled ? 'confirmed' : complete.length > 0 ? 'open' : 'unknown';
  step.carried = settled ? [...left] : [];
  step.check = { ...noCheck(), runs: complete.length, lastRunAt, missed, needsRepair: !settled && missed.length > 0 && missed.some((w) => !repaired.has(w)), firstScore: complete.length ? complete[0].correct / complete[0].answered : null, needTyped: missed };
  step.lastDate = events.length ? studyDateOf(events[events.length - 1].happenedAt, tz) : null;
}

function evaluate(step: StepState, vocabById: Map<string, VocabRow>, events: EventRow[], tz: string, stuck: Set<string>, passShare: number, today: string): void {
  const words = step.words;
  const which = earnedBy(words, vocabById, events);
  const spaced = (e: EventRow) => e.sinceExposure === null || e.sinceExposure === undefined || e.sinceExposure >= PATH.spacedAfter;

  const taught = new Set(events.filter(isIntroduction).map((e) => e.vocabId));
  const recognised = which((e) => e.outcome === 'correct' && RECOGNISED.has(e.format ?? ''));
  const recalled = which((e) => recallAnswer(e) && e.unaided && spaced(e));
  const produced = which((e) => e.stage === 's3' && e.outcome === 'correct' && PRODUCED.has(e.format ?? ''));
  // A note about the translation's wording is shown in this stage but asks nothing, so it earns nothing.
  const inAyah = which((e) => e.stage === 's4' && e.format !== 'notice');
  const mixed = which((e) => e.stage === 's5');
  // Translating is counted in ayahs, not words: it is done when as many whole-ayah cards have been answered as the
  // stage was built with. Until then every word of the step is still owed in it.
  const translating = translateProgress(events.filter((e) => e.stage === 'st'));
  const translated = translating.complete;
  step.translate = { done: translating.done, size: translating.size };
  // An answer the learner corrected by hand on the results page is kept as correct in the log, but it does not pass a
  // check: the check is the one place where the app's own judgment has to stand. A wording that really is right can be
  // added to the word's accepted answers, after which it passes by itself.
  // An answer from a sitting left with questions unanswered (`partial`, since 0.13.0) is study, not a check taken.
  const checked = which((e) => (e.stage === 's6' || e.stage === 's6r') && recallAnswer(e) && e.outcome === 'correct' && !e.manualOverride && !e.partial);

  // A check run is one sitting of the check, or of a re-check. It counts once every question in it was answered.
  const sittings = checkRuns(events.filter((e) => e.stage === 's6' || e.stage === 's6r'));
  const complete = sittings.filter((r) => r.complete);
  const lastRunAt = complete.length ? complete[complete.length - 1].at : null;
  const fullRuns = checkRuns(events.filter((e) => e.stage === 's6')).filter((r) => r.complete);
  const firstFull = fullRuns[0];
  const lastFull = fullRuns[fullRuns.length - 1];

  // Passing takes two things: every word of the step typed correctly, and the check as a whole at the pass mark.
  // When the whole fell short, the step's words that were missed from the meaning are missed words too, until a
  // re-check has them right. (Within the pass mark, a slip on one of those is let go.)
  const lowScore = lastFull && lastFull.correct / lastFull.answered < passShare ? lastFull.correct / lastFull.answered : null;
  const chosenWrong = new Set(lowScore === null || !lastFull ? [] : events.filter((e) => e.stage === 's6' && (e.sessionId ?? e.id) === lastFull.id && !recallAnswer(e) && e.outcome !== 'correct').map((e) => e.vocabId));
  const chosenRight = which((e) => e.stage === 's6r' && !recallAnswer(e) && e.outcome === 'correct' && !e.partial && !!lastFull && e.happenedAt > lastFull.at);
  const needTyped = words.filter((w) => !checked.has(w));
  const needArabic = words.filter((w) => chosenWrong.has(w) && !chosenRight.has(w));

  step.unmet = {
    s1: words.filter((w) => !(taught.has(w) && recognised.has(w))),
    s2: words.filter((w) => !recalled.has(w)),
    s3: words.filter((w) => !produced.has(w)),
    s4: words.filter((w) => !inAyah.has(w)),
    st: translated ? [] : [...words],
    s5: words.filter((w) => !mixed.has(w)),
    s6: words.filter((w) => needTyped.includes(w) || needArabic.includes(w)),
  };

  const missed = complete.length ? step.unmet.s6 : [];
  // Another look counts once the word has been recalled since the check: in the look itself, or in the recall stage where that was opened again.
  const repaired = new Set(events.filter((e) => (e.stage === 'repair' || e.stage === 's2') && recallAnswer(e) && e.outcome === 'correct' && lastRunAt !== null && e.happenedAt > lastRunAt).map((e) => e.vocabId));

  // Did the check itself go badly? Then tomorrow's look is the first three stages again, not the short one.
  const hardCheck = !!firstFull && firstFull.correct / firstFull.answered < PATH.hardStepBelow;
  const laterDay = lastRunAt !== null && studyDateOf(lastRunAt, tz) < today;
  // A word that keeps being missed everywhere does not hold the step: it is carried and flagged for another approach.
  const passed = step.unmet.s6.length === 0 || (complete.length > 0 && step.unmet.s6.every((w) => stuck.has(w)));
  step.ready = passed || complete.length >= PATH.maxCheckRuns;
  step.carried = step.ready ? [...step.unmet.s6] : [];
  step.check = {
    runs: complete.length,
    lastRunAt,
    missed,
    needsRepair: !step.ready && missed.length > 0 && missed.some((w) => !repaired.has(w)) && !(hardCheck && laterDay),
    firstScore: firstFull ? firstFull.correct / firstFull.answered : null,
    needTyped: complete.length ? needTyped : [],
    needArabic,
    lowScore,
  };

  // A check under the hard-step mark: from the next study day the first three stages are open again for the words
  // it missed. What those words earned in them before the check no longer counts; they earn it afresh.
  step.reopened = hardCheck && laterDay && !step.ready && missed.length > 0;
  const since = step.reopened ? events.filter((e) => e.happenedAt > (lastRunAt as string)) : events;
  if (step.reopened) {
    const again = earnedBy(words, vocabById, since);
    const shownAgain = new Set(since.filter(isIntroduction).map((e) => e.vocabId));
    const recognisedAgain = again((e) => e.outcome === 'correct' && RECOGNISED.has(e.format ?? ''));
    const recalledAgain = again((e) => recallAnswer(e) && e.unaided && spaced(e));
    const producedAgain = again((e) => e.stage === 's3' && e.outcome === 'correct' && PRODUCED.has(e.format ?? ''));
    const add = (list: string[], more: string[]) => words.filter((w) => list.includes(w) || more.includes(w));
    step.unmet.s1 = add(step.unmet.s1, missed.filter((w) => !(shownAgain.has(w) && recognisedAgain.has(w))));
    step.unmet.s2 = add(step.unmet.s2, missed.filter((w) => !recalledAgain.has(w)));
    step.unmet.s3 = add(step.unmet.s3, missed.filter((w) => !producedAgain.has(w)));
  }

  // A word missed twice in one of the first three stages does not hold that stage. It goes on into the next stage,
  // which opens with it, and it is still owed there; the check asks for it like any other word.
  const missesIn = (stage: StageId, w: string) => (step.reopened && missed.includes(w) ? since : events).filter((e) => e.stage === stage && e.vocabId === w && e.taskType !== 'teach' && e.outcome !== 'correct').length;
  const carriedFrom = (stage: 's1' | 's2' | 's3') => step.unmet[stage].filter((w) => missesIn(stage, w) >= PATH.stageCarryMisses);
  step.stageCarried = { s1: carriedFrom('s1'), s2: carriedFrom('s2'), s3: carriedFrom('s3') };
  const done = (s: StageId) => step.unmet[s].every((w) => (s === 's1' || s === 's2' || s === 's3') && step.stageCarried[s].includes(w));
  const st = blankStages('locked');
  st.s1 = done('s1') ? 'done' : 'open';
  st.s2 = done('s2') ? 'done' : st.s1 === 'done' ? 'open' : 'locked';
  st.s3 = done('s3') ? 'done' : st.s2 === 'done' ? 'open' : 'locked';
  // In the Qur'an and mixed practice can be done in either order.
  st.s4 = done('s4') ? 'done' : st.s3 === 'done' ? 'open' : 'locked';
  st.s5 = done('s5') ? 'done' : st.s3 === 'done' ? 'open' : 'locked';
  // Translating follows "In the Qur'an". The check waits for it, unless the check had already been sat before this
  // stage existed or the step is ready: then it is open to go back to, and holds nothing.
  const owed = !step.ready && complete.length === 0;
  st.st = done('st') ? 'done' : st.s4 === 'done' || !owed ? 'open' : 'locked';
  // The check, or its re-check, waits for every stage before it, including any that were opened again.
  st.s6 = step.ready ? 'done' : st.s1 === 'done' && st.s2 === 'done' && st.s3 === 'done' && st.s4 === 'done' && st.s5 === 'done' && (st.st === 'done' || !owed) ? 'open' : 'locked';
  step.stages = st;
  step.nextStage = step.ready ? null : (STAGES.find((s) => st[s] === 'open' && (s !== 'st' || owed)) ?? null);
  step.lastDate = events.length ? studyDateOf(events[events.length - 1].happenedAt, tz) : null;
  // Events are in time order, so the last one seen for a stage is its latest. A re-check counts as the check.
  for (const e of events) {
    const stage = e.stage === 's6r' ? 's6' : e.stage;
    if (stage && stage in step.stageDate) step.stageDate[stage as StageId] = e.studyDate;
  }
}

/** Was this step hard enough that the next one should be smaller? */
const wasHard = (s: StepState): boolean => s.kind === 'step' && s.ready && ((s.check.firstScore !== null && s.check.firstScore < PATH.hardStepBelow) || s.carried.length >= PATH.hardStepCarried);

export function buildPath(input: PathInput): PathState {
  const { lessons, vocab, events, schedules, profile, settings, plan, now } = input;
  const preview = new Set(input.workInSteps ?? []);
  const tz = profile.timezone;
  const today = studyDateOf(now, tz);
  const passShare = (settings.checkPassPct ?? PATH.passShare * 100) / 100;
  const vocabById = new Map(vocab.map((v) => [v.id, v]));

  const byUnit = new Map<string, EventRow[]>();
  const declared = new Map<string, string[]>();
  for (const e of [...events].filter((x) => !!x.unitId).sort((a, b) => a.happenedAt.localeCompare(b.happenedAt) || a.id.localeCompare(b.id))) {
    const id = e.unitId as string;
    const list = byUnit.get(id);
    if (list) list.push(e);
    else byUnit.set(id, [e]);
    if (e.unitWords && !declared.has(id)) declared.set(id, e.unitWords);
  }

  const recall = new Map(schedules.filter((s) => s.skill === 'recall').map((s) => [s.vocabId, s]));
  const stuck = new Set([...recall.values()].filter((s) => needsAnotherApproach(s, { misses: PATH.leechMisses, lapses: PATH.leechLapses })).map((s) => s.vocabId));
  /** Was this word on a schedule before that moment? */
  const metBefore = (id: string, at: string): boolean => (recall.get(id)?.introducedAt ?? '\uffff') < at;
  const jumps = new Set([...profile.unlocks.map((u) => u.lessonId), ...plan.assignmentLessonIds]);
  const byLesson = new Map<string, VocabRow[]>();
  for (const v of vocab) if (!v.retired) byLesson.set(v.lessonId, [...(byLesson.get(v.lessonId) ?? []), v]);

  const ordered = [...lessons].sort((a, b) => a.order - b.order);
  const out = new Map<string, LessonPath>();
  const allReady: StepState[] = [];

  // First pass: the steps that already exist, so that "the last two steps were hard" is known before any are planned.
  const startedByLesson = new Map<string, StepState[]>();
  for (const l of ordered) {
    const words = (byLesson.get(l.id) ?? []).sort((a, b) => a.order - b.order);
    const eligible = words.filter(isVocabEligible);
    const eligibleIds = new Set(eligible.map((v) => v.id));
    const steps: StepState[] = [];
    const inStep = new Set<string>();
    // The lesson is worked in steps, words introduced earlier included, once a step of it holds such a word.
    let worked = preview.has(l.id);
    const own = [...declared.entries()].filter(([id]) => id.startsWith(`${l.id}#`)).sort((a, b) => Number(a[0].split('#')[1]) - Number(b[0].split('#')[1]));
    for (const [unitId, ids] of own) {
      const stepWords = ids.filter((id) => eligibleIds.has(id) && !inStep.has(id));
      stepWords.forEach((id) => inStep.add(id));
      if (stepWords.length === 0) continue;
      const began = byUnit.get(unitId)?.[0]?.happenedAt ?? '';
      const known = stepWords.filter((id) => metBefore(id, began));
      if (known.length > 0) worked = true;
      const step: StepState = { unitId, lessonId: l.id, index: Number(unitId.split('#')[1]) || steps.length + 1, kind: 'step', words: stepWords, started: true, again: known.length === stepWords.length, stages: blankStages('locked'), unmet: blankUnmet(stepWords), stageCarried: noStageCarry(), nextStage: 's1', ready: false, carried: [], check: noCheck(), placement: null, lastDate: null, stageDate: noDates(), reopened: false, holding: false, needRefresh: [], translate: { done: 0, size: null } };
      evaluate(step, vocabById, byUnit.get(unitId) ?? [], tz, stuck, passShare, today);
      steps.push(step);
    }
    // Words introduced before steps existed are never taught again and never lock anything: `ready` stays true.
    // Whether they are still held is not known until the lesson's placement check has asked them.
    // Unless the lesson is being worked in steps: then they are planned into steps below, with the rest of it.
    const earlier = eligible.filter((v) => !inStep.has(v.id) && recall.has(v.id)).map((v) => v.id);
    if (earlier.length > 0 && !worked) {
      const unitId = `${l.id}#${EARLIER}`;
      const step: StepState = { unitId, lessonId: l.id, index: 0, kind: 'earlier', words: earlier, started: true, again: false, stages: blankStages('done'), unmet: { s1: [], s2: [], s3: [], s4: [], st: [], s5: [], s6: [] }, stageCarried: noStageCarry(), nextStage: null, ready: true, carried: [], check: noCheck(), placement: 'unknown', lastDate: null, stageDate: noDates(), reopened: false, holding: false, needRefresh: [], translate: { done: 0, size: null } };
      evaluatePlacement(step, vocabById, byUnit.get(unitId) ?? [], tz, stuck);
      steps.unshift(step);
    }
    startedByLesson.set(l.id, steps);
    allReady.push(...steps.filter((s) => s.kind === 'step' && s.ready));
  }
  const lastTwo = allReady.sort((a, b) => (a.check.lastRunAt ?? '').localeCompare(b.check.lastRunAt ?? '')).slice(-2);
  const size = stepSizeFor(settings, lastTwo.some(wasHard));

  let stepsReady = 0;
  let stepsTotal = 0;
  for (const l of ordered) {
    const words = (byLesson.get(l.id) ?? []).sort((a, b) => a.order - b.order);
    const eligible = words.filter(isVocabEligible);
    const steps = startedByLesson.get(l.id) ?? [];
    const placed = new Set(steps.flatMap((s) => s.words));
    const rest = eligible.filter((v) => !placed.has(v.id));
    let n = Math.max(0, ...steps.map((s) => s.index));
    for (const chunk of planSteps(rest, size)) {
      n += 1;
      const ids = chunk.map((v) => v.id);
      steps.push({ unitId: unitIdOf(l.id, n), lessonId: l.id, index: n, kind: 'step', words: ids, started: false, again: ids.every((id) => recall.has(id)), stages: blankStages('locked'), unmet: blankUnmet(ids), stageCarried: noStageCarry(), nextStage: 's1', ready: false, carried: [], check: noCheck(), placement: null, lastDate: null, stageDate: noDates(), reopened: false, holding: false, needRefresh: [], translate: { done: 0, size: null } });
    }
    const prereqs = l.prerequisiteIds.filter((id) => out.has(id));
    const prereqsReady = prereqs.every((id) => out.get(id)?.opensNext);
    const started = steps.some((s) => s.started);
    const reason: LessonPath['reason'] = prereqs.length === 0 ? 'first' : prereqsReady ? 'earlier-lessons-ready' : jumps.has(l.id) ? 'class' : started ? 'started' : 'locked';
    const unlocked = reason !== 'locked';
    const ready = steps.every((s) => s.ready);
    // Words introduced before their step began never lock anything, whether or not the step is finished.
    const opensNext = steps.every((s) => s.ready || s.again);
    const inReal = new Set(steps.filter((s) => s.kind === 'step' && s.started).flatMap((s) => s.words));
    const stepsIfWorked = steps.some((s) => s.kind === 'earlier') ? steps.filter((s) => s.kind === 'step' && s.started).length + planSteps(eligible.filter((v) => !inReal.has(v.id)), size).length : 0;
    const current = unlocked ? (steps.find((s) => !s.ready) ?? null) : null;
    // Only the step being worked on is open; a step not yet begun shows its first stage as open.
    for (const s of steps) {
      if (s.ready || s.started) continue;
      s.stages = { ...blankStages('locked'), s1: s === current ? 'open' : 'locked' };
      s.nextStage = s === current ? 's1' : null;
    }
    for (const s of steps) {
      const rows = s.words.map((w) => recall.get(w));
      s.holding = s.words.length > 0 && rows.filter((r) => (r?.stats.delayedCorrect ?? 0) >= 1).length / s.words.length >= HOLDING_SHARE;
      // Whether a word needs a refresh does not depend on the milestone policy, so any policy serves here.
      s.needRefresh = s.words.filter((w, i) => stageOf(rows[i], now, tz, { minDays: 3, minGapDays: 7 }) === 'refresh');
    }
    stepsReady += steps.filter((s) => s.ready).length;
    stepsTotal += steps.length;
    // The lesson check: across every step, on a later day than the last of them.
    // Only steps count here. Words introduced earlier have their own check, the placement check, and a waiting
    // lesson check can hold the next lesson, which nothing about those words is ever allowed to do.
    const real = steps.filter((s) => s.kind === 'step');
    const sat = checkRuns(byUnit.get(lessonCheckId(l.id)) ?? []).filter((r) => r.complete);
    const last = sat[sat.length - 1];
    const passedCheck = sat.some((r) => r.correct / r.answered >= passShare);
    const readyAt = real.length > 0 && real.every((s) => s.ready) ? (real.map((s) => s.check.lastRunAt ?? '').sort().pop() ?? '') : '';
    const check: LessonCheck = { available: !!readyAt && !passedCheck && studyDateOf(readyAt, tz) < today, passed: passedCheck, lastScore: last ? last.correct / last.answered : null, lastAt: last?.at ?? null };
    out.set(l.id, { lessonId: l.id, unlocked, reason, eligible: eligible.length, quarantined: words.length - eligible.length, steps, ready, opensNext, stepsIfWorked, current, check });
  }
  const lessonChecksWaiting = ordered.filter((l) => out.get(l.id)?.check.available).map((l) => l.id);
  const placementsWaiting = ordered.filter((l) => out.get(l.id)?.steps.some((s) => s.kind === 'earlier' && s.placement !== 'confirmed')).map((l) => l.id);

  // Where "continue" goes: the class assignment first, then the course in order.
  const assignment = new Set(plan.assignmentLessonIds);
  const open = ordered.filter((l) => out.get(l.id)?.current);
  const lesson = open.find((l) => assignment.has(l.id)) ?? open[0];
  const step = lesson ? (out.get(lesson.id)?.current ?? null) : null;
  const current = lesson && step && step.nextStage ? { lesson, step, stage: step.nextStage } : null;

  // Holds apply only to opening a step that has not been begun, and never to a lesson opened for class.
  const live = [...recall.values()].filter((s) => {
    const v = vocabById.get(s.vocabId);
    return !!v && isVocabEligible(v);
  });
  const unconfirmed = live.filter((s) => s.stats.delayedCorrect === 0).length;
  let hold: PathHold | null = null;
  if (current && !current.step.started && !current.step.again && !jumps.has(current.lesson.id)) {
    const due = live.filter((s) => isDue(s, now));
    const perSession = Math.max(1, Math.floor((plan.dailyMinutes * 60) / 12));
    const lastStudy = live.map((s) => s.stats.lastAttemptDate).filter((d): d is string => !!d).sort().pop() ?? null;
    // A word is entered on the day it is first met. Met again later (a stage opened again), it is not a new word of that day.
    // Nor is a word that was on a schedule before it was met in a step: that is a lesson introduced earlier, gone over in steps.
    const firstMet = new Map<string, string>();
    for (const e of events) if (e.taskType === 'teach' && e.stage === 's1' && !metBefore(e.vocabId, e.happenedAt) && (!firstMet.has(e.vocabId) || e.studyDate < (firstMet.get(e.vocabId) as string))) firstMet.set(e.vocabId, e.studyDate);
    const enteredToday = [...firstMet.values()].filter((d) => d === today).length;
    const newHere = current.step.words.filter((id) => !recall.has(id)).length;
    const waiting = live.filter((s) => s.stats.delayedCorrect === 0);
    const nextDue = waiting.some((s) => isDue(s, now)) ? null : (waiting.map((s) => s.due).sort()[0] ?? null);
    const of = (kind: PathHold['kind'], text: string): PathHold => ({ kind, text, due: due.length, nextDue: nextDue ? studyDateOf(nextDue, tz) : null });
    if (lastStudy && diffDays(lastStudy, today) >= PATH.comebackAfterDays && due.length > 0) {
      hold = of('away', `Welcome back. ${due.length} ${due.length === 1 ? 'review is' : 'reviews are'} waiting from before; do those first, then the next step opens.`);
    } else if (due.length > perSession) {
      hold = of('reviews', `${due.length} reviews are due, more than fit in one session. New words wait until they do.`);
    } else if (unconfirmed >= settings.maxUnconfirmed) {
      hold = of('unconfirmed', `${unconfirmed} words are waiting for their first recall on a later day, and the limit in Settings is ${settings.maxUnconfirmed}. Review them as they come due, then the next step opens.`);
    } else if (enteredToday > 0 && enteredToday + newHere > plan.newPerDay) {
      hold = of('daily-limit', `Today's limit of ${plan.newPerDay} new words is reached. The next step opens tomorrow, or raise the limit in your plan.`);
    } else if (!(out.get(current.lesson.id)?.steps.some((s) => s.started) ?? false) && lessonChecksWaiting.length > PATH.maxOpenLessonChecks) {
      hold = of('lesson-checks', `${lessonChecksWaiting.length} lesson checks are waiting. Take one, then the next lesson opens.`);
    }
  }

  // Carried words stay carried until each has been recalled unaided on two separate days.
  const held = (id: string) => (recall.get(id)?.stats.successDates.length ?? 0) >= 2 && recall.get(id)?.stats.lastResult === 'success';
  const carried = [...new Set([...out.values()].flatMap((l) => l.steps.flatMap((s) => s.carried)))].filter((id) => !held(id));

  return { lessons: out, current, hold, unconfirmed, stepsReady, stepsTotal, carried, lessonChecksWaiting, placementsWaiting };
}

export interface CheckMeasures {
  /** Steps whose check has been sat at least once. */
  stepsSat: number;
  /** Of those, the steps passed at the first sitting, with nothing carried. */
  passedFirst: number;
  /** Steps that are ready. */
  stepsReady: number;
  /** Words those steps went forward without. */
  carried: number;
  /** Words of those steps now flagged as needing another approach. */
  flagged: number;
  /** Lessons with a lesson check sat, with the mean first score of their step checks beside the lesson check's own score. */
  lessons: { lessonId: string; stepChecks: number; lessonCheck: number }[];
}

/**
 * What the checks say about the Path itself, for tuning its numbers. Many
 * words carried or flagged per step suggests smaller steps. Step checks passed
 * easily with lesson checks then scoring low means the step check is too soft.
 */
export function checkMeasures(path: PathState, schedules: ScheduleRow[]): CheckMeasures {
  const stuck = new Set(schedules.filter((s) => s.skill === 'recall' && needsAnotherApproach(s, { misses: PATH.leechMisses, lapses: PATH.leechLapses })).map((s) => s.vocabId));
  const steps = [...path.lessons.values()].flatMap((l) => l.steps).filter((s) => s.kind === 'step');
  const sat = steps.filter((s) => s.check.runs > 0);
  const ready = steps.filter((s) => s.ready);
  const lessons = [...path.lessons.values()].flatMap((l) => {
    const scores = l.steps.filter((s) => s.kind === 'step' && s.check.firstScore !== null).map((s) => s.check.firstScore as number);
    return l.check.lastScore !== null && scores.length > 0 ? [{ lessonId: l.lessonId, stepChecks: scores.reduce((a, b) => a + b, 0) / scores.length, lessonCheck: l.check.lastScore }] : [];
  });
  return {
    stepsSat: sat.length,
    passedFirst: sat.filter((s) => s.ready && s.check.runs === 1 && s.carried.length === 0).length,
    stepsReady: ready.length,
    carried: ready.reduce((n, s) => n + s.carried.length, 0),
    flagged: ready.reduce((n, s) => n + s.words.filter((w) => stuck.has(w)).length, 0),
    lessons,
  };
}

/** Roughly how long a stage takes, for the button that starts it. */
export function stageMinutes(stage: StageId, words: number, depth: 'standard' | 'thorough'): number {
  // Translating is a fixed number of ayahs, however many words the step has.
  if (stage === 'st') return Math.max(1, Math.round((PATH.translate.eachWay * 2 * 75) / 60));
  const perWord: Record<Exclude<StageId, 'st'>, number> = { s1: 28, s2: depth === 'thorough' ? 34 : 20, s3: 24, s4: 24, s5: depth === 'thorough' ? 30 : 20, s6: 24 };
  return Math.max(1, Math.round((perWord[stage] * Math.max(1, words)) / 60));
}

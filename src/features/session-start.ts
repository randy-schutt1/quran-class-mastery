'use client';

import { lessonAccess } from '@/domain/planner';
import { buildDailyPlan, buildLessonSession, buildQuiz, buildRepair, makeItem, type CourseData, type DailyPlan, type DailyPlanInput, type QuizMode } from '@/domain/planner';
import { isVocabEligible } from '@/domain/content';
import type { SessionItem, SessionRow } from '@/domain/types';
import { buildPath, STAGE_INFO, type PathState, type StepState } from '@/domain/path';
import { PATH } from '@/domain/path-config';
import { buildLessonCheck, buildPartCheck, buildStage, buildWeekly, type StageKind, type StageSession } from '@/domain/stages';
import { bilingualCard, type BilingualKind } from '@/domain/bilingual';
import { isAyahCard } from '@/domain/formats';
import { QURAN_EXAMPLE_PREFIX } from '@/domain/quran';
import { buildTranslateSession, translator, type Translator } from '@/domain/translate';
import type { EventRow, LessonRow, VocabRow } from '@/domain/types';
import { tabId } from '@/lib/use-live';
import { studyDateOf } from '@/lib/time';
import { refreshMilestones } from '@/services/plans';
import { startSession, type NewSession } from '@/services/study';
import { introducedToday, type StudyData } from './data';

export const courseOf = (data: StudyData): CourseData => ({
  lessons: data.lessons,
  vocab: data.vocab,
  examples: data.examples,
  quran: data.quran,
  reviewedLinks: new Set([...data.mappings.values()].flat().map((m) => `${m.exampleId}|${m.vocabId}`)),
});

/** Two-language exercises, when this copy carries the translation and some mappings are confirmed. */
export function bilingualOf(data: StudyData): ((vocab: VocabRow, seed: string, kind: BilingualKind) => SessionItem | null) | undefined {
  const translation = data.translation;
  if (!translation || (data.mappings.size === 0 && data.notices.size === 0)) return undefined;
  const course = courseOf(data);
  return (vocab, seed, kind) => bilingualCard({ course, translation, mappings: data.mappings, notices: data.notices, writeArabic: data.settings.arabicInput !== 'select' }, vocab, seed, kind);
}

/** Where the learner is on the Path, read from the answers given so far. */
export function pathOf(data: StudyData, events: EventRow[], now: Date, workInSteps?: string[]): PathState {
  return buildPath({ lessons: data.lessons, vocab: data.vocab, events, schedules: data.schedules, profile: data.profile, settings: data.settings, plan: data.plan, now, workInSteps });
}

/** Whole ayahs to translate, from the words the learner has met. `events` add the words shown in a step that is still under way. */
export function translatorOf(data: StudyData, seed: string, events: EventRow[] = []): Translator {
  const known = new Set<string>([...data.met, ...events.filter((e) => e.taskType === 'teach').map((e) => e.vocabId)]);
  const verses = data.translation?.byAyah;
  return translator({ course: courseOf(data), knows: (id) => known.has(id), hasVerse: (exampleId) => !!verses?.has(exampleId.slice(QURAN_EXAMPLE_PREFIX.length)), settings: data.settings, seed });
}

/** Ayahs translated before, in the Translate section or in a step. */
export function translatedAyahs(events: EventRow[]): Set<string> {
  return new Set(events.filter((e) => isAyahCard(e) && e.exampleId).map((e) => e.exampleId as string));
}

/** A session of the Translate section: whole ayahs, the ones with the largest share of studied words first. */
export async function startTranslate(data: StudyData, events: EventRow[], ways: 'both' | 'ar' | 'en', count: number, replaceOpen = false, only?: { ids: Set<string>; title: string }): Promise<SessionRow> {
  const items = buildTranslateSession({ translate: translatorOf(data, `translate:${Date.now()}`), ways, count, done: translatedAyahs(events), tags: { stage: 'translate' }, only: only?.ids });
  if (items.length === 0) throw new Error(only ? 'None of these ayahs holds a word you have studied yet.' : 'No ayah holds a word you have studied yet.');
  const title = only?.title ?? 'Translate ayahs';
  return begin({ kind: 'extra', title, exam: false, items, budgetMinutes: null, scope: { label: title, stage: 'translate' } }, replaceOpen);
}

export const STAGE_LABEL: Record<StageKind, string> = { s1: STAGE_INFO.s1.title, s2: STAGE_INFO.s2.title, s3: STAGE_INFO.s3.title, s4: STAGE_INFO.s4.title, st: STAGE_INFO.st.title, s5: STAGE_INFO.s5.title, s6: STAGE_INFO.s6.title, repair: 'Another look', s6r: 'Re-check', placement: 'Placement check' };

export function findStep(data: StudyData, path: PathState, unitId: string): { step: StepState; lesson: LessonRow } | null {
  for (const lesson of data.lessons) {
    const step = path.lessons.get(lesson.id)?.steps.find((s) => s.unitId === unitId);
    if (step) return { step, lesson };
  }
  return null;
}

/** What the check of a step asks for next: the check itself, another look at what was missed, or the re-check. */
export function checkAction(step: StepState): StageKind {
  if (step.kind === 'earlier') return step.check.needsRepair ? 'repair' : 'placement';
  if (step.check.runs === 0) return 's6';
  return step.check.needsRepair ? 'repair' : 's6r';
}

/** What the words introduced before steps still need: their placement check, another look at what it missed, or nothing. */
export function placementAction(step: StepState): StageKind | null {
  return step.kind === 'earlier' && step.placement !== 'confirmed' ? checkAction(step) : null;
}

/** The cards of one stage of one step. */
export function stageOf(data: StudyData, path: PathState, events: EventRow[], unitId: string, stage: StageKind, now: Date, seed: string): StageSession | null {
  const found = findStep(data, path, unitId);
  if (!found) return null;
  // Words introduced before steps have no stages to work through: only their placement check and another look at what it missed.
  if (found.step.kind !== 'step' && stage !== 'placement' && stage !== 'repair') return null;
  const steps = data.lessons.flatMap((l) => path.lessons.get(l.id)?.steps ?? []).filter((s) => s.kind === 'step');
  const at = steps.findIndex((s) => s.unitId === unitId);
  const recentWords = at < 0 ? [] : steps.slice(Math.max(0, at - PATH.recentSteps), at).flatMap((s) => s.words);
  const known = new Set<string>([...data.recallByVocab.keys(), ...events.filter((e) => e.taskType === 'teach').map((e) => e.vocabId)]);
  return buildStage({ course: courseOf(data), step: found.step, stage, schedules: data.schedules, unitEvents: events.filter((e) => e.unitId === unitId), recentWords, known, carried: path.carried, settings: data.settings, now, tz: data.profile.timezone, seed, bilingual: bilingualOf(data), translate: stage === 'st' ? translatorOf(data, seed, events) : undefined });
}

/** The check across a lesson, once every step of it is ready and a day has passed. */
export async function startLessonCheck(data: StudyData, path: PathState, lessonId: string, replaceOpen = false): Promise<SessionRow> {
  const lesson = data.lessonById.get(lessonId);
  const steps = (path.lessons.get(lessonId)?.steps ?? []).map((s) => s.words);
  const items = buildLessonCheck({ course: courseOf(data), schedules: data.schedules, settings: data.settings, now: new Date(), tz: data.profile.timezone, seed: `${lessonId}:check:${Date.now()}`, lessonId, steps });
  return begin({ kind: 'check', title: `${lesson?.title ?? 'Lesson'}: lesson check`, exam: true, items, budgetMinutes: null, scope: { lessonIds: [lessonId], label: lesson?.title, stage: 'lesson-check' } }, replaceOpen);
}

/** The checkpoint for a part: every lesson of it, weak and never-delayed words first. */
export async function startPartCheck(data: StudyData, partId: string, lessonIds: string[], title: string, replaceOpen = false): Promise<SessionRow> {
  const items = buildPartCheck({ course: courseOf(data), schedules: data.schedules, settings: data.settings, now: new Date(), tz: data.profile.timezone, seed: `${partId}:check:${Date.now()}`, partId, lessonIds });
  return begin({ kind: 'exam', title, exam: true, items, budgetMinutes: null, scope: { lessonIds, partId, label: title, stage: 'part-check' } }, replaceOpen);
}

export async function startWeekly(data: StudyData, replaceOpen = false): Promise<SessionRow> {
  const items = buildWeekly({ course: courseOf(data), schedules: data.schedules, settings: data.settings, now: new Date(), tz: data.profile.timezone, seed: `weekly:${Date.now()}` });
  return begin({ kind: 'quiz', title: 'Weekly mix', exam: false, items, budgetMinutes: null, scope: { label: 'Weekly mix', stage: 'weekly' } }, replaceOpen);
}

/**
 * Is the weekly mix due? After seven study days, or forty new words, since
 * the last one (or since the start, once there are enough words to mix).
 */
export function weeklyDue(data: StudyData, events: EventRow[]): { due: boolean; lastDate: string | null; daysSince: number; wordsSince: number } {
  const lastDate = events.filter((e) => e.stage === 'weekly').map((e) => e.studyDate).sort().pop() ?? null;
  const studyDays = data.days.filter((d) => d.attempts > 0 && (!lastDate || d.studyDate > lastDate)).length;
  const tz = data.profile.timezone;
  const wordsSince = [...data.recallByVocab.values()].filter((s) => !lastDate || studyDateOf(s.introducedAt, tz) > lastDate).length;
  const enough = data.recallByVocab.size >= PATH.weeklyItems;
  return { due: enough && (studyDays >= PATH.weeklyEveryDays || wordsSince >= PATH.weeklyEveryWords), lastDate, daysSince: studyDays, wordsSince };
}

export async function startStage(data: StudyData, path: PathState, events: EventRow[], unitId: string, stage: StageKind, replaceOpen = false): Promise<SessionRow> {
  const found = findStep(data, path, unitId);
  const built = stageOf(data, path, events, unitId, stage, new Date(), `${unitId}:${stage}:${Date.now()}`);
  if (!found || !built || built.items.length === 0) throw new Error('There is nothing left to do in this stage.');
  return begin({ kind: built.kind, title: `${found.lesson.title}: ${STAGE_LABEL[stage]}`, exam: built.exam, items: built.items, budgetMinutes: null, scope: { lessonIds: [found.lesson.id], label: found.lesson.title, unitId, stage: built.stage } }, replaceOpen);
}

/**
 * Today's session: the reviews that are due, then the next stage of the Path
 * if there is time and nothing holds it. A step check is never folded in: it
 * is taken on its own, with no feedback until the end.
 */
export function dailyPlanFor(data: StudyData, now: Date, observedSeconds: number | null, minutes?: number, salt = '', path?: PathState | null, events?: EventRow[]): DailyPlan {
  const today = studyDateOf(now, data.profile.timezone);
  let stage: DailyPlanInput['path'];
  if (path && events) {
    const cur = path.current;
    if (!cur) stage = { items: [], held: null };
    else if (path.hold) stage = { items: [], held: path.hold.text };
    else if (cur.stage === 's6') stage = { items: [], held: 'Your step check is ready. It is taken on its own, from the Path.' };
    else stage = { items: stageOf(data, path, events, cur.step.unitId, cur.stage, now, `${today}:${cur.step.unitId}:${cur.stage}:${salt}`)?.items ?? [], held: null };
    stage.carried = path.carried;
  }
  return buildDailyPlan({
    path: stage,
    bilingual: bilingualOf(data),
    now,
    seed: `${today}:${data.schedules.length}:${salt}`,
    course: courseOf(data),
    plan: data.plan,
    profile: data.profile,
    settings: data.settings,
    schedules: data.schedules,
    introducedToday: introducedToday(data, now),
    observedSeconds,
    minutes,
  });
}

async function begin(draft: NewSession, replaceOpen: boolean): Promise<SessionRow> {
  return startSession(draft, tabId(), new Date(), replaceOpen);
}

export async function startDaily(data: StudyData, plan: DailyPlan, replaceOpen = false): Promise<SessionRow> {
  return begin({ kind: 'daily', title: `Today, ${plan.info.budgetMinutes} minutes`, exam: false, items: plan.items, budgetMinutes: plan.info.budgetMinutes, scope: null }, replaceOpen);
}

export async function startLesson(data: StudyData, lessonId: string, replaceOpen = false): Promise<SessionRow> {
  const built = buildLessonSession({ now: new Date(), seed: `${lessonId}:${Date.now()}`, course: courseOf(data), profile: data.profile, settings: data.settings, schedules: data.schedules, lessonId });
  const lesson = data.lessonById.get(lessonId);
  return begin({ kind: built.mode === 'learn' ? 'lesson' : 'extra', title: lesson ? `Lesson: ${lesson.title}` : 'Lesson', exam: false, items: built.items, budgetMinutes: null, scope: { lessonIds: [lessonId], label: lesson?.title } }, replaceOpen);
}

export interface QuizRequest {
  mode: QuizMode;
  count: number;
  lessonIds: string[] | null;
  includeNew: boolean;
  exam: boolean;
  title: string;
  kind?: NewSession['kind'];
  partId?: string;
}

export function quizItems(data: StudyData, req: QuizRequest): SessionItem[] {
  return buildQuiz({ seed: `${req.mode}:${Date.now()}`, course: courseOf(data), schedules: data.schedules, mode: req.mode, count: req.count, lessonIds: req.lessonIds, includeNew: req.includeNew });
}

export async function startQuiz(data: StudyData, req: QuizRequest, replaceOpen = false): Promise<SessionRow> {
  const items = quizItems(data, req).map((i) => (req.exam && (i.taskType === 'flashcard' || i.taskType === 'production') ? { ...i, taskType: 'typed' as const, skill: 'recall' as const, cardId: `${i.vocabId}|recall` } : i));
  return begin({ kind: req.kind ?? (req.exam ? 'exam' : 'quiz'), title: req.title, exam: req.exam, items, budgetMinutes: null, scope: { lessonIds: req.lessonIds ?? undefined, partId: req.partId, label: req.title } }, replaceOpen);
}

export async function startRepair(data: StudyData, replaceOpen = false): Promise<SessionRow> {
  const items = buildRepair({ seed: `repair:${Date.now()}`, course: courseOf(data), schedules: data.schedules, profile: data.profile, limit: 8 });
  return begin({ kind: 'repair', title: 'Weak-word repair', exam: false, items, budgetMinutes: null, scope: null }, replaceOpen);
}

/** Early, optional practice of the cards that are due soonest. Labelled as extra, not as due. */
export async function startExtra(data: StudyData, replaceOpen = false): Promise<SessionRow> {
  const course = courseOf(data);
  const soonest = [...data.schedules]
    .filter((s) => s.skill === 'recall')
    .sort((a, b) => a.due.localeCompare(b.due))
    .slice(0, 12);
  const items = soonest
    .map((s) => {
      const v = data.vocabById.get(s.vocabId);
      return v && isVocabEligible(v) ? makeItem(course, v, 'recall', 'extra', `extra:${Date.now()}`) : null;
    })
    .filter((i): i is SessionItem => !!i);
  return begin({ kind: 'extra', title: 'Extra practice', exam: false, items, budgetMinutes: null, scope: null }, replaceOpen);
}

/** Record any milestones the data now supports. Safe to call often. */
export async function syncMilestones(data: StudyData, now: Date, path?: PathState | null) {
  const today = studyDateOf(now, data.profile.timezone);
  const access = lessonAccess(courseOf(data), data.schedules, data.profile);
  const studyDates = data.days.filter((d) => d.attempts > 0).map((d) => d.studyDate);
  return refreshMilestones({
    today,
    now,
    studyDates,
    plans: data.plans,
    introduced: data.recallByVocab.size,
    retentionCards: data.schedules.filter((s) => s.stats.milestoneAt).length,
    coveredLessons: data.lessons.filter((l) => access.get(l.id)?.covered).map((l) => ({ id: l.id, title: l.title })),
    // Only lessons that were checked: worked in steps, or made up of words introduced earlier that the placement check has since confirmed.
    readyLessons: path ? data.lessons.filter((l) => path.lessons.get(l.id)?.ready && path.lessons.get(l.id)?.steps.some((x) => x.kind === 'step' || x.placement === 'confirmed')).map((l) => ({ id: l.id, title: l.title })) : [],
    firstDelayedSuccess: data.schedules.some((s) => s.stats.delayedCorrect >= 1),
    recallAttempted: data.schedules.length > 0,
  });
}

'use client';

import { lessonAccess } from '@/domain/planner';
import { buildDailyPlan, buildLessonSession, buildQuiz, buildRepair, makeItem, type CourseData, type DailyPlan, type QuizMode } from '@/domain/planner';
import { isVocabEligible } from '@/domain/content';
import type { SessionItem, SessionRow } from '@/domain/types';
import { tabId } from '@/lib/use-live';
import { studyDateOf } from '@/lib/time';
import { refreshMilestones } from '@/services/plans';
import { startSession, type NewSession } from '@/services/study';
import { introducedToday, type StudyData } from './data';

export const courseOf = (data: StudyData): CourseData => ({ lessons: data.lessons, vocab: data.vocab, examples: data.examples, quran: data.quran });

export function dailyPlanFor(data: StudyData, now: Date, observedSeconds: number | null, minutes?: number, salt = ''): DailyPlan {
  const today = studyDateOf(now, data.profile.timezone);
  return buildDailyPlan({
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
export async function syncMilestones(data: StudyData, now: Date) {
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
    firstDelayedSuccess: data.schedules.some((s) => s.stats.delayedCorrect >= 1),
  });
}

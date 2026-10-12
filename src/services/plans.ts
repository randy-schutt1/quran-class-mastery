import { PROFILE_SETTINGS, type AnnotationRow, type MilestoneRow, type PlanRow, type ProfileRow, type SettingsRow } from '@/domain/types';
import { computeStreaks } from '@/domain/streaks';
import { newId } from '@/lib/random';
import { isValidTimeZone, studyDateOf } from '@/lib/time';
import { getDb } from '@/storage/db';
import { clampMinutes } from './bootstrap';
import { audit } from './logs';

export type PlanDraft = Pick<PlanRow, 'dailyMinutes' | 'weekdays' | 'scope' | 'classDate' | 'assignmentLessonIds' | 'newPerDay' | 'preferredTime'>;

export function validatePlan(draft: PlanDraft, today: string): string[] {
  const errors: string[] = [];
  if (!Number.isFinite(draft.dailyMinutes) || draft.dailyMinutes < 1 || draft.dailyMinutes > 120) errors.push('Daily minutes must be between 1 and 120.');
  if (draft.weekdays.length === 0) errors.push('Choose at least one study day.');
  if (draft.classDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.classDate)) errors.push('The class date is not a valid date.');
    else if (draft.classDate < today) errors.push('The class date is in the past. Clear it or choose a later date.');
  }
  if (draft.scope.mode === 'parts' && draft.scope.partIds.length === 0) errors.push('Choose at least one part, or study the whole course.');
  if (draft.scope.mode === 'lessons' && draft.scope.lessonIds.length === 0) errors.push('Choose at least one lesson, or study the whole course.');
  if (!Number.isFinite(draft.newPerDay) || draft.newPerDay < 0 || draft.newPerDay > 50) errors.push('New words per day must be between 0 and 50.');
  if (draft.preferredTime && !/^\d{2}:\d{2}$/.test(draft.preferredTime)) errors.push('The preferred time is not valid.');
  return errors;
}

/**
 * Save a new plan version. Earlier versions are kept so past days are always
 * judged against the plan that applied then. Today's goal moves to the new
 * plan only if today's goal has not already been met.
 */
export async function savePlan(draft: PlanDraft, now = new Date()): Promise<PlanRow> {
  const db = getDb();
  const plan = await db.transaction('rw', db.plans, db.days, db.profile, async () => {
    const profile = await db.profile.get('local');
    const tz = profile?.timezone ?? 'America/New_York';
    const today = studyDateOf(now, tz);
    const errors = validatePlan(draft, today);
    if (errors.length) throw new Error(errors.join(' '));
    const plans = await db.plans.toArray();
    const version = Math.max(0, ...plans.map((p) => p.version)) + 1;
    const next: PlanRow = {
      id: newId(),
      version,
      createdAt: now.toISOString(),
      effectiveDate: today,
      dailyMinutes: clampMinutes(draft.dailyMinutes),
      weekdays: [...new Set(draft.weekdays)].sort(),
      scope: draft.scope,
      classDate: draft.classDate || null,
      assignmentLessonIds: [...new Set(draft.assignmentLessonIds)],
      newPerDay: Math.round(draft.newPerDay),
      preferredTime: draft.preferredTime || null,
    };
    await db.plans.add(next);
    const day = await db.days.get(today);
    if (day && !day.goalMetAt) {
      const updated = { ...day, goalMinutes: next.dailyMinutes, planVersion: version, plannedDay: next.weekdays.includes(new Date(`${today}T12:00:00Z`).getUTCDay()) };
      if (updated.attempts > 0 && updated.activeMs + updated.teachMs >= updated.goalMinutes * 60_000) updated.goalMetAt = now.toISOString();
      await db.days.put(updated);
    }
    return next;
  });
  await audit('plan.save', `v${plan.version}`, 'ok', `${plan.dailyMinutes} min, ${plan.weekdays.length} days/week`);
  return plan;
}

/** Keep every number within what the app can work with. */
export function clampSettings(next: SettingsRow): SettingsRow {
  next.arabicScale = Math.min(1.8, Math.max(0.8, next.arabicScale));
  next.retentionTarget = Math.min(0.95, Math.max(0.8, Math.round(next.retentionTarget * 100) / 100));
  next.idleSeconds = Math.min(600, Math.max(15, Math.round(next.idleSeconds)));
  next.batchSize = Math.min(7, Math.max(3, Math.round(next.batchSize)));
  next.masteryMinDays = Math.min(10, Math.max(2, Math.round(next.masteryMinDays)));
  next.masteryMinGapDays = Math.min(60, Math.max(1, Math.round(next.masteryMinGapDays)));
  next.maxUnconfirmed = Math.min(100, Math.max(5, Math.round(next.maxUnconfirmed)));
  next.checkPassPct = Math.min(100, Math.max(50, Math.round(next.checkPassPct)));
  return next;
}

export async function saveSettings(patch: Partial<SettingsRow>, now = new Date()): Promise<SettingsRow> {
  const db = getDb();
  return db.transaction('rw', db.settings, async () => {
    const cur = await db.settings.get('local');
    if (!cur) throw new Error('Settings are not set up.');
    const next = clampSettings({ ...cur, ...patch, id: 'local' });
    // A change to a setting that travels with the profile is a new version of the settings.
    if (PROFILE_SETTINGS.some((k) => next[k] !== cur[k])) next.updatedAt = now.toISOString();
    await db.settings.put(next);
    return next;
  });
}

export async function saveProfile(patch: Partial<Pick<ProfileRow, 'timezone' | 'readingComfort' | 'enabledSkills'>>, now = new Date()): Promise<ProfileRow> {
  const db = getDb();
  if (patch.timezone && !isValidTimeZone(patch.timezone)) throw new Error('That timezone is not recognised by this browser.');
  return db.transaction('rw', db.profile, async () => {
    const cur = await db.profile.get('local');
    if (!cur) throw new Error('Profile is not set up.');
    const skills = patch.enabledSkills ? [...new Set(['recall' as const, ...patch.enabledSkills])] : cur.enabledSkills;
    const next: ProfileRow = { ...cur, ...patch, enabledSkills: skills, updatedAt: now.toISOString() };
    await db.profile.put(next);
    return next;
  });
}

/** Open a lesson ahead of its prerequisites. Recorded as a jump; grants no mastery. */
export async function unlockLesson(lessonId: string, reason: string, now = new Date()): Promise<void> {
  const db = getDb();
  await db.transaction('rw', db.profile, async () => {
    const cur = await db.profile.get('local');
    if (!cur || cur.unlocks.some((u) => u.lessonId === lessonId)) return;
    await db.profile.put({ ...cur, unlocks: [...cur.unlocks, { lessonId, at: now.toISOString(), reason }] });
  });
  await audit('lesson.jump', lessonId, 'ok', reason);
}

const emptyAnnotation = (vocabId: string): AnnotationRow => ({ vocabId, favorite: false, note: '', transliteration: '', mnemonic: '', acceptedAnswers: [], updatedAt: '' });

export async function saveAnnotation(vocabId: string, patch: Partial<Omit<AnnotationRow, 'vocabId' | 'updatedAt'>>, now = new Date()): Promise<AnnotationRow> {
  const db = getDb();
  return db.transaction('rw', db.annotations, async () => {
    const cur = (await db.annotations.get(vocabId)) ?? emptyAnnotation(vocabId);
    const next: AnnotationRow = { ...cur, ...patch, vocabId, updatedAt: now.toISOString() };
    next.note = next.note.slice(0, 2000);
    next.mnemonic = next.mnemonic.slice(0, 500);
    next.transliteration = next.transliteration.slice(0, 120);
    next.acceptedAnswers = [...new Set(next.acceptedAnswers.map((a) => a.trim()).filter(Boolean))].slice(0, 12);
    await db.annotations.put(next);
    return next;
  });
}

interface MilestoneFacts {
  today: string;
  now: Date;
  studyDates: string[];
  plans: PlanRow[];
  introduced: number;
  retentionCards: number;
  coveredLessons: { id: string; title: string }[];
  /** Lessons whose every step has passed its check. */
  readyLessons?: { id: string; title: string }[];
  firstDelayedSuccess: boolean;
  /** At least one recall answer is on record. Without it, the study so far has been reading, choosing and matching. */
  recallAttempted?: boolean;
}

/** What the first study day's milestone says: what was actually done on it. */
export function firstDayDetail(recallAttempted: boolean): string {
  return recallAttempted ? 'You completed your first recall attempt.' : 'You completed your first practice: reading new words and choosing among answers. Recalling a word without choices comes next, and is what counts toward retention.';
}

/** Record milestones that the data now supports. Ids are fixed, so each is recorded once. */
export async function refreshMilestones(f: MilestoneFacts): Promise<MilestoneRow[]> {
  const db = getDb();
  const streak = computeStreaks(f.studyDates, f.plans, f.today);
  const wanted: Omit<MilestoneRow, 'achievedAt' | 'studyDate' | 'seenAt'>[] = [];
  if (f.studyDates.length >= 1) wanted.push({ id: 'start', kind: 'start', title: 'First study day', detail: firstDayDetail(f.recallAttempted ?? f.introduced > 0) });
  for (const n of [3, 7, 14, 30, 60, 100]) if (streak.best >= n) wanted.push({ id: `streak-${n}`, kind: 'consistency', title: `${n} planned days in a row`, detail: 'Counts planned study days. Scheduled rest days do not break it.' });
  for (const n of [10, 50, 100, 250, 450]) if (f.introduced >= n) wanted.push({ id: `introduced-${n}`, kind: 'coverage', title: `${n} words started`, detail: 'Each has at least one recall answer. That is coverage only; retention is tracked separately.' });
  for (const l of f.coveredLessons) wanted.push({ id: `lesson-${l.id}`, kind: 'coverage', title: `Lesson covered: ${l.title}`, detail: 'Every available word in this lesson has at least one recall answer.' });
  for (const l of f.readyLessons ?? []) wanted.push({ id: `lesson-ready-${l.id}`, kind: 'coverage', title: `Lesson ready: ${l.title}`, detail: 'Every step of this lesson passed its check. That is being ready to go on; whether the words hold shows on later days.' });
  if (f.firstDelayedSuccess) wanted.push({ id: 'first-delayed', kind: 'retention', title: 'First delayed recall', detail: 'You recalled a word unaided at least a day after last seeing it.' });
  for (const n of [1, 10, 25, 50, 100, 200]) if (f.retentionCards >= n) wanted.push({ id: `retention-${n}`, kind: 'retention', title: n === 1 ? 'First word at the retention milestone' : `${n} words at the retention milestone`, detail: 'Unaided recall on several separate days, the latest after a long gap.' });
  if (wanted.length === 0) return [];
  return db.transaction('rw', db.milestones, async () => {
    const have = new Set((await db.milestones.toCollection().primaryKeys()) as string[]);
    const fresh = wanted.filter((m) => !have.has(m.id)).map((m) => ({ ...m, achievedAt: f.now.toISOString(), studyDate: f.today, seenAt: null }));
    if (fresh.length) await db.milestones.bulkAdd(fresh);
    return fresh;
  });
}

export async function markMilestonesSeen(ids: string[], now = new Date()): Promise<void> {
  const db = getDb();
  await db.transaction('rw', db.milestones, async () => {
    for (const id of ids) await db.milestones.update(id, { seenAt: now.toISOString() });
  });
}

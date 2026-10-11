import { DEFAULT_SETTINGS, type PlanRow, type ProfileRow, type ReadingComfort, type SettingsRow, type Skill } from '@/domain/types';
import { deviceTimeZone, isValidTimeZone, studyDateOf } from '@/lib/time';
import { newId } from '@/lib/random';
import { getDb } from '@/storage/db';
import { installBundledCourse, type BundledResult } from './content-admin';
import { audit, logError } from './logs';

// Reversible defaults: English meaning recall, 10 minutes every day, device
// timezone. Everything here can be changed later in Plan and Settings.

export const DEFAULT_DAILY_MINUTES = 10;

export function defaultProfile(now: Date, tz = deviceTimeZone()): ProfileRow {
  return { id: 'local', createdAt: now.toISOString(), locale: 'en', timezone: tz, readingComfort: 'slow', enabledSkills: ['recall', 'context'], onboardedAt: null, unlocks: [] };
}

/** Upper bound only: reviews are always planned first, and a backlog holds new words back. */
export function defaultNewPerDay(minutes: number): number {
  return Math.max(3, Math.min(20, Math.round(minutes * 0.8)));
}

export function defaultPlan(now: Date, tz: string, minutes = DEFAULT_DAILY_MINUTES): PlanRow {
  return {
    id: newId(),
    version: 1,
    createdAt: now.toISOString(),
    effectiveDate: studyDateOf(now, tz),
    dailyMinutes: minutes,
    weekdays: [0, 1, 2, 3, 4, 5, 6],
    scope: { mode: 'course', partIds: [], lessonIds: [] },
    classDate: null,
    assignmentLessonIds: [],
    newPerDay: defaultNewPerDay(minutes),
    preferredTime: null,
  };
}

/** Create the single local profile, settings and first plan if they are missing. Never resets existing data. */
export async function ensureBootstrap(now = new Date()): Promise<{ profile: ProfileRow; settings: SettingsRow; plan: PlanRow }> {
  const db = getDb();
  return db.transaction('rw', db.profile, db.settings, db.plans, async () => {
    let profile = await db.profile.get('local');
    if (!profile) {
      profile = defaultProfile(now);
      await db.profile.add(profile);
    }
    let settings = await db.settings.get('local');
    if (!settings) {
      settings = { ...DEFAULT_SETTINGS };
      await db.settings.add(settings);
    } else if (Object.keys(DEFAULT_SETTINGS).some((k) => !(k in (settings as SettingsRow)))) {
      settings = { ...DEFAULT_SETTINGS, ...settings };
      await db.settings.put(settings);
    }
    const plans = await db.plans.toArray();
    let plan = plans.sort((a, b) => b.version - a.version)[0];
    if (!plan) {
      plan = defaultPlan(now, profile.timezone);
      await db.plans.add(plan);
    }
    return { profile, settings, plan };
  });
}

export interface OnboardingChoices {
  readingComfort: ReadingComfort;
  skills: Skill[];
  dailyMinutes: number;
  timezone: string;
}

const COMFORT_DEFAULTS: Record<ReadingComfort, { arabicScale: number; batchSize: number }> = {
  new: { arabicScale: 1.2, batchSize: 3 },
  slow: { arabicScale: 1.1, batchSize: 5 },
  comfortable: { arabicScale: 1, batchSize: 7 },
};

export function clampMinutes(n: number): number {
  if (!Number.isFinite(n)) return DEFAULT_DAILY_MINUTES;
  return Math.max(1, Math.min(120, Math.round(n)));
}

export async function completeOnboarding(choices: OnboardingChoices | null, now = new Date()): Promise<void> {
  const db = getDb();
  const base = await ensureBootstrap(now);
  await db.transaction('rw', db.profile, db.settings, db.plans, async () => {
    const tz = choices && isValidTimeZone(choices.timezone) ? choices.timezone : base.profile.timezone;
    const comfort = choices?.readingComfort ?? base.profile.readingComfort;
    const skills: Skill[] = choices ? ['recall', ...choices.skills.filter((s) => s !== 'recall')] : base.profile.enabledSkills;
    // Choices made here are a version of the profile's choices; defaults that were skipped past are not, and
    // give way to whatever the profile already holds when this device opens it.
    const chosen = choices ? { updatedAt: now.toISOString() } : {};
    await db.profile.put({ ...base.profile, timezone: tz, readingComfort: comfort, enabledSkills: [...new Set(skills)], onboardedAt: now.toISOString(), ...chosen });
    if (choices) {
      await db.settings.put({ ...base.settings, ...COMFORT_DEFAULTS[comfort], ...chosen });
      const minutes = clampMinutes(choices.dailyMinutes);
      await db.plans.put({ ...base.plan, dailyMinutes: minutes, newPerDay: defaultNewPerDay(minutes), effectiveDate: studyDateOf(now, tz) });
    }
  });
  await audit('onboarding', 'profile', 'ok', choices ? 'choices saved' : 'skipped with defaults');
}

/**
 * Everything the app needs before the first screen: the local profile and,
 * when this build carries one, the built-in course. A course problem is
 * logged and never blocks the app; importing a pack by hand still works.
 */
export async function bootApp(now = new Date()): Promise<BundledResult> {
  await ensureBootstrap(now);
  try {
    return await installBundledCourse(now);
  } catch (err) {
    await logError('course.builtin', err);
    return 'none';
  }
}

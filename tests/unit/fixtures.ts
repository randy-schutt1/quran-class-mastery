// Synthetic fixtures only. No course text and no Qur'an text appears here:
// "Arabic" fields hold generated placeholder tokens, and example text is a
// Latin placeholder so it can never be mistaken for an ayah.

import { parsePack, type ParsedPack } from '@/domain/content';
import { syntheticPackJson, syntheticToken, type SyntheticOptions } from '../shared/synthetic-pack';
import { DEFAULT_SETTINGS, type PlanRow, type ProfileRow, type SettingsRow } from '@/domain/types';
import { AppDb, setDbForTest } from '@/storage/db';

export { syntheticPackJson, syntheticToken, type SyntheticOptions };

export function syntheticParsed(opts: SyntheticOptions = {}): ParsedPack {
  const r = parsePack(syntheticPackJson(opts));
  if (!r.parsed) throw new Error(`fixture invalid: ${JSON.stringify(r.issues)}`);
  return r.parsed;
}

export const TZ = 'America/New_York';

export function testProfile(over: Partial<ProfileRow> = {}): ProfileRow {
  return { id: 'local', createdAt: '2026-10-01T12:00:00.000Z', locale: 'en', timezone: TZ, readingComfort: 'comfortable', enabledSkills: ['recall'], onboardedAt: '2026-10-01T12:00:00.000Z', unlocks: [], ...over };
}

export function testSettings(over: Partial<SettingsRow> = {}): SettingsRow {
  return { ...DEFAULT_SETTINGS, ...over };
}

export function testPlan(over: Partial<PlanRow> = {}): PlanRow {
  return { id: 'plan-1', version: 1, createdAt: '2026-10-01T12:00:00.000Z', effectiveDate: '2026-10-01', dailyMinutes: 10, weekdays: [0, 1, 2, 3, 4, 5, 6], scope: { mode: 'course', partIds: [], lessonIds: [] }, classDate: null, assignmentLessonIds: [], newPerDay: 5, preferredTime: null, ...over };
}

let dbCounter = 0;

/** Fresh isolated database with profile, settings, plan and the synthetic course installed. */
export async function freshDb(opts: SyntheticOptions & { profile?: Partial<ProfileRow>; settings?: Partial<SettingsRow>; plan?: Partial<PlanRow>; noContent?: boolean } = {}): Promise<{ db: AppDb; parsed: ParsedPack }> {
  dbCounter += 1;
  const db = new AppDb(`qcm-test-${Date.now()}-${dbCounter}`);
  setDbForTest(db);
  await db.open();
  await db.profile.put(testProfile(opts.profile));
  await db.settings.put(testSettings(opts.settings));
  await db.plans.put(testPlan(opts.plan));
  const parsed = syntheticParsed(opts);
  if (!opts.noContent) {
    await db.packs.put({ ...parsed.pack, importedAt: '2026-10-01T12:00:00.000Z', activatedAt: '2026-10-01T12:00:00.000Z', fileHash: 'fixture' });
    await db.lessons.bulkPut(parsed.lessons);
    await db.vocab.bulkPut(parsed.vocabulary);
    await db.examples.bulkPut(parsed.examples);
  }
  return { db, parsed };
}

/** Noon New York time on the given date, as a Date. */
export const at = (date: string, time = '12:00:00'): Date => new Date(`${date}T${time}-04:00`);

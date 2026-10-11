import { DEFAULT_SETTINGS, PROFILE_SETTINGS, type AnnotationRow, type MilestoneRow, type ProfileRow, type ReadingComfort, type SettingsRow, type Skill } from '@/domain/types';
import { isValidTimeZone } from '@/lib/time';
import { getDb } from '@/storage/db';
import { defaultProfile } from './bootstrap';
import { clampSettings } from './plans';

// The rest of the owner's own data, as it travels with the profile.
//
// Answers, plans and decisions about translation links have their own places
// in the database. What is left is small and is the owner's too: settings, the
// choices made at set-up, lessons opened ahead, notes and favourites on words,
// and milestones. Each is one record with the time of its current version, and
// for one record the newest version stands on every device.
//
//   settings            the settings that are the same everywhere (PROFILE_SETTINGS)
//   profile             timezone, reading comfort, what to practise, set-up done
//   unlock:<lesson>     a lesson opened ahead of the ones before it
//   note:<word>         favourite, note, reminder, transliteration, accepted answers
//   milestone:<id>      when it was reached and whether it has been shown
//
// A record's version time is kept in the row itself. Settings and set-up
// choices that nobody has chosen yet have none, never replace what the profile
// holds, and are sent only when the profile holds nothing for them.
//
// What this device knows the database to hold is kept beside them (docSent:
// rows in meta), so a record is sent when its version here is not that one.

export interface ProfileDoc {
  id: string;
  updatedAt: string;
  body: Record<string, unknown>;
}

const SENT_PREFIX = 'docSent:';
const COMFORTS: ReadingComfort[] = ['new', 'slow', 'comfortable'];
const SKILLS: Skill[] = ['recall', 'produce', 'context'];
const MILESTONE_KINDS: MilestoneRow['kind'][] = ['consistency', 'coverage', 'retention', 'start'];

const at = (iso: string): number => Date.parse(iso);
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');

function settingsBody(row: SettingsRow): Record<string, unknown> {
  return Object.fromEntries(PROFILE_SETTINGS.map((k) => [k, row[k]]));
}

/** A milestone's version is its latest moment: reached, shown, or put together from two devices' versions. */
function milestoneStamp(m: MilestoneRow): string {
  return [m.achievedAt, m.seenAt, m.updatedAt].filter((t): t is string => typeof t === 'string' && Number.isFinite(at(t))).reduce((latest, t) => (at(t) > at(latest) ? t : latest), m.achievedAt);
}

function docsOf(settings: SettingsRow | undefined, profile: ProfileRow | undefined, notes: AnnotationRow[], milestones: MilestoneRow[]): ProfileDoc[] {
  const docs: ProfileDoc[] = [];
  if (settings?.updatedAt) docs.push({ id: 'settings', updatedAt: settings.updatedAt, body: settingsBody(settings) });
  if (profile?.updatedAt) docs.push({ id: 'profile', updatedAt: profile.updatedAt, body: { timezone: profile.timezone, readingComfort: profile.readingComfort, enabledSkills: profile.enabledSkills, onboardedAt: profile.onboardedAt } });
  for (const u of profile?.unlocks ?? []) docs.push({ id: `unlock:${u.lessonId}`, updatedAt: u.at, body: { lessonId: u.lessonId, at: u.at, reason: u.reason } });
  for (const n of notes) {
    if (!n.updatedAt) continue;
    docs.push({ id: `note:${n.vocabId}`, updatedAt: n.updatedAt, body: { favorite: n.favorite, note: n.note, transliteration: n.transliteration, mnemonic: n.mnemonic, acceptedAnswers: n.acceptedAnswers } });
  }
  for (const m of milestones) docs.push({ id: `milestone:${m.id}`, updatedAt: milestoneStamp(m), body: { ...m } });
  return docs.filter((d) => Number.isFinite(at(d.updatedAt)));
}

/** Every record on this device that travels with the profile, with the time of its version here. */
export async function localDocs(): Promise<ProfileDoc[]> {
  const db = getDb();
  const [settings, profile, notes, milestones] = await Promise.all([db.settings.get('local'), db.profile.get('local'), db.annotations.toArray(), db.milestones.toArray()]);
  return docsOf(settings, profile, notes, milestones);
}

async function sentVersions(): Promise<Map<string, string>> {
  const rows = await getDb().meta.where('key').startsWith(SENT_PREFIX).toArray();
  return new Map(rows.map((r) => [r.key.slice(SENT_PREFIX.length), r.value as string]));
}

/** Records whose version here is not the one the database is known to hold. */
export async function unsentDocs(): Promise<ProfileDoc[]> {
  const [mine, sent] = await Promise.all([localDocs(), sentVersions()]);
  return mine.filter((d) => sent.get(d.id) !== d.updatedAt);
}

/** The database holds these versions, or newer ones: it confirmed an upload of them, or they were compared with what was read back. */
export async function markDocsSent(docs: Pick<ProfileDoc, 'id' | 'updatedAt'>[]): Promise<void> {
  if (docs.length > 0) await getDb().meta.bulkPut(docs.map((d) => ({ key: `${SENT_PREFIX}${d.id}`, value: d.updatedAt })));
}

/** Forget what the database was known to hold: when this device opens the profile afresh, leaves it, or restores a backup. */
export async function forgetDocsSent(): Promise<void> {
  const db = getDb();
  await db.meta.bulkDelete(await db.meta.where('key').startsWith(SENT_PREFIX).primaryKeys());
}

/** Whether these set-up choices are anything other than what a device starts with. */
function choicesWereMade(profile: ProfileRow): boolean {
  const start = defaultProfile(new Date());
  return profile.readingComfort !== start.readingComfort || profile.timezone !== start.timezone || [...profile.enabledSkills].sort().join() !== [...start.enabledSkills].sort().join();
}

/**
 * Settings and set-up choices made before versions were kept have no version
 * time. Where the profile holds nothing for them, give them an old one so that
 * they are sent, and so that any change made since on another device stands.
 * Settings and choices still at their defaults are left alone. They are not a
 * version of anything, and sent from a new device they would reach the profile
 * first and then replace real choices on a device that had not synced yet.
 */
export async function stampUnversioned(): Promise<void> {
  const db = getDb();
  await db.transaction('rw', db.settings, db.profile, db.meta, async () => {
    const [settings, profile, sent] = await Promise.all([db.settings.get('local'), db.profile.get('local'), sentVersions()]);
    if (!profile?.onboardedAt) return;
    if (!profile.updatedAt && !sent.has('profile') && choicesWereMade(profile)) await db.profile.put({ ...profile, updatedAt: profile.onboardedAt });
    if (settings && !settings.updatedAt && !sent.has('settings') && PROFILE_SETTINGS.some((k) => settings[k] !== DEFAULT_SETTINGS[k])) await db.settings.put({ ...settings, updatedAt: profile.onboardedAt });
  });
}

function settingsFrom(body: Record<string, unknown>, current: SettingsRow, updatedAt: string): SettingsRow {
  const next: Record<string, unknown> = { ...current };
  for (const k of PROFILE_SETTINGS) {
    const value = body[k];
    // Taken only when it is the kind of value the setting holds. A newer app may send a choice this copy does not know.
    if (typeof value !== typeof DEFAULT_SETTINGS[k]) continue;
    if (typeof value === 'number' && !Number.isFinite(value)) continue;
    next[k] = value;
  }
  const row = next as unknown as SettingsRow;
  if (!['system', 'light', 'dark'].includes(row.theme)) row.theme = current.theme;
  if (!['full', 'hide-on-prompts'].includes(row.diacritics)) row.diacritics = current.diacritics;
  if (!['standard', 'thorough'].includes(row.pathDepth)) row.pathDepth = current.pathDepth;
  if (!['select', 'tiles', 'keyboard'].includes(row.arabicInput)) row.arabicInput = current.arabicInput;
  if (!['typed', 'self'].includes(row.recallInput)) row.recallInput = current.recallInput;
  return clampSettings({ ...row, id: 'local', updatedAt });
}

function profileFrom(body: Record<string, unknown>, current: ProfileRow, updatedAt: string): ProfileRow {
  const skills = Array.isArray(body.enabledSkills) ? (body.enabledSkills.filter((s) => SKILLS.includes(s as Skill)) as Skill[]) : current.enabledSkills;
  return {
    ...current,
    timezone: typeof body.timezone === 'string' && isValidTimeZone(body.timezone) ? body.timezone : current.timezone,
    readingComfort: COMFORTS.includes(body.readingComfort as ReadingComfort) ? (body.readingComfort as ReadingComfort) : current.readingComfort,
    enabledSkills: [...new Set<Skill>(['recall', ...skills])],
    // Set-up done anywhere is done here: a device that opens the profile is not asked again.
    onboardedAt: typeof body.onboardedAt === 'string' ? (current.onboardedAt ?? body.onboardedAt) : current.onboardedAt,
    updatedAt,
  };
}

function milestoneFrom(body: Record<string, unknown>, id: string): MilestoneRow | null {
  if (body.id !== id || !MILESTONE_KINDS.includes(body.kind as MilestoneRow['kind'])) return null;
  if (typeof body.achievedAt !== 'string' || !Number.isFinite(at(body.achievedAt)) || typeof body.studyDate !== 'string') return null;
  return { id, kind: body.kind as MilestoneRow['kind'], title: text(body.title, 200), detail: text(body.detail, 400), achievedAt: body.achievedAt, studyDate: body.studyDate, seenAt: typeof body.seenAt === 'string' ? body.seenAt : null };
}

/**
 * Take versions read from the database. For one record the newer version
 * stands; a version here that is newer is left alone, to be sent. Returns how
 * many records changed on this device.
 */
export async function applyDocs(remote: ProfileDoc[]): Promise<number> {
  if (remote.length === 0) return 0;
  const db = getDb();
  return db.transaction('rw', [db.settings, db.profile, db.annotations, db.milestones, db.meta], async () => {
    let changed = 0;
    for (const doc of remote) {
      const theirs = at(doc.updatedAt);
      if (!Number.isFinite(theirs) || !doc.body || typeof doc.body !== 'object') continue;
      if (doc.id === 'settings') {
        const mine = await db.settings.get('local');
        if (!mine || (mine.updatedAt && at(mine.updatedAt) >= theirs)) continue;
        await db.settings.put(settingsFrom(doc.body, mine, doc.updatedAt));
        changed += 1;
      } else if (doc.id === 'profile') {
        const mine = await db.profile.get('local');
        if (!mine || (mine.updatedAt && at(mine.updatedAt) >= theirs)) continue;
        await db.profile.put(profileFrom(doc.body, mine, doc.updatedAt));
        changed += 1;
      } else if (doc.id.startsWith('unlock:')) {
        const lessonId = doc.id.slice('unlock:'.length);
        const mine = await db.profile.get('local');
        if (!mine || !lessonId || mine.unlocks.some((u) => u.lessonId === lessonId)) continue;
        await db.profile.put({ ...mine, unlocks: [...mine.unlocks, { lessonId, at: doc.updatedAt, reason: text(doc.body.reason, 300) }] });
        changed += 1;
      } else if (doc.id.startsWith('note:')) {
        const vocabId = doc.id.slice('note:'.length);
        const mine = await db.annotations.get(vocabId);
        if (!vocabId || (mine?.updatedAt && at(mine.updatedAt) >= theirs)) continue;
        const answers = Array.isArray(doc.body.acceptedAnswers) ? doc.body.acceptedAnswers.filter((a): a is string => typeof a === 'string').slice(0, 12) : [];
        await db.annotations.put({ vocabId, favorite: doc.body.favorite === true, note: text(doc.body.note, 2000), transliteration: text(doc.body.transliteration, 120), mnemonic: text(doc.body.mnemonic, 500), acceptedAnswers: answers, updatedAt: doc.updatedAt });
        changed += 1;
      } else if (doc.id.startsWith('milestone:')) {
        const theirsRow = milestoneFrom(doc.body, doc.id.slice('milestone:'.length));
        if (!theirsRow) continue;
        const mine = await db.milestones.get(theirsRow.id);
        // Reached when it was first reached anywhere, and shown once it has been shown anywhere.
        const first = !mine || at(theirsRow.achievedAt) < at(mine.achievedAt) ? theirsRow : mine;
        const merged: MilestoneRow = { ...first, seenAt: mine?.seenAt ?? theirsRow.seenAt };
        const asTheirs = merged.achievedAt === theirsRow.achievedAt && merged.seenAt === theirsRow.seenAt;
        // Where the two versions differed, the result is newer than both and is sent on, so every device ends the same.
        merged.updatedAt = asTheirs ? doc.updatedAt : new Date(Math.max(mine ? at(milestoneStamp(mine)) : 0, theirs + 1)).toISOString();
        if (mine && mine.achievedAt === merged.achievedAt && mine.seenAt === merged.seenAt && mine.updatedAt === merged.updatedAt) continue;
        await db.milestones.put(merged);
        if (!mine || mine.achievedAt !== merged.achievedAt || mine.seenAt !== merged.seenAt) changed += 1;
      }
    }
    // What was just read is in the database. A version here that is no newer needs no sending.
    const mine = new Map(docsOf(await db.settings.get('local'), await db.profile.get('local'), await db.annotations.toArray(), await db.milestones.toArray()).map((d) => [d.id, d.updatedAt]));
    const settled = remote.filter((d) => mine.has(d.id) && at(mine.get(d.id) as string) <= at(d.updatedAt)).map((d) => ({ id: d.id, updatedAt: mine.get(d.id) as string }));
    await db.meta.bulkPut(settled.map((d) => ({ key: `${SENT_PREFIX}${d.id}`, value: d.updatedAt })));
    return changed;
  });
}

/** Changes whenever a record that travels is added or changed here. For starting a sync soon after. */
export async function docsFingerprint(): Promise<string> {
  const docs = await localDocs();
  return `${docs.length}:${docs.reduce((latest, d) => (d.updatedAt > latest ? d.updatedAt : latest), '')}`;
}

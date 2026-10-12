import Dexie from 'dexie';
import { beforeEach, describe, expect, it } from 'vitest';
import { diffPack, isExampleEligible, parsePack, summarizePack } from '@/domain/content';
import { buildPath } from '@/domain/path';
import { buildProgressReport, delayedRecall, recognitionAccuracy } from '@/domain/reports';
import type { EventRow, SessionItem, SessionRow } from '@/domain/types';
import { foldForSearch } from '@/lib/arabic';
import { buildBackup, exportBackup, inspectBackup, listSnapshots, rebuildProjections, resetData, restoreBackup, restoreSnapshot } from '@/services/backup';
import { completeOnboarding, ensureBootstrap } from '@/services/bootstrap';
import { activatePack, editVocab, previewImport, setContentStatus } from '@/services/content-admin';
import { addLibraryFile, openLibraryBlob } from '@/services/library';
import { refreshMilestones, saveAnnotation } from '@/services/plans';
import { policyOf, startSession, submitAnswer } from '@/services/study';
import { AppDb, openV1ForTest, SCHEMA_VERSION, setDbForTest } from '@/storage/db';
import { at, freshDb, syntheticPackJson, syntheticToken, testPlan, testSettings, TZ } from './fixtures';

let db: AppDb;

async function study(dates: string[], perDay = 4): Promise<void> {
  const vocab = await db.vocab.orderBy('courseOrder').toArray();
  for (const [n, date] of dates.entries()) {
    const items: SessionItem[] = vocab.slice(0, perDay).map((v, i) => ({ key: `k${i}`, cardId: `${v.id}|recall`, vocabId: v.id, skill: 'recall', taskType: 'flashcard', reason: 'due', state: 'pending' }));
    let s: SessionRow = await startSession({ kind: 'daily', title: 'T', exam: false, items, budgetMinutes: 10, scope: null }, 'tab', at(date));
    for (let i = 0; i < perDay; i += 1) {
      const now = at(date, `12:0${i + 1}:00`);
      const miss = n === 1 && i === 0;
      s = (await submitAnswer({ commandId: `c-${date}-${i}`, sessionId: s.id, itemKey: s.items[s.position].key, expectedRevision: s.revision, tabId: 'tab', now, startedAt: new Date(now.getTime() - 9000), activeMs: 9000, outcome: miss ? 'incorrect' : 'correct', hintCount: 0, revealed: false, selfRating: 'good' })).session;
    }
    while (s.status === 'active') {
      const now = at(date, '12:30:00');
      s = (await submitAnswer({ commandId: `c-${date}-r${s.position}`, sessionId: s.id, itemKey: s.items[s.position].key, expectedRevision: s.revision, tabId: 'tab', now, startedAt: new Date(now.getTime() - 5000), activeMs: 5000, outcome: 'correct', hintCount: 0, revealed: false, selfRating: 'good' })).session;
    }
  }
}

async function dump() {
  const sort = <T,>(rows: T[], key: keyof T) => [...rows].sort((a, b) => String(a[key]).localeCompare(String(b[key])));
  return {
    events: sort(await db.events.toArray(), 'id'),
    schedules: sort(await db.schedules.toArray(), 'cardId'),
    days: sort(await db.days.toArray(), 'studyDate'),
    plans: sort(await db.plans.toArray(), 'id'),
    annotations: sort(await db.annotations.toArray(), 'vocabId'),
    profile: await db.profile.toArray(),
    settings: await db.settings.toArray(),
  };
}

beforeEach(async () => {
  ({ db } = await freshDb({ lessons: 3, wordsPerLesson: 6, withExamples: true }));
});

describe('backup and restore', () => {
  it('restores exactly the same learning records into an empty profile', async () => {
    await study(['2026-10-01', '2026-10-03', '2026-10-12']);
    const firstWord = (await db.vocab.orderBy('courseOrder').first())!.id;
    await saveAnnotation(firstWord, { favorite: true, note: 'my note' }, at('2026-10-12'));
    const before = await dump();
    const { text, envelope, fileName } = await exportBackup({ content: false, library: false }, at('2026-10-12', '13:00:00'));
    expect(fileName).toBe('quran-class-mastery-progress-2026-10-12.json');
    expect(envelope.includes).toEqual({ progress: true, content: false, library: false });
    expect(text).not.toContain(syntheticToken(0));

    await resetData({ progress: true, content: false, library: false }, at('2026-10-12', '13:05:00'));
    expect(await db.events.count()).toBe(0);
    expect(await db.profile.count()).toBe(0);

    const inspection = await inspectBackup(text);
    expect(inspection.ok).toBe(true);
    expect(inspection.contentAction).toBe('matches-installed');
    expect(inspection.counts?.events).toBe(before.events.length);
    await restoreBackup(inspection, 'replace', at('2026-10-12', '13:10:00'));
    expect(await dump()).toEqual(before);
  });

  it('an older backup, from before lessons were worked in steps, restores with nothing locked and a placement check on offer', async () => {
    // Four words answered the old way: none of these answers names a step.
    await study(['2026-10-01', '2026-10-03']);
    expect((await db.events.toArray()).every((e) => !e.unitId)).toBe(true);
    const { text } = await exportBackup({ content: false, library: false }, at('2026-10-03', '13:00:00'));
    await resetData({ progress: true, content: false, library: false }, at('2026-10-03', '13:05:00'));
    await restoreBackup(await inspectBackup(text), 'replace', at('2026-10-03', '13:10:00'));

    const [lessons, vocab, events, schedules, profile, settings, plans] = await Promise.all([db.lessons.orderBy('order').toArray(), db.vocab.orderBy('courseOrder').toArray(), db.events.toArray(), db.schedules.toArray(), db.profile.get('local'), db.settings.get('local'), db.plans.toArray()]);
    const path = buildPath({ lessons, vocab, events, schedules, profile: profile!, settings: settings!, plan: plans.sort((a, b) => b.version - a.version)[0], now: at('2026-10-10') });
    const first = path.lessons.get(lessons[0].id)!;
    // The restored words are one group, introduced earlier: not taught again, locking nothing, readiness unknown.
    expect(first.steps.map((x) => [x.kind, x.words.length, x.ready, x.placement])).toEqual([['earlier', 4, true, 'unknown'], ['step', 2, false, null]]);
    expect(first.unlocked).toBe(true);
    expect(path.placementsWaiting).toEqual([lessons[0].id]);
    // Going on means the two words of the lesson not yet introduced, as a step.
    expect(path.current?.step.words).toEqual(vocab.slice(4, 6).map((v) => v.id));
  });

  it('can carry the course and library files inside the backup', async () => {
    await study(['2026-10-01']);
    const pdf = new Blob([new TextEncoder().encode('%PDF-1.4 synthetic test file')], { type: 'application/pdf' });
    const added = await addLibraryFile(pdf, 'synthetic.pdf', (await db.packs.toArray())[0].sources, at('2026-10-01'));
    expect(added.ok).toBe(true);
    expect(added.file?.sourceId).toBe('synthetic-source');
    const { text } = await exportBackup({ content: true, library: true }, at('2026-10-02'));
    await resetData({ progress: true, content: true, library: true }, at('2026-10-02'));
    expect(await db.vocab.count()).toBe(0);
    const inspection = await inspectBackup(text);
    expect(inspection.contentAction).toBe('restored-from-backup');
    await restoreBackup(inspection, 'replace', at('2026-10-02'));
    expect(await db.vocab.count()).toBe(18);
    expect(await db.libraryFiles.count()).toBe(1);
    const file = (await db.libraryFiles.toArray())[0];
    const restored = await openLibraryBlob(file.id);
    expect(restored?.type).toBe('application/pdf');
    expect(new TextDecoder().decode(await restored!.arrayBuffer())).toBe('%PDF-1.4 synthetic test file');
  });

  it('refuses damaged, altered, foreign and newer files and leaves current data untouched', async () => {
    await study(['2026-10-01']);
    const before = await dump();
    const { text } = await exportBackup({ content: false, library: false }, at('2026-10-02'));

    const cases: [string, RegExp][] = [
      [text.slice(0, text.length - 40), /not valid JSON/],
      ['{"hello":1}', /not a Quran Class Mastery backup/],
      [JSON.stringify(syntheticPackJson()), /not a Quran Class Mastery backup/],
      [text.replace('"outcome":"correct"', '"outcome":"incorrect"'), /checksum does not match/],
      [JSON.stringify({ ...JSON.parse(text), schemaVersion: 99 }), /format version 99/],
      [JSON.stringify({ ...JSON.parse(text), dbSchemaVersion: 99 }), /newer version of the app/],
    ];
    for (const [bad, message] of cases) {
      const r = await inspectBackup(bad);
      expect(r.ok).toBe(false);
      expect(r.errors.join(' ')).toMatch(message);
      await expect(restoreBackup(r, 'replace')).rejects.toThrow(/did not pass validation/);
    }
    expect(await dump()).toEqual(before);
  });

  it('keeps the original data when a restore fails half-way', async () => {
    await study(['2026-10-01', '2026-10-03']);
    const { text } = await exportBackup({ content: false, library: false }, at('2026-10-04'));
    await study(['2026-10-05']);
    const before = await dump();
    const inspection = await inspectBackup(text);
    const original = db.schedules.bulkPut.bind(db.schedules);
    db.schedules.bulkPut = (() => {
      const e = new Error('Quota exceeded');
      e.name = 'QuotaExceededError';
      return Promise.reject(e);
    }) as unknown as typeof db.schedules.bulkPut;
    await expect(restoreBackup(inspection, 'replace', at('2026-10-06'))).rejects.toThrow();
    db.schedules.bulkPut = original;
    expect(await dump()).toEqual(before);
    // The pre-restore snapshot exists and can bring the data back on demand.
    const snaps = await listSnapshots();
    expect(snaps[0].reason).toMatch(/Before replace restore/);
    expect(snaps[0].events).toBe(before.events.length);
  });

  it('merges two histories without duplicating events, schedule steps, day credit or XP', async () => {
    await study(['2026-10-01', '2026-10-03']);
    const { text } = await exportBackup({ content: false, library: false }, at('2026-10-04'));
    await study(['2026-10-05']);
    const before = await dump();
    const inspection = await inspectBackup(text);
    await restoreBackup(inspection, 'merge', at('2026-10-06'));
    await restoreBackup(await inspectBackup(text), 'merge', at('2026-10-06'));
    const after = await dump();
    expect(after.events).toEqual(before.events);
    expect(after.schedules).toEqual(before.schedules);
    expect(after.days).toEqual(before.days);
  });

  it('undoes a reset from the automatic snapshot', async () => {
    await study(['2026-10-01']);
    const before = await dump();
    const { snapshotId } = await resetData({ progress: true, content: false, library: false }, at('2026-10-02'));
    expect(await db.events.count()).toBe(0);
    await restoreSnapshot(snapshotId as number, at('2026-10-02'));
    expect(await dump()).toEqual(before);
  });

  it('exports a valid backup from an empty profile', async () => {
    const empty = await freshDb({ noContent: true });
    db = empty.db;
    const envelope = await buildBackup({ content: false, library: false }, at('2026-10-01'));
    const r = await inspectBackup(JSON.stringify(envelope));
    expect(r.ok).toBe(true);
    expect(r.counts?.events).toBe(0);
  });

  it('rebuilds schedules and day totals from events to the same values', async () => {
    await study(['2026-10-01', '2026-10-03', '2026-10-12']);
    const before = await dump();
    await db.schedules.clear();
    await db.days.toCollection().modify({ activeMs: 0, attempts: 0 });
    const r = await rebuildProjections();
    expect(r.schedules).toBe(before.schedules.length);
    const after = await dump();
    expect(after.schedules).toEqual(before.schedules);
    expect(after.days).toEqual(before.days);
  });
});

describe('schema migration', () => {
  it('upgrades a version 1 database in place and keeps every record', async () => {
    const name = `qcm-migrate-${Date.now()}`;
    const v1 = openV1ForTest(name);
    await v1.open();
    const legacyEvent = { id: 'e1', commandId: 'c1', cardId: 'w1|recall', vocabId: 'w1', sessionId: 's1', studyDate: '2026-09-01', happenedAt: '2026-09-01T16:00:00.000Z', skill: 'recall', taskType: 'flashcard', outcome: 'correct', rating: 'good', scored: true, unaided: true, activeMs: 4000 };
    await v1.table('events').add(legacyEvent);
    await v1.table('schedules').add({ cardId: 'w1|recall', vocabId: 'w1', skill: 'recall', due: '2026-09-03T16:00:00.000Z' });
    await v1.table('profile').add({ id: 'local', timezone: TZ });
    expect(v1.verno).toBe(1);
    v1.close();

    const upgraded = new AppDb(name);
    await upgraded.open();
    expect(upgraded.verno).toBe(SCHEMA_VERSION);
    expect(await upgraded.syncedEvents.count()).toBe(0);
    const e = (await upgraded.events.get('e1')) as EventRow;
    expect(e.commandId).toBe('c1');
    expect(e.repeatInSession).toBe(false);
    expect(e.afterTeach).toBe(false);
    expect(e.exam).toBe(false);
    expect(await upgraded.schedules.count()).toBe(1);
    expect((await upgraded.meta.get('migratedFrom'))?.value).toBe(1);
    // The new compound index is usable.
    expect(await upgraded.events.where('[cardId+happenedAt]').between(['w1|recall', Dexie.minKey], ['w1|recall', Dexie.maxKey]).count()).toBe(1);
    upgraded.close();
  });

  it('never resets data on a second launch', async () => {
    await study(['2026-10-01']);
    const events = await db.events.count();
    const boot = await ensureBootstrap(at('2026-10-02'));
    expect(boot.profile.onboardedAt).toBeTruthy();
    expect(await db.events.count()).toBe(events);
    expect(await db.plans.count()).toBe(1);
  });

  it('applies onboarding choices, and skipping keeps documented defaults', async () => {
    const d = new AppDb(`qcm-onboard-${Date.now()}`);
    setDbForTest(d);
    await d.open();
    await completeOnboarding(null, at('2026-10-09'));
    expect((await d.plans.toArray())[0].dailyMinutes).toBe(10);
    expect((await d.profile.get('local'))?.enabledSkills).toEqual(['recall', 'context']);
    await completeOnboarding({ readingComfort: 'new', skills: ['produce'], dailyMinutes: 5, timezone: 'Europe/London' }, at('2026-10-09'));
    const profile = await d.profile.get('local');
    expect(profile?.timezone).toBe('Europe/London');
    expect(profile?.enabledSkills).toEqual(['recall', 'produce']);
    expect((await d.plans.toArray())[0].dailyMinutes).toBe(5);
    expect((await d.settings.get('local'))?.batchSize).toBe(3);
  });
});

describe('course packs', () => {
  it('validates structure and reports problems without throwing', () => {
    expect(parsePack('nope').ok).toBe(false);
    expect(parsePack({ schemaVersion: 7 }).issues[0].message).toMatch(/Unsupported pack schemaVersion/);
    const broken = syntheticPackJson() as { vocabulary: { id: string; lessonId: string }[]; examples: { segments: { text: string }[] }[] };
    broken.vocabulary[1].id = broken.vocabulary[0].id;
    broken.vocabulary[2].lessonId = 'missing-lesson';
    const r = parsePack(broken);
    expect(r.ok).toBe(false);
    expect(r.issues.map((i) => i.code)).toEqual(expect.arrayContaining(['duplicate-id', 'missing-lesson']));
  });

  it('keeps inherited "verified" flags as claims: legacy examples stay out of practice', () => {
    const legacy = {
      schemaVersion: 1,
      id: 'legacy',
      title: 'Legacy',
      createdAt: '2026-05-30T00:00:00.000Z',
      lessons: [{ id: 'l1', partId: 'p1', order: 0, title: 'L1', sourcePages: [3], vocabularyItemIds: ['v1'], prerequisiteLessonIds: [] }],
      vocabularyItems: [{ id: 'v1', lessonId: 'l1', arabic: syntheticToken(1), englishMeanings: ['one'], category: 'c', exampleAyahIds: ['x1'], source: { sourceFile: 'f.pdf', sourcePage: 3, sourceLabel: 'List' }, verified: true }],
      quranExamples: [{ id: 'x1', surahNumber: 1, ayahNumber: 1, arabicText: `PLACEHOLDER ${syntheticToken(1)}`, highlightedSegments: [{ text: syntheticToken(1), vocabularyItemId: 'v1' }], source: { sourceFile: 'f' }, verified: true }],
    };
    const r = parsePack(legacy);
    expect(r.ok).toBe(true);
    expect(r.parsed?.vocabulary[0].inheritedVerified).toBe(true);
    expect(r.parsed?.vocabulary[0].status).toBe('source-provided');
    expect(r.parsed?.vocabulary[0].evidence).toEqual([]);
    expect(isExampleEligible(r.parsed!.examples[0])).toBe(false);
    expect(r.summary?.examples).toMatchObject({ total: 1, eligible: 0, quarantined: 1 });
    expect(r.summary?.wordsWithContext).toBe(0);
    expect(r.issues.some((i) => i.code === 'legacy-pack')).toBe(true);
  });

  it('counts available and quarantined content per part and shows course slots missing from the pack', () => {
    const json = syntheticPackJson({ withExamples: true }) as { vocabulary: { status: string }[]; outline: { slots: unknown[] }[] };
    json.vocabulary[0].status = 'needs-review';
    json.vocabulary[7].status = 'rejected';
    json.outline[0].slots.push({ slotId: 'syn-missing', kind: 'reference', lessonId: null, status: 'not-in-pack', title: 'Addendum' });
    const r = parsePack(json);
    expect(r.ok).toBe(true);
    expect(r.summary?.vocabulary).toMatchObject({ total: 18, eligible: 16, quarantined: 2 });
    expect(r.summary?.lessons).toBe(3);
    expect(r.summary?.outlineSlots).toBe(4);
    expect(r.summary?.slotsNotInPack).toEqual(['syn-missing']);
    expect(r.summary?.byPart[0]).toMatchObject({ vocabulary: 12, eligible: 10, quarantined: 2 });
    // The quarantined word's example can no longer be used to test it.
    expect(r.summary?.wordsWithContext).toBe(8);
    expect(summarizePack(r.parsed!).segments).toEqual({ total: 9, usable: 8 });
  });

  it('previews an import, rejects bad files without changes and activates atomically', async () => {
    const before = await db.vocab.count();
    expect((await previewImport('{not json')).issues[0].message).toMatch(/not valid JSON/);
    const dup = syntheticPackJson() as { vocabulary: { id: string }[] };
    dup.vocabulary[1].id = dup.vocabulary[0].id;
    const bad = await previewImport(JSON.stringify(dup));
    expect(bad.ok).toBe(false);
    await expect(activatePack(bad)).rejects.toThrow(/did not pass validation/);
    expect(await db.vocab.count()).toBe(before);
  });

  it('re-importing a changed pack versions the changed word, retires removed ones and keeps review history', async () => {
    await study(['2026-10-01']);
    const events = await db.events.toArray();
    const next = syntheticPackJson({ lessons: 3, wordsPerLesson: 6, withExamples: true, version: 'test-2' }) as { vocabulary: { id: string; meanings: string[] }[]; lessons: { vocabularyIds: string[] }[] };
    const changedId = next.vocabulary[0].id;
    next.vocabulary[0].meanings = ['corrected meaning'];
    const removed = next.vocabulary.pop()!;
    next.lessons[2].vocabularyIds = next.lessons[2].vocabularyIds.filter((id) => id !== removed.id);
    const preview = await previewImport(JSON.stringify(next));
    expect(preview.ok).toBe(true);
    expect(preview.diff?.vocabulary.changed).toEqual([changedId]);
    expect(preview.diff?.vocabulary.removed).toEqual([removed.id]);
    expect(preview.diff?.vocabulary.unchanged).toBe(16);
    await activatePack(preview, at('2026-10-02'));

    const changed = await db.vocab.get(changedId);
    expect(changed?.rev).toBe(2);
    expect(changed?.meanings).toEqual(['corrected meaning']);
    const history = await db.contentHistory.where('[entityType+entityId]').equals(['vocab', changedId]).toArray();
    expect((history[0].snapshot as { meanings: string[] }).meanings).toEqual(['meaning 0']);
    expect((await db.vocab.get(removed.id))?.retired).toBe(true);
    // Learning records are untouched and still point at real rows.
    expect(await db.events.toArray()).toEqual(events);
    expect(events.find((e) => e.vocabId === changedId)?.contentRev).toBe(1);
    expect(await db.schedules.count()).toBe(4);
    expect((await db.packs.toArray()).map((p) => p.version)).toEqual(['test-2']);
  });

  it('owner edits and decisions are versioned with a reason and evidence', async () => {
    const v = (await db.vocab.orderBy('courseOrder').first())!;
    await expect(editVocab(v.id, { meanings: ['x'] }, '  ')).rejects.toThrow(/why the entry is changing/);
    const edited = await editVocab(v.id, { meanings: ['fixed'] }, 'Typo against page 12', at('2026-10-02'));
    expect(edited.rev).toBe(2);
    expect(edited.evidence.at(-1)).toMatchObject({ checkedBy: 'owner', scope: 'edit' });
    await setContentStatus('vocab', v.id, 'source-checked', 'Compared with workbook page 12 by eye', at('2026-10-03'));
    const row = await db.vocab.get(v.id);
    expect(row?.status).toBe('source-checked');
    expect(row?.evidence.at(-1)).toMatchObject({ checkedBy: 'owner', outcome: 'source-checked' });
    expect(await db.contentHistory.where('[entityType+entityId]').equals(['vocab', v.id]).count()).toBe(2);
    await setContentStatus('vocab', v.id, 'rejected', 'Not in my edition', at('2026-10-04'));
    const diff = diffPack({ lessons: await db.lessons.toArray(), vocabulary: await db.vocab.toArray(), examples: await db.examples.toArray() }, parsePack(syntheticPackJson({ withExamples: true })).parsed!);
    expect(diff.vocabulary.changed).toEqual([v.id]);
  });

  it('rejects corrupt, empty and non-PDF library files without touching the library', async () => {
    const sources = (await db.packs.toArray())[0].sources;
    expect((await addLibraryFile(new Blob([]), 'empty.pdf', sources)).message).toMatch(/is empty/);
    expect((await addLibraryFile(new Blob(['hello']), 'notes.txt', sources)).message).toMatch(/not a PDF/);
    expect((await addLibraryFile(new Blob(['garbage bytes']), 'broken.pdf', sources)).message).toMatch(/does not look like a readable PDF/);
    expect(await db.libraryFiles.count()).toBe(0);
    const ok = await addLibraryFile(new Blob(['%PDF-1.7 x']), 'ref <1>.pdf', sources);
    expect(ok.file?.name).toBe('ref 1 .pdf');
    expect((await addLibraryFile(new Blob(['%PDF-1.7 x']), 'again.pdf', sources)).duplicate).toBe(true);
    expect(await db.libraryFiles.count()).toBe(1);
  });
});

describe('progress report', () => {
  it('separates introduced, delayed-tested and stable, with real denominators', async () => {
    await study(['2026-10-01', '2026-10-03', '2026-10-12']);
    const [vocab, schedules, events, days, plans, sessions, settings] = await Promise.all([db.vocab.toArray(), db.schedules.toArray(), db.events.toArray(), db.days.toArray(), db.plans.toArray(), db.sessions.toArray(), db.settings.get('local')]);
    const report = buildProgressReport({ now: at('2026-10-12', '14:00:00'), tz: TZ, policy: policyOf(settings!), vocab, schedules, events, days, plans, sessions });
    expect(report.coverage).toEqual({ eligible: 18, met: 4, recallStarted: 4, quarantined: 0, total: 18 });
    // Day 1 is the first exposure (no delay). Day 2 and 3 are delayed attempts: 8 in all, one missed.
    // They were flashcards, which the learner marks: reported as self-marked, never as checked by the app.
    expect(report.recall.allTime.self).toMatchObject({ correct: 7, attempts: 8, smallSample: true });
    expect(report.recall.allTime.self.rate).toBeCloseTo(7 / 8);
    expect(report.recall.allTime.checked).toMatchObject({ attempts: 0, rate: null });
    expect(report.recall.allTime).toMatchObject({ corrected: 0, underADay: 0 });
    expect(report.recall.allTime.recent.attempts).toBe(0);
    // The missed card comes back twice in the same session (once to get it right, once to confirm). Neither is delayed recall.
    expect(report.sameSession.attempts).toBe(2);
    expect(report.stages.new).toBe(14);
    expect(report.stages.maintaining).toBe(3);
    expect(report.stages.learning + report.stages.strengthening + report.stages.refresh).toBe(1);
    expect(report.milestones.retention).toBe(3);
    expect(report.delayedTested).toBe(4);
    expect(report.streak).toMatchObject({ current: 1, best: 1, todayDone: true });
    expect(report.totals.studyDays).toBe(3);
    expect(report.bySkill.context.delayed.checked).toMatchObject({ attempts: 0, rate: null });
    expect(report.bySkill.context.delayed.self).toMatchObject({ attempts: 0, rate: null });
    expect(report.recognition.first.rate).toBeNull();
  });

  it('shows untested skills as untested, not as zero or as mastered', () => {
    expect(delayedRecall([], 'recall', null)).toEqual({ correct: 0, attempts: 0, rate: null, smallSample: false });
    expect(recognitionAccuracy([], null).first.rate).toBeNull();
    expect(recognitionAccuracy([], null).repeat.rate).toBeNull();
  });

  it('awards no retention milestone on day one, however many answers are right', async () => {
    await study(['2026-10-01'], 6);
    const [schedules, settings] = await Promise.all([db.schedules.toArray(), db.settings.get('local')]);
    expect(schedules.every((s) => s.stats.milestoneAt === null)).toBe(true);
    const fresh = await refreshMilestones({ today: '2026-10-01', now: at('2026-10-01', '13:00:00'), studyDates: ['2026-10-01'], plans: [testPlan()], introduced: 6, retentionCards: schedules.filter((s) => s.stats.milestoneAt).length, coveredLessons: [], firstDelayedSuccess: false });
    expect(fresh.map((m) => m.id)).toEqual(['start']);
    // Recording again does not duplicate the milestone.
    expect(await refreshMilestones({ today: '2026-10-01', now: at('2026-10-01', '13:05:00'), studyDates: ['2026-10-01'], plans: [testPlan()], introduced: 6, retentionCards: 0, coveredLessons: [], firstDelayedSuccess: false })).toEqual([]);
    expect(policyOf(settings ?? testSettings())).toEqual({ minDays: 3, minGapDays: 7 });
  });
});

describe('search folding and scale', () => {
  it('matches Arabic regardless of marks and letter variants without changing stored text', () => {
    // Invented letter sequence: hamza-on-alef, ba, alif maqsura, with marks.
    const stored = String.fromCodePoint(0x0623, 0x064e, 0x0628, 0x0650, 0x0649, 0x0670);
    const folded = String.fromCodePoint(0x0627, 0x0628, 0x064a);
    expect(foldForSearch(stored)).toBe(folded);
    expect(foldForSearch(folded)).toBe(folded);
    expect([...stored].length).toBe(6);
    expect(foldForSearch('The Caf\u2019\u0113')).toBe("the caf'e");
  });

  it('filters and sorts a 1,000-word synthetic corpus quickly', () => {
    const corpus = Array.from({ length: 1000 }, (_, i) => ({ id: `w${i}`, arabic: syntheticToken(i), meaning: `meaning ${i} alpha ${i % 7}`, category: `cat ${i % 20}` }));
    const index = corpus.map((w) => ({ w, text: foldForSearch(`${w.arabic} ${w.meaning} ${w.category}`) }));
    const run = (q: string) => {
      const tokens = foldForSearch(q).split(' ').filter(Boolean);
      return index.filter((r) => tokens.every((t) => r.text.includes(t))).map((r) => r.w).sort((a, b) => a.meaning.localeCompare(b.meaning));
    };
    const start = performance.now();
    let hits = 0;
    for (let i = 0; i < 50; i += 1) hits += run(i % 2 ? `alpha ${i % 7}` : syntheticToken(i).slice(0, 3)).length;
    const perQuery = (performance.now() - start) / 50;
    expect(hits).toBeGreaterThan(0);
    // Recorded, not a universal guarantee: generous bound for this machine.
    expect(perQuery).toBeLessThan(25);
    console.log(`search: ${perQuery.toFixed(2)} ms per query over 1,000 synthetic words (Node ${process.version})`);
  });
});

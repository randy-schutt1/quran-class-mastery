'use client';

import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { isIntroduction } from '@/domain/formats';
import { ayahByExampleId, exampleFromAyah, type QuranIndex } from '@/domain/quran';
import type { AnnotationRow, DayRow, EventRow, ExampleRow, LessonRow, PackRow, PlanRow, ProfileRow, ScheduleRow, SessionRow, SettingsRow, VocabRow } from '@/domain/types';
import { useLive } from '@/lib/use-live';
import { studyDateOf } from '@/lib/time';
import { glossMatchOf, usableMapping, type MappingReview, type TranslationIndex } from '@/domain/alignment';
import { ensureQuran, quranNow, subscribeQuran } from '@/services/quran';
import { ensureTranslation, mappingReviews, subscribeTranslation, translationNow } from '@/services/translation';
import { getDb } from '@/storage/db';

export interface StudyData {
  profile: ProfileRow;
  settings: SettingsRow;
  plans: PlanRow[];
  plan: PlanRow;
  pack: PackRow | null;
  lessons: LessonRow[];
  vocab: VocabRow[];
  examples: ExampleRow[];
  schedules: ScheduleRow[];
  days: DayRow[];
  annotations: Map<string, AnnotationRow>;
  openSession: SessionRow | null;
  vocabById: Map<string, VocabRow>;
  lessonById: Map<string, LessonRow>;
  /** Finds a course example, or an ayah of the whole Qur'an by its `quran:surah:ayah` id. */
  exampleById: { get(id: string): ExampleRow | undefined };
  /** The whole Qur'an with its links to this course, once loaded; null for a course it was not made for. */
  quran: QuranIndex | null;
  /** Words with at least one recall answer: on a schedule. "Recall started". */
  recallByVocab: Map<string, ScheduleRow>;
  /**
   * Words that have been met: shown as a new word, or already on a recall
   * schedule (the only sign there is for a word scheduled before introductions
   * were recorded, or first asked in a quiz). Met says nothing about memory.
   */
  met: Set<string>;
  scheduleByCard: Map<string, ScheduleRow>;
  /** The English verse translation, when this copy of the app carries one. */
  translation: TranslationIndex | null;
  /** Links from a word of an ayah to its words in the translation that a person has confirmed, and that still fit the text. By entry. */
  mappings: Map<string, MappingReview[]>;
  /** Confirmed links where the translators worded the word differently from the course. Shown as a note; never asked, never scored. By entry. */
  notices: Map<string, MappingReview[]>;
}

/** The translation and the confirmed links built into this copy, loaded once per visit. */
export function useTranslation() {
  useEffect(() => ensureTranslation(), []);
  return useSyncExternalStore(subscribeTranslation, translationNow, () => null);
}

/** The whole Qur'an and its links, loaded once per visit and shared by every screen. */
export function useQuran(): QuranIndex | null {
  useEffect(() => ensureQuran(), []);
  return useSyncExternalStore(subscribeQuran, quranNow, () => null);
}

function exampleLookup(examples: ExampleRow[], quran: QuranIndex | null): StudyData['exampleById'] {
  const course = new Map(examples.map((e) => [e.id, e]));
  const made = new Map<string, ExampleRow>();
  return {
    get(id) {
      const own = course.get(id) ?? made.get(id);
      if (own || !quran) return own;
      const ayah = ayahByExampleId(quran, id);
      if (!ayah) return undefined;
      const example = exampleFromAyah(ayah);
      made.set(id, example);
      return example;
    },
  };
}

async function load() {
  const db = getDb();
  const [profile, settings, plans, packs, lessons, vocab, examples, schedules, days, annotations, open] = await Promise.all([
    db.profile.get('local'),
    db.settings.get('local'),
    db.plans.toArray(),
    db.packs.toArray(),
    db.lessons.orderBy('order').toArray(),
    db.vocab.orderBy('courseOrder').toArray(),
    db.examples.toArray(),
    db.schedules.toArray(),
    db.days.toArray(),
    db.annotations.toArray(),
    db.sessions.where('status').anyOf('active', 'grading').toArray(),
  ]);
  return { profile, settings, plans, packs, lessons, vocab, examples, schedules, days, annotations, open };
}

/** The words that have been shown as new, from the introduction cards on record. */
async function introducedIds(): Promise<string[]> {
  const ids = new Set<string>();
  await getDb().events.each((e) => {
    if (isIntroduction(e)) ids.add(e.vocabId);
  });
  return [...ids];
}

/** Everything the study screens need, kept live. Events are loaded separately where reports need them. */
export function useStudyData(): { data: StudyData | null; loading: boolean; error: unknown } {
  const live = useLive(load, []);
  const shown = useLive(introducedIds, []).data;
  const loadedQuran = useQuran();
  const translation = useTranslation();
  const reviews = useLive(mappingReviews, []).data;
  const data = useMemo<StudyData | null>(() => {
    const d = live.data;
    if (!d || !d.profile || !d.settings || d.plans.length === 0) return null;
    const plans = [...d.plans].sort((a, b) => a.version - b.version);
    const vocab = d.vocab.filter((v) => !v.retired);
    const examples = d.examples.filter((e) => !e.retired);
    // The links were made for one course; they mean nothing for another.
    const quran = loadedQuran && d.packs[0]?.id === loadedQuran.courseId ? loadedQuran : null;
    // A decision made on this device replaces the built-in one for the same link.
    const mappings = new Map<string, MappingReview[]>();
    const notices = new Map<string, MappingReview[]>();
    if (quran && translation) {
      const all = new Map<string, MappingReview>();
      for (const m of translation.built) all.set(m.id, m);
      for (const m of reviews ?? []) all.set(m.id, m);
      const meaningsOf = new Map(vocab.map((v) => [v.id, v.meanings]));
      for (const m of all.values()) {
        const meanings = meaningsOf.get(m.vocabId);
        if (!meanings || !usableMapping(m, quran, translation.index)) continue;
        // A link where the translation says something other than the course's meaning never reaches a scored exercise.
        const into = glossMatchOf(m, meanings, translation.index) === 'divergent' ? notices : mappings;
        into.set(m.vocabId, [...(into.get(m.vocabId) ?? []), m]);
      }
    }
    return {
      profile: d.profile,
      settings: d.settings,
      plans,
      plan: plans[plans.length - 1],
      pack: d.packs[0] ?? null,
      lessons: d.lessons,
      vocab,
      examples,
      schedules: d.schedules,
      days: d.days,
      annotations: new Map(d.annotations.map((a) => [a.vocabId, a])),
      openSession: d.open.sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0] ?? null,
      vocabById: new Map(d.vocab.map((v) => [v.id, v])),
      lessonById: new Map(d.lessons.map((l) => [l.id, l])),
      exampleById: exampleLookup(d.examples, quran),
      quran,
      recallByVocab: new Map(d.schedules.filter((s) => s.skill === 'recall').map((s) => [s.vocabId, s])),
      met: new Set<string>([...(shown ?? []), ...d.schedules.filter((s) => s.skill === 'recall').map((s) => s.vocabId)]),
      scheduleByCard: new Map(d.schedules.map((s) => [s.cardId, s])),
      translation: quran && translation ? translation.index : null,
      mappings,
      notices,
    };
  }, [live.data, loadedQuran, translation, reviews, shown]);
  return { data, loading: live.loading, error: live.error };
}

export function useEvents(): EventRow[] | undefined {
  return useLive(() => getDb().events.orderBy('happenedAt').toArray(), []).data;
}

/** Answers that belong to a Path step. The Path is read from these and nothing else. */
export function usePathEvents(): EventRow[] | undefined {
  return useLive(() => getDb().events.filter((e) => !!e.unitId).toArray(), []).data;
}

export function useSessions(): SessionRow[] | undefined {
  return useLive(() => getDb().sessions.orderBy('startedAt').toArray(), []).data;
}

export function introducedToday(data: StudyData, now: Date): number {
  const today = studyDateOf(now, data.profile.timezone);
  return data.schedules.filter((s) => s.skill === 'recall' && studyDateOf(s.introducedAt, data.profile.timezone) === today).length;
}

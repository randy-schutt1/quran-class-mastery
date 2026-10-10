'use client';

import { useMemo } from 'react';
import type { AnnotationRow, DayRow, EventRow, ExampleRow, LessonRow, PackRow, PlanRow, ProfileRow, ScheduleRow, SessionRow, SettingsRow, VocabRow } from '@/domain/types';
import { useLive } from '@/lib/use-live';
import { studyDateOf } from '@/lib/time';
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
  exampleById: Map<string, ExampleRow>;
  recallByVocab: Map<string, ScheduleRow>;
  scheduleByCard: Map<string, ScheduleRow>;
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

/** Everything the study screens need, kept live. Events are loaded separately where reports need them. */
export function useStudyData(): { data: StudyData | null; loading: boolean; error: unknown } {
  const live = useLive(load, []);
  const data = useMemo<StudyData | null>(() => {
    const d = live.data;
    if (!d || !d.profile || !d.settings || d.plans.length === 0) return null;
    const plans = [...d.plans].sort((a, b) => a.version - b.version);
    const vocab = d.vocab.filter((v) => !v.retired);
    const examples = d.examples.filter((e) => !e.retired);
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
      exampleById: new Map(d.examples.map((e) => [e.id, e])),
      recallByVocab: new Map(d.schedules.filter((s) => s.skill === 'recall').map((s) => [s.vocabId, s])),
      scheduleByCard: new Map(d.schedules.map((s) => [s.cardId, s])),
    };
  }, [live.data]);
  return { data, loading: live.loading, error: live.error };
}

export function useEvents(): EventRow[] | undefined {
  return useLive(() => getDb().events.orderBy('happenedAt').toArray(), []).data;
}

export function useSessions(): SessionRow[] | undefined {
  return useLive(() => getDb().sessions.orderBy('startedAt').toArray(), []).data;
}

export function introducedToday(data: StudyData, now: Date): number {
  const today = studyDateOf(now, data.profile.timezone);
  return data.schedules.filter((s) => s.skill === 'recall' && studyDateOf(s.introducedAt, data.profile.timezone) === today).length;
}

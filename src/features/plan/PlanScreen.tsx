'use client';

import { useMemo, useState } from 'react';
import { Button, Field, inputClass, Loading, Notice, PageTitle, Panel, Segmented } from '@/components/ui';
import { isVocabEligible } from '@/domain/content';
import { DEFAULT_SECONDS, inScope } from '@/domain/planner';
import { observedSeconds } from '@/domain/reports';
import { useLive, useNow } from '@/lib/use-live';
import { addDays, formatDateLong, formatDateShort, studyDateOf } from '@/lib/time';
import { defaultNewPerDay } from '@/services/bootstrap';
import { downloadText } from '@/services/backup';
import { logError } from '@/services/logs';
import { savePlan, validatePlan, type PlanDraft } from '@/services/plans';
import { getDb } from '@/storage/db';
import type { PlanRow } from '@/domain/types';
import { useStudyData, type StudyData } from '../data';
import { MinutesChooser } from '../shared/MinutesChooser';

const DAYS = [
  { n: 1, label: 'Mon' },
  { n: 2, label: 'Tue' },
  { n: 3, label: 'Wed' },
  { n: 4, label: 'Thu' },
  { n: 5, label: 'Fri' },
  { n: 6, label: 'Sat' },
  { n: 0, label: 'Sun' },
];
const ICS_DAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

function reminderIcs(time: string, weekdays: number[], minutes: number, tz: string, today: string): string {
  const [h, m] = time.split(':');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const start = `${today.replace(/-/g, '')}T${h}${m}00`;
  const endMinutes = Number(h) * 60 + Number(m) + minutes;
  const end = `${today.replace(/-/g, '')}T${String(Math.floor(endMinutes / 60) % 24).padStart(2, '0')}${String(endMinutes % 60).padStart(2, '0')}00`;
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Quran Class Mastery//Study reminder//EN', 'BEGIN:VEVENT', `UID:qcm-study-${stamp}@local`, `DTSTAMP:${stamp}`, `DTSTART;TZID=${tz}:${start}`, `DTEND;TZID=${tz}:${end}`, `RRULE:FREQ=WEEKLY;BYDAY=${weekdays.map((d) => ICS_DAY[d]).join(',')}`, 'SUMMARY:Quran vocabulary study', `DESCRIPTION:${minutes} minutes in Quran Class Mastery.`, 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Time to study', 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}

const draftOf = (p: PlanRow): PlanDraft => ({ dailyMinutes: p.dailyMinutes, weekdays: p.weekdays, scope: p.scope, classDate: p.classDate, assignmentLessonIds: p.assignmentLessonIds, newPerDay: p.newPerDay, preferredTime: p.preferredTime });

export function PlanScreen() {
  const { data } = useStudyData();
  const [savedVersion, setSavedVersion] = useState<number | null>(null);
  if (!data) return <Loading />;
  // Keyed by plan version: after a save the form starts again from the saved plan.
  return <PlanForm key={data.plan.version} data={data} justSaved={savedVersion === data.plan.version} onSaved={setSavedVersion} />;
}

function PlanForm({ data, justSaved, onSaved }: { data: StudyData; justSaved: boolean; onSaved: (version: number) => void }) {
  const now = useNow();
  const recent = useLive(() => getDb().events.orderBy('happenedAt').reverse().limit(200).toArray(), []).data;
  const [draft, setDraft] = useState<PlanDraft>(() => draftOf(data.plan));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saved = justSaved;

  const preview = useMemo(() => {
    const tz = data.profile.timezone;
    const today = studyDateOf(now, tz);
    const pace = recent ? observedSeconds([...recent].reverse()) : null;
    const secondsPerReview = pace ?? DEFAULT_SECONDS.review;
    const inPlan = data.vocab.filter((v) => isVocabEligible(v) && (() => { const l = data.lessonById.get(v.lessonId); return !!l && inScope(draft, l); })());
    const remaining = inPlan.filter((v) => !data.recallByVocab.has(v.id)).length;
    const perWeek = draft.weekdays.length;
    const introCost = DEFAULT_SECONDS.teach + secondsPerReview;
    const budget = draft.dailyMinutes * 60;
    // A new word costs its introduction today and, on average, several reviews over the following weeks.
    const sustainable = Math.max(1, Math.floor(budget / (introCost + secondsPerReview * 6)));
    const optimistic = Math.max(1, Math.min(draft.newPerDay, Math.floor(budget / introCost)));
    const likely = Math.max(1, Math.min(draft.newPerDay, sustainable));
    const weeks = (perDay: number) => (perWeek > 0 && perDay > 0 ? Math.ceil(remaining / perDay / perWeek) : null);
    const assignment = new Set(draft.assignmentLessonIds);
    const assignWords = data.vocab.filter((v) => assignment.has(v.lessonId) && isVocabEligible(v));
    const assignLeft = assignWords.filter((v) => !data.recallByVocab.has(v.id)).length;
    let classDays: number | null = null;
    if (draft.classDate && /^\d{4}-\d{2}-\d{2}$/.test(draft.classDate) && draft.classDate >= today) {
      classDays = 0;
      for (let d = today; d < draft.classDate; d = addDays(d, 1)) if (draft.weekdays.includes(new Date(`${d}T12:00:00Z`).getUTCDay())) classDays += 1;
    }
    return { tz, today, pace, secondsPerReview, inPlan: inPlan.length, remaining, reviewsPerDay: Math.floor(budget / secondsPerReview), likely, optimistic, weeksLikely: weeks(likely), weeksFast: weeks(optimistic), assignWords: assignWords.length, assignLeft, classDays, classNeeded: classDays && classDays > 0 ? Math.ceil(assignLeft / classDays) : null, errors: validatePlan(draft, today) };
  }, [data, draft, now, recent]);

  const change = (patch: Partial<PlanDraft>) => setDraft({ ...draft, ...patch });
  const p = data.plan;
  const dirty = JSON.stringify(draft) !== JSON.stringify(draftOf(p));
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const next = await savePlan(draft);
      onSaved(next.version);
    } catch (err) {
      void logError('plan.save', err);
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const toggleIn = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const classTooTight = preview.classNeeded !== null && preview.classNeeded > draft.newPerDay;

  return (
    <div>
      <PageTitle title="Study plan" lead="How much, on which days, and what to cover. Saving makes a new plan version; days already studied keep the goal they were judged against." />

      <div className="space-y-4">
        <Panel>
          <MinutesChooser key={p.version} value={draft.dailyMinutes} onChange={(m) => change({ dailyMinutes: m, newPerDay: draft.newPerDay === defaultNewPerDay(draft.dailyMinutes) ? defaultNewPerDay(m) : draft.newPerDay })} />
        </Panel>

        <Panel>
          <fieldset>
            <legend className="mb-1.5 text-sm font-semibold">Study days</legend>
            <div className="grid grid-cols-7 gap-1.5">
              {DAYS.map((d) => {
                const on = draft.weekdays.includes(d.n);
                return (
                  <label key={d.n} className={`flex min-h-11 cursor-pointer items-center justify-center rounded-[var(--radius-control)] border text-sm has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-[var(--focus)] ${on ? 'border-emerald bg-emerald-wash font-semibold' : 'border-line'}`}>
                    <input type="checkbox" className="sr-only" checked={on} onChange={() => change({ weekdays: on ? draft.weekdays.filter((x) => x !== d.n) : [...draft.weekdays, d.n].sort() })} />
                    {d.label}
                  </label>
                );
              })}
            </div>
            <p className="mt-2 text-sm text-ink-soft">Unticked days are rest days. They do not break your streak, and studying on one still counts.</p>
          </fieldset>
        </Panel>

        <Panel>
          <Segmented
            legend="What to cover"
            value={draft.scope.mode}
            onChange={(mode) => change({ scope: { ...draft.scope, mode } })}
            options={[
              { value: 'course', label: 'Whole course' },
              { value: 'parts', label: 'Chosen parts' },
              { value: 'lessons', label: 'Chosen lessons' },
            ]}
          />
          {draft.scope.mode === 'parts' ? (
            <fieldset className="mt-3">
              <legend className="sr-only">Parts to cover</legend>
              {data.pack?.outline.map((part) => (
                <label key={part.id} className="flex min-h-11 items-center gap-2">
                  <input type="checkbox" className="h-5 w-5" checked={draft.scope.partIds.includes(part.id)} onChange={() => change({ scope: { ...draft.scope, partIds: toggleIn(draft.scope.partIds, part.id) } })} />
                  {part.title}
                </label>
              ))}
            </fieldset>
          ) : null}
          {draft.scope.mode === 'lessons' ? (
            <fieldset className="mt-3 max-h-64 overflow-y-auto rounded-[var(--radius-control)] border border-line px-3">
              <legend className="sr-only">Lessons to cover</legend>
              {data.lessons.map((l) => (
                <label key={l.id} className="flex min-h-11 items-center gap-2">
                  <input type="checkbox" className="h-5 w-5" checked={draft.scope.lessonIds.includes(l.id)} onChange={() => change({ scope: { ...draft.scope, lessonIds: toggleIn(draft.scope.lessonIds, l.id) } })} />
                  {l.title}
                </label>
              ))}
            </fieldset>
          ) : null}
          <p className="mt-2 text-sm text-ink-soft">Only new words are limited by this. Words you have already started keep coming back for review whatever you choose.</p>
          <div className="mt-4">
            <Field label="New words per day, at most" hint="An upper limit. Reviews are planned first, and a review backlog pauses new words on its own.">
              {({ id, describedBy }) => <input id={id} aria-describedby={describedBy} type="number" inputMode="numeric" min={0} max={50} className={`${inputClass} max-w-32`} value={draft.newPerDay} onChange={(e) => change({ newPerDay: Number(e.target.value) })} />}
            </Field>
          </div>
        </Panel>

        <Panel>
          <h2 className="text-sm font-semibold">Class (optional)</h2>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <Field label="Next class date" hint="Leave empty if there is no deadline.">
              {({ id, describedBy }) => <input id={id} aria-describedby={describedBy} type="date" min={preview.today} className={inputClass} value={draft.classDate ?? ''} onChange={(e) => change({ classDate: e.target.value || null })} />}
            </Field>
          </div>
          <fieldset className="mt-3">
            <legend className="text-sm font-semibold">Lessons assigned for class</legend>
            <p className="text-sm text-ink-soft">New words from these come first in each session. This adds practice; it cannot create retention that has not happened yet.</p>
            <div className="mt-2 max-h-56 overflow-y-auto rounded-[var(--radius-control)] border border-line px-3">
              {data.lessons.map((l) => (
                <label key={l.id} className="flex min-h-11 items-center gap-2">
                  <input type="checkbox" className="h-5 w-5" checked={draft.assignmentLessonIds.includes(l.id)} onChange={() => change({ assignmentLessonIds: toggleIn(draft.assignmentLessonIds, l.id) })} />
                  {l.title}
                </label>
              ))}
            </div>
          </fieldset>
        </Panel>

        <Panel>
          <h2 className="text-sm font-semibold">Reminder</h2>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <Field label="Preferred study time" hint="Shown on this page and used for the calendar file.">
              {({ id, describedBy }) => <input id={id} aria-describedby={describedBy} type="time" className={inputClass} value={draft.preferredTime ?? ''} onChange={(e) => change({ preferredTime: e.target.value || null })} />}
            </Field>
          </div>
          <p className="mt-2 text-sm text-ink-soft">This app cannot notify you while it is closed. For a real reminder, add a repeating event to your phone&rsquo;s calendar with the file below, or set a phone alarm.</p>
          <Button className="mt-2" disabled={!draft.preferredTime || draft.weekdays.length === 0} onClick={() => draft.preferredTime && downloadText('quran-study-reminder.ics', reminderIcs(draft.preferredTime, draft.weekdays, draft.dailyMinutes, preview.tz, preview.today), 'text/calendar')}>
            Download calendar reminder
          </Button>
          {!draft.preferredTime ? <p className="mt-1 text-sm text-ink-soft">Choose a time first.</p> : null}
        </Panel>

        <Panel aria-live="polite">
          <h2 className="font-semibold">What this plan means</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
            <li>
              {draft.dailyMinutes} minutes fits about {preview.reviewsPerDay} reviews at {preview.secondsPerReview}s each ({preview.pace ? 'your measured pace' : 'a default until 20 attempts are recorded'}).
            </li>
            <li>
              {preview.remaining} of {preview.inPlan} words in this plan are not started yet.
            </li>
            {preview.remaining > 0 && preview.weeksLikely !== null && preview.weeksFast !== null ? (
              <li>
                Introducing them all would take roughly {preview.weeksFast === preview.weeksLikely ? `${preview.weeksLikely}` : `${preview.weeksFast} to ${preview.weeksLikely}`} weeks: {preview.optimistic} new words a day if reviews stay light, nearer {preview.likely} a day once reviews build up. This is a range from simple assumptions, not a completion date.
              </li>
            ) : null}
            {draft.assignmentLessonIds.length > 0 ? (
              <li>
                Class assignment: {preview.assignLeft} of {preview.assignWords} words still to introduce
                {preview.classDays !== null ? `, with ${preview.classDays} planned study ${preview.classDays === 1 ? 'day' : 'days'} before ${formatDateShort(draft.classDate as string)}` : ''}.
              </li>
            ) : null}
          </ul>
          {classTooTight ? (
            <Notice tone="warn" className="mt-3" title="The class target does not fit this plan">
              Covering the assignment needs about {preview.classNeeded} new words per study day; the plan allows {draft.newPerDay}. You can raise the daily minutes and the new-word limit, add study days, or assign fewer lessons. Even then, words first met just before class will be introduced, not retained.
            </Notice>
          ) : null}
          {draft.classDate && preview.classDays === 0 ? (
            <Notice tone="warn" className="mt-3">
              There is no planned study day before the class date.
            </Notice>
          ) : null}
        </Panel>
      </div>

      {preview.errors.length > 0 ? (
        <Notice tone="error" className="mt-4" title="This plan cannot be saved yet">
          <ul className="list-disc pl-4">
            {preview.errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="error" className="mt-4" title="Not saved">
          {error}
        </Notice>
      ) : null}
      {saved && !dirty ? (
        <Notice tone="good" className="mt-4">
          Plan saved as version {p.version}. It applies from {formatDateLong(p.effectiveDate)}.
        </Notice>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button variant="primary" busy={busy} disabled={!dirty || preview.errors.length > 0} onClick={() => void save()}>
          Save plan
        </Button>
        {dirty ? <Button onClick={() => setDraft(draftOf(p))}>Discard changes</Button> : <span className="text-sm text-ink-soft">No unsaved changes.</span>}
      </div>

      <details className="mt-6 text-sm">
        <summary className="inline-flex min-h-11 cursor-pointer items-center underline underline-offset-2">Plan history ({data.plans.length})</summary>
        <ul className="divide-y divide-line">
          {[...data.plans].reverse().map((x) => (
            <li key={x.id} className="py-2">
              Version {x.version}, from {formatDateShort(x.effectiveDate)}: {x.dailyMinutes} min on {x.weekdays.length} {x.weekdays.length === 1 ? 'day' : 'days'} a week, up to {x.newPerDay} new words{x.classDate ? `, class ${formatDateShort(x.classDate)}` : ''}.
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

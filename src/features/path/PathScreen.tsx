'use client';

import { BookOpen, Check, Lock } from 'lucide-react';
import Link from 'next/link';
import { Bar, Button, EmptyState, LinkButton, Loading, PageTitle, Panel } from '@/components/ui';
import { lessonProgress } from '@/domain/reports';
import type { OutlineSlot } from '@/domain/types';
import { useNow } from '@/lib/use-live';
import { formatDateShort, studyDateOf } from '@/lib/time';
import { policyOf } from '@/services/study';
import { useEvents, useSessions, useStudyData } from '../data';
import { pathOf, startPartCheck } from '../session-start';
import { ContinuePath, StageDots, stepSummary } from './StepParts';
import { StartFeedback } from '../shared/OpenSessionDialog';
import { useStart } from '../shared/useStart';

const CHECKPOINT_MIN_WORDS = 10;

export function PathScreen() {
  const { data } = useStudyData();
  const sessions = useSessions();
  const events = useEvents();
  const now = useNow();
  const s = useStart();
  if (!data) return <Loading />;
  if (!data.pack || data.lessons.length === 0) {
    return (
      <>
        <PageTitle title="Path" />
        <EmptyState title="No course is installed" action={<LinkButton href="/" variant="primary">Import your course</LinkButton>}>
          The path follows the lessons of your imported course. Import the pack from Today or Owner tools.
        </EmptyState>
      </>
    );
  }
  const tz = data.profile.timezone;
  const policy = policyOf(data.settings);
  const pathEvents = (events ?? []).filter((e) => !!e.unitId);
  const path = pathOf(data, pathEvents, now);
  const access = path.lessons;
  const progress = new Map(data.lessons.map((l) => [l.id, lessonProgress(l, data.vocab, data.recallByVocab, now, tz, policy, data.met)]));
  const firstOpen = path.current?.lesson.id;

  const slotRow = (slot: OutlineSlot, partLessons: string[]) => {
    if (slot.kind === 'reference' || !slot.lessonId) {
      const page = slot.sourceRef?.pdfPages[0];
      return (
        <li key={slot.slotId} className="relative flex gap-3 py-2.5 pl-0">
          <span aria-hidden className="z-10 flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-2 border-dashed border-line bg-paper text-ink-soft">
            <BookOpen className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{slot.title ?? 'Reference section'}</p>
            <p className="text-sm text-ink-soft">Reading in the workbook, not a word list. Your pack has no lesson for it, so it is not counted in any total.</p>
            {slot.sourceRef && page ? (
              <Link href={`/library/?source=${encodeURIComponent(slot.sourceRef.sourceId)}&page=${page}`} className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-emerald-strong underline underline-offset-2">
                Read it in the Library
              </Link>
            ) : null}
          </div>
        </li>
      );
    }
    const lesson = data.lessonById.get(slot.lessonId);
    const a = access.get(slot.lessonId);
    const p = progress.get(slot.lessonId);
    if (!lesson || !a || !p) return null;
    const prereq = lesson.prerequisiteIds.map((id) => data.lessonById.get(id)?.title).filter(Boolean)[0];
    const stepsHere = a.steps.filter((x) => x.kind === 'step');
    const state = !a.unlocked ? 'locked' : a.ready && a.steps.length > 0 ? 'covered' : a.steps.some((x) => x.started) ? 'started' : 'open';
    return (
      <li key={slot.slotId} className="relative">
        <Link href={`/lesson/?id=${encodeURIComponent(lesson.id)}`} aria-current={lesson.id === firstOpen ? 'step' : undefined} className="flex gap-3 rounded-[var(--radius-control)] py-2.5 hover:bg-surface-2">
          <span aria-hidden className={`z-10 flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-2 text-sm font-bold ${state === 'covered' ? 'border-emerald bg-emerald text-on-emerald' : state === 'started' ? 'border-emerald bg-emerald-wash text-emerald-strong' : state === 'locked' ? 'border-line bg-paper text-ink-soft' : 'border-ink bg-surface'}`}>
            {state === 'covered' ? <Check className="h-5 w-5" /> : state === 'locked' ? <Lock className="h-4 w-4" /> : partLessons.indexOf(lesson.id) + 1}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-semibold">{lesson.title}</span>
              {lesson.id === firstOpen ? <span className="rounded-full bg-emerald px-2 py-0.5 text-xs font-semibold text-on-emerald">You are here</span> : null}
              {a.reason === 'class' ? <span className="rounded-full border border-gold px-2 py-0.5 text-xs font-semibold">Opened for class</span> : null}
              {p.due > 0 ? <span className="rounded-full border border-emerald px-2 py-0.5 text-xs font-semibold text-emerald-strong">{p.due} due</span> : null}
              {a.check.passed ? <span className="rounded-full border border-gold bg-gold-wash px-2 py-0.5 text-xs font-semibold">Holding</span> : a.check.available ? <span className="rounded-full border border-gold px-2 py-0.5 text-xs font-semibold">Lesson check ready</span> : null}
              {a.steps.some((x) => x.kind === 'earlier' && x.placement !== 'confirmed') ? <span className="rounded-full border border-line px-2 py-0.5 text-xs font-semibold text-ink-soft">Placement check offered</span> : null}
            </span>
            <span className="block text-sm text-ink-soft">
              {state === 'locked'
                ? `Opens when “${prereq}” is ready. ${p.eligible} words.`
                : `${stepsHere.length > 0 ? `${stepsHere.filter((x) => x.ready).length} of ${stepsHere.length} ${stepsHere.length === 1 ? 'step' : 'steps'} ready. ` : ''}${p.met} of ${p.eligible} met, ${p.recallStarted} with recall started, ${p.delayedTested} recalled after a gap, ${p.maintaining} at the retention milestone.`}
              {p.quarantined > 0 ? ` ${p.quarantined} held back for review.` : ''}
              {p.refresh > 0 ? ` ${p.refresh} need a refresh.` : ''}
            </span>
            {state !== 'locked' && p.eligible > 0 ? (
              <span className="mt-1.5 block max-w-xs">
                <Bar value={p.met} max={p.eligible} label={`${p.met} of ${p.eligible} words met`} />
              </span>
            ) : null}
            {a.current && lesson.id === firstOpen ? (
              <span className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                <StageDots step={a.current} />
                <span className="text-ink-soft">
                  Step {a.current.index}: {stepSummary(a.current)}
                </span>
              </span>
            ) : null}
          </span>
        </Link>
      </li>
    );
  };

  return (
    <div>
      <PageTitle title="Path" lead="Lessons in the order of your course, worked a few words at a time. A step is ready when its check is passed; holding the words over days is shown separately." />
      <StartFeedback s={s} />
      {events ? (
        <Panel className="mb-6 border-emerald/40" aria-label="Continue">
          <h2 className="mb-2 font-semibold">Continue</h2>
          <ContinuePath data={data} path={path} events={pathEvents} s={s} />
        </Panel>
      ) : null}
      <div className="space-y-6">
        {data.pack.outline.map((part) => {
          const lessonIds = part.slots.map((x) => x.lessonId).filter((x): x is string => !!x);
          const rows = lessonIds.map((id) => progress.get(id)).filter((x): x is NonNullable<typeof x> => !!x);
          const eligible = rows.reduce((n, r) => n + r.eligible, 0);
          const met = rows.reduce((n, r) => n + r.met, 0);
          const introduced = rows.reduce((n, r) => n + r.recallStarted, 0);
          const delayed = rows.reduce((n, r) => n + r.delayedTested, 0);
          const maintaining = rows.reduce((n, r) => n + r.maintaining, 0);
          const held = rows.reduce((n, r) => n + r.quarantined, 0);
          // Only a sitting with every question answered counts as taken; one ended early saved its answers and nothing more.
          const lastCheck = (sessions ?? []).filter((x) => x.kind === 'exam' && x.status === 'completed' && x.scope?.partId === part.id && x.items.every((i) => !!i.response)).sort((a, b) => (b.endedAt ?? '').localeCompare(a.endedAt ?? ''))[0];
          const checkEvents = lastCheck ? (events ?? []).filter((e) => e.sessionId === lastCheck.id) : [];
          const checkRight = checkEvents.filter((e) => e.outcome === 'correct').length;
          const checkPassed = checkEvents.length > 0 && checkRight / checkEvents.length >= data.settings.checkPassPct / 100;
          return (
            <Panel key={part.id} aria-labelledby={`part-${part.id}`}>
              <h2 id={`part-${part.id}`} className="text-xl font-bold">
                {part.title}
              </h2>
              <p className="text-sm text-ink-soft">
                {part.range ? `${part.range} in the workbook’s own description. ` : ''}
                {lessonIds.length} lessons, {eligible} words{held > 0 ? `, ${held} held back` : ''}.
              </p>
              {met > 0 ? (
                <dl className="mt-3 grid grid-cols-3 gap-3 text-sm">
                  <div>
                    <dt className="text-ink-soft">Met</dt>
                    <dd className="font-semibold">{met} of {eligible}</dd>
                  </div>
                  <div>
                    <dt className="text-ink-soft">Recalled after a gap</dt>
                    <dd className="font-semibold">{delayed}</dd>
                  </div>
                  <div>
                    <dt className="text-ink-soft">Retention milestone</dt>
                    <dd className="font-semibold">{maintaining}</dd>
                  </div>
                </dl>
              ) : (
                // Three zeros say nothing. A part that has not been begun says so once.
                <p className="mt-2 text-sm text-ink-soft">Not begun: none of its words has been met yet.</p>
              )}
              <ol className="thread mt-3">{part.slots.map((slot) => slotRow(slot, lessonIds))}</ol>
              <div className="mt-3 border-t border-line pt-3">
                <h3 className="font-semibold">{part.title} checkpoint</h3>
                {introduced >= CHECKPOINT_MIN_WORDS ? (
                  <>
                    <p className="text-sm text-ink-soft">
                      A mixed exam on words you have started in this part: some from every lesson, the weak ones and the ones not yet recalled on a later day first. No hints, and results only at the end.
                      {lastCheck ? ` Last taken ${formatDateShort(studyDateOf(lastCheck.endedAt ?? lastCheck.updatedAt, tz))}: ${checkRight} of ${checkEvents.length} correct${checkPassed ? ', passed' : `, below the ${data.settings.checkPassPct}% mark`}.` : ' Not taken yet.'}
                    </p>
                    <Button className="mt-2" busy={s.busy} onClick={() => s.start((replace) => startPartCheck(data, part.id, lessonIds, `${part.title} checkpoint`, replace))}>
                      Take the checkpoint
                    </Button>
                  </>
                ) : (
                  // Until it can be taken, one line is enough; the full description comes with the button.
                  <p className="text-sm text-ink-soft">A mixed exam across this part. Available after {CHECKPOINT_MIN_WORDS} words of this part have a recall answer ({introduced} so far).</p>
                )}
              </div>
            </Panel>
          );
        })}
      </div>
    </div>
  );
}

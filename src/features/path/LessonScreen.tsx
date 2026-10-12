'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { WordArabic } from '@/components/arabic';
import { Bar, Button, EmptyState, LinkButton, Loading, Notice, PageTitle, Panel, StageBadge, StatusBadge } from '@/components/ui';
import { isVocabEligible } from '@/domain/content';
import { stageOf } from '@/domain/mastery';
import { lessonProgress } from '@/domain/reports';
import { useNow } from '@/lib/use-live';
import { logError } from '@/services/logs';
import { unlockLesson } from '@/services/plans';
import { policyOf } from '@/services/study';
import { usePathEvents, useStudyData } from '../data';
import { pathOf, startLesson, startLessonCheck, startQuiz } from '../session-start';
import { StepRow } from './StepParts';
import { StartFeedback } from '../shared/OpenSessionDialog';
import { useStart } from '../shared/useStart';

function Lesson() {
  const params = useSearchParams();
  const id = params.get('id') ?? '';
  const { data } = useStudyData();
  const pathEvents = usePathEvents();
  const now = useNow();
  const s = useStart();
  const [jumpBusy, setJumpBusy] = useState(false);
  if (!data || !pathEvents) return <Loading />;
  const lesson = data.lessonById.get(id);
  if (!lesson) {
    return (
      <EmptyState title="That lesson is not in your course" action={<LinkButton href="/path/" variant="primary">Back to the Path</LinkButton>}>
        The link may be from an older course pack.
      </EmptyState>
    );
  }
  const tz = data.profile.timezone;
  const policy = policyOf(data.settings);
  // "Work this lesson in steps" is only looked at here: nothing is kept until the first card of its first step is answered.
  const asSaved = pathOf(data, pathEvents, now);
  const offered = asSaved.lessons.get(id)?.stepsIfWorked ?? 0;
  const looking = params.get('steps') === '1' && offered > 0;
  const path = looking ? pathOf(data, pathEvents, now, [id]) : asSaved;
  const access = path.lessons.get(id);
  const steps = access?.steps ?? [];
  const realSteps = steps.filter((x) => x.kind === 'step');
  const p = lessonProgress(lesson, data.vocab, data.recallByVocab, now, tz, policy, data.met);
  const words = data.vocab.filter((v) => v.lessonId === id).sort((a, b) => a.order - b.order);
  const prereq = lesson.prerequisiteIds.map((x) => data.lessonById.get(x)).filter(Boolean)[0];
  const page = lesson.sourceRef.pdfPages[0];
  const quiz = (mode: 'recognition' | 'typed' | 'mixed', exam: boolean, title: string) => s.start((replace) => startQuiz(data, { mode, count: 12, lessonIds: [id], includeNew: false, exam, title: `${title}: ${lesson.title}` }, replace));
  const categories = [...new Set(words.map((w) => w.category))];

  return (
    <div>
      <p className="mb-2 text-sm">
        <Link href="/path/" className="inline-flex min-h-11 items-center text-emerald-strong underline underline-offset-2">
          Back to the Path
        </Link>
      </p>
      <PageTitle
        title={lesson.title}
        lead={
          page ? (
            <Link className="inline-flex min-h-11 items-center font-semibold text-emerald-strong underline underline-offset-2" href={`/library/?source=${encodeURIComponent(lesson.sourceRef.sourceId)}&page=${page}`}>
              Open this lesson in the workbook
            </Link>
          ) : undefined
        }
      />
      <StartFeedback s={s} />

      {access && !access.unlocked ? (
        <Notice
          tone="warn"
          className="mb-4"
          title={`This lesson comes after “${prereq?.title ?? 'an earlier lesson'}”`}
          action={
            <Button
              busy={jumpBusy}
              onClick={() => {
                setJumpBusy(true);
                unlockLesson(id, 'Opened ahead of order for class')
                  .catch((err) => void logError('lesson.jump', err))
                  .finally(() => setJumpBusy(false));
              }}
            >
              Open it now for class
            </Button>
          }
        >
          It opens once every step of that lesson is ready. You can open it early if your class is here. That is recorded as a jump: it does not mark earlier lessons as ready or learned, and they stay on the Path to come back to.
        </Notice>
      ) : null}
      {access?.reason === 'class' ? (
        <Notice tone="info" className="mb-4">
          Opened ahead of order for class. Earlier lessons are still waiting on the Path.
        </Notice>
      ) : null}

      {looking ? (
        <Notice tone="info" className="mb-4" title="This lesson, laid out in steps" action={<LinkButton href={`/lesson/?id=${encodeURIComponent(id)}`}>Back to the placement check</LinkButton>}>
          Nothing has changed yet. Once you answer the first card of Step 1, this lesson is worked in steps on every device, and its step checks take the place of the placement check. Your review dates and what you have recalled after a gap stay as they are, and later lessons stay open.
        </Notice>
      ) : null}

      <Panel>
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
          <div>
            <dt className="text-ink-soft">Met</dt>
            <dd className="text-lg font-bold">{p.met} of {p.eligible}</dd>
          </div>
          <div>
            <dt className="text-ink-soft">Recall started</dt>
            <dd className="text-lg font-bold">{p.recallStarted}</dd>
          </div>
          <div>
            <dt className="text-ink-soft">Recalled after a gap</dt>
            <dd className="text-lg font-bold">{p.delayedTested}</dd>
          </div>
          <div>
            <dt className="text-ink-soft">Retention milestone</dt>
            <dd className="text-lg font-bold">{p.maintaining}</dd>
          </div>
          <div>
            <dt className="text-ink-soft">Due now</dt>
            <dd className="text-lg font-bold">{p.due}</dd>
          </div>
        </dl>
        <div className="mt-3">
          <Bar value={p.met} max={p.eligible} label={`${p.met} of ${p.eligible} words met`} />
        </div>
        <p className="mt-2 text-sm text-ink-soft">
          {realSteps.length > 0 ? `${realSteps.filter((x) => x.ready).length} of ${realSteps.length} ${realSteps.length === 1 ? 'step' : 'steps'} ready. ` : ''}
          Met means shown to you; recall started means answered from memory at least once. A step is ready when its check is passed, which says you can go on today. The two numbers after that show what has held over days.
          {p.quarantined > 0 ? ` ${p.quarantined} ${p.quarantined === 1 ? 'entry is' : 'entries are'} held back for review and not practised.` : ''}
        </p>

        {access?.unlocked && p.recallStarted > 0 ? (
          <div className="mt-4 flex flex-wrap gap-2">
            {p.due > 0 ? (
              <Button busy={s.busy} onClick={() => s.start((replace) => startLesson(data, id, replace))}>
                Review {p.due} due
              </Button>
            ) : null}
            <Button busy={s.busy} onClick={() => quiz('typed', false, 'Typed quiz')}>
              Typed quiz
            </Button>
            <Button busy={s.busy} onClick={() => quiz('recognition', false, 'Multiple choice')}>
              Multiple choice
            </Button>
            <Button busy={s.busy} onClick={() => quiz('mixed', true, 'Lesson exam')}>
              Lesson exam
            </Button>
          </div>
        ) : null}
        {access?.unlocked && p.recallStarted === 0 && p.eligible > 0 ? <p className="mt-2 text-sm text-ink-soft">Quizzes open once at least one word of this lesson has a recall answer.</p> : null}
      </Panel>

      {access?.unlocked && steps.length > 0 ? (
        <Panel className="mt-3" aria-label="Steps">
          <h2 className="font-semibold">Steps</h2>
          <p className="text-sm text-ink-soft">A few words at a time. Each step has seven short stages, and the last is a check.</p>
          <ol className="mt-1 divide-y divide-line">
            {steps.map((step) => (
              <StepRow key={step.unitId} data={data} path={path} events={pathEvents} step={step} total={realSteps.length} current={access.current?.unitId === step.unitId} s={s} asSteps={looking ? 0 : offered} />
            ))}
          </ol>
        </Panel>
      ) : null}

      {access?.unlocked && access.ready && realSteps.length > 0 ? (
        <Panel className="mt-3" aria-label="Lesson check">
          <h2 className="font-semibold">Lesson check</h2>
          <p className="mt-1 text-sm text-ink-soft">
            Every step of this lesson together, on a later day than the last of them. No hints, results at the end. Passing at {data.settings.checkPassPct}% shows the lesson is holding.
            {access.check.lastScore !== null ? ` Last taken: ${Math.round(access.check.lastScore * 100)}%${access.check.passed ? ', passed' : ''}.` : ''}
          </p>
          {access.check.passed ? (
            <p className="mt-2 text-sm font-semibold text-emerald-strong">Holding.</p>
          ) : access.check.available ? (
            <Button className="mt-3" variant="primary" busy={s.busy} onClick={() => s.start((replace) => startLessonCheck(data, path, id, replace))}>
              Take the lesson check
            </Button>
          ) : (
            <p className="mt-2 text-sm">It opens the day after the last step became ready.</p>
          )}
        </Panel>
      ) : null}

      {categories.map((cat) => (
        <section key={cat} className="mt-5" aria-label={cat}>
          {categories.length > 1 ? <h2 className="mb-1 font-semibold">{cat}</h2> : <h2 className="mb-1 font-semibold">Words</h2>}
          <ul className="divide-y divide-line rounded-[var(--radius-card)] border border-line bg-surface">
            {words.filter((w) => w.category === cat).map((v) => (
              <li key={v.id}>
                <Link href={`/word/?id=${encodeURIComponent(v.id)}`} className="flex min-h-14 items-center justify-between gap-3 px-4 py-2 hover:bg-surface-2">
                  <span className="min-w-0">
                    <span className="block font-medium">{v.meanings.join(' / ')}</span>
                    <span className="mt-0.5 flex flex-wrap gap-1.5">
                      {isVocabEligible(v) ? <StageBadge stage={stageOf(data.recallByVocab.get(v.id), now, tz, policy, data.met.has(v.id))} /> : <StatusBadge status={v.status} />}
                      {v.spellingNotes.length > 0 ? <span className="rounded-full border border-line px-2 py-0.5 text-xs text-ink-soft">Spelling note</span> : null}
                    </span>
                  </span>
                  <WordArabic text={v.arabic} size="row" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function LessonScreen() {
  return (
    <Suspense fallback={<Loading />}>
      <Lesson />
    </Suspense>
  );
}

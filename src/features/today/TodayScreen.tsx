'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { Button, Dialog, EmptyState, LinkButton, Loading, Notice, Panel, Ring } from '@/components/ui';
import { classReadiness, observedSeconds } from '@/domain/reports';
import { computeStreaks, summarizeWeek } from '@/domain/streaks';
import { gameRounds, personalBests, totalXp } from '@/domain/xp';
import type { ItemReason, MilestoneRow } from '@/domain/types';
import { useLive, useNow } from '@/lib/use-live';
import { diffDays, formatDateLong, formatMinutes, formatRelativeDue, studyDateOf } from '@/lib/time';
import { logError } from '@/services/logs';
import { markMilestonesSeen } from '@/services/plans';
import { ActiveSessionExistsError, endSession, policyOf } from '@/services/study';
import { syncStatus } from '@/services/sync';
import { describeStorageError, getDb } from '@/storage/db';
import { useEvents, usePathEvents, useStudyData } from '../data';
import { LevelBar } from '../play/LevelBar';
import { ContinuePath } from '../path/StepParts';
import { dailyPlanFor, pathOf, startDaily, startExtra, syncMilestones, weeklyDue } from '../session-start';
import { ImportPanel } from '../shared/ImportPanel';
import { StartFeedback } from '../shared/OpenSessionDialog';
import { useStart } from '../shared/useStart';

const WEEKDAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const NO_MILESTONES: MilestoneRow[] = [];
const SESSION_MINUTES = [5, 10, 15, 20, 30];

const REASON_LABEL: Partial<Record<ItemReason, (n: number) => string>> = {
  overdue: (n) => `${n} overdue ${n === 1 ? 'review' : 'reviews'}`,
  due: (n) => `${n} ${n === 1 ? 'review' : 'reviews'} due now`,
  weak: (n) => `${n} weak ${n === 1 ? 'word' : 'words'} brought back early`,
  class: (n) => `${n} new ${n === 1 ? 'word' : 'words'} from your class assignment`,
  new: (n) => `${n} new ${n === 1 ? 'word' : 'words'}`,
  step: (n) => `${n} ${n === 1 ? 'word' : 'words'} from your Path step`,
  transfer: (n) => `${n} known ${n === 1 ? 'word' : 'words'} tried in a new way`,
};

export function TodayScreen() {
  const router = useRouter();
  const { data } = useStudyData();
  const pathEvents = usePathEvents();
  const s = useStart();
  const now = useNow();
  const [minutes, setMinutes] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const recent = useLive(() => getDb().events.orderBy('happenedAt').reverse().limit(200).toArray(), []).data;
  const profile = useLive(() => syncStatus(), []).data;
  // Read live, so a milestone that arrives with another device's answers shows without opening Today again.
  const unseen = useLive(async () => (await getDb().milestones.toArray()).filter((m) => !m.seenAt).sort((a, b) => a.achievedAt.localeCompare(b.achievedAt)), []).data ?? NO_MILESTONES;
  const meta = useLive(async () => ({ lastBackupAt: (await getDb().meta.get('lastBackupAt'))?.value as string | undefined, events: await getDb().events.count(), classSessions: await getDb().sessions.where('status').equals('completed').toArray() }), []).data;

  const pace = useMemo(() => (recent ? observedSeconds([...recent].reverse()) : null), [recent]);
  const allEvents = useEvents();
  const points = useMemo(() => (allEvents && data ? { total: totalXp(allEvents, data.days).total, bests: personalBests(gameRounds(allEvents).rounds) } : null), [allEvents, data]);
  const path = useMemo(() => (data && pathEvents && data.vocab.length > 0 ? pathOf(data, pathEvents, now) : null), [data, pathEvents, now]);
  const plan = useMemo(() => (data && path && pathEvents && !data.openSession ? dailyPlanFor(data, now, pace, minutes ?? undefined, '', path, pathEvents) : null), [data, path, pathEvents, now, pace, minutes]);

  // Awarding milestones looks at schedules, study days and the Path. Run it again whenever any of those has moved,
  // here or by sync: a word reaching its retention milestone changes no count, so the milestones on schedules are counted.
  const progressMark = data ? `${data.schedules.length}:${data.schedules.filter((x) => x.stats.milestoneAt).length}:${data.days.filter((d) => d.attempts > 0).length}:${path?.stepsReady ?? ''}` : '';
  useEffect(() => {
    if (!data) return;
    syncMilestones(data, new Date(), path).catch((err) => void logError('today.milestones', err));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progressMark]);

  if (!data) return <Loading />;

  const tz = data.profile.timezone;
  const today = studyDateOf(now, tz);
  const day = data.days.find((d) => d.studyDate === today);
  const goalMinutes = day?.goalMinutes ?? data.plan.dailyMinutes;
  const doneMs = (day?.activeMs ?? 0) + (day?.teachMs ?? 0);
  const dayMap = new Map(data.days.map((d) => [d.studyDate, d]));
  const week = summarizeWeek(dayMap, data.plans, today, today);
  const streak = computeStreaks(data.days.filter((d) => d.attempts > 0).map((d) => d.studyDate), data.plans, today);
  const plannedToday = data.plan.weekdays.includes(new Date(`${today}T12:00:00Z`).getUTCDay());
  const currentLesson = path?.current?.lesson;
  const readiness = classReadiness(data.plan, data.vocab, data.recallByVocab, meta?.classSessions ?? [], recent ?? [], now, tz, policyOf(data.settings));
  const backupAgeDays = meta?.lastBackupAt ? diffDays(studyDateOf(meta.lastBackupAt, tz), today) : null;
  const open = data.openSession;

  const go = async (start: (replace: boolean) => Promise<unknown>, replace = false) => {
    setBusy(true);
    setError(null);
    try {
      await start(replace);
      router.push('/session/');
    } catch (err) {
      if (err instanceof ActiveSessionExistsError) router.push('/session/');
      else {
        void logError('today.start', err);
        setError(describeStorageError(err));
      }
      setBusy(false);
    }
  };

  if (data.vocab.length === 0) {
    return (
      <div>
        <h1 className="text-[1.7rem] font-bold">{formatDateLong(today)}</h1>
        <div className="mt-5">
          <EmptyState title="No course is installed yet">The app has no built-in words. Import your course pack and your first session is ready straight away.</EmptyState>
        </div>
        <Panel className="mt-4">
          <h2 className="mb-3 font-semibold">Import your course</h2>
          <ImportPanel installed={false} />
        </Panel>
      </div>
    );
  }

  const openDone = open ? open.items.filter((i) => i.state === 'done').length : 0;
  const info = plan?.info;
  // One thing to do next, and one button that looks like it. When a session is open that is resuming it; when
  // reviews or a stage are waiting it is today's session; when nothing is due it is the next stage of the Path.
  const sessionIsNext = !!open || (!!info && info.empty !== 'nothing-due');
  const pathIsNext = !sessionIsNext && !!path?.current && !(path.hold && !path.current.step.started);

  return (
    <div>
      <header className="mb-5">
        <h1 className="text-[1.7rem] font-bold">{formatDateLong(today)}</h1>
        <p className="mt-1 text-sm text-ink-soft">{plannedToday ? `Study day. Goal: ${goalMinutes} minutes.` : 'Rest day in your plan. Studying today is optional and still counts.'}</p>
      </header>

      {unseen.length > 0 && data.settings.celebrations ? (
        <Notice tone="milestone" className="mb-4" title={unseen[unseen.length - 1].title} action={<Button onClick={() => void markMilestonesSeen(unseen.map((m) => m.id))}>Dismiss</Button>}>
          {unseen[unseen.length - 1].detail}
          {unseen.length > 1 ? ` (${unseen.length - 1} more on the Progress page.)` : ''}
        </Notice>
      ) : null}

      {error ? (
        <Notice tone="error" className="mb-4" title={error.endsWith('is still open.') ? 'The session could not be ended' : 'The session could not be started'}>
          {error}
        </Notice>
      ) : null}
      <StartFeedback s={s} />

      <Panel aria-label="Today's session" className="border-emerald/40">
        <div className="flex items-center gap-4">
          <Ring value={doneMs} max={goalMinutes * 60_000} label={`${formatMinutes(doneMs)} of ${goalMinutes} minutes studied today`}>
            <span className="text-lg font-bold tabular-nums">{Math.floor(doneMs / 60_000)}</span>
            <span className="text-[0.7rem] text-ink-soft">of {goalMinutes} min</span>
          </Ring>
          <div className="min-w-0 flex-1">
            {open ? (
              <>
                <h2 className="text-lg font-semibold">Session in progress</h2>
                <p className="text-sm text-ink-soft">
                  {open.title}: {openDone} of {open.items.length} cards done and saved.
                </p>
              </>
            ) : info?.empty === 'nothing-due' ? (
              <>
                <h2 className="text-lg font-semibold">Nothing is due right now</h2>
                <p className="text-sm text-ink-soft">{info.nextDueAt ? `Next review ${formatRelativeDue(info.nextDueAt, now, tz)}.` : 'No reviews are scheduled yet.'} {info.newHeldBack}</p>
              </>
            ) : info ? (
              <>
                <h2 className="text-lg font-semibold">{day?.attempts ? 'Keep going' : 'Ready when you are'}</h2>
                <p className="text-sm text-ink-soft">
                  {plan.items.length} cards, about {Math.max(1, Math.round(info.estimatedMinutes))} min
                  {info.paceBasis === 'observed' ? ' at your pace' : ' (estimate until your pace is known)'}.
                </p>
              </>
            ) : null}
            {day?.goalMetAt ? <p className="mt-1 text-sm font-semibold text-gold">Today&rsquo;s goal is met.</p> : null}
          </div>
        </div>

        {open ? (
          <div className="mt-4 flex flex-wrap gap-2">
            <LinkButton href="/session/" variant="primary" className="flex-1">
              Resume session
            </LinkButton>
            <Button onClick={() => setConfirmEnd(true)}>End it</Button>
          </div>
        ) : info && info.empty !== 'nothing-due' ? (
          <>
            <Button className="mt-4 w-full" variant="primary" busy={busy} onClick={() => plan && void go((replace) => startDaily(data, plan, replace))}>
              {day?.attempts ? 'Start another session' : 'Start today’s session'}
            </Button>
            <ul className="mt-3 space-y-0.5 text-sm">
              {(Object.keys(REASON_LABEL) as ItemReason[]).filter((r) => info.counts[r] > 0).map((r) => (
                <li key={r}>{REASON_LABEL[r]?.(info.counts[r])}</li>
              ))}
            </ul>
            {info.backlog > 0 ? (
              <Notice tone="info" className="mt-3" title={`${info.dueTotal} reviews are due; ${info.dueIncluded} fit in ${info.budgetMinutes} minutes`}>
                At this length it takes about {info.backlogSessions} sessions to catch up. New words wait until then. You can run more than one session today, or choose a longer one below.
              </Notice>
            ) : info.newHeldBack ? (
              <p className="mt-2 text-sm text-ink-soft">{info.newHeldBack}</p>
            ) : null}
          </>
        ) : info ? (
          <div className="mt-4 flex flex-wrap gap-2">
            {data.recallByVocab.size > 0 ? (
              <Button busy={busy} onClick={() => void go((replace) => startExtra(data, replace))}>
                Practise early anyway
              </Button>
            ) : null}
            <LinkButton href="/path/" variant={pathIsNext ? 'secondary' : 'primary'}>
              Open the Path
            </LinkButton>
          </div>
        ) : null}

        {!open ? (
          <fieldset className="mt-4 border-t border-line pt-3">
            {/* Beside the choices where there is room; above them on a phone, where a floated label left the row too narrow for its last item at large text sizes. */}
            <legend className="mb-1.5 text-sm font-medium sm:float-left sm:mb-0 sm:mr-3 sm:pt-2.5">Length today</legend>
            <div className="flex flex-wrap gap-1.5">
              {SESSION_MINUTES.map((m) => {
                const active = (minutes ?? data.plan.dailyMinutes) === m;
                return (
                  <label key={m} className={`flex min-h-11 min-w-12 cursor-pointer items-center justify-center rounded-[var(--radius-control)] border px-2 text-sm has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-[var(--focus)] ${active ? 'border-emerald bg-emerald-wash font-semibold' : 'border-line'}`}>
                    <input type="radio" name="today-minutes" className="sr-only" checked={active} onChange={() => setMinutes(m)} />
                    {m}
                  </label>
                );
              })}
              <LinkButton href="/plan/" variant="quiet" className="px-2 text-sm">
                Change plan
              </LinkButton>
            </div>
            <p className="clear-both pt-1 text-xs text-ink-soft">Applies to this session only. Your plan stays at {data.plan.dailyMinutes} minutes{(SESSION_MINUTES as number[]).includes(data.plan.dailyMinutes) ? '' : ' (custom)'}.</p>
          </fieldset>
        ) : null}
      </Panel>

      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {path && pathEvents && currentLesson && !open ? (
          <Panel aria-label="Current lesson">
            <h2 className="mb-2 font-semibold">{pathIsNext ? 'Next on your Path' : 'Where you are'}</h2>
            <ContinuePath data={data} path={path} events={pathEvents} s={s} compact={sessionIsNext} />
            <LinkButton href={`/lesson/?id=${encodeURIComponent(currentLesson.id)}`} variant="quiet" className="mt-2 px-0">
              Open this lesson
            </LinkButton>
          </Panel>
        ) : null}
        {path && pathEvents && (path.lessonChecksWaiting.length > 0 || path.placementsWaiting.length > 0 || weeklyDue(data, pathEvents).due) ? (
          <Panel aria-label="Checks waiting">
            <h2 className="font-semibold">Worth doing soon</h2>
            <ul className="mt-1 space-y-1 text-sm">
              {path.lessonChecksWaiting.map((lessonId) => (
                <li key={lessonId}>
                  <a className="font-medium text-emerald-strong underline underline-offset-2" href={`/lesson/?id=${encodeURIComponent(lessonId)}`}>
                    Lesson check: {data.lessonById.get(lessonId)?.title}
                  </a>
                </li>
              ))}
              {weeklyDue(data, pathEvents).due ? (
                <li>
                  <a className="font-medium text-emerald-strong underline underline-offset-2" href="/practice/">
                    Weekly mix
                  </a>
                </li>
              ) : null}
              {/* Words introduced before steps: never required, so listed last and only a few at a time. */}
              {path.placementsWaiting.slice(0, 3).map((lessonId) => (
                <li key={`placement-${lessonId}`}>
                  <a className="font-medium text-emerald-strong underline underline-offset-2" href={`/lesson/?id=${encodeURIComponent(lessonId)}`}>
                    Placement check: {data.lessonById.get(lessonId)?.title}
                  </a>
                </li>
              ))}
              {path.placementsWaiting.length > 3 ? <li className="text-ink-soft">and {path.placementsWaiting.length - 3} more, on the Path. Nothing waits on them.</li> : null}
            </ul>
          </Panel>
        ) : null}
        {readiness ? (
          <Panel aria-label="Class preparation">
            <h2 className="font-semibold">Class assignment</h2>
            <p className="mt-1 text-sm">
              {readiness.introduced} of {readiness.eligible} words with recall started, {readiness.delayedTested} recalled after a gap, {readiness.untested} not yet tested after a gap.
              {readiness.daysLeft !== null ? ` ${readiness.daysLeft} planned study ${readiness.daysLeft === 1 ? 'day' : 'days'} before class.` : ''}
            </p>
            {readiness.feasible === false ? <p className="mt-1 text-sm text-danger">At {data.plan.newPerDay} new words a day not every word will have been started in time ({readiness.neededPerDay} a day needed).</p> : null}
            <LinkButton href="/plan/" className="mt-3">
              Review the plan
            </LinkButton>
          </Panel>
        ) : null}
      </div>

      <Panel className="mt-3" aria-label="This week">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-semibold">This week</h2>
          <p className="text-sm text-ink-soft">
            {week.studiedDays} {week.studiedDays === 1 ? 'day' : 'days'} studied, {week.goalDays} with the goal met
          </p>
        </div>
        <ol className="mt-3 grid grid-cols-7 gap-1 text-center">
          {week.days.map((d, i) => {
            const label = d.future ? (d.planned ? 'planned' : 'rest day') : d.goalMet ? 'goal met' : d.studied ? 'studied' : d.beforeStart ? 'before you started' : d.planned ? (d.date === today ? 'not yet' : 'planned, not studied') : 'rest day';
            return (
              <li key={d.date} aria-label={`${WEEKDAY[i]}: ${label}`}>
                <span aria-hidden className="block text-xs text-ink-soft">{WEEKDAY[i]}</span>
                <span aria-hidden className={`mx-auto mt-1 flex h-9 w-9 items-center justify-center rounded-full border-2 text-xs font-bold ${d.goalMet ? 'border-gold bg-gold-wash' : d.studied ? 'border-emerald bg-emerald-wash' : d.date === today ? 'border-ink-soft' : d.beforeStart ? 'border-transparent text-ink-soft' : d.planned ? 'border-line' : 'border-dashed border-line'}`}>
                  {d.goalMet ? '✓' : d.studied ? '•' : d.beforeStart ? '' : !d.planned ? '–' : ''}
                </span>
              </li>
            );
          })}
        </ol>
        <p className="mt-3 text-sm">
          Streak: <strong>{streak.current}</strong> planned {streak.current === 1 ? 'day' : 'days'} in a row (best {streak.best}).{' '}
          <span className="text-ink-soft">Rest days in your plan do not break it.</span>
        </p>
        {streak.missedSinceLast > 0 && !streak.todayDone ? (
          <p className="mt-1 text-sm text-ink-soft">
            {streak.missedSinceLast} planned {streak.missedSinceLast === 1 ? 'day' : 'days'} went by since your last session. Your words kept their schedules; a short session today picks the count back up.
          </p>
        ) : null}
      </Panel>

      {data.settings.showXp && points ? (
        <Panel className="mt-3" aria-label="Points and games">
          <LevelBar total={points.total} compact />
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-ink-soft">
              {points.bests.rush || points.bests.hunt
                ? `Best: ${[points.bests.rush ? `Word Rush ${points.bests.rush.score}` : '', points.bests.hunt ? `Ayah Hunt ${points.bests.hunt.score}` : ''].filter(Boolean).join(', ')}.`
                : 'Word Rush and Ayah Hunt earn points with the words you have met.'}
            </p>
            <LinkButton href="/play/">Play a game</LinkButton>
          </div>
        </Panel>
      ) : null}

      {profile?.available ? (
        // A device with the profile open needs no reminder: what is done here is kept in the owner's database.
        !profile.on && meta && meta.events > 0 ? (
          <Notice tone="info" className="mt-3" title="This device is not in your profile" action={<LinkButton href="/settings/#profile">Open your profile</LinkButton>}>
            What you study here stays on this device, and is not on your other devices. Open your profile and it is added to it.
          </Notice>
        ) : null
      ) : meta && meta.events > 0 && (backupAgeDays === null || backupAgeDays >= 7) ? (
        <Notice tone="info" className="mt-3" title={backupAgeDays === null ? 'You have not made a backup yet' : `Your last backup is ${backupAgeDays} days old`} action={<LinkButton href="/settings/#data">Back up now</LinkButton>}>
          Your progress lives only in this browser. Clearing site data or losing the device would lose it.
        </Notice>
      ) : null}

      <Dialog
        open={confirmEnd}
        onClose={() => setConfirmEnd(false)}
        title="End the open session?"
        footer={
          <>
            <Button onClick={() => setConfirmEnd(false)}>Keep it</Button>
            <Button
              variant="primary"
              onClick={() => {
                // Ending can save the card the session is on. If that cannot be saved the session stays open, and this says why.
                if (open) endSession(open.id).catch((err) => { void logError('today.end', err); setError(`${describeStorageError(err)} The session was not ended and is still open.`); });
                setConfirmEnd(false);
              }}
            >
              End session
            </Button>
          </>
        }
      >
        {open?.exam ? (
          <p>
            The {openDone} {openDone === 1 ? 'answer' : 'answers'} given so far are checked and saved as the app checks them; questions not reached are not recorded. A check ended before every question is answered does not count toward passing. To correct the check first, resume it and choose Finish and see results.
          </p>
        ) : (
          <p>The {openDone} answers already given stay saved. The cards you did not reach keep their normal schedule and will come up again.</p>
        )}
        {open?.items[open.position]?.checkpoint?.close ? (
          <p className="mt-2 text-sm">
            {open.items[open.position].checkpoint?.first
              ? 'The card the session is on has been checked. Ending saves that answer as it was checked.'
              : open.items[open.position].checkpoint?.close?.outcome === 'viewed'
                ? 'The word the session is on has been shown to you, and ending saves it as shown.'
                : 'The card the session is on has already shown its answer or a hint. Ending saves it as not recalled. To say how it went instead, resume the session and finish the card.'}
          </p>
        ) : null}
      </Dialog>
    </div>
  );
}

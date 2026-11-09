'use client';

import { Pause, Play, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AyahSource, AyahText, WordArabic } from '@/components/arabic';
import { Bar, Button, Dialog, EmptyState, LinkButton, Loading, Notice, Panel } from '@/components/ui';
import { ActiveTimer } from '@/domain/active-timer';
import { FRESH_HOURS, isTouched, seenEarlierSameDay, type CheckpointPatch } from '@/domain/evidence';
import { isScoringTask } from '@/domain/grading';
import { XP, xpForEvents } from '@/domain/xp';
import type { EventRow, MilestoneRow, SessionItem, SessionRow, VocabRow } from '@/domain/types';
import { sameSpelling } from '@/domain/planner';
import { markOnScreen } from '@/lib/on-screen';
import { useLive, tabId } from '@/lib/use-live';
import { formatMinutes, formatRelativeDue, studyDateOf } from '@/lib/time';
import { downloadText, exportBackup } from '@/services/backup';
import { logError } from '@/services/logs';
import { tryCounts } from '@/domain/reports';
import { markMilestonesSeen } from '@/services/plans';
import { claimSession, closeExamForGrading, endSession, eventsForSession, finalizeExam, gradeExamItem, heartbeat, saveCheckpoint, saveExamAnswer, SessionClosedError, SessionConflictError, SessionOwnershipError, setExamOverride, submitAnswer } from '@/services/study';
import { describeStorageError, getDb } from '@/storage/db';
import { usePathEvents, useStudyData, type StudyData } from '../data';
import { ContinuePath, HoldNotice, Placement, StageDots } from '../path/StepParts';
import { findStep, pathOf, syncMilestones } from '../session-start';
import { StartFeedback } from '../shared/OpenSessionDialog';
import { useStart } from '../shared/useStart';
import { formatOf, isIntroduction, showsAnswerAtOnce } from '@/domain/formats';
import { PATH } from '@/domain/path-config';
import { ContextTask, ExamTask, FlashTask, RecognitionTask, TeachTask, TypedTask, type AnswerDraft, type TaskProps } from './tasks';
import { ArabicInputTask, ChoiceTask, MatchTask, SelectAllTask, SpotTask, TypedGroupTask, WordTilesTask } from './tasks2';
import { VerbFormTask } from './verb-form-task';
import { BilingualTask, NoticeTask } from './tasks3';
import { AyahFillTask, AyahMeaningsTask } from './tasks4';

const HEARTBEAT_MS = 5_000;

function useSessionRow(id: string | null): SessionRow | undefined | null {
  const live = useLive(async () => (id ? ((await getDb().sessions.get(id)) ?? null) : null), [id]);
  return live.loading ? undefined : live.data;
}

export function SessionScreen() {
  const { data } = useStudyData();
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [resolved, setResolved] = useState(false);

  // Pick the open session once, or fall back to the most recent finished one.
  useEffect(() => {
    if (resolved) return;
    let cancelled = false;
    (async () => {
      const db = getDb();
      const open = await db.sessions.where('status').anyOf('active', 'grading').toArray();
      let pick = open.sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
      if (!pick) {
        const recent = await db.sessions.orderBy('startedAt').reverse().limit(5).toArray();
        pick = recent.find((s) => s.status === 'completed') as SessionRow;
      }
      if (!cancelled) {
        setSessionId(pick?.id ?? null);
        setResolved(true);
      }
    })().catch((err) => void logError('session.resolve', err));
    return () => {
      cancelled = true;
    };
  }, [resolved]);

  // A stage started from a finished session's summary becomes the session on screen.
  const openId = data?.openSession?.id;
  if (resolved && openId && openId !== sessionId) setSessionId(openId);

  const session = useSessionRow(sessionId);
  // While an open session is on screen, what other devices send waits (src/services/sync.ts).
  const showingOpen = !!session && (session.status === 'active' || session.status === 'grading');
  useEffect(() => {
    if (!showingOpen) return;
    markOnScreen('session', true);
    return () => markOnScreen('session', false);
  }, [showingOpen]);

  if (!data || !resolved || session === undefined) return <Loading label="Opening your session" />;
  if (!session) {
    return (
      <EmptyState title="No session is open" action={<LinkButton href="/" variant="primary">Go to Today</LinkButton>}>
        Start one from Today, the Path or Practice. Finished sessions keep their answers; there is nothing here to resume.
      </EmptyState>
    );
  }
  if (session.status === 'completed' || session.status === 'abandoned') return <Summary session={session} data={data} />;
  if (session.status === 'grading') return <ExamResults session={session} data={data} />;
  return <Runner key={session.id} session={session} data={data} />;
}

// ---------- Active session ----------

function Runner({ session, data }: { session: SessionRow; data: StudyData }) {
  const router = useRouter();
  const tab = tabId();
  const [claim, setClaim] = useState<{ owned: boolean; revision: number } | null>(null);
  const [itemKey, setItemKey] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  // `before`: the failure came before anything was checked or shown, so no answer is waiting to be saved.
  const [error, setError] = useState<{ text: string; retry: (() => void) | null; before?: boolean } | null>(null);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [paused, setPaused] = useState(false);
  const [idle, setIdle] = useState(false);
  // The card was already under way when this screen drew it: after a reload, a reopening, or in another tab.
  const [resumed, setResumed] = useState(false);
  const timerRef = useRef<ActiveTimer | null>(null);
  const idleMs = data.settings.idleSeconds * 1000;

  const item = session.items[session.position];
  const vocab = item ? data.vocabById.get(item.vocabId) : undefined;
  const done = session.items.filter((i) => i.state === 'done').length;

  // Ownership: one tab drives a session at a time. Losing it is derived from
  // the live session row (ignoring rows older than our own claim).
  const setOwned = (o: boolean, revision = session.revision) => setClaim({ owned: o, revision });
  const owned = claim === null ? null : claim.owned && (session.ownerTabId === tab || session.revision < claim.revision);
  useEffect(() => {
    let cancelled = false;
    claimSession(session.id, tab, false)
      .then((r) => !cancelled && setClaim({ owned: r.owned, revision: r.session?.revision ?? 0 }))
      .catch((err) => void logError('session.claim', err));
    return () => {
      cancelled = true;
    };
  }, [session.id, tab]);
  useEffect(() => {
    if (!owned) return;
    const id = window.setInterval(() => void heartbeat(session.id, tab).then((ok) => !ok && setClaim((c) => (c ? { ...c, owned: false } : c))), HEARTBEAT_MS);
    return () => window.clearInterval(id);
  }, [owned, session.id, tab]);

  // Active time for the current item: visible, not paused, recently interacted.
  if (item?.key !== itemKey) {
    // A new card: clear the per-card pause and idle flags during render.
    setItemKey(item?.key);
    setIdle(false);
    setPaused(false);
    setResumed(isTouched(item?.checkpoint));
  }
  useEffect(() => {
    timerRef.current = new ActiveTimer(Date.now(), idleMs, document.visibilityState === 'visible');
  }, [item?.key, idleMs]);
  useEffect(() => {
    const onVis = () => {
      const t = timerRef.current;
      if (!t) return;
      if (document.visibilityState === 'hidden') t.hidden(Date.now());
      else if (!paused) t.visible(Date.now());
    };
    const onAct = () => {
      if (paused) return;
      timerRef.current?.interaction(Date.now());
      setIdle(false);
    };
    const poll = window.setInterval(() => setIdle(!!timerRef.current?.isIdle(Date.now())), 5_000);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pointerdown', onAct);
    window.addEventListener('keydown', onAct);
    return () => {
      window.clearInterval(poll);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pointerdown', onAct);
      window.removeEventListener('keydown', onAct);
    };
  }, [paused]);

  const togglePause = () => {
    const t = timerRef.current;
    if (!t) return;
    if (paused) t.visible(Date.now());
    else t.hidden(Date.now());
    setPaused(!paused);
    setIdle(false);
  };
  const interact = useCallback(() => {
    timerRef.current?.interaction(Date.now());
  }, []);

  const fail = (err: unknown, retry: (() => void) | null) => {
    void logError('session.save', err);
    if (err instanceof SessionOwnershipError) {
      setOwned(false);
      setError(null);
    } else if (err instanceof SessionConflictError) {
      setError({ text: 'This session changed in another tab or window. The latest saved state is shown below; answer the current card again if needed.', retry: null });
    } else {
      setError({ text: `${describeStorageError(err)} This answer was NOT saved. Earlier answers in this session are safe.`, retry });
    }
  };

  // Time already spent on a card that was under way before this screen drew it.
  const carried = resumed ? (item?.checkpoint?.activeMs ?? 0) : 0;
  const startedOf = (nowMs: number) => new Date(resumed && item?.checkpoint ? item.checkpoint.startedAt : (timerRef.current?.startedAt ?? nowMs));

  const writeCheckpoint = (patch: CheckpointPatch): Promise<unknown> => {
    if (!item) return Promise.reject(new Error('No card is open.'));
    const now = new Date();
    return saveCheckpoint({ sessionId: session.id, itemKey: item.key, tabId: tab, now, patch: { ...patch, startedAt: startedOf(now.getTime()).toISOString(), activeMs: carried + (timerRef.current?.elapsed(now.getTime()) ?? 0) } });
  };
  const checkpointFailed = (err: unknown) => {
    void logError('session.checkpoint', err);
    if (err instanceof SessionOwnershipError) {
      setOwned(false);
      setError(null);
    } else if (err instanceof SessionConflictError || err instanceof SessionClosedError) {
      setError({ text: 'This session changed in another tab or window. The latest saved state is shown below; answer the current card again if needed.', retry: null });
    } else {
      setError({ text: `${describeStorageError(err)} Nothing was checked and nothing has been shown, so this card is exactly as it was. Try again.`, retry: null, before: true });
    }
  };
  /**
   * Save what the card is about to show before it shows it. False means it was
   * not saved, and the card must show nothing new: the notice above it says so.
   */
  const checkpoint = (patch: CheckpointPatch): Promise<boolean> =>
    writeCheckpoint(patch).then(
      () => {
        setError((e) => (e?.before ? null : e));
        return true;
      },
      (err) => {
        checkpointFailed(err);
        return false;
      },
    );

  // A card that shows its word and meaning the moment it is drawn is recorded as shown before it is drawn.
  const atOnce = !!item && !session.exam && showsAnswerAtOnce(item);
  const shownSaved = !atOnce || !!item?.checkpoint?.exposed;
  const [showFailed, setShowFailed] = useState(false);
  const recordShown = () =>
    void checkpoint({ exposed: true, close: { outcome: 'viewed', revealed: false, response: null } }).then((ok) => setShowFailed(!ok));
  useEffect(() => {
    if (owned && atOnce && !shownSaved) recordShown();
    // Once per card that needs it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owned, atOnce, shownSaved, item?.key]);
  // A card drawn again from its checkpoint is marked as such on the row, so that ending the session says so too. The
  // answer itself is told directly (below), so nothing depends on this write landing before a quick tap on Continue;
  // if it loses that race the card is already saved, and there is nothing to report.
  useEffect(() => {
    if (owned && resumed && item?.checkpoint && !item.checkpoint.restored) writeCheckpoint({ restored: true }).catch((err) => (err instanceof SessionOwnershipError ? setOwned(false) : undefined));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owned, resumed, item?.key]);

  const answer = (draft: AnswerDraft) => {
    if (!item || busy) return;
    const now = new Date();
    const t = timerRef.current;
    const input = {
      // Derived from the session and item, so a retry or a reload can never save it twice.
      commandId: `${session.id}:${item.key}`,
      sessionId: session.id,
      itemKey: item.key,
      expectedRevision: session.revision,
      tabId: tab,
      now,
      startedAt: startedOf(now.getTime()),
      activeMs: carried + (t?.elapsed(now.getTime()) ?? 0),
      restored: resumed,
      ...draft,
    };
    const run = () => {
      setBusy(true);
      setError(null);
      submitAnswer(input)
        .catch((err) => fail(err, run))
        .finally(() => setBusy(false));
    };
    run();
  };

  const saveExam = (a: { text: string | null; choiceId: string | null }) => {
    if (!item || busy) return;
    const now = new Date();
    const t = timerRef.current;
    const run = () => {
      setBusy(true);
      setError(null);
      saveExamAnswer({ sessionId: session.id, itemKey: item.key, expectedRevision: session.revision, tabId: tab, now, startedAt: new Date(t?.startedAt ?? now.getTime()), activeMs: t?.elapsed(now.getTime()) ?? 0, ...a })
        .catch((err) => fail(err, run))
        .finally(() => setBusy(false));
    };
    run();
  };

  const backupNow = async () => {
    try {
      const b = await exportBackup({ content: false, library: false });
      downloadText(b.fileName, b.text);
    } catch (err) {
      fail(err, null);
    }
  };

  if (owned === null) return <Loading label="Opening your session" />;
  if (!owned) {
    return (
      <Panel>
        <h1 className="text-xl font-bold">This session is open in another tab</h1>
        <p className="mt-2 text-sm text-ink-soft">Only one tab can answer at a time, so two tabs cannot overwrite each other or count an answer twice. Every answer given so far is saved.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => void claimSession(session.id, tab, true).then((r) => setOwned(r.owned, r.session?.revision ?? 0))}>
            Continue in this tab
          </Button>
          <LinkButton href="/">Go to Today</LinkButton>
        </div>
      </Panel>
    );
  }
  if (!item || !vocab) {
    return (
      <Notice tone="warn" title="A card in this session can no longer be shown">
        Its word was removed from the course after the session was built. Your saved answers are safe.
        <Button className="mt-2" onClick={() => void endSession(session.id).catch((err) => logError('session.end', err))}>
          End this session
        </Button>
      </Notice>
    );
  }

  // As the scheduler sees it: the word's answer was already on screen in this session, on a card other than a recall of this same card.
  const shownEarlier = session.items.slice(0, session.position).some((i) => i.state === 'done' && (i.vocabId === item.vocabId || !!i.group?.includes(item.vocabId)) && !(i.cardId === item.cardId && isScoringTask(i.taskType)));
  const props = { item, vocab, data, busy, onAnswer: answer, onInteract: interact, shownEarlier, checkpoint: item.checkpoint, onCheckpoint: checkpoint };
  const open = item.checkpoint;
  // What ending the session now would save for the card on screen.
  const closing = !session.exam && open?.close ? (open.close.outcome === 'viewed' ? 'shown' : open.first ? 'checked' : 'unanswered') : null;

  return (
    <div>
      <div className="mb-4 flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{session.title}</p>
          <p className="text-sm text-ink-soft" aria-live="polite">
            Card {Math.min(done + 1, session.items.length)} of {session.items.length}
            {session.exam ? '. Exam: results come at the end.' : ''}
          </p>
          <div className="mt-1.5">
            <Bar value={done} max={session.items.length} label={`${done} of ${session.items.length} cards done`} />
          </div>
        </div>
        <Button variant="quiet" aria-pressed={paused} onClick={togglePause} className="px-3">
          {paused ? <Play aria-hidden className="h-4 w-4" /> : <Pause aria-hidden className="h-4 w-4" />}
          <span className="sr-only sm:not-sr-only">{paused ? 'Resume' : 'Pause'}</span>
        </Button>
        <Button variant="quiet" onClick={() => setLeaveOpen(true)} className="px-3">
          <X aria-hidden className="h-4 w-4" />
          <span className="sr-only sm:not-sr-only">Leave</span>
        </Button>
      </div>

      {error ? (
        <Notice tone="error" className="mb-4" title={error.before ? 'Not saved, so not checked yet' : 'Not saved'} action={<>{error.retry ? <Button variant="primary" onClick={error.retry}>Try saving again</Button> : null}<Button onClick={() => void backupNow()}>Download a backup now</Button></>}>
          {error.text}
        </Notice>
      ) : null}
      {resumed && !atOnce && !paused ? (
        <Notice tone="info" className="mb-4" title="Picked up where it was left">
          {open?.first || open?.exposed
            ? 'This card had already been answered or shown when the page was left. It is back exactly as it was, and what it is saved as has not changed.'
            : open && open.hints > 0
              ? 'A hint had already been shown on this card when the page was left. It still counts as assisted.'
              : 'This card was under way when the page was left. What had been done on it is back as it was.'}
        </Notice>
      ) : null}

      {paused ? (
        <Panel className="text-center">
          <h2 className="text-lg font-semibold">Paused</h2>
          <p className="mt-1 text-sm text-ink-soft">The card is hidden and the clock is stopped. Nothing is lost.</p>
          <Button className="mt-4" variant="primary" onClick={togglePause}>
            Resume
          </Button>
        </Panel>
      ) : (
        <Panel className="settle" key={item.key}>
          {idle ? (
            <Notice tone="info" className="mb-3">
              Study time is paused after {data.settings.idleSeconds} seconds without activity. It resumes when you tap or type.
            </Notice>
          ) : null}
          {session.exam ? (
            <ExamTask item={item} vocab={vocab} data={data} busy={busy} onSave={saveExam} onInteract={interact} />
          ) : shownSaved ? (
            <Exercise {...props} />
          ) : showFailed ? (
            <Button variant="primary" onClick={recordShown}>
              Try again
            </Button>
          ) : (
            <p className="py-8 text-center text-sm text-ink-soft" role="status">
              Opening the card
            </p>
          )}
        </Panel>
      )}

      <Dialog
        open={leaveOpen}
        onClose={() => setLeaveOpen(false)}
        title="Leave this session?"
        footer={
          <>
            <Button onClick={() => setLeaveOpen(false)}>Keep going</Button>
            <Button
              onClick={() => {
                setLeaveOpen(false);
                // Ending can now save the card on screen, so it can fail as any save can: then the session stays open and says so.
                (session.exam ? closeExamForGrading(session.id) : endSession(session.id)).catch((err) => fail(err, null));
              }}
            >
              {session.exam ? 'Finish and see results' : 'End it now'}
            </Button>
            <Button variant="primary" onClick={() => router.push('/')}>
              Leave and resume later
            </Button>
          </>
        }
      >
        <p>
          {done} of {session.items.length} cards are done and already saved. If you leave, Today will offer to resume from card {Math.min(done + 1, session.items.length)}.
        </p>
        {session.exam ? <p className="mt-2 text-sm text-ink-soft">Finishing now grades only the questions you answered. Unanswered questions are not recorded as attempts, and a check finished before every question is answered does not count toward passing.</p> : <p className="mt-2 text-sm text-ink-soft">Ending now closes the session and shows the summary. Cards you did not reach stay on their schedule.</p>}
        {closing ? (
          <p className="mt-2 text-sm">
            {closing === 'shown'
              ? 'The word on screen has been shown to you, and ending now saves it as shown.'
              : closing === 'checked'
                ? 'The card on screen has been checked. Ending now saves that answer as it was checked.'
                : 'The card on screen has already shown its answer or a hint. Ending now saves it as not recalled. To say how it went instead, choose Keep going and finish the card.'}
          </p>
        ) : null}
      </Dialog>
    </div>
  );
}

/** The screen for a card, chosen by the exercise it stands for. */
function Exercise(props: TaskProps) {
  const { item } = props;
  const several = (item.group?.length ?? 0) > 1;
  switch (formatOf(item)) {
    case 'teach':
      return <TeachTask {...props} />;
    case 'mc-meaning':
      return <RecognitionTask {...props} />;
    case 'typed-meaning':
      return several ? <TypedGroupTask {...props} /> : <TypedTask {...props} />;
    case 'context-typed':
      return <TypedTask {...props} />;
    case 'context-meaning':
      return <ContextTask {...props} />;
    case 'match':
      return <MatchTask {...props} />;
    case 'spot-form':
      return <SpotTask {...props} />;
    case 'verb-form':
      return <VerbFormTask {...props} />;
    case 'contrast':
      return several ? <SelectAllTask {...props} /> : <ChoiceTask {...props} />;
    case 'bank-arabic':
      // An entry of several words is built from word tiles; a single word is chosen from six.
      return item.options?.length ? <WordTilesTask {...props} /> : <ChoiceTask {...props} />;
    case 'mc-arabic':
    case 'cloze-ar':
      return <ChoiceTask {...props} />;
    case 'typed-arabic':
      return <ArabicInputTask {...props} />;
    case 'cloze-en':
    case 'cloze-en-ar':
    case 'cloze-en-ar-typed':
      return <BilingualTask {...props} />;
    case 'notice':
      return <NoticeTask {...props} />;
    case 'ayah-typed':
    case 'ayah-self':
    case 'ayah-chosen':
      return <AyahMeaningsTask {...props} />;
    case 'ayah-fill':
    case 'ayah-fill-chosen':
      return <AyahFillTask {...props} />;
    default:
      return <FlashTask {...props} />;
  }
}

// ---------- Exam results ----------

function ExamResults({ session, data }: { session: SessionRow; data: StudyData }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Corrections show at once and are written through to the saved session.
  const [corrections, setCorrections] = useState<Record<string, boolean>>({});
  const answered = session.items.filter((i) => i.response);
  const grades = session.items.map((raw) => {
    const picked = corrections[raw.key];
    const i: SessionItem = picked === undefined || !raw.response ? raw : { ...raw, response: { ...raw.response, override: picked ? 'correct' : undefined } };
    const v = data.vocabById.get(i.vocabId);
    const extra = v ? [...(data.annotations.get(v.id)?.acceptedAnswers ?? []), ...sameSpelling(data.vocab, v).flatMap((t) => t.meanings)] : [];
    return { item: i, vocab: v, grade: gradeExamItem(i, v, extra) };
  });
  const correct = grades.filter((g) => g.grade.answered && g.grade.correct).length;
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await finalizeExam(session.id);
    } catch (err) {
      void logError('exam.finalize', err);
      setError(`${describeStorageError(err)} The results were not saved; your answers are still here.`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <h1 className="text-[1.7rem] font-bold">Exam results</h1>
      <p className="mt-1 text-ink-soft">
        {correct} of {answered.length} answered questions correct{answered.length < session.items.length ? `. ${session.items.length - answered.length} were not answered and are not recorded.` : '.'}
      </p>
      <p className="mt-2 text-sm text-ink-soft">Typed answers were checked against the exact wording in the pack. If an answer of yours means the same thing, correct it below before saving.</p>
      {session.scope?.stage === 's6' || session.scope?.stage === 's6r' ? (
        <p className="mt-2 text-sm text-ink-soft">In a step check a corrected answer is saved as correct but does not count toward passing: the word gets another look instead. If your wording is right, add it to the word&rsquo;s accepted answers on its page and it will pass by itself next time.</p>
      ) : null}
      {session.scope?.stage === 'placement' ? (
        <p className="mt-2 text-sm text-ink-soft">In a placement check a corrected answer is saved as correct but does not confirm the word: it gets another look instead. If your wording is right, add it to the word&rsquo;s accepted answers on its page and it will be confirmed by itself next time.</p>
      ) : null}
      <ol className="mt-4 space-y-3">
        {grades.map(({ item, vocab, grade }, n) => {
          if (!vocab) return null;
          const example = item.exampleId ? data.exampleById.get(item.exampleId) : undefined;
          const chosen = item.response?.choiceId ? data.vocabById.get(item.response.choiceId) : undefined;
          return (
            <Panel as="li" key={item.key} className={grade.answered ? '' : 'opacity-70'}>
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm font-semibold">
                  {n + 1}. {!grade.answered ? 'Not answered' : grade.correct ? 'Correct' : 'Incorrect'}
                  {grade.overridden ? ' (corrected by you)' : ''}
                </p>
                <WordArabic text={vocab.arabic} size="row" />
              </div>
              {example ? (
                <div className="mt-2">
                  <AyahText example={example} segmentIndex={item.segmentIndex ?? null} className="!text-[1.4rem]" />
                  <AyahSource example={example} />
                </div>
              ) : null}
              <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                <dt className="text-ink-soft">Approved</dt>
                <dd className="font-medium">{vocab.meanings.join(' / ')}</dd>
                {grade.answered ? (
                  <>
                    <dt className="text-ink-soft">You</dt>
                    <dd>{item.taskType === 'recognition' ? (chosen ? (formatOf(item) === 'mc-arabic' ? <WordArabic text={chosen.arabic} size="row" /> : chosen.meanings.join(' / ')) : 'No choice') : item.response?.text || 'Left blank'}</dd>
                  </>
                ) : null}
              </dl>
              {grade.answered && item.taskType !== 'recognition' && !grade.autoCorrect && item.response?.text ? (
                <label className="mt-2 flex min-h-11 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="h-5 w-5"
                    checked={item.response?.override === 'correct'}
                    onChange={(e) => {
                      const on = e.target.checked;
                      setCorrections((c) => ({ ...c, [item.key]: on }));
                      setExamOverride(session.id, item.key, on ? 'correct' : null).catch((err) => {
                        void logError('exam.override', err);
                        setError(`${describeStorageError(err)} The correction was not saved.`);
                      });
                    }}
                  />
                  My answer meant the same. Count it as correct.
                </label>
              ) : null}
            </Panel>
          );
        })}
      </ol>
      {error ? (
        <Notice tone="error" className="mt-4" title="Not saved">
          {error}
        </Notice>
      ) : null}
      <Button className="mt-5 w-full" variant="primary" busy={busy} onClick={() => void save()}>
        Save results
      </Button>
      <p className="mt-2 text-center text-sm text-ink-soft">Saving records each answered question once. Typed recall updates that word&rsquo;s schedule; multiple choice does not.</p>
    </div>
  );
}

// ---------- Summary ----------

function Summary({ session, data }: { session: SessionRow; data: StudyData }) {
  const [events, setEvents] = useState<EventRow[] | null>(null);
  const [fresh, setFresh] = useState<MilestoneRow[]>([]);
  const now = new Date();
  const tz = data.profile.timezone;

  useEffect(() => {
    let cancelled = false;
    eventsForSession(session.id)
      .then((e) => !cancelled && setEvents(e))
      .catch((err) => void logError('summary.events', err));
    return () => {
      cancelled = true;
    };
  }, [session.id]);
  useEffect(() => {
    syncMilestones(data, new Date())
      .then((m) => m.length && setFresh(m))
      .catch((err) => void logError('summary.milestones', err));
    // Run once per finished session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.id]);

  if (!events) return <Loading label="Adding up your session" />;

  const attempts = events.filter((e) => e.taskType !== 'teach');
  // Recall exercises. Only an answer that moved its schedule is counted as recall, as on Progress; one that moved
  // none (a second go at a card the same day, or a word in an ayah whose link nobody has confirmed) is practice.
  const recallType = attempts.filter((e) => isScoringTask(e.taskType));
  const scored = recallType.filter((e) => e.scored);
  const practice = recallType.filter((e) => !e.scored);
  // An answer given straight after the word was shown is reported apart: it is not recall yet.
  // So is one given after the word's answer was on screen earlier the same day, in whatever session that was.
  const firstTries = scored.filter((e) => e.unaided && !e.repeatInSession && !e.afterTeach);
  const unaided = firstTries.filter((e) => seenEarlierSameDay(e) !== true);
  const afterSeen = firstTries.filter((e) => seenEarlierSameDay(e) === true);
  const afterReading = scored.filter((e) => e.unaided && e.afterTeach && !e.repeatInSession);
  const closed = events.filter((e) => e.closed && e.taskType !== 'teach');
  const assisted = scored.filter((e) => e.outcome === 'correct' && !e.unaided);
  const missed = scored.filter((e) => e.outcome !== 'correct');
  const repeats = scored.filter((e) => e.repeatInSession);
  // Words shown as new in this session, each once however many times it was shown.
  const metNow = new Set(events.filter((e) => isIntroduction(e) && session.kind !== 'repair').map((e) => e.vocabId)).size;
  const recognition = attempts.filter((e) => e.taskType === 'recognition');
  // A chosen answer that came back after a miss is a repeat: it is not counted with the first tries.
  const chosen = tryCounts(recognition);
  const activeMs = attempts.reduce((n, e) => n + e.activeMs, 0);
  const teachMs = events.filter((e) => e.taskType === 'teach').reduce((n, e) => n + e.activeMs, 0);
  const notReached = session.items.filter((i) => i.state === 'pending').length;
  const stoppedEarly = notReached > 0;
  const missedWords = [...new Set(recallType.filter((e) => e.outcome !== 'correct').map((e) => e.vocabId))].map((id) => data.vocabById.get(id)).filter((v): v is VocabRow => !!v);
  const cardIds = [...new Set(scored.map((e) => e.cardId))];
  const nextDue = cardIds.map((id) => data.scheduleByCard.get(id)?.due).filter((d): d is string => !!d).sort()[0];
  const today = studyDateOf(now, tz);
  const day = data.days.find((d) => d.studyDate === today);
  const xp = [...xpForEvents(events).values()].reduce((a, b) => a + b, 0);
  const dueNow = data.schedules.filter((s) => new Date(s.due).getTime() <= now.getTime()).length;

  const nextAction = missedWords.length >= 3
    ? { href: '/practice/', label: 'Repair the words you missed', why: `${missedWords.length} words were missed in this session.` }
    : day && !day.goalMetAt && dueNow > 0
      ? { href: '/', label: 'Continue with today’s reviews', why: `${dueNow} ${dueNow === 1 ? 'review is' : 'reviews are'} still due and today’s goal is not met yet.` }
      : { href: '/path/', label: 'See where you are on the Path', why: nextDue ? `Your next review from this session is ${formatRelativeDue(nextDue, now, tz)}.` : 'Nothing from this session needs review yet.' };

  return (
    <div>
      <h1 className="text-[1.7rem] font-bold">{stoppedEarly ? 'You stopped early. Progress is saved.' : session.exam ? 'Exam saved' : 'Session complete'}</h1>
      <p className="mt-1 text-ink-soft">
        {session.title}
        {stoppedEarly ? `. ${notReached} ${notReached === 1 ? 'card was' : 'cards were'} not reached and stay on their normal schedule.` : ''}
      </p>

      {fresh.length > 0 && data.settings.celebrations ? (
        <Notice tone="milestone" className="mt-4" title={fresh.length === 1 ? 'Milestone reached' : `${fresh.length} milestones reached`} action={<Button onClick={() => { void markMilestonesSeen(fresh.map((m) => m.id)); setFresh([]); }}>Dismiss</Button>}>
          <ul className="list-disc pl-4">
            {fresh.map((m) => (
              <li key={m.id}>
                <strong>{m.title}.</strong> {m.detail}
              </li>
            ))}
          </ul>
        </Notice>
      ) : null}

      <Panel className="mt-4">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-ink-soft">Active study time</dt>
            <dd className="text-xl font-bold">{formatMinutes(activeMs + teachMs)}</dd>
            {teachMs > 0 ? <dd className="text-xs text-ink-soft">{formatMinutes(teachMs)} of it reading new words</dd> : null}
          </div>
          <div>
            <dt className="text-ink-soft">Recall attempts</dt>
            <dd className="text-xl font-bold">{scored.length}</dd>
            <dd className="text-xs text-ink-soft">moved a review date{repeats.length > 0 ? `; ${repeats.length} were same-session repeats` : ''}</dd>
          </div>
          <div>
            <dt className="text-ink-soft">Unaided correct</dt>
            <dd className="text-xl font-bold">{unaided.length}</dd>
            <dd className="text-xs text-ink-soft">first try, no hint, answer not seen recently</dd>
          </div>
          {afterSeen.length > 0 ? (
            <div>
              <dt className="text-ink-soft">Correct, seen recently</dt>
              <dd className="text-xl font-bold">{afterSeen.length}</dd>
              <dd className="text-xs text-ink-soft">the answer was on screen earlier today or within {FRESH_HOURS} hours; not counted as recall</dd>
            </div>
          ) : null}
          {afterReading.length > 0 ? (
            <div>
              <dt className="text-ink-soft">Right after reading</dt>
              <dd className="text-xl font-bold">{afterReading.length}</dd>
              <dd className="text-xs text-ink-soft">correct with the word just seen; not counted as recall</dd>
            </div>
          ) : null}
          <div>
            <dt className="text-ink-soft">Correct with a hint</dt>
            <dd className="text-xl font-bold">{assisted.length}</dd>
          </div>
          <div>
            <dt className="text-ink-soft">Missed or shown</dt>
            <dd className="text-xl font-bold">{missed.length}</dd>
          </div>
          <div>
            <dt className="text-ink-soft">New words met</dt>
            <dd className="text-xl font-bold">{metNow}</dd>
            {metNow > 0 ? <dd className="text-xs text-ink-soft">shown to you; not yet recalled</dd> : null}
          </div>
          {practice.length > 0 ? (
            <div>
              <dt className="text-ink-soft">Practice</dt>
              <dd className="text-xl font-bold">
                {practice.filter((e) => e.outcome === 'correct').length} of {practice.length}
              </dd>
              <dd className="text-xs text-ink-soft">right; moved no review date (a second go the same day, or a word in an ayah whose link nobody has confirmed)</dd>
            </div>
          ) : null}
          {recognition.length > 0 ? (
            <div>
              <dt className="text-ink-soft">Chosen answers</dt>
              <dd className="text-xl font-bold">
                {chosen.first.correct} of {chosen.first.attempts}
              </dd>
              <dd className="text-xs text-ink-soft">first tries, chosen from options; not counted as recall</dd>
              {chosen.repeat.attempts > 0 ? (
                <dd className="text-xs text-ink-soft">
                  {chosen.repeat.correct} of {chosen.repeat.attempts} on cards that came back
                </dd>
              ) : null}
            </div>
          ) : null}
          {data.settings.showXp ? (
            <div>
              <dt className="text-ink-soft">Points</dt>
              <dd className="text-xl font-bold">{xp}</dd>
              <dd className="text-xs text-ink-soft">effort only; repeats capped at {XP.repeat * XP.repeatCapPerCardPerDay} a card</dd>
              <dd className="text-xs">
                <Link className="underline underline-offset-2" href="/play/">Your level, and the games</Link>
              </dd>
            </div>
          ) : null}
        </dl>
      </Panel>

      <Panel className="mt-3">
        <h2 className="font-semibold">Today</h2>
        <p className="mt-1 text-sm">
          {day ? `${formatMinutes(day.activeMs + day.teachMs)} of your ${day.goalMinutes}-minute goal. ${day.goalMetAt ? 'Goal met.' : 'Goal not met yet; that is fine, the day still counts as a study day.'}` : 'Nothing but reading was recorded today, so today is not yet a study day.'}
        </p>
        {nextDue ? <p className="mt-1 text-sm text-ink-soft">Next review from this session: {formatRelativeDue(nextDue, now, tz)}.</p> : null}
        {metNow > 0 ? <p className="mt-1 text-sm text-ink-soft">New words count as met, not as recalled or retained. {scored.length === 0 ? 'No recall has been asked for yet: that is the next stage. ' : ''}Retention starts to show after you recall them on later days.</p> : null}
        {closed.length > 0 ? (
          <p className="mt-1 text-sm text-ink-soft">
            {closed.length === 1 ? 'One card had' : `${closed.length} cards had`} already shown {closed.length === 1 ? 'its' : 'their'} answer or a hint when the session ended, and {closed.length === 1 ? 'was' : 'were'} saved as {closed.length === 1 ? 'it' : 'they'} stood: a checked answer as checked, anything else as not recalled.
          </p>
        ) : null}
      </Panel>

      {missedWords.length > 0 ? (
        <Panel className="mt-3">
          <h2 className="font-semibold">Missed in this session</h2>
          <ul className="mt-2 divide-y divide-line">
            {missedWords.map((v) => (
              <li key={v.id}>
                <a href={`/word/?id=${encodeURIComponent(v.id)}`} className="flex min-h-11 items-center justify-between gap-3 py-1.5">
                  <span>{v.meanings.join(' / ')}</span>
                  <WordArabic text={v.arabic} size="row" />
                </a>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      <PathNext session={session} data={data} fallback={nextAction} />
    </div>
  );
}

/**
 * What comes next. After a stage, or a day's session, that is the Path: where
 * the step now stands, read from the answers, and the button for its next
 * stage. Otherwise the session's own suggestion.
 */
function PathNext({ session, data, fallback }: { session: SessionRow; data: StudyData; fallback: { href: string; label: string; why: string } }) {
  const pathEvents = usePathEvents();
  const s = useStart();
  const onPath = session.kind === 'stage' || session.kind === 'check' || session.kind === 'daily';
  const path = pathEvents && onPath ? pathOf(data, pathEvents, new Date()) : null;
  const found = path && session.scope?.unitId ? findStep(data, path, session.scope.unitId) : null;
  if (!path || (!found && (!path.current || (path.hold && !path.current.step.started)))) {
    return (
      <Panel className="mt-3">
        <h2 className="font-semibold">Next</h2>
        {path?.hold && path.current ? (
          <>
            <StartFeedback s={s} />
            <HoldNotice data={data} path={path} events={pathEvents ?? []} step={path.current.step} s={s} title="The next step is waiting" className="mt-2" />
          </>
        ) : (
          <p className="mt-1 text-sm text-ink-soft">{path?.hold ? path.hold.text : fallback.why}</p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <LinkButton href={fallback.href} variant="primary">
            {fallback.label}
          </LinkButton>
          <LinkButton href="/">Back to Today</LinkButton>
        </div>
      </Panel>
    );
  }
  const step = found?.step;
  const stage = session.scope?.stage;
  // Words introduced before steps: what their placement check found, and what it needs next, if anything.
  if (found && step && step.kind === 'earlier') {
    return (
      <Panel className="mt-3" aria-label="Placement check">
        <StartFeedback s={s} />
        <h2 className="font-semibold">{found.lesson.title}: words introduced earlier</h2>
        <Placement data={data} path={path} events={pathEvents ?? []} step={step} s={s} primary />
        <div className="mt-3 flex flex-wrap gap-2">
          <LinkButton href={`/lesson/?id=${encodeURIComponent(found.lesson.id)}`}>Back to the lesson</LinkButton>
          <LinkButton href="/" variant="quiet">
            Back to Today
          </LinkButton>
        </div>
      </Panel>
    );
  }
  // After a stage, "next" is the next stage of the same step, wherever the Path would otherwise go.
  const target = found && step && !step.ready && step.nextStage ? { lesson: found.lesson, step, stage: step.nextStage } : undefined;
  const left = step && stage && stage in step.unmet ? step.unmet[stage as keyof typeof step.unmet] : [];
  const names = (ids: string[]) => ids.map((id) => data.vocabById.get(id)?.meanings.join(' / ')).filter(Boolean).join('; ');
  return (
    <Panel className="mt-3" aria-label="Next on your Path">
      <StartFeedback s={s} />
      {step && found ? (
        <div className="mb-3 border-b border-line pb-3">
          <h2 className="font-semibold">
            {found.lesson.title}, step {step.index}
          </h2>
          <div className="mt-1.5">
            <StageDots step={step} />
          </div>
          <p className="mt-2 text-sm">
            {step.ready
              ? step.carried.length > 0
                ? `This step goes forward with ${step.carried.length} ${step.carried.length === 1 ? 'word' : 'words'} carried: ${names(step.carried)}. They will open your next sessions.`
                : 'This step is ready: every word was recalled in the check. That means you can go on today. Whether the words hold is shown by the reviews on later days.'
              : stage === 's6' || stage === 's6r'
                ? `${step.check.missed.length} ${step.check.missed.length === 1 ? 'word was' : 'words were'} missed in the check: ${names(step.check.missed)}.${step.check.lowScore !== null && step.check.needArabic.length > 0 ? ` The check as a whole scored ${Math.round(step.check.lowScore * 100)}%, under the ${data.settings.checkPassPct}% it takes, so ${step.check.needTyped.length === 0 ? 'the words' : 'words'} missed from the meaning count as well.` : ''}${step.check.firstScore !== null && step.check.firstScore < PATH.hardStepBelow ? ' That was a hard step. It is fine to stop here for today. Tomorrow the first three stages open again for the words that were missed, and the next step will be a little smaller.' : ''}`
                : left.length > 0
                  ? `${left.length} ${left.length === 1 ? 'word still needs' : 'words still need'} this stage: ${names(left)}. Going on asks only for ${left.length === 1 ? 'it' : 'them'}.`
                  : 'This stage is done.'}
          </p>
        </div>
      ) : (
        <h2 className="mb-2 font-semibold">Next on your Path</h2>
      )}
      {/* The step shown above is the one this goes on with, unless it has just become ready. */}
      <ContinuePath data={data} path={path} events={pathEvents ?? []} s={s} target={target} bare={!!target || (!!step && path.current?.step.unitId === step.unitId)} />
      <div className="mt-3">
        <LinkButton href="/" variant="quiet" className="px-0">
          Back to Today
        </LinkButton>
      </div>
    </Panel>
  );
}

export type { SessionItem };

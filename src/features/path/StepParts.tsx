'use client';

import { Check, Lock } from 'lucide-react';
import { Button, LinkButton, Notice } from '@/components/ui';
import { STAGE_INFO, STAGES, stageMinutes, type PathState, type StepState } from '@/domain/path';
import { PATH } from '@/domain/path-config';
import type { StageKind } from '@/domain/stages';
import type { EventRow, StageId } from '@/domain/types';
import { formatDateShort, studyDateOf } from '@/lib/time';
import type { StudyData } from '../data';
import { checkAction, dailyPlanFor, placementAction, startDaily, startStage, STAGE_LABEL } from '../session-start';
import type { useStart } from '../shared/useStart';

// The pieces that show a step and its seven stages, shared by Today, the Path,
// a lesson and the end of a session.

/** Seven small marks, one per stage: done, open, or not yet. */
export function StageDots({ step }: { step: StepState }) {
  const done = STAGES.filter((s) => step.stages[s] === 'done').length;
  return (
    // Sized in pixels on purpose: these are marks, not text, and seven of them must fit beside a label at any text size.
    <ol className="flex max-w-full items-center gap-[4px]" aria-label={`${done} of ${STAGES.length} stages done`}>
      {STAGES.map((s) => {
        const st = step.stages[s];
        return (
          <li key={s} title={`${STAGE_INFO[s].title}: ${st === 'done' ? 'done' : st === 'open' ? 'open' : 'not yet'}`} className={`h-[8px] w-[20px] min-w-0 shrink rounded-full ${st === 'done' ? 'bg-emerald' : st === 'open' ? 'border border-emerald bg-emerald-wash' : 'bg-surface-2'}`}>
            <span className="sr-only">
              {STAGE_INFO[s].title}: {st === 'done' ? 'done' : st === 'open' ? 'open' : 'not yet'}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** What the button for a stage says and starts. The check stage has three forms. */
export function stageAction(step: StepState, stage: StageId): { kind: StageKind; label: string; note: string } {
  // Words already on a schedule: meeting them again shows and asks by choosing only, which moves no review date.
  if (stage === 's1' && step.again) return { kind: stage, label: STAGE_INFO.s1.title, note: 'Read each word again, then pick its meaning. This does not change when it is next due for review.' };
  if (stage !== 's6') return { kind: stage, label: STAGE_INFO[stage].title, note: STAGE_INFO[stage].about };
  const kind = checkAction(step);
  const n = step.check.missed.length;
  if (kind === 'repair') {
    const deep = step.check.needArabic.length > 0 || (step.kind === 'step' && step.check.firstScore !== null && step.check.firstScore < PATH.hardStepBelow);
    return { kind, label: `Take another look at ${n} ${n === 1 ? 'word' : 'words'}`, note: `Each one is shown again beside what it is confused with, then recalled twice${deep ? ', then asked for from its meaning' : ''}. Then a short re-check.` };
  }
  if (kind === 'placement') {
    return step.check.runs === 0
      ? { kind, label: `Take the placement check · ${step.words.length} ${step.words.length === 1 ? 'word' : 'words'}`, note: 'Each word once, typed, with no hints and results at the end. The ones you recall are confirmed in one go. Only the ones missed are shown again.' }
      : { kind, label: `Re-check ${n} ${n === 1 ? 'word' : 'words'}`, note: 'Only the words the placement check missed. No hints.' };
  }
  if (kind === 's6r') return { kind, label: `Re-check ${n} ${n === 1 ? 'word' : 'words'}`, note: 'Only the words missed in the check. No hints.' };
  return { kind, label: 'Take the step check', note: STAGE_INFO.s6.about };
}

export function stepSummary(step: StepState): string {
  if (step.kind === 'earlier') {
    const n = `${step.words.length} ${step.words.length === 1 ? 'word' : 'words'} introduced before steps`;
    return step.placement === 'confirmed' ? `${n}, confirmed by the placement check` : step.placement === 'open' ? `${n}; ${step.check.missed.length} to look at again` : `${n}; placement check not taken`;
  }
  if (step.ready) {
    const refresh = step.needRefresh.length > 0 ? `; ${step.needRefresh.length} ${step.needRefresh.length === 1 ? 'needs' : 'need'} a refresh` : '';
    if (step.carried.length > 0) return `Ready, with ${step.carried.length} ${step.carried.length === 1 ? 'word' : 'words'} carried forward${refresh}`;
    return `${step.holding ? 'Holding' : 'Ready'}${refresh}`;
  }
  if (!step.started) return step.nextStage ? 'Next' : 'Not open yet';
  return step.nextStage ? `Next: ${stageAction(step, step.nextStage).label}` : 'In progress';
}

/**
 * The button that goes on with the Path, with the reason when it cannot.
 * `events` are the answers the Path was read from.
 */
export function ContinuePath({ data, path, events, s, compact = false, bare = false, target }: { data: StudyData; path: PathState; events: EventRow[]; s: ReturnType<typeof useStart>; compact?: boolean; bare?: boolean; /** Go on with this step rather than the one the Path would pick. */ target?: PathState['current'] }) {
  const cur = target ?? path.current;
  if (!cur) return compact ? null : <p className="text-sm text-ink-soft">Every step of every open lesson is ready. Reviews keep the words in play.</p>;
  const action = stageAction(cur.step, cur.stage);
  const lessonPath = path.lessons.get(cur.lesson.id);
  const stepCount = lessonPath?.steps.filter((x) => x.kind === 'step').length ?? 1;
  // A hold is about opening a new step. A step already begun, or one chosen on purpose, goes on.
  if (path.hold && !target && !cur.step.started) return <HoldNotice data={data} path={path} events={events} step={cur.step} s={s} title="The next step is waiting" />;
  return (
    <div>
      {bare ? null : (
        <>
          <p className="text-sm">
            <span className="font-semibold">{cur.lesson.title}</span>, step {cur.step.index} of {stepCount}
          </p>
          <div className="mt-1.5">
            <StageDots step={cur.step} />
          </div>
        </>
      )}
      <Button className={`${bare ? '' : 'mt-3 '}w-full sm:w-auto`} variant={compact ? 'secondary' : 'primary'} busy={s.busy} onClick={() => s.start((replace) => startStage(data, path, events, cur.step.unitId, action.kind, replace))}>
        {cur.step.started || cur.stage !== 's1' ? action.label : cur.step.again ? `Go over ${cur.step.words.length} ${cur.step.words.length === 1 ? 'word' : 'words'} you have met` : `Meet ${cur.step.words.length} new ${cur.step.words.length === 1 ? 'word' : 'words'}`}
        {action.kind === 'repair' || action.kind === 's6r' ? '' : ` · about ${stageMinutes(cur.stage, cur.step.words.length, data.settings.pathDepth)} min`}
      </Button>
      {!compact ? <p className="mt-1.5 text-sm text-ink-soft">{action.note}</p> : null}
    </div>
  );
}

/**
 * Why a new step waits, with what clears it and a way to start it anyway. A hold is advice: it is never shown without
 * a button, so a lesson can always be begun. Starting the step saves nothing extra; its first answer is what makes
 * it begun, after which nothing holds it.
 */
export function HoldNotice({ data, path, events, step, s, title, className }: { data: StudyData; path: PathState; events: EventRow[]; step: StepState; s: ReturnType<typeof useStart>; title: string; className?: string }) {
  const hold = path.hold;
  if (!hold) return null;
  const check = path.lessonChecksWaiting.map((id) => data.lessonById.get(id)).find(Boolean);
  const reviews = () => s.start((replace) => startDaily(data, dailyPlanFor(data, new Date(), null, undefined, '', path, events), replace));
  return (
    <Notice
      tone="info"
      className={className}
      title={title}
      action={
        <>
          {hold.due > 0 ? (
            <Button variant="primary" busy={s.busy} onClick={reviews}>
              Review {hold.due} due
            </Button>
          ) : null}
          {hold.kind === 'lesson-checks' && check ? (
            <LinkButton variant="primary" href={`/lesson/?id=${encodeURIComponent(check.id)}`}>
              Take a lesson check: {check.title}
            </LinkButton>
          ) : null}
          {hold.kind === 'daily-limit' ? <LinkButton href="/plan/">Change the daily limit</LinkButton> : null}
          {hold.kind === 'unconfirmed' ? <LinkButton href="/settings/">Change the limit</LinkButton> : null}
          <Button busy={s.busy} onClick={() => s.start((replace) => startStage(data, path, events, step.unitId, 's1', replace))}>
            {step.again ? 'Start this step anyway' : `Meet ${step.words.length} new ${step.words.length === 1 ? 'word' : 'words'} anyway`}
          </Button>
        </>
      }
    >
      {hold.text}
      {hold.kind === 'unconfirmed' && hold.due === 0 && hold.nextDue ? ` None is due yet; the next comes due ${hold.nextDue === studyDateOf(new Date(), data.profile.timezone) ? 'later today' : formatDateShort(hold.nextDue)}.` : ''} Starting anyway is your choice: nothing is marked ready or learned, and reviews carry on as they come due.
    </Notice>
  );
}

/**
 * Words introduced before lessons were worked in steps: what is known about
 * them, and the button for what their placement check needs next. Nothing here
 * is ever locked or waited on.
 */
export function Placement({ data, path, events, step, s, primary = false }: { data: StudyData; path: PathState; events: EventRow[]; step: StepState; s: ReturnType<typeof useStart>; primary?: boolean }) {
  const kind = placementAction(step);
  const names = (ids: string[]) => ids.map((id) => data.vocabById.get(id)?.meanings.join(' / ')).filter(Boolean).join('; ');
  const total = step.words.length;
  if (!kind) {
    return (
      <p className="mt-1 text-sm text-ink-soft">
        {step.carried.length > 0
          ? `The placement check confirmed ${total - step.carried.length} of ${total}. Still missed and carried forward: ${names(step.carried)}. They open your next sessions until recalled on two separate days.`
          : step.check.runs > 1
            ? `The placement check confirmed ${total === 1 ? 'this word' : `all ${total}`}, after another look at what it first missed.`
            : `The placement check confirmed ${total === 1 ? 'this word' : `all ${total}`} in one go. None was taught again.`}
      </p>
    );
  }
  const action = stageAction(step, 's6');
  return (
    <div className="mt-1">
      <p className="text-sm text-ink-soft">
        {step.placement === 'unknown'
          ? 'These words were introduced before lessons were worked in steps. Nothing is locked, they are not taught again, and they are reviewed on their schedule. Whether each is still held is not known until a placement check has asked it once.'
          : `The placement check confirmed ${total - step.check.missed.length} of ${total}. Missed: ${names(step.check.missed)}. Only ${step.check.missed.length === 1 ? 'that one is' : 'those are'} shown again.`}
      </p>
      <Button className="mt-2" variant={primary ? 'primary' : 'secondary'} busy={s.busy} onClick={() => s.start((replace) => startStage(data, path, events, step.unitId, kind, replace))}>
        {action.label}
      </Button>
      <p className="mt-1.5 text-sm text-ink-soft">{action.note}</p>
    </div>
  );
}

/** One step of a lesson: its words count, its state, and, for the step being worked on, each stage with its button. */
export function StepRow({ data, path, events, step, total, current, s, asSteps = 0 }: { data: StudyData; path: PathState; events: EventRow[]; step: StepState; total: number; current: boolean; s: ReturnType<typeof useStart>; /** How many steps this lesson would have, where working it in steps is on offer. */ asSteps?: number }) {
  const held = current && !step.started && path.hold;
  const today = studyDateOf(new Date(), data.profile.timezone);
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="font-semibold">
          {step.kind === 'earlier' ? 'Introduced earlier' : `Step ${step.index} of ${total}`}
          <span className="font-normal text-ink-soft"> · {step.words.length} {step.words.length === 1 ? 'word' : 'words'}</span>
        </p>
        {step.kind === 'earlier' ? (
          <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold ${step.placement === 'confirmed' ? 'border-emerald text-emerald-strong' : 'border-line text-ink-soft'}`}>
            {step.placement === 'confirmed' ? <Check aria-hidden className="h-3.5 w-3.5" /> : null}
            {step.placement === 'confirmed' ? (step.carried.length > 0 ? 'Confirmed, some carried' : 'Confirmed') : step.placement === 'open' ? 'Some to look at again' : 'Not checked yet'}
          </span>
        ) : (
          <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold ${step.ready ? 'border-emerald text-emerald-strong' : current ? 'border-ink' : 'border-line text-ink-soft'}`}>
            {step.ready ? <Check aria-hidden className="h-3.5 w-3.5" /> : !current ? <Lock aria-hidden className="h-3 w-3" /> : null}
            {step.ready ? (step.carried.length > 0 ? 'Ready, some carried' : 'Ready') : current ? 'Working on this' : 'Opens after the step before'}
          </span>
        )}
        {/* The later, separate states: whether the words have held over days. */}
        {step.holding ? <span className="rounded-full border border-gold bg-gold-wash px-2 py-0.5 text-xs font-semibold">Holding</span> : null}
        {step.needRefresh.length > 0 ? <span className="rounded-full border border-line px-2 py-0.5 text-xs font-semibold text-ink-soft">{step.needRefresh.length} {step.needRefresh.length === 1 ? 'needs' : 'need'} a refresh</span> : null}
      </div>
      {step.kind === 'earlier' ? (
        <>
          <Placement data={data} path={path} events={events} step={step} s={s} />
          {asSteps > 0 ? (
            <div className="mt-3 border-t border-line pt-3">
              <p className="text-sm text-ink-soft">
                Or go through these words the way a new lesson is worked: {asSteps} {asSteps === 1 ? 'step' : 'steps'} of a few words, each with its seven stages, the last of them a check. Your review dates and what you have recalled so far are kept, and later lessons stay open.
              </p>
              <LinkButton className="mt-2" href={`/lesson/?id=${encodeURIComponent(step.lessonId)}&steps=1`}>
                Work this lesson in steps
              </LinkButton>
            </div>
          ) : null}
        </>
      ) : (
        <div className="mt-2">
          <StageDots step={step} />
        </div>
      )}
      {/* A step finished before translating was a stage, or passed without it: the stage is there to go back to, and holds nothing. */}
      {step.kind === 'step' && step.ready && step.stages.st === 'open' ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-line px-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">{STAGE_INFO.st.title}</p>
            <p className="text-sm text-ink-soft">Not done for this step. {STAGE_INFO.st.about} The step stays ready either way.</p>
          </div>
          <Button busy={s.busy} onClick={() => s.start((replace) => startStage(data, path, events, step.unitId, 'st', replace))}>
            Translate · {stageMinutes('st', step.words.length, data.settings.pathDepth)} min
          </Button>
        </div>
      ) : null}
      {step.kind === 'step' && step.again && !step.ready && current ? <p className="mt-1.5 text-sm text-ink-soft">Words you had met before this lesson was worked in steps. Nothing waits on this step, and their review dates carry on as they were.</p> : null}
      {step.kind === 'step' && step.carried.length > 0 ? <p className="mt-1.5 text-sm text-ink-soft">Carried forward: {step.carried.map((id) => data.vocabById.get(id)?.meanings.join(' / ')).filter(Boolean).join('; ')}. They open your next sessions until recalled on two separate days.</p> : null}
      {held ? <HoldNotice data={data} path={path} events={events} step={step} s={s} title="This step is waiting" className="mt-3" /> : null}
      {current && step.kind === 'step' && !held ? (
        <ol className="mt-3 space-y-2">
          {STAGES.map((stage) => {
            const st = step.stages[stage];
            const action = stageAction(step, stage);
            const next = step.nextStage === stage;
            return (
              <li key={stage} className={`flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border px-3 py-2 ${next ? 'border-emerald/60 bg-emerald-wash/40' : 'border-line'}`}>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">
                    {STAGE_INFO[stage].title}
                    {st === 'done' ? <span className="ml-2 font-normal text-emerald-strong">{step.stageDate[stage] === today ? 'done today' : 'done'}</span> : null}
                    {st === 'done' && (stage === 's1' || stage === 's2' || stage === 's3') && step.stageCarried[stage].length > 0 ? (
                      <span className="ml-2 font-normal text-ink-soft">
                        {step.stageCarried[stage].length} carried into the next stage
                      </span>
                    ) : null}
                    {st === 'open' && stage === 'st' && step.translate.size !== null && step.translate.done > 0 && step.translate.done < step.translate.size ? (
                      <span className="ml-2 font-normal text-ink-soft">
                        in progress, {step.translate.done} of {step.translate.size}
                      </span>
                    ) : null}
                    {st === 'open' && stage !== 'st' && step.unmet[stage].length > 0 && step.unmet[stage].length < step.words.length ? (
                      <span className="ml-2 font-normal text-ink-soft">
                        in progress, {step.words.length - step.unmet[stage].length} of {step.words.length}
                      </span>
                    ) : null}
                  </p>
                  <p className="text-sm text-ink-soft">
                    {st === 'open' && step.reopened && stage !== 's6' ? `Open again after the check, for ${step.unmet[stage].length === 1 ? 'the word' : `the ${step.unmet[stage].length} words`} it missed. ` : ''}
                    {st === 'open' ? action.note : STAGE_INFO[stage].about}
                  </p>
                </div>
                {st === 'open' ? (
                  <Button variant={next ? 'primary' : 'secondary'} busy={s.busy} onClick={() => s.start((replace) => startStage(data, path, events, step.unitId, action.kind, replace))}>
                    {stage === 's6' ? action.label : `Start · ${stageMinutes(stage, step.words.length, data.settings.pathDepth)} min`}
                  </Button>
                ) : st === 'locked' ? (
                  <span className="inline-flex items-center gap-1 text-sm text-ink-soft">
                    <Lock aria-hidden className="h-3.5 w-3.5" />
                    Not yet
                  </span>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : null}
    </li>
  );
}

export { STAGE_LABEL };

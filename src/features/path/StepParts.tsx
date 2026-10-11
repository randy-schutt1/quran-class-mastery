'use client';

import { Check, Lock } from 'lucide-react';
import { Button, Notice } from '@/components/ui';
import { STAGE_INFO, STAGES, stageMinutes, type PathState, type StepState } from '@/domain/path';
import type { StageKind } from '@/domain/stages';
import type { EventRow, StageId } from '@/domain/types';
import type { StudyData } from '../data';
import { checkAction, startStage, STAGE_LABEL } from '../session-start';
import type { useStart } from '../shared/useStart';

// The pieces that show a step and its six stages, shared by Today, the Path,
// a lesson and the end of a session.

/** Six small marks, one per stage: done, open, or not yet. */
export function StageDots({ step }: { step: StepState }) {
  const done = STAGES.filter((s) => step.stages[s] === 'done').length;
  return (
    <ol className="flex items-center gap-1" aria-label={`${done} of 6 stages done`}>
      {STAGES.map((s) => {
        const st = step.stages[s];
        return (
          <li key={s} title={`${STAGE_INFO[s].title}: ${st === 'done' ? 'done' : st === 'open' ? 'open' : 'not yet'}`} className={`h-2 w-5 rounded-full ${st === 'done' ? 'bg-emerald' : st === 'open' ? 'border border-emerald bg-emerald-wash' : 'bg-surface-2'}`}>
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
  if (stage !== 's6') return { kind: stage, label: STAGE_INFO[stage].title, note: STAGE_INFO[stage].about };
  const kind = checkAction(step);
  const n = step.check.missed.length;
  if (kind === 'repair') return { kind, label: `Take another look at ${n} ${n === 1 ? 'word' : 'words'}`, note: 'Each one is shown again beside what it is confused with, then recalled twice. Then a short re-check.' };
  if (kind === 's6r') return { kind, label: `Re-check ${n} ${n === 1 ? 'word' : 'words'}`, note: 'Only the words missed in the check. No hints.' };
  return { kind, label: 'Take the step check', note: STAGE_INFO.s6.about };
}

export function stepSummary(step: StepState): string {
  if (step.kind === 'earlier') return `${step.words.length} ${step.words.length === 1 ? 'word' : 'words'} introduced before steps`;
  if (step.ready) return step.carried.length > 0 ? `Ready, with ${step.carried.length} ${step.carried.length === 1 ? 'word' : 'words'} carried forward` : 'Ready';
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
  if (path.hold && !target && !cur.step.started) {
    return (
      <Notice tone="info" title="The next step is waiting">
        {path.hold.text}
      </Notice>
    );
  }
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
        {cur.step.started || cur.stage !== 's1' ? action.label : `Meet ${cur.step.words.length} new ${cur.step.words.length === 1 ? 'word' : 'words'}`}
        {action.kind === 'repair' || action.kind === 's6r' ? '' : ` · about ${stageMinutes(cur.stage, cur.step.words.length, data.settings.pathDepth)} min`}
      </Button>
      {!compact ? <p className="mt-1.5 text-sm text-ink-soft">{action.note}</p> : null}
    </div>
  );
}

/** One step of a lesson: its words count, its state, and, for the step being worked on, each stage with its button. */
export function StepRow({ data, path, events, step, total, current, s }: { data: StudyData; path: PathState; events: EventRow[]; step: StepState; total: number; current: boolean; s: ReturnType<typeof useStart> }) {
  const held = current && !step.started && path.hold;
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="font-semibold">
          {step.kind === 'earlier' ? 'Introduced earlier' : `Step ${step.index} of ${total}`}
          <span className="font-normal text-ink-soft"> · {step.words.length} {step.words.length === 1 ? 'word' : 'words'}</span>
        </p>
        <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold ${step.ready ? 'border-emerald text-emerald-strong' : current ? 'border-ink' : 'border-line text-ink-soft'}`}>
          {step.ready ? <Check aria-hidden className="h-3.5 w-3.5" /> : !current ? <Lock aria-hidden className="h-3 w-3" /> : null}
          {step.kind === 'earlier' ? 'Nothing locked' : step.ready ? (step.carried.length > 0 ? 'Ready, some carried' : 'Ready') : current ? 'Working on this' : 'Opens after the step before'}
        </span>
      </div>
      {step.kind === 'earlier' ? (
        <p className="mt-1 text-sm text-ink-soft">These words were introduced before lessons were worked in steps. They stay as they are and are reviewed on their schedule.</p>
      ) : (
        <div className="mt-2">
          <StageDots step={step} />
        </div>
      )}
      {step.carried.length > 0 ? <p className="mt-1.5 text-sm text-ink-soft">Carried forward: {step.carried.map((id) => data.vocabById.get(id)?.meanings.join(' / ')).filter(Boolean).join('; ')}. They open your next sessions until recalled on two separate days.</p> : null}
      {held ? (
        <Notice tone="info" className="mt-3" title="This step is waiting">
          {path.hold?.text}
        </Notice>
      ) : null}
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
                    {st === 'done' ? <span className="ml-2 font-normal text-emerald-strong">done</span> : null}
                  </p>
                  <p className="text-sm text-ink-soft">{st === 'open' ? action.note : STAGE_INFO[stage].about}</p>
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

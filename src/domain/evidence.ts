import { studyDateOf } from '@/lib/time';
import { isSelfGraded } from './formats';
import type { CheckpointAnswer, EventRow, Format, ItemCheckpoint, Outcome, TaskType } from './types';

// First-response protection.
//
// A card can show its answer before the answer is saved: feedback after a
// check, a hint, "show me", a flashcard turned over. Up to 0.10.0 all of that
// lived only on the screen, so a reload between seeing the answer and saving
// the card threw it away, and the card came back blank to be answered again as
// if for the first time.
//
// Now each of those moments is first written to the session row as a
// checkpoint (services/study.ts, saveCheckpoint), and only then drawn. The
// rules for a checkpoint are here, as plain functions.

/** Marks an answer saved with this protection. See EventRow.guard. */
export const GUARD_VERSION = 1;

export interface CheckpointPatch {
  /** When this card's clock started, and the active time on it so far: kept so that ending the session can save them. */
  startedAt?: string;
  activeMs?: number;
  hints?: number;
  exposed?: boolean;
  first?: CheckpointAnswer;
  close?: CheckpointAnswer;
  ui?: Record<string, unknown>;
  restored?: boolean;
}

/**
 * Add to a checkpoint. Nothing in one can be taken back: hints only go up,
 * "the answer was shown" stays true, and the first answer is written once.
 * Saving the same patch twice changes nothing, so a retry is harmless.
 */
export function mergeCheckpoint(prev: ItemCheckpoint | undefined, patch: CheckpointPatch, at: string): ItemCheckpoint {
  const next: ItemCheckpoint = {
    v: 1,
    at: prev?.at ?? at,
    last: at,
    startedAt: prev?.startedAt ?? patch.startedAt ?? at,
    activeMs: Math.max(prev?.activeMs ?? 0, Math.max(0, Math.round(patch.activeMs ?? 0))),
    hints: Math.max(prev?.hints ?? 0, Math.max(0, Math.round(patch.hints ?? 0))),
    exposed: !!prev?.exposed || !!patch.exposed,
  };
  const first = prev?.first ?? patch.first;
  if (first) next.first = first;
  // Once a first answer stands, what closing the session would save is that answer, whatever is offered later.
  const close = prev?.first ? prev.close : (patch.close ?? prev?.close);
  if (close) next.close = close;
  const ui = { ...(prev?.ui ?? {}), ...(patch.ui ?? {}) };
  if (Object.keys(ui).length > 0) next.ui = ui;
  if (prev?.restored || patch.restored) next.restored = true;
  return next;
}

/** Has this card shown or told the learner anything yet? */
export function isTouched(cp: ItemCheckpoint | undefined): boolean {
  return !!cp && (cp.exposed || cp.hints > 0 || !!cp.first || !!cp.ui);
}

export interface AlsoAnswer {
  vocabId: string;
  outcome: Outcome;
  /** The learner corrected the check for this word by hand. */
  manualOverride?: boolean;
  /** On a whole-ayah card: how this word was answered (typed, chosen, written), when that differs from the card's own format. */
  format?: Format;
  /** What was typed, written or chosen for this word. */
  response?: string | null;
}

/** The same rule for the other words answered on one card: a checked answer stands unless the learner corrected it. */
export function settleAlso(also: AlsoAnswer[], cp: ItemCheckpoint | undefined): AlsoAnswer[] {
  const checked = cp?.first?.also;
  if (!checked) return also;
  return also.map((a) => {
    const first = checked.find((x) => x.vocabId === a.vocabId);
    if (!first) return a;
    if (a.manualOverride && first.outcome === 'incorrect' && a.outcome === 'correct') return a;
    // How the word was answered stands as it was checked, too.
    const format = first.format ?? a.format;
    const response = first.response ?? a.response;
    return { vocabId: a.vocabId, outcome: first.outcome, ...(format ? { format } : {}), ...(response !== undefined ? { response } : {}) };
  });
}

export interface SettleInput {
  outcome: Outcome;
  hintCount: number;
  revealed: boolean;
  manualOverride: boolean;
}

/**
 * What is saved for a card, given what its checkpoint already holds. The
 * screen is drawn from the checkpoint, so the two normally agree; this is the
 * rule that holds if they ever do not.
 *   - Hints that were shown are counted, whatever the screen reports.
 *   - A first answer that was checked stands. Only the learner's own "my answer
 *     meant the same" changes a miss to correct, and that is saved as a correction.
 *   - A card whose answer was asked for ("show me") is saved as shown. A card the
 *     learner marks themselves is different: turning it over is how it is answered.
 */
export function settleAnswer<T extends SettleInput>(input: T, cp: ItemCheckpoint | undefined, item: { format?: Format; taskType: TaskType }): T {
  if (!cp) return input;
  const out = { ...input, hintCount: Math.max(input.hintCount, cp.hints) };
  if (cp.first) {
    if (!(input.manualOverride && cp.first.outcome === 'incorrect' && input.outcome === 'correct')) {
      out.outcome = cp.first.outcome;
      out.revealed = cp.first.revealed;
      out.manualOverride = false;
    }
  } else if (cp.close?.revealed && !isSelfGraded(item)) {
    out.outcome = 'revealed';
    out.revealed = true;
    out.manualOverride = false;
  }
  return out;
}

/**
 * How long a word's answer must have been off the screen before a right answer
 * is read as recall. An answer given on the same study date as the last
 * recorded card about the word, or within this many hours of it (the two differ
 * across midnight), is practice on a word just seen. It is a reporting rule
 * only: it moves no schedule.
 */
export const FRESH_HOURS = 12;

/**
 * Had the word's answer been on screen recently when this card was answered,
 * given when a card about it was last saved? null: not known (the answer was
 * saved before that was recorded, and no time was supplied).
 */
export function recentlySeen(e: Pick<EventRow, 'happenedAt' | 'studyDate' | 'timezone'>, lastSeenAt: string | null | undefined): boolean | null {
  if (lastSeenAt === undefined) return null;
  if (lastSeenAt === null) return false;
  if (studyDateOf(lastSeenAt, e.timezone) === e.studyDate) return true;
  return new Date(e.happenedAt).getTime() - new Date(lastSeenAt).getTime() < FRESH_HOURS * 3_600_000;
}

/** The same, from what the answer itself recorded when it was saved. */
export function seenEarlierSameDay(e: Pick<EventRow, 'lastSeenAt' | 'happenedAt' | 'studyDate' | 'timezone'>): boolean | null {
  return recentlySeen(e, e.lastSeenAt);
}

/**
 * Who says the answer was right.
 *   checked    the app compared what was typed, written or chosen with the course
 *   self       the learner saw the answer and marked themselves
 *   corrected  the app's check said wrong and the learner counted it as right
 * Each is useful; they are not the same evidence, and are reported apart.
 */
export type Tier = 'checked' | 'self' | 'corrected';

export function tierOf(e: Pick<EventRow, 'manualOverride' | 'format' | 'taskType'>): Tier {
  return e.manualOverride ? 'corrected' : isSelfGraded(e) ? 'self' : 'checked';
}

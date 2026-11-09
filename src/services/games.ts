import { GUARD_VERSION } from '@/domain/evidence';
import { FORMATS } from '@/domain/formats';
import { GAME } from '@/domain/games';
import { cardIdOf, type EventRow } from '@/domain/types';
import { newId } from '@/lib/random';
import { splitActiveByDate, studyDateOf } from '@/lib/time';
import { getDb } from '@/storage/db';
import { bumpDays, lastSavedCardAt, RULES_VERSION } from './study';

// Saving a game's answers. Each answer is an ordinary answer in the log, so it
// syncs, backs up and is counted as study time like any other. It never moves
// a schedule: it is saved unscored with no rating, which every copy of the app
// skips when it rebuilds schedules. A round is not a session; its answers carry
// the round's id where a session's would be.

export type GameFormat = 'game-meaning' | 'game-arabic' | 'game-find';

export interface GameAnswerInput {
  roundId: string;
  /** Its place in the round, from 0. With the round's id it makes the answer's command id. */
  n: number;
  format: GameFormat;
  vocabId: string;
  outcome: 'correct' | 'incorrect';
  /** What was chosen, for Word Rush. */
  response: string | null;
  /** Ayah Hunt: the ayah, and how many of the learner's words it holds. */
  exampleId?: string | null;
  runSize?: number;
  /** The word came up earlier in the same round. */
  again: boolean;
  startedAt: Date;
  happenedAt: Date;
  activeMs: number;
}

/** A new round's id. Never the id of a session. */
export const newRoundId = (): string => `game-${newId()}`;

/**
 * Save answers given in a game, in one step, before anything about them is
 * shown. Saving the same answer again changes nothing.
 */
export async function saveGameAnswers(inputs: GameAnswerInput[]): Promise<{ events: EventRow[]; goalJustMet: boolean }> {
  const db = getDb();
  return db.transaction('rw', [db.events, db.days, db.plans, db.profile, db.settings, db.vocab], async () => {
    const [profile, settings, plans] = await Promise.all([db.profile.get('local'), db.settings.get('local'), db.plans.toArray()]);
    if (!profile || !settings) throw new Error('Profile is not set up.');
    const tz = profile.timezone;
    const events: EventRow[] = [];
    let goalJustMet = false;
    for (const g of inputs) {
      const commandId = `${g.roundId}:g${g.n}`;
      const dup = await db.events.where('commandId').equals(commandId).first();
      if (dup) {
        events.push(dup);
        continue;
      }
      const f = FORMATS[g.format];
      const cap = g.format === 'game-find' ? GAME.hunt.answerCapMs : GAME.rush.answerCapMs;
      const activeMs = Math.max(0, Math.min(cap, Math.round(g.activeMs)));
      const vocab = await db.vocab.get(g.vocabId);
      const event: EventRow = {
        id: newId(),
        commandId,
        sessionId: g.roundId,
        cardId: cardIdOf(g.vocabId, f.skill),
        vocabId: g.vocabId,
        skill: f.skill,
        taskType: f.taskType,
        outcome: g.outcome,
        rating: null,
        hintCount: 0,
        revealed: false,
        unaided: g.outcome === 'correct',
        scored: false,
        repeatInSession: g.again,
        afterTeach: false,
        manualOverride: false,
        exam: false,
        exampleId: g.exampleId ?? null,
        response: g.response,
        confidence: null,
        startedAt: g.startedAt.toISOString(),
        happenedAt: g.happenedAt.toISOString(),
        studyDate: studyDateOf(g.happenedAt, tz),
        timezone: tz,
        activeMs,
        activeByDate: splitActiveByDate(g.startedAt.getTime(), g.happenedAt.getTime(), activeMs, tz),
        gapDays: null,
        contentRev: vocab?.rev ?? 1,
        retention: settings.retentionTarget,
        format: g.format,
        unitId: null,
        stage: 'game',
        rules: RULES_VERSION,
        guard: GUARD_VERSION,
        lastSeenAt: await lastSavedCardAt(db, g.vocabId, g.happenedAt.toISOString()),
      };
      if (g.runSize) event.runSize = g.runSize;
      await db.events.add(event);
      if (await bumpDays(db, event, plans)) goalJustMet = true;
      events.push(event);
    }
    return { events, goalJustMet };
  });
}

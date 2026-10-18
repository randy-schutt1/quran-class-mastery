import Dexie from 'dexie';
import { isVocabEligible } from '@/domain/content';
import { GUARD_VERSION, mergeCheckpoint, settleAlso, settleAnswer, type AlsoAnswer, type CheckpointPatch } from '@/domain/evidence';
import { formatOf, isRecallFormat, isScoringItem, itemShape } from '@/domain/formats';
import { gradeTyped, isScoringTask, isUnaided, resolveRating } from '@/domain/grading';
import { PATH } from '@/domain/path-config';
import { applyAttempt, gapDaysSince, isDue, type MasteryPolicy } from '@/domain/scheduler';
import { isPlannedDay, planForDate } from '@/domain/streaks';
import type { DayRow, EventRow, Format, ItemCheckpoint, Outcome, PlanRow, ProfileRow, Rating, ScheduleRow, SessionItem, SessionKind, SessionRow, SettingsRow, VocabRow } from '@/domain/types';
import { newId } from '@/lib/random';
import { splitActiveByDate, studyDateOf } from '@/lib/time';
import { getDb, type AppDb } from '@/storage/db';

// The write path for study. One answer = one transaction that inserts the
// immutable event, advances that skill's schedule, checkpoints the session and
// updates the day projection. A unique command id makes retries harmless.
//
// Before a card shows anything in return for what the learner did (feedback, a
// hint, the answer), that is written to the session row as a checkpoint
// (saveCheckpoint). A checkpoint is not an answer and scores nothing. It is
// what lets the card be drawn again exactly as it was after a reload, and what
// is saved as the card's answer if the session is ended with it on screen.

export class SessionConflictError extends Error {
  constructor(message = 'This session changed in another tab.') {
    super(message);
    this.name = 'SessionConflictError';
  }
}
export class SessionOwnershipError extends Error {
  constructor() {
    super('This session is now open in another tab.');
    this.name = 'SessionOwnershipError';
  }
}
export class SessionClosedError extends Error {
  constructor() {
    super('This session has already ended.');
    this.name = 'SessionClosedError';
  }
}
export class ActiveSessionExistsError extends Error {
  constructor(readonly sessionId: string) {
    super('Another session is still open.');
    this.name = 'ActiveSessionExistsError';
  }
}

export const TEACH_CAP_MS = 20_000;
export const TASK_CAP_MS = 120_000;
export const OWNER_STALE_MS = 15_000;
/** Answers saved under "one schedule-moving attempt per card per study day". */
export const RULES_VERSION = 2;

export const policyOf = (s: Pick<SettingsRow, 'masteryMinDays' | 'masteryMinGapDays'>): MasteryPolicy => ({ minDays: s.masteryMinDays, minGapDays: s.masteryMinGapDays });

export interface NewSession {
  kind: SessionKind;
  title: string;
  exam: boolean;
  items: SessionItem[];
  budgetMinutes: number | null;
  scope: SessionRow['scope'];
}

export async function getOpenSession(db: AppDb = getDb()): Promise<SessionRow | undefined> {
  const open = await db.sessions.where('status').anyOf('active', 'grading').toArray();
  return open.sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
}

/** Start a session. Only one can be open; an existing one must be resumed or explicitly ended. */
export async function startSession(draft: NewSession, tabId: string, now = new Date(), replaceOpen = false): Promise<SessionRow> {
  const db = getDb();
  if (draft.items.length === 0) throw new Error('There is nothing to study in this session.');
  return db.transaction('rw', CARD_TABLES(db), async () => {
    const open = await db.sessions.where('status').anyOf('active', 'grading').toArray();
    if (open.length > 0) {
      if (!replaceOpen) throw new ActiveSessionExistsError(open[0].id);
      for (const s of open) {
        // A card that had already shown its answer is saved before its session is set aside, and so are an exam's answers.
        const closed = s.exam ? (await commitExamAnswers(db, s)).session : await closeOpenCard(db, s);
        await db.sessions.put({ ...closed, status: 'abandoned', endedAt: now.toISOString(), updatedAt: now.toISOString(), revision: s.revision + 1 });
      }
    }
    const plans = await db.plans.toArray();
    const iso = now.toISOString();
    const session: SessionRow = {
      id: newId(),
      kind: draft.kind,
      status: 'active',
      title: draft.title,
      exam: draft.exam,
      planVersion: Math.max(1, ...plans.map((p) => p.version)),
      budgetMinutes: draft.budgetMinutes,
      scope: draft.scope,
      items: draft.items.map((i, n) => ({ ...i, key: `i${n}`, state: 'pending' })),
      position: 0,
      startedAt: iso,
      updatedAt: iso,
      endedAt: null,
      ownerTabId: tabId,
      heartbeatAt: iso,
      revision: 1,
    };
    await db.sessions.add(session);
    return session;
  });
}

/**
 * End a session early. Completed answers are already saved and stay saved. If
 * the card on screen had already shown its answer or a hint, it is saved too,
 * as what it was: see closeOpenCard.
 */
export async function endSession(sessionId: string, now = new Date()): Promise<SessionRow | undefined> {
  const db = getDb();
  return db.transaction('rw', CARD_TABLES(db), async () => {
    const before = await db.sessions.get(sessionId);
    if (!before || before.status === 'completed' || before.status === 'abandoned') return before;
    // An exam's answers wait on the session until its results are saved. Ending it saves them as they stand.
    const s = before.exam ? (await commitExamAnswers(db, before)).session : await closeOpenCard(db, before);
    const answered = s.items.some((i) => i.state === 'done');
    const next: SessionRow = { ...s, status: answered ? 'completed' : 'abandoned', endedAt: now.toISOString(), updatedAt: now.toISOString(), revision: s.revision + 1 };
    await db.sessions.put(next);
    return next;
  });
}

/**
 * Take or confirm ownership of the open session for this tab. A second tab is
 * told the session is in use; it can take over deliberately, which makes the
 * first tab's next save fail safely instead of overwriting.
 */
export async function claimSession(sessionId: string, tabId: string, force: boolean, now = new Date()): Promise<{ owned: boolean; session: SessionRow | undefined }> {
  const db = getDb();
  return db.transaction('rw', db.sessions, async () => {
    const s = await db.sessions.get(sessionId);
    if (!s) return { owned: false, session: undefined };
    if (s.ownerTabId === tabId) {
      const next = { ...s, heartbeatAt: now.toISOString() };
      await db.sessions.put(next);
      return { owned: true, session: next };
    }
    const fresh = now.getTime() - new Date(s.heartbeatAt).getTime() < OWNER_STALE_MS;
    if (fresh && !force) return { owned: false, session: s };
    const next = { ...s, ownerTabId: tabId, heartbeatAt: now.toISOString(), revision: s.revision + 1 };
    await db.sessions.put(next);
    return { owned: true, session: next };
  });
}

export async function heartbeat(sessionId: string, tabId: string, now = new Date()): Promise<boolean> {
  const db = getDb();
  return db.transaction('rw', db.sessions, async () => {
    const s = await db.sessions.get(sessionId);
    if (!s || s.ownerTabId !== tabId) return false;
    await db.sessions.update(sessionId, { heartbeatAt: now.toISOString() });
    return true;
  });
}

function nextPendingIndex(items: SessionItem[], from: number): number {
  for (let i = from; i < items.length; i += 1) if (items[i].state === 'pending') return i;
  for (let i = 0; i < from; i += 1) if (items[i].state === 'pending') return i;
  return -1;
}

export async function bumpDays(db: AppDb, event: EventRow, plans: PlanRow[]): Promise<boolean> {
  let goalJustMet = false;
  for (const [date, ms] of Object.entries(event.activeByDate)) {
    const plan = planForDate(plans, date);
    const existing = await db.days.get(date);
    const day: DayRow = existing ?? {
      studyDate: date,
      timezone: event.timezone,
      goalMinutes: plan?.dailyMinutes ?? 10,
      planVersion: plan?.version ?? 1,
      plannedDay: isPlannedDay(plans, date),
      firstEventAt: event.happenedAt,
      activeMs: 0,
      teachMs: 0,
      attempts: 0,
      goalMetAt: null,
    };
    if (event.taskType === 'teach') day.teachMs += ms;
    else day.activeMs += ms;
    if (event.taskType !== 'teach' && date === event.studyDate) day.attempts += 1;
    // The goal counts retrieval time plus capped teaching time, and needs at
    // least one real retrieval attempt that day.
    if (!day.goalMetAt && day.attempts > 0 && day.activeMs + day.teachMs >= day.goalMinutes * 60_000) {
      day.goalMetAt = event.happenedAt;
      goalJustMet = true;
    }
    await db.days.put(day);
  }
  return goalJustMet;
}

/** Every table a saved card touches. */
const CARD_TABLES = (db: AppDb) => [db.events, db.schedules, db.sessions, db.days, db.plans, db.profile, db.settings, db.vocab, db.annotations];

export interface CheckpointInput {
  sessionId: string;
  itemKey: string;
  tabId: string;
  now: Date;
  patch: CheckpointPatch;
}

/**
 * Save what the card on screen is about to show, before it shows it. Only the
 * tab that owns the session may, and only for the card the session is on.
 * Saving the same thing twice changes nothing. It does not move the session's
 * revision, so the answer that follows is still accepted.
 */
export async function saveCheckpoint(input: CheckpointInput): Promise<ItemCheckpoint> {
  const db = getDb();
  return db.transaction('rw', db.sessions, async () => {
    const session = await db.sessions.get(input.sessionId);
    if (!session) throw new Error('Session not found.');
    if (session.status !== 'active') throw new SessionClosedError();
    if (session.ownerTabId !== input.tabId) throw new SessionOwnershipError();
    const idx = session.items.findIndex((i) => i.key === input.itemKey);
    const item = session.items[idx];
    if (!item || item.state !== 'pending' || idx !== session.position) throw new SessionConflictError('This item was already answered.');
    const iso = input.now.toISOString();
    const checkpoint = mergeCheckpoint(item.checkpoint, input.patch, iso);
    const items = session.items.map((i, n) => (n === idx ? { ...i, checkpoint } : i));
    await db.sessions.put({ ...session, items, updatedAt: iso, heartbeatAt: iso });
    return checkpoint;
  });
}

interface EventDraft {
  commandId: string;
  session: SessionRow;
  item: SessionItem;
  itemIndex: number;
  outcome: Outcome;
  hintCount: number;
  revealed: boolean;
  selfRating: Rating | null;
  response: string | null;
  manualOverride: boolean;
  confidence: number | null;
  startedAt: Date;
  happenedAt: Date;
  activeMs: number;
  timezone: string;
  settings: SettingsRow;
  vocab: VocabRow | undefined;
  spelling?: EventRow['spelling'];
  /** The card was drawn again from its checkpoint before this. */
  restored?: boolean;
  /** Saved by the session being ended, not by the learner going on. */
  closed?: boolean;
  /** From a check or exam left with questions unanswered. */
  partial?: boolean;
}

/** Cards answered since this word's answer was last on screen in this session, or null if it has not been. */
function sinceExposureOf(items: SessionItem[], index: number, vocabId: string): number | null {
  let between = 0;
  for (let i = index - 1; i >= 0; i -= 1) {
    const it = items[i];
    if (it.state !== 'done') continue;
    if (it.vocabId === vocabId || it.group?.includes(vocabId)) return between;
    between += 1;
  }
  return null;
}

/** Build the event and next schedule for one attempt. Runs inside the caller's transaction. */
async function recordAttempt(db: AppDb, d: EventDraft, plans: PlanRow[]): Promise<{ event: EventRow; schedule: ScheduleRow | null; goalJustMet: boolean }> {
  const { item, session } = d;
  const prior = session.items.slice(0, d.itemIndex).filter((i) => i.state === 'done' && (i.vocabId === item.vocabId || !!i.group?.includes(item.vocabId)));
  const repeatInSession = prior.some((i) => i.cardId === item.cardId && isScoringTask(i.taskType));
  const afterTeach = prior.some((i) => !(i.cardId === item.cardId && isScoringTask(i.taskType)));
  const scoring = isScoringItem(item);
  const studyDate = studyDateOf(d.happenedAt, d.timezone);
  const prev = scoring ? ((await db.schedules.get(item.cardId)) ?? null) : null;
  const facts = {
    taskType: item.taskType,
    outcome: d.outcome,
    hintCount: d.hintCount,
    revealed: d.revealed,
    selfRating: d.selfRating,
    capAtGood: prev === null || afterTeach || studyDateOf(prev.introducedAt, d.timezone) === studyDate,
  };
  const unaided = isUnaided(facts);
  let rating = scoring ? resolveRating(facts) : null;
  let scored = scoring;
  let practice = false;
  if (scoring) {
    // One schedule-moving attempt per card per study day. Later answers that
    // day are practice: saved, counted as study, and they leave the schedule
    // where the first one put it. A later miss still counts, once.
    const today = await db.events
      .where('cardId')
      .equals(item.cardId)
      .filter((e) => e.studyDate === studyDate && e.scored)
      .toArray();
    const missApplied = today.some((e) => e.rating === 'again');
    if (today.length > 0 && !(rating === 'again' && !missApplied)) {
      scored = false;
      practice = true;
      rating = null;
    }
  }
  const cap = item.taskType === 'teach' ? TEACH_CAP_MS : TASK_CAP_MS;
  const activeMs = Math.max(0, Math.min(cap, Math.round(d.activeMs)));
  const event: EventRow = {
    id: newId(),
    commandId: d.commandId,
    sessionId: session.id,
    cardId: item.cardId,
    vocabId: item.vocabId,
    skill: item.skill,
    taskType: item.taskType,
    outcome: d.outcome,
    rating,
    hintCount: d.hintCount,
    revealed: d.revealed,
    unaided,
    scored,
    repeatInSession,
    afterTeach,
    manualOverride: d.manualOverride,
    exam: session.exam,
    exampleId: item.exampleId ?? null,
    response: d.response,
    confidence: d.confidence,
    startedAt: d.startedAt.toISOString(),
    happenedAt: d.happenedAt.toISOString(),
    studyDate,
    timezone: d.timezone,
    activeMs,
    activeByDate: splitActiveByDate(d.startedAt.getTime(), d.happenedAt.getTime(), activeMs, d.timezone),
    gapDays: scored ? gapDaysSince(prev, studyDate) : null,
    contentRev: d.vocab?.rev ?? 1,
    retention: d.settings.retentionTarget,
    format: formatOf(item),
    unitId: item.unitId ?? null,
    stage: item.stage ?? null,
    rules: RULES_VERSION,
    sinceExposure: sinceExposureOf(session.items, d.itemIndex, item.vocabId),
    guard: GUARD_VERSION,
    lastSeenAt: await lastSavedCardAt(db, item.vocabId, d.happenedAt.toISOString()),
  };
  if (d.restored) event.restored = true;
  if (d.closed) event.closed = true;
  if (d.partial) event.partial = true;
  if (item.requeueOf && item.returnKind !== 'filler') event.returned = item.returnKind ?? 'retry';
  if (practice) event.practice = true;
  if (item.unitWords) event.unitWords = item.unitWords;
  if (item.mappingId) event.mappingId = item.mappingId;
  if (item.runSize) event.runSize = item.runSize;
  if (d.spelling) event.spelling = d.spelling;
  let schedule: ScheduleRow | null = null;
  if (scored && rating) {
    schedule = applyAttempt(
      prev,
      {
        eventId: event.id,
        cardId: item.cardId,
        vocabId: item.vocabId,
        skill: item.skill,
        rating,
        at: event.happenedAt,
        studyDate,
        retention: d.settings.retentionTarget,
        unaided,
        assisted: d.outcome === 'correct' && !unaided,
        leaked: repeatInSession || afterTeach,
      },
      policyOf(d.settings),
    );
    await db.schedules.put(schedule);
  }
  await db.events.add(event);
  const goalJustMet = await bumpDays(db, event, plans);
  return { event, schedule, goalJustMet };
}

/** When a card about this word was last saved before `before`, by the answers on this device. */
export async function lastSavedCardAt(db: AppDb, vocabId: string, before: string): Promise<string | null> {
  let last: string | null = null;
  await db.events
    .where('vocabId')
    .equals(vocabId)
    .each((e) => {
      if (e.happenedAt < before && (last === null || e.happenedAt > last)) last = e.happenedAt;
    });
  return last;
}

const stripped = (i: SessionItem): SessionItem => {
  const copy = { ...i };
  delete copy.eventId;
  delete copy.response;
  delete copy.missed;
  // A card that returns is a new card: it starts with nothing shown.
  delete copy.checkpoint;
  return copy;
};

interface CardFacts {
  outcome: Outcome;
  hintCount: number;
  revealed: boolean;
  selfRating: Rating | null;
  response: string | null;
  manualOverride: boolean;
  confidence: number | null;
  startedAt: Date;
  happenedAt: Date;
  activeMs: number;
  also: AlsoAnswer[];
  spelling?: EventRow['spelling'];
  restored?: boolean;
  closed?: boolean;
  /** On a whole-ayah card: how the card's own word was answered. */
  format?: Format;
}

/** One answered card: an event for its word, and one for each other word answered on it. */
async function recordCard(db: AppDb, commandId: string, session: SessionRow, idx: number, f: CardFacts, ctx: { profile: ProfileRow; settings: SettingsRow; plans: PlanRow[] }): Promise<{ event: EventRow; schedule: ScheduleRow | null; goalJustMet: boolean }> {
  const base = session.items[idx];
  // On a whole-ayah card each word carries its own rule: its answer can move a schedule only where a person has
  // confirmed the link, whatever the card's other words are. That is read from the card as it was built, never
  // from what the screen reports.
  const practiceOf = (vocabId: string): Pick<SessionItem, 'practiceOnly'> => {
    if (!base.ayahCard) return {};
    const own = base.ayahCard.targets.filter((t) => t.vocabId === vocabId);
    return { practiceOnly: own.length === 0 || own.some((t) => t.practice) };
  };
  const others = f.also.filter((o) => o.vocabId !== base.vocabId);
  // A whole-ayah card left before its own word was reached (the session was ended with other words of it answered):
  // nothing is saved for that word. It was never asked, and its answer was never on screen.
  const notReached = !!base.ayahCard && f.outcome === 'viewed';
  const skipOwn = notReached && others.length > 0;
  const item: SessionItem = { ...base, ...(notReached ? itemShape(base.vocabId, 'ayah-chosen') : f.format ? itemShape(base.vocabId, f.format) : {}), ...practiceOf(base.vocabId) };
  const shared = { session, itemIndex: idx, timezone: ctx.profile.timezone, settings: ctx.settings, restored: f.restored, closed: f.closed };
  let first = skipOwn
    ? null
    : await recordAttempt(
        db,
        { ...shared, commandId, item, outcome: f.outcome, hintCount: f.hintCount, revealed: f.revealed, selfRating: f.selfRating, response: f.response, manualOverride: f.manualOverride, confidence: f.confidence, startedAt: f.startedAt, happenedAt: f.happenedAt, activeMs: f.activeMs, vocab: await db.vocab.get(item.vocabId), spelling: f.spelling },
        ctx.plans,
      );
  // A card that covers several words saves one answer for each of them.
  for (const other of others) {
    // With the card's own word left out, the first of the others stands for the card: it takes the card's command id and its time.
    const lead = first === null;
    const saved = await recordAttempt(
      db,
      { ...shared, commandId: lead ? commandId : `${commandId}#${other.vocabId}`, item: { ...base, ...itemShape(other.vocabId, other.format ?? formatOf(base)), ...practiceOf(other.vocabId) }, outcome: other.outcome, hintCount: 0, revealed: other.outcome === 'revealed', selfRating: null, response: other.response ?? null, manualOverride: !!other.manualOverride, confidence: null, startedAt: lead ? f.startedAt : f.happenedAt, happenedAt: f.happenedAt, activeMs: lead ? f.activeMs : 0, vocab: await db.vocab.get(other.vocabId) },
      ctx.plans,
    );
    first ??= saved;
  }
  return first as NonNullable<typeof first>;
}

/**
 * The card a session is on, if it has already shown its answer or a hint and
 * the session is being ended: save it as what it was. A first answer that was
 * checked is saved as checked. An answer that was shown without one, or a hint
 * that was never followed by an answer, is saved as not recalled. Nothing is
 * saved for a card that showed nothing. Uses the same command id as going on
 * would have, so the card can never be saved twice. Runs inside the caller's
 * transaction and returns the session with that card done.
 */
async function closeOpenCard(db: AppDb, session: SessionRow): Promise<SessionRow> {
  if (session.exam || session.status !== 'active') return session;
  const idx = session.position;
  const item = session.items[idx];
  const cp = item?.checkpoint;
  if (!item || item.state !== 'pending' || !cp?.close) return session;
  const [profile, settings, plans] = await Promise.all([db.profile.get('local'), db.settings.get('local'), db.plans.toArray()]);
  if (!profile || !settings) return session;
  const commandId = `${session.id}:${item.key}`;
  const dup = await db.events.where('commandId').equals(commandId).first();
  const facts = settleAnswer({ outcome: cp.close.outcome, hintCount: cp.hints, revealed: cp.close.revealed, manualOverride: false }, cp, item);
  const event =
    dup ??
    (
      await recordCard(
        db,
        commandId,
        session,
        idx,
        { ...facts, selfRating: null, response: cp.close.response, confidence: null, startedAt: new Date(cp.startedAt), happenedAt: new Date(cp.last), activeMs: cp.activeMs, also: cp.close.also ?? [], spelling: cp.close.spelling, restored: cp.restored, closed: true, format: cp.close.format },
        { profile, settings, plans },
      )
    ).event;
  const items = session.items.map((i) => ({ ...i }));
  items[idx] = { ...items[idx], state: 'done', eventId: event.id, missed: facts.outcome !== 'correct' || facts.hintCount > 0 || facts.revealed };
  delete items[idx].checkpoint;
  const nextIndex = nextPendingIndex(items, idx + 1);
  return { ...session, items, position: nextIndex === -1 ? items.length : nextIndex };
}

/**
 * Review cards borrowed from the schedule so that a card returning near the
 * end of a session still has other cards in front of it. Due words first,
 * then the most recently introduced. Words already in the session are left out.
 */
async function pickFillers(db: AppDb, items: SessionItem[], count: number, format: Format, now: Date): Promise<SessionItem[]> {
  if (count <= 0) return [];
  const inSession = new Set<string>();
  for (const i of items) {
    inSession.add(i.vocabId);
    for (const g of i.group ?? []) inSession.add(g);
  }
  const rows = (await db.schedules.where('skill').equals('recall').toArray()).filter((s) => !inSession.has(s.vocabId));
  rows.sort((a, b) => Number(isDue(b, now)) - Number(isDue(a, now)) || (isDue(a, now) ? a.due.localeCompare(b.due) : b.introducedAt.localeCompare(a.introducedAt)) || a.vocabId.localeCompare(b.vocabId));
  const out: SessionItem[] = [];
  for (const s of rows) {
    if (out.length >= count) break;
    const v = await db.vocab.get(s.vocabId);
    if (!v || !isVocabEligible(v)) continue;
    out.push({ key: `f${items.length + out.length}`, ...itemShape(v.id, format), reason: 'filler', state: 'pending', returnKind: 'filler', stage: 'review' });
  }
  return out;
}

/**
 * Decide whether the card just answered comes back in this session, and put
 * it there. A miss returns after at least three other cards, first in an
 * easier form when the card has one, then as it was. Once it is answered
 * correctly it is asked once more further on, so a missed word leaves the
 * session with two correct answers. Returns are practice: they are flagged
 * and can never count as delayed recall.
 */
async function planReturn(db: AppDb, session: SessionRow, items: SessionItem[], idx: number, missed: boolean, settings: SettingsRow, now: Date): Promise<boolean> {
  const item = items[idx];
  // Chosen answers return only inside a Path stage; a multiple-choice quiz stays the length it was started at.
  if (session.exam || item.taskType === 'teach' || item.returnKind === 'filler' || !(isRecallFormat(item) || item.stage || item.requeueOf)) return false;
  // A whole ayah does not come back in its session: every answer of it has just been on screen at once.
  if (item.ayahCard) return false;
  const root = item.requeueOf ?? item.key;
  const rootItem = items.find((i) => i.key === root) ?? item;
  const family = items.filter((i) => i.key === root || i.requeueOf === root);
  const extras = family.length - 1;
  const sessionExtras = items.filter((i) => i.requeueOf && i.returnKind !== 'filler').length;
  if (extras >= PATH.maxExtrasPerWord || sessionExtras >= PATH.maxExtrasPerSession) return false;

  let kind: SessionItem['returnKind'] | null = null;
  if (missed) {
    const misses = family.filter((i) => i.missed).length;
    if (misses > PATH.maxMissReturns) return false;
    kind = !item.requeueOf && rootItem.stepDown ? 'step-down' : 'retry';
  } else if (item.returnKind === 'step-down') kind = 'retry';
  else if (item.returnKind === 'retry' && !family.some((i) => i.returnKind === 'confirm')) kind = 'confirm';
  if (!kind) return false;

  // Put a card at least `distance` cards ahead, borrowing review cards when the session is nearly over.
  const place = async (card: SessionItem, after: number, distance: number): Promise<void> => {
    const pendingAfter = items.length - (after + 1);
    if (pendingAfter >= distance) {
      items.splice(after + 1 + distance, 0, card);
      return;
    }
    const fillersSoFar = items.filter((i) => i.returnKind === 'filler').length;
    const want = Math.min(distance - pendingAfter, PATH.maxFillers - fillersSoFar);
    const rootFormat = formatOf(rootItem);
    const fillerFormat: Format = rootFormat === 'flash-meaning' || rootFormat === 'typed-meaning' ? rootFormat : settings.recallInput === 'self' ? 'flash-meaning' : 'typed-meaning';
    items.push(...(await pickFillers(db, items, want, fillerFormat, now)), card);
  };

  // The session may already hold a later card for this word in the same form
  // (a stage asks for each word twice). That card is the return: it is moved
  // to its distance rather than a second one being added beside it.
  const planned = items.findIndex((i, n) => n > idx && i.state === 'pending' && !i.requeueOf && i.cardId === rootItem.cardId && formatOf(i) === formatOf(rootItem));
  const distance = kind === 'confirm' ? PATH.confirmDistance : PATH.returnDistance;
  const takePlanned = (as: SessionItem['returnKind']): SessionItem => ({ ...items.splice(planned, 1)[0], requeueOf: root, returnKind: as, reason: 'relearn' });

  if (kind === 'step-down' && rootItem.stepDown) {
    const down: SessionItem = { ...stripped(rootItem), ...itemShape(rootItem.vocabId, rootItem.stepDown.format), choices: rootItem.stepDown.choices, stepDown: undefined, key: `${root}r${extras + 1}`, state: 'pending', reason: 'relearn', requeueOf: root, returnKind: 'step-down' };
    if (rootItem.stepDown.bare) {
      // Asked in an ayah and missed: the easier form is the word on its own.
      delete down.exampleId;
      delete down.segmentIndex;
      delete down.mappingId;
      delete down.cue;
      if (down.choices && down.choices.length === 0) delete down.choices;
    }
    if (planned >= 0) {
      // The easier card first, then the planned one its distance after that.
      const later = takePlanned('retry');
      await place(down, idx, distance);
      await place(later, items.indexOf(down), distance);
    } else await place(down, idx, distance);
    return true;
  }
  if (planned >= 0) {
    await place(takePlanned(kind), idx, distance);
    return true;
  }
  // After a correct step-down the original form is still owed, unless it is already waiting.
  if (kind === 'retry' && item.returnKind === 'step-down' && items.some((i, n) => n > idx && i.state === 'pending' && i.requeueOf === root)) return false;
  await place({ ...stripped(rootItem), key: `${root}r${extras + 1}`, state: 'pending', reason: 'relearn', requeueOf: root, returnKind: kind }, idx, distance);
  return true;
}

export interface AnswerInput {
  commandId: string;
  sessionId: string;
  itemKey: string;
  expectedRevision: number;
  tabId: string;
  now: Date;
  startedAt: Date;
  activeMs: number;
  outcome: Outcome;
  hintCount: number;
  revealed: boolean;
  selfRating?: Rating | null;
  response?: string | null;
  manualOverride?: boolean;
  confidence?: number | null;
  /** The other words answered on the same card: each pair of a matching board, each right answer of a "choose all". */
  also?: AlsoAnswer[];
  spelling?: EventRow['spelling'];
  /** The screen drew this card from its checkpoint: after a reload, a reopening, or in another tab. */
  restored?: boolean;
  /** On a whole-ayah card: how the card's own word was answered, when that differs from the format the card was built with. */
  format?: Format;
}

export interface AnswerResult {
  duplicate: boolean;
  event: EventRow;
  session: SessionRow;
  schedule: ScheduleRow | null;
  goalJustMet: boolean;
  requeued: boolean;
}

/**
 * Commit one answered item. Idempotent on commandId: a double tap, a retry
 * after a slow save or a replay after reload returns the first result and
 * changes nothing.
 */
export async function submitAnswer(input: AnswerInput): Promise<AnswerResult> {
  const db = getDb();
  return db.transaction('rw', CARD_TABLES(db), async () => {
    const existing = await db.events.where('commandId').equals(input.commandId).first();
    const session = await db.sessions.get(input.sessionId);
    if (!session) throw new Error('Session not found.');
    if (existing) {
      const schedule = existing.scored ? ((await db.schedules.get(existing.cardId)) ?? null) : null;
      return { duplicate: true, event: existing, session, schedule, goalJustMet: false, requeued: false };
    }
    if (session.status !== 'active') throw new SessionClosedError();
    if (session.ownerTabId !== input.tabId) throw new SessionOwnershipError();
    if (session.revision !== input.expectedRevision) throw new SessionConflictError();
    const idx = session.items.findIndex((i) => i.key === input.itemKey);
    const item = session.items[idx];
    if (!item || item.state !== 'pending' || idx !== session.position) throw new SessionConflictError('This item was already answered.');

    const [profile, settings, plans] = await Promise.all([db.profile.get('local'), db.settings.get('local'), db.plans.toArray()]);
    if (!profile || !settings) throw new Error('Profile is not set up.');

    // What the card had already shown stands, whatever the screen reports now.
    const cp = item.checkpoint;
    const facts = settleAnswer({ outcome: input.outcome, hintCount: input.hintCount, revealed: input.revealed, manualOverride: input.manualOverride ?? false }, cp, item);
    const { event, schedule, goalJustMet } = await recordCard(
      db,
      input.commandId,
      session,
      idx,
      { ...facts, selfRating: input.selfRating ?? null, response: input.response ?? null, confidence: input.confidence ?? null, startedAt: input.startedAt, happenedAt: input.now, activeMs: input.activeMs, also: settleAlso(input.also ?? [], cp), spelling: input.spelling, restored: !!cp?.restored || !!input.restored, format: cp?.first?.format ?? input.format },
      { profile, settings, plans },
    );

    const missed = facts.outcome !== 'correct' || facts.hintCount > 0 || facts.revealed;
    const items = session.items.map((i) => ({ ...i }));
    items[idx] = { ...items[idx], state: 'done', eventId: event.id, missed };
    delete items[idx].checkpoint;

    const requeued = await planReturn(db, session, items, idx, missed, settings, input.now);
    const nextIndex = nextPendingIndex(items, idx + 1);
    const iso = input.now.toISOString();
    const next: SessionRow = {
      ...session,
      items,
      position: nextIndex === -1 ? items.length : nextIndex,
      status: nextIndex === -1 ? 'completed' : 'active',
      endedAt: nextIndex === -1 ? iso : null,
      updatedAt: iso,
      heartbeatAt: iso,
      revision: session.revision + 1,
    };
    await db.sessions.put(next);
    return { duplicate: false, event, session: next, schedule, goalJustMet, requeued };
  });
}

export interface ExamAnswerInput {
  sessionId: string;
  itemKey: string;
  expectedRevision: number;
  tabId: string;
  now: Date;
  startedAt: Date;
  activeMs: number;
  text: string | null;
  choiceId: string | null;
}

/** Exam mode: save the raw answer and move on. Nothing is graded or shown until the end. */
export async function saveExamAnswer(input: ExamAnswerInput): Promise<SessionRow> {
  const db = getDb();
  return db.transaction('rw', db.sessions, async () => {
    const session = await db.sessions.get(input.sessionId);
    if (!session) throw new Error('Session not found.');
    const idx = session.items.findIndex((i) => i.key === input.itemKey);
    const item = session.items[idx];
    if (item?.response && item.state === 'done') return session;
    if (session.status !== 'active') throw new SessionClosedError();
    if (session.ownerTabId !== input.tabId) throw new SessionOwnershipError();
    if (session.revision !== input.expectedRevision) throw new SessionConflictError();
    if (!item || idx !== session.position) throw new SessionConflictError('This item was already answered.');
    const items = session.items.map((i) => ({ ...i }));
    items[idx] = {
      ...items[idx],
      state: 'done',
      response: { text: input.text, choiceId: input.choiceId, answeredAt: input.now.toISOString(), startedAt: input.startedAt.toISOString(), activeMs: Math.max(0, Math.min(TASK_CAP_MS, Math.round(input.activeMs))) },
    };
    const nextIndex = nextPendingIndex(items, idx + 1);
    const iso = input.now.toISOString();
    const next: SessionRow = { ...session, items, position: nextIndex === -1 ? items.length : nextIndex, status: nextIndex === -1 ? 'grading' : 'active', updatedAt: iso, heartbeatAt: iso, revision: session.revision + 1 };
    await db.sessions.put(next);
    return next;
  });
}

/** Move an exam to its results step (also used when the learner stops early). */
export async function closeExamForGrading(sessionId: string, now = new Date()): Promise<SessionRow | undefined> {
  const db = getDb();
  return db.transaction('rw', db.sessions, async () => {
    const s = await db.sessions.get(sessionId);
    if (!s || s.status !== 'active') return s;
    const next: SessionRow = { ...s, status: 'grading', updatedAt: now.toISOString(), revision: s.revision + 1 };
    await db.sessions.put(next);
    return next;
  });
}

export interface ExamGrade {
  itemKey: string;
  vocabId: string;
  taskType: SessionItem['taskType'];
  answered: boolean;
  autoCorrect: boolean;
  correct: boolean;
  overridden: boolean;
  response: string | null;
}

export function gradeExamItem(item: SessionItem, vocab: VocabRow | undefined, extraAccepted: string[]): ExamGrade {
  const r = item.response;
  const base = { itemKey: item.key, vocabId: item.vocabId, taskType: item.taskType, response: r?.text ?? r?.choiceId ?? null };
  if (!r || !vocab) return { ...base, answered: false, autoCorrect: false, correct: false, overridden: false };
  const auto = item.taskType === 'recognition' ? r.choiceId === item.vocabId : gradeTyped(r.text ?? '', vocab.meanings, extraAccepted).matched;
  const correct = r.override ? r.override === 'correct' : auto;
  return { ...base, answered: true, autoCorrect: auto, correct, overridden: !!r.override && (r.override === 'correct') !== auto };
}

/** Record or clear the learner's correction of an automatically checked exam answer. */
export async function setExamOverride(sessionId: string, itemKey: string, override: 'correct' | 'incorrect' | null): Promise<SessionRow | undefined> {
  const db = getDb();
  return db.transaction('rw', db.sessions, async () => {
    const s = await db.sessions.get(sessionId);
    if (!s || s.status !== 'grading') return s;
    const items = s.items.map((i) => {
      if (i.key !== itemKey || !i.response || i.eventId) return i;
      const response = { ...i.response };
      if (override) response.override = override;
      else delete response.override;
      return { ...i, response };
    });
    const next = { ...s, items, revision: s.revision + 1 };
    await db.sessions.put(next);
    return next;
  });
}

/**
 * Save an exam's answers: one event per answered item. Command ids derive from
 * the session and item, so saving twice cannot double count. A sitting with
 * questions unanswered marks its answers `partial`: they count as study, never
 * as a check taken. Runs inside the caller's transaction and returns the
 * session with each saved item's event id; the caller sets its status.
 */
async function commitExamAnswers(db: AppDb, session: SessionRow): Promise<{ session: SessionRow; grades: ExamGrade[] }> {
  const [profile, settings, plans] = await Promise.all([db.profile.get('local'), db.settings.get('local'), db.plans.toArray()]);
  if (!profile || !settings) throw new Error('Profile is not set up.');
  const vocabIds = [...new Set(session.items.map((i) => i.vocabId))];
  const vocabRows = (await db.vocab.bulkGet(vocabIds)).filter((v): v is VocabRow => !!v);
  const vocabById = new Map(vocabRows.map((v) => [v.id, v]));
  const notes = new Map((await db.annotations.bulkGet(vocabIds)).filter(Boolean).map((a) => [a!.vocabId, a!]));
  const allVocab = await db.vocab.toArray();
  const partial = session.items.some((i) => !i.response);

  const working: SessionRow = { ...session, items: session.items.map((i) => ({ ...i })) };
  const grades: ExamGrade[] = [];
  for (let idx = 0; idx < working.items.length; idx += 1) {
    const item = working.items[idx];
    const vocab = vocabById.get(item.vocabId);
    const siblings = vocab ? allVocab.filter((o) => o.id !== vocab.id && !o.retired && o.arabic === vocab.arabic).flatMap((o) => o.meanings) : [];
    const grade = gradeExamItem(item, vocab, [...(notes.get(item.vocabId)?.acceptedAnswers ?? []), ...siblings]);
    grades.push(grade);
    if (!grade.answered || item.eventId || !item.response) continue;
    const commandId = `${session.id}:${item.key}`;
    const dup = await db.events.where('commandId').equals(commandId).first();
    if (dup) {
      item.eventId = dup.id;
      continue;
    }
    const { event } = await recordAttempt(
      db,
      {
        commandId,
        session: working,
        item,
        itemIndex: idx,
        outcome: grade.correct ? 'correct' : 'incorrect',
        hintCount: 0,
        revealed: false,
        selfRating: 'good',
        response: item.response.text ?? item.response.choiceId,
        manualOverride: grade.overridden,
        confidence: null,
        startedAt: new Date(item.response.startedAt),
        happenedAt: new Date(item.response.answeredAt),
        activeMs: item.response.activeMs,
        timezone: profile.timezone,
        settings,
        vocab,
        partial,
      },
      plans,
    );
    item.eventId = event.id;
  }
  return { session: working, grades };
}

/** Commit an exam from its results page: its answers are saved and the session is finished. */
export async function finalizeExam(sessionId: string, now = new Date()): Promise<{ session: SessionRow; grades: ExamGrade[] }> {
  const db = getDb();
  return db.transaction('rw', CARD_TABLES(db), async () => {
    const session = await db.sessions.get(sessionId);
    if (!session) throw new Error('Session not found.');
    const { session: working, grades } = await commitExamAnswers(db, session);
    const iso = now.toISOString();
    const next: SessionRow = { ...working, status: 'completed', endedAt: iso, updatedAt: iso, revision: session.revision + 1 };
    await db.sessions.put(next);
    return { session: next, grades };
  });
}

export async function eventsForSession(sessionId: string): Promise<EventRow[]> {
  const rows = await getDb().events.where('sessionId').equals(sessionId).toArray();
  return rows.sort((a, b) => a.happenedAt.localeCompare(b.happenedAt));
}

export function isDexieAbort(err: unknown): boolean {
  return err instanceof Dexie.DexieError;
}

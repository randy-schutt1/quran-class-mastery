import { beforeEach, describe, expect, it } from 'vitest';
import { GUARD_VERSION, isTouched, mergeCheckpoint, settleAlso, settleAnswer } from '@/domain/evidence';
import { itemShape } from '@/domain/formats';
import type { CheckpointAnswer, Format, SessionItem, SessionRow } from '@/domain/types';
import { claimSession, endSession, saveCheckpoint, SessionConflictError, SessionOwnershipError, startSession, submitAnswer, type AnswerInput } from '@/services/study';
import type { AppDb } from '@/storage/db';
import { at, freshDb } from './fixtures';

// First-response protection: what a card had shown is saved before it is
// shown, and what is finally saved for the card can never be cleaner than that.

let db: AppDb;
let words: string[];
const TAB = 'tab-a';

const card = (vocabId: string, format: Format, key: string, more: Partial<SessionItem> = {}): SessionItem => ({ key, ...itemShape(vocabId, format), reason: 'due', state: 'pending', ...more });
const typed = (ids: string[]) => ids.map((id, i) => card(id, 'typed-meaning', `k${i}`));

async function open(items: SessionItem[], now = at('2026-10-09')): Promise<SessionRow> {
  return startSession({ kind: 'quiz', title: 'Test', exam: false, items, budgetMinutes: null, scope: null }, TAB, now);
}

function answer(s: SessionRow, over: Partial<AnswerInput> = {}): AnswerInput {
  const now = over.now ?? at('2026-10-09', '12:01:00');
  // The command id the session screen uses: the session and the card, so nothing can save a card twice.
  return { commandId: `${s.id}:${s.items[s.position].key}`, sessionId: s.id, itemKey: s.items[s.position].key, expectedRevision: s.revision, tabId: TAB, now, startedAt: new Date(now.getTime() - 8000), activeMs: 8000, outcome: 'correct', hintCount: 0, revealed: false, selfRating: 'good', ...over };
}

const checkpoint = (s: SessionRow, patch: Parameters<typeof saveCheckpoint>[0]['patch'], tabId = TAB, now = at('2026-10-09', '12:00:30')) => saveCheckpoint({ sessionId: s.id, itemKey: s.items[s.position].key, tabId, now, patch });
const wrong: CheckpointAnswer = { outcome: 'incorrect', revealed: false, response: 'zzz' };
const right: CheckpointAnswer = { outcome: 'correct', revealed: false, response: 'meaning' };
const shown: CheckpointAnswer = { outcome: 'revealed', revealed: true, response: null };
const hintOnly: CheckpointAnswer = { outcome: 'incorrect', revealed: false, response: null };
const live = async (s: SessionRow) => (await db.sessions.get(s.id)) as SessionRow;

beforeEach(async () => {
  ({ db } = await freshDb({ lessons: 3, wordsPerLesson: 6, withExamples: true }));
  words = (await db.vocab.orderBy('courseOrder').toArray()).map((v) => v.id);
});

describe('checkpoint rules', () => {
  it('nothing in a checkpoint can be taken back', () => {
    const a = mergeCheckpoint(undefined, { hints: 1, close: hintOnly }, 't1');
    expect(a).toMatchObject({ v: 1, at: 't1', last: 't1', hints: 1, exposed: false, close: hintOnly });
    const b = mergeCheckpoint(a, { exposed: true, first: wrong, close: wrong, ui: { text: 'zzz' } }, 't2');
    expect(b).toMatchObject({ at: 't1', last: 't2', hints: 1, exposed: true, first: wrong, close: wrong, ui: { text: 'zzz' } });
    // A later, cleaner story is refused field by field.
    const c = mergeCheckpoint(b, { hints: 0, exposed: false, first: right, close: right, ui: { result: 'correct' } }, 't3');
    expect(c.hints).toBe(1);
    expect(c.exposed).toBe(true);
    expect(c.first).toEqual(wrong);
    expect(c.close).toEqual(wrong);
    expect(c.at).toBe('t1');
    expect(c.ui).toEqual({ text: 'zzz', result: 'correct' });
  });

  it('saving the same thing twice changes nothing but the time of the last save', () => {
    const patch = { exposed: true, first: wrong, close: wrong, ui: { text: 'zzz' }, activeMs: 4000, startedAt: 's' };
    const once = mergeCheckpoint(undefined, patch, 't1');
    expect({ ...mergeCheckpoint(once, patch, 't1') }).toEqual(once);
    expect(mergeCheckpoint(once, { ...patch, activeMs: 1000 }, 't2').activeMs).toBe(4000);
  });

  it('knows a card that has shown nothing from one that has', () => {
    expect(isTouched(undefined)).toBe(false);
    expect(isTouched(mergeCheckpoint(undefined, {}, 't'))).toBe(false);
    expect(isTouched(mergeCheckpoint(undefined, { hints: 1 }, 't'))).toBe(true);
    expect(isTouched(mergeCheckpoint(undefined, { exposed: true }, 't'))).toBe(true);
    expect(isTouched(mergeCheckpoint(undefined, { ui: { matched: [] } }, 't'))).toBe(true);
  });

  it('a checked first answer stands; only the learner’s own correction changes a miss', () => {
    const item = itemShape('w', 'typed-meaning');
    const cp = mergeCheckpoint(undefined, { exposed: true, first: wrong, close: wrong }, 't');
    expect(settleAnswer({ outcome: 'correct', hintCount: 0, revealed: false, manualOverride: false }, cp, item)).toMatchObject({ outcome: 'incorrect', manualOverride: false });
    expect(settleAnswer({ outcome: 'correct', hintCount: 0, revealed: false, manualOverride: true }, cp, item)).toMatchObject({ outcome: 'correct', manualOverride: true });
    // A right first answer cannot be made a correction, and stays right.
    const ok = mergeCheckpoint(undefined, { exposed: true, first: right, close: right }, 't');
    expect(settleAnswer({ outcome: 'correct', hintCount: 0, revealed: false, manualOverride: true }, ok, item)).toMatchObject({ outcome: 'correct', manualOverride: false });
    expect(settleAnswer({ outcome: 'incorrect', hintCount: 0, revealed: false, manualOverride: false }, ok, item)).toMatchObject({ outcome: 'correct' });
  });

  it('hints that were shown are counted, and an answer that was asked for is saved as shown', () => {
    const item = itemShape('w', 'typed-meaning');
    const hinted = mergeCheckpoint(undefined, { hints: 2, close: hintOnly }, 't');
    expect(settleAnswer({ outcome: 'correct', hintCount: 0, revealed: false, manualOverride: false }, hinted, item)).toMatchObject({ outcome: 'correct', hintCount: 2 });
    const gaveUp = mergeCheckpoint(undefined, { exposed: true, close: shown }, 't');
    expect(settleAnswer({ outcome: 'correct', hintCount: 0, revealed: false, manualOverride: false }, gaveUp, item)).toMatchObject({ outcome: 'revealed', revealed: true });
  });

  it('a card the learner marks themselves is different: turning it over is how it is answered', () => {
    const turned = mergeCheckpoint(undefined, { exposed: true, close: shown }, 't');
    for (const format of ['flash-meaning', 'say-arabic', 'context-meaning'] as Format[]) {
      expect(settleAnswer({ outcome: 'correct', hintCount: 0, revealed: false, manualOverride: false }, turned, itemShape('w', format))).toMatchObject({ outcome: 'correct', revealed: false });
    }
  });

  it('the other words on a card follow the same rule', () => {
    const cp = mergeCheckpoint(undefined, { exposed: true, first: { ...wrong, also: [{ vocabId: 'b', outcome: 'incorrect' }, { vocabId: 'c', outcome: 'correct' }] } }, 't');
    expect(settleAlso([{ vocabId: 'b', outcome: 'correct' }, { vocabId: 'c', outcome: 'incorrect' }, { vocabId: 'd', outcome: 'correct' }], cp)).toEqual([{ vocabId: 'b', outcome: 'incorrect' }, { vocabId: 'c', outcome: 'correct' }, { vocabId: 'd', outcome: 'correct' }]);
    expect(settleAlso([{ vocabId: 'b', outcome: 'correct', manualOverride: true }], cp)).toEqual([{ vocabId: 'b', outcome: 'correct', manualOverride: true }]);
    expect(settleAlso([{ vocabId: 'b', outcome: 'correct' }], undefined)).toEqual([{ vocabId: 'b', outcome: 'correct' }]);
  });
});

describe('a card that showed its answer cannot be answered again as new', () => {
  it('wrong, checked, then offered as right: saved as wrong (the reload after feedback)', async () => {
    const s = await open(typed(words.slice(0, 3)));
    await checkpoint(s, { exposed: true, first: wrong, close: wrong, ui: { text: 'zzz', result: 'wrong' } });
    // What a blank card after a reload used to send.
    const r = await submitAnswer(answer(await live(s), { outcome: 'correct', response: 'meaning' }));
    expect(r.event).toMatchObject({ outcome: 'incorrect', unaided: false, rating: 'again', manualOverride: false, guard: GUARD_VERSION });
    expect((await db.schedules.get(`${words[0]}|recall`))?.stats).toMatchObject({ attempts: 1, unaidedCorrect: 0, lastResult: 'fail' });
    expect(await db.events.count()).toBe(1);
  });

  it('the checkpoint is on the session row, so a reload, a reopening and another tab all find it', async () => {
    const s = await open(typed(words.slice(0, 3)));
    await checkpoint(s, { hints: 1, close: hintOnly });
    await checkpoint(s, { exposed: true, first: wrong, close: wrong, ui: { text: 'zzz', result: 'wrong' } });
    // Nothing is scored by a checkpoint, and the session has not moved.
    expect(await db.events.count()).toBe(0);
    expect(await db.schedules.count()).toBe(0);
    const row = await live(s);
    expect(row.revision).toBe(s.revision);
    expect(row.position).toBe(0);
    expect(row.items[0].checkpoint).toMatchObject({ hints: 1, exposed: true, first: wrong, ui: { text: 'zzz', result: 'wrong' } });

    // Another tab may not write to it, and when it takes the session over it finds the same record.
    await expect(checkpoint(s, { hints: 5 }, 'tab-b')).rejects.toBeInstanceOf(SessionOwnershipError);
    const taken = await claimSession(s.id, 'tab-b', true, at('2026-10-09', '12:00:40'));
    expect(taken.session?.items[0].checkpoint?.first).toEqual(wrong);
    await expect(checkpoint(s, { hints: 5 })).rejects.toBeInstanceOf(SessionOwnershipError);
    await checkpoint(taken.session as SessionRow, { restored: true }, 'tab-b');
    const r = await submitAnswer({ ...answer(taken.session as SessionRow, { outcome: 'correct' }), tabId: 'tab-b' });
    expect(r.event).toMatchObject({ outcome: 'incorrect', hintCount: 1, unaided: false, restored: true });
    // The first tab's copy of the card can no longer save anything.
    await expect(submitAnswer(answer(s, { commandId: 'stale' }))).rejects.toBeInstanceOf(SessionOwnershipError);
    expect(await db.events.count()).toBe(1);
  });

  it('the answer is marked as restored when the screen says it drew the card from its checkpoint, whether or not the row was marked first', async () => {
    const s = await open(typed(words.slice(0, 2)));
    await checkpoint(s, { exposed: true, first: wrong, close: wrong });
    // The mark on the row lost the race with a quick Continue: the answer still says so.
    const r = await submitAnswer(answer(await live(s), { outcome: 'incorrect', restored: true }));
    expect(r.event.restored).toBe(true);
    // And a card answered straight through is not marked.
    const next = await submitAnswer(answer(r.session, { outcome: 'correct' }));
    expect(next.event.restored).toBeUndefined();
  });

  it('a hint taken before an interruption is still counted', async () => {
    const s = await open(typed(words.slice(0, 2)));
    await checkpoint(s, { hints: 1, close: hintOnly });
    const r = await submitAnswer(answer(await live(s), { outcome: 'correct', hintCount: 0 }));
    expect(r.event).toMatchObject({ outcome: 'correct', hintCount: 1, unaided: false, rating: 'again' });
    expect((await db.schedules.get(`${words[0]}|recall`))?.stats.lastResult).toBe('assisted');
  });

  it('"show me" before an interruption is still saved as shown', async () => {
    const s = await open(typed(words.slice(0, 2)));
    await checkpoint(s, { exposed: true, close: shown, ui: { text: '', result: 'gave-up' } });
    const r = await submitAnswer(answer(await live(s), { outcome: 'correct' }));
    expect(r.event).toMatchObject({ outcome: 'revealed', revealed: true, unaided: false, rating: 'again' });
  });

  it('a right first answer stays right, and is saved once however often it is sent', async () => {
    const s = await open(typed(words.slice(0, 2)));
    await checkpoint(s, { exposed: true, first: right, close: right, ui: { text: 'meaning', result: 'correct' } });
    await checkpoint(s, { exposed: true, first: right, close: right, ui: { text: 'meaning', result: 'correct' } });
    const cmd = answer(await live(s), { outcome: 'correct', selfRating: 'good' });
    const [a, b] = await Promise.all([submitAnswer(cmd), submitAnswer(cmd)]);
    const c = await submitAnswer(cmd);
    expect([a.duplicate, b.duplicate, c.duplicate].filter(Boolean).length).toBe(2);
    expect(a.event).toMatchObject({ outcome: 'correct', unaided: true, rating: 'good', guard: GUARD_VERSION, lastSeenAt: null });
    expect(a.event.restored).toBeUndefined();
    expect(a.event.closed).toBeUndefined();
    expect(await db.events.count()).toBe(1);
    expect((await db.schedules.get(`${words[0]}|recall`))?.fsrs.reps).toBe(1);
    expect((await db.days.get('2026-10-09'))?.attempts).toBe(1);
    // The card is done and carries no checkpoint; the next card starts with none.
    const row = await live(s);
    expect(row.items[0].checkpoint).toBeUndefined();
    expect(row.items[1].checkpoint).toBeUndefined();
  });

  it('a flashcard turned over and then marked is saved as marked', async () => {
    const s = await open([card(words[0], 'flash-meaning', 'k0'), card(words[1], 'flash-meaning', 'k1')]);
    await checkpoint(s, { exposed: true, close: shown });
    const r = await submitAnswer(answer(await live(s), { outcome: 'correct', selfRating: 'good' }));
    expect(r.event).toMatchObject({ outcome: 'correct', unaided: true, revealed: false, rating: 'good' });
  });

  it('a missed card that returns later in the session returns with nothing shown', async () => {
    const s = await open(typed(words.slice(0, 6)));
    await checkpoint(s, { exposed: true, first: wrong, close: wrong, ui: { text: 'zzz', result: 'wrong' } });
    const r = await submitAnswer(answer(await live(s), { outcome: 'incorrect' }));
    expect(r.requeued).toBe(true);
    const back = r.session.items.filter((i) => i.requeueOf === 'i0');
    expect(back.length).toBeGreaterThan(0);
    expect(back.every((i) => i.checkpoint === undefined)).toBe(true);
  });

  it('a checkpoint is refused for a card the session is not on, and for a session that has ended', async () => {
    const s = await open(typed(words.slice(0, 2)));
    await expect(saveCheckpoint({ sessionId: s.id, itemKey: s.items[1].key, tabId: TAB, now: at('2026-10-09'), patch: { hints: 1 } })).rejects.toBeInstanceOf(SessionConflictError);
    await endSession(s.id);
    await expect(checkpoint(s, { hints: 1 })).rejects.toThrow('already ended');
  });

  it('if the checkpoint cannot be saved nothing is recorded, and trying again works', async () => {
    const s = await open(typed(words.slice(0, 2)));
    const original = db.sessions.put.bind(db.sessions);
    db.sessions.put = (() => {
      const e = new Error('Quota exceeded');
      e.name = 'QuotaExceededError';
      return Promise.reject(e);
    }) as unknown as typeof db.sessions.put;
    await expect(checkpoint(s, { exposed: true, first: wrong, close: wrong })).rejects.toThrow();
    db.sessions.put = original;
    expect((await live(s)).items[0].checkpoint).toBeUndefined();
    await checkpoint(s, { exposed: true, first: wrong, close: wrong });
    expect((await live(s)).items[0].checkpoint?.first).toEqual(wrong);
  });
});

describe('ending a session with a card that has shown its answer', () => {
  it('a checked answer is saved as it was checked, once, at the time it was given', async () => {
    const s = await open(typed(words.slice(0, 3)));
    await checkpoint(s, { exposed: true, first: wrong, close: wrong, activeMs: 9000, startedAt: at('2026-10-09', '12:00:10').toISOString() }, TAB, at('2026-10-09', '12:00:30'));
    const ended = await endSession(s.id, at('2026-10-09', '15:00:00'));
    expect(ended?.status).toBe('completed');
    const [e] = await db.events.toArray();
    expect(e).toMatchObject({ outcome: 'incorrect', rating: 'again', scored: true, closed: true, guard: GUARD_VERSION, commandId: `${s.id}:i0`, activeMs: 9000 });
    expect(e.happenedAt).toBe(at('2026-10-09', '12:00:30').toISOString());
    expect(ended?.items[0]).toMatchObject({ state: 'done', eventId: e.id, missed: true });
    expect(ended?.items[0].checkpoint).toBeUndefined();
    // Ending again, or the card's own save arriving late, adds nothing.
    await endSession(s.id);
    const late = await submitAnswer(answer(s, { outcome: 'correct' }));
    expect(late.duplicate).toBe(true);
    expect(await db.events.count()).toBe(1);
    expect((await db.schedules.get(`${words[0]}|recall`))?.stats.attempts).toBe(1);
  });

  it('an answer that was shown, a hint with no answer, and a flashcard left turned over are each saved as not recalled', async () => {
    for (const [format, patch, outcome, more] of [
      ['typed-meaning', { exposed: true, close: shown }, 'revealed', { revealed: true, hintCount: 0 }],
      ['typed-meaning', { hints: 1, close: hintOnly }, 'incorrect', { revealed: false, hintCount: 1 }],
      ['flash-meaning', { exposed: true, close: shown }, 'revealed', { revealed: true, hintCount: 0 }],
    ] as const) {
      ({ db } = await freshDb({ lessons: 1, wordsPerLesson: 4 }));
      const ids = (await db.vocab.toArray()).map((v) => v.id);
      const s = await open([card(ids[0], format, 'a'), card(ids[1], format, 'b')]);
      await checkpoint(s, patch);
      await endSession(s.id);
      const [e] = await db.events.toArray();
      expect(e).toMatchObject({ outcome, unaided: false, rating: 'again', closed: true, ...more });
    }
  });

  it('a word shown to be read is saved as shown and moves no schedule; a card that showed nothing is not saved at all', async () => {
    const s = await open([card(words[0], 'teach', 'a'), card(words[1], 'typed-meaning', 'b')]);
    await checkpoint(s, { exposed: true, close: { outcome: 'viewed', revealed: false, response: null } });
    await endSession(s.id);
    const [e] = await db.events.toArray();
    expect(e).toMatchObject({ taskType: 'teach', outcome: 'viewed', scored: false, rating: null, closed: true });
    expect(await db.schedules.count()).toBe(0);

    const s2 = await open(typed(words.slice(2, 4)), at('2026-10-09', '13:00:00'));
    const ended = await endSession(s2.id);
    expect(ended?.status).toBe('abandoned');
    expect(await db.events.count()).toBe(1);
  });

  it('starting another session over an open one saves its exposed card first', async () => {
    const s = await open(typed(words.slice(0, 3)));
    await checkpoint(s, { exposed: true, close: shown });
    const next = await startSession({ kind: 'quiz', title: 'Next', exam: false, items: typed(words.slice(0, 3)), budgetMinutes: null, scope: null }, TAB, at('2026-10-09', '12:10:00'), true);
    expect((await live(s)).status).toBe('abandoned');
    const [e] = await db.events.toArray();
    expect(e).toMatchObject({ vocabId: words[0], outcome: 'revealed', closed: true });

    // The same word, asked again in the new session on the same day: the answer is on record as seen.
    const r = await submitAnswer(answer(next, { now: at('2026-10-09', '12:11:00') }));
    expect(r.event.lastSeenAt).toBe(e.happenedAt);
    // The day's one schedule-moving attempt was the shown card: this one is practice.
    expect(r.event).toMatchObject({ outcome: 'correct', scored: false, practice: true, rating: null });
    expect((await db.schedules.get(`${words[0]}|recall`))?.stats).toMatchObject({ attempts: 1, unaidedCorrect: 0, lastResult: 'fail' });
  });

  it('if saving the exposed card fails the session is not ended and nothing is half-written', async () => {
    const s = await open(typed(words.slice(0, 2)));
    await checkpoint(s, { exposed: true, first: wrong, close: wrong });
    const original = db.days.put.bind(db.days);
    db.days.put = (() => Promise.reject(Object.assign(new Error('Quota exceeded'), { name: 'QuotaExceededError' }))) as unknown as typeof db.days.put;
    await expect(endSession(s.id)).rejects.toThrow();
    db.days.put = original;
    expect(await db.events.count()).toBe(0);
    expect((await live(s)).status).toBe('active');
    expect((await live(s)).items[0].checkpoint?.first).toEqual(wrong);
    await endSession(s.id);
    expect(await db.events.count()).toBe(1);
  });
});

describe('several words on one card', () => {
  it('checked answers stand for each word, and a correction is saved against the word it corrects', async () => {
    const group = words.slice(0, 3);
    const s = await open([card(group[0], 'typed-meaning', 'g', { group }), card(words[4], 'typed-meaning', 'x')]);
    const first: CheckpointAnswer = { outcome: 'correct', revealed: false, response: 'a | b', also: [{ vocabId: group[1], outcome: 'incorrect' }, { vocabId: group[2], outcome: 'correct' }] };
    await checkpoint(s, { exposed: true, first, close: first });
    await submitAnswer(answer(await live(s), { outcome: 'correct', manualOverride: true, also: [{ vocabId: group[1], outcome: 'correct', manualOverride: true }, { vocabId: group[2], outcome: 'incorrect' }] }));
    const by = new Map((await db.events.toArray()).map((e) => [e.vocabId, e]));
    expect(by.get(group[0])).toMatchObject({ outcome: 'correct', manualOverride: false });
    expect(by.get(group[1])).toMatchObject({ outcome: 'correct', manualOverride: true });
    expect(by.get(group[2])).toMatchObject({ outcome: 'correct', manualOverride: false });
  });

  it('ending the session saves every word of a checked card', async () => {
    const group = words.slice(0, 2);
    const s = await open([card(group[0], 'match', 'g', { group }), card(words[4], 'typed-meaning', 'x')]);
    const first: CheckpointAnswer = { outcome: 'incorrect', revealed: false, response: null, also: [{ vocabId: group[1], outcome: 'correct' }] };
    await checkpoint(s, { exposed: true, first, close: first, ui: { matched: group, slips: [group[0]] } });
    await endSession(s.id);
    const events = await db.events.toArray();
    expect(events.map((e) => [e.vocabId, e.outcome, e.scored, e.closed]).sort()).toEqual([[group[0], 'incorrect', false, true], [group[1], 'correct', false, true]].sort());
    expect(await db.schedules.count()).toBe(0);
  });
});

describe('answers saved before the protection existed', () => {
  it('are left exactly as they are, and read as "not known" rather than as clean or as failed', async () => {
    const old = { id: 'old-1', commandId: 'old-cmd-1', sessionId: null, cardId: `${words[0]}|recall`, vocabId: words[0], skill: 'recall' as const, taskType: 'typed' as const, outcome: 'correct' as const, rating: 'good' as const, hintCount: 0, revealed: false, unaided: true, scored: true, repeatInSession: false, afterTeach: false, manualOverride: false, exam: false, exampleId: null, response: null, confidence: null, startedAt: at('2026-10-01').toISOString(), happenedAt: at('2026-10-01').toISOString(), studyDate: '2026-10-01', timezone: 'America/New_York', activeMs: 5000, activeByDate: { '2026-10-01': 5000 }, gapDays: null, contentRev: 1, retention: 0.9 };
    await db.events.add(old);
    const s = await open(typed(words.slice(0, 2)));
    const r = await submitAnswer(answer(s));
    expect(await db.events.get('old-1')).toEqual(old);
    expect((await db.events.get('old-1'))?.guard).toBeUndefined();
    // The new answer knows the old card as the last time the word was on record.
    expect(r.event.lastSeenAt).toBe(old.happenedAt);
    expect(r.event.guard).toBe(GUARD_VERSION);
  });
});

describe('what a session holds when it is backed up', () => {
  it('a backup carries an open card’s checkpoint; a restore closes that session, as it always has, and saves nothing for the card (a stated limit)', async () => {
    const { exportBackup, inspectBackup, restoreBackup, resetData } = await import('@/services/backup');
    const s = await open(typed(words.slice(0, 2)));
    await checkpoint(s, { exposed: true, first: wrong, close: wrong, ui: { text: 'zzz', result: 'wrong' } });
    const backup = await exportBackup({ content: false, library: false });
    // The checkpoint is in the file, as part of the session.
    expect(JSON.parse(backup.text).data.sessions[0].items[0].checkpoint.first).toEqual(wrong);
    await resetData({ progress: true, content: false, library: false });
    expect(await db.sessions.count()).toBe(0);
    const inspection = await inspectBackup(backup.text);
    expect(inspection.ok).toBe(true);
    await restoreBackup(inspection, 'replace');
    // An unfinished session belongs to the device it was started on: restored, it is closed. Its record of what the card showed is kept
    // on the row, and no answer is made up for it. This is the one path on which a card that showed its answer leaves no answer behind
    // (known issue L76).
    const row = await live(s);
    expect(row.status).toBe('abandoned');
    expect(row.items[0].checkpoint).toMatchObject({ exposed: true, first: wrong });
    expect(await db.events.count()).toBe(0);
    await expect(submitAnswer(answer(row, { outcome: 'correct' }))).rejects.toThrow('already ended');
  });
});

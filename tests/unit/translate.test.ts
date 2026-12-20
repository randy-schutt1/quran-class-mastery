import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { parsePack } from '@/domain/content';
import { FORMATS, formatOf, isScoringItem } from '@/domain/formats';
import { buildPath, type PathState, type StepState } from '@/domain/path';
import { PATH } from '@/domain/path-config';
import type { CourseData } from '@/domain/planner';
import { buildQuranIndex, type LinksFile } from '@/domain/quran';
import { buildStage, type StageKind } from '@/domain/stages';
import { ayahCardKey, buildTranslateSession, targetAt, targetText, tokensOf, translateProgress, translator, type Translator } from '@/domain/translate';
import type { EventRow, ExampleRow, SessionItem, SessionRow, VocabRow } from '@/domain/types';
import { sameLetters } from '@/lib/arabic-match';
import { endSession, finalizeExam, saveCheckpoint, saveExamAnswer, startSession, submitAnswer } from '@/services/study';
import type { AppDb } from '@/storage/db';
import { at, freshDb, syntheticToken, testSettings, TZ } from './fixtures';
import { COURSE_FILES } from '../../scripts/course-files.mjs';

// Translating whole ayahs. The "ayahs" here are placeholders: invented tokens
// between Latin filler words. No course word and no Qur'an text appears.

const TAB = 'tab-a';
let db: AppDb;

const word = (n: number, over: Partial<VocabRow> = {}): VocabRow => ({ id: `w${n}`, lessonId: 'l', order: n, courseOrder: n, arabic: syntheticToken(n), meanings: [`meaning ${n}`], category: 'c', exampleIds: [], sourceRef: { sourceId: 's', pdfPage: 1, printedPage: 1, label: null }, inheritedVerified: true, status: 'source-provided', spellingNotes: [], evidence: [], rev: 1, ...over });

/** An invented ayah: `parts` are word numbers, or a string for a filler word that is no entry. */
function ayah(id: string, parts: (number | string)[], over: Partial<ExampleRow> = {}, n = 1): ExampleRow {
  const texts = parts.map((p) => (typeof p === 'number' ? syntheticToken(p) : p));
  const segments: ExampleRow['segments'] = [];
  let pos = 0;
  parts.forEach((p, i) => {
    if (typeof p === 'number') segments.push({ text: texts[i], at: pos, vocabularyId: `w${p}`, occurrences: 1, linkStatus: 'source-provided', linkNotes: [] });
    pos += texts[i].length + 1;
  });
  return { id, surah: 1, ayah: n, arabicText: texts.join(' '), translation: null, segments, sourceRef: { sourceId: 's', label: 'placeholder' }, inheritedVerified: true, status: 'source-checked', evidence: [], rev: 1, ...over };
}

function make(examples: ExampleRow[], known: number[], over: { reviewed?: string[]; vocab?: VocabRow[]; verses?: string[]; settings?: Parameters<typeof translator>[0]['settings'] } = {}): { t: Translator; course: CourseData } {
  const course: CourseData = { lessons: [{ id: 'l', partId: 'p', order: 0, title: 'L', prerequisiteIds: [], vocabularyIds: [], sourceRef: { sourceId: 's', pdfPages: [], printedPages: [] } }], vocab: over.vocab ?? Array.from({ length: 12 }, (_, i) => word(i)), examples, reviewedLinks: new Set(over.reviewed ?? []) };
  const knows = new Set(known.map((n) => `w${n}`));
  return { course, t: translator({ course, knows: (id) => knows.has(id), hasVerse: (id) => (over.verses ?? []).includes(id), settings: over.settings ?? { recallInput: 'typed', arabicInput: 'tiles' }, seed: 'seed' }) };
}

describe('which words of an ayah are asked', () => {
  it('only forms of entries the learner has met, in reading order, each practice until a person confirms its link', () => {
    const e = ayah('a', ['FILL', 3, 1, 'MORE', 5]);
    const { t } = make([e], [1, 3], { reviewed: ['a|w3'] });
    const targets = t.targetsOf(e);
    expect(targets.map((x) => [x.vocabId, x.practice])).toEqual([['w3', false], ['w1', true]]);
    expect(targets.map((x) => targetText(e, x))).toEqual([syntheticToken(3), syntheticToken(1)]);
    // Each token finds its own target, and a filler word or an entry not yet met finds none.
    expect(tokensOf(e.arabicText).map((tok) => targetAt(targets, tok))).toEqual([-1, 0, 1, -1, -1]);
  });

  it('a spelling the course lists under two entries is one word, accepts either, and is never more than practice', () => {
    const e = ayah('a', ['FILL', 2, 'END']);
    e.segments = [{ ...e.segments[0], occurrences: 2 }, { ...e.segments[0], vocabularyId: 'w7', occurrences: 2 }];
    const { t } = make([e], [7], { reviewed: ['a|w7', 'a|w2'] });
    // Only one of the two is met: that one is the entry asked, the other is still an accepted reading.
    expect(t.targetsOf(e)).toEqual([{ at: 5, length: syntheticToken(2).length, vocabId: 'w7', practice: true, shared: ['w2'] }]);
  });

  it('the words of a phrase are one target, and an entry held back for review is none', () => {
    const e = ayah('a', [4, 4, 'X', 6]);
    const vocab = Array.from({ length: 12 }, (_, i) => word(i, i === 6 ? { status: 'needs-review' } : {}));
    const { t } = make([e], [4, 6], { vocab });
    const targets = t.targetsOf(e);
    expect(targets.length).toBe(1);
    expect(targetText(e, targets[0])).toBe(`${syntheticToken(4)} ${syntheticToken(4)}`);
  });

  it('a pause sign is not a word', () => {
    const sign = String.fromCodePoint(0x6d6);
    expect(tokensOf(`AA ${sign} BB`).map((x) => x.word)).toEqual([true, false, true]);
  });
});

describe('which ayahs are chosen', () => {
  const pool = [
    ayah('half', ['A', 1, 'B', 2], {}, 1),
    ayah('most', [1, 2, 3, 'B'], {}, 2),
    ayah('one', ['A', 'B', 'C', 1], {}, 3),
    ayah('other', ['A', 9, 'C'], {}, 4),
    ayah('long', Array.from({ length: PATH.translate.maxWords + 1 }, () => 1), {}, 5),
    ayah('short', [1], {}, 6),
    ayah('none', ['A', 'B', 'C'], {}, 7),
  ];

  it('an ayah is a candidate when it is short enough to read and holds a studied word', () => {
    const { t } = make(pool, [1, 2, 3, 9]);
    expect(t.candidates().map((c) => [c.example.id, c.covered, c.words])).toEqual([['half', 2, 4], ['most', 3, 4], ['one', 1, 4], ['other', 1, 3]]);
  });

  it('the section takes the largest share of studied words first, and ayahs not yet translated ahead of ones that were', () => {
    const { t } = make(pool, [1, 2, 3, 9]);
    const ids = (done: string[], n: number) => t.forSection(t.candidates(), n, new Set(done)).map((c) => c.example.id);
    expect(ids([], 3)).toEqual(['most', 'half', 'other']);
    expect(ids(['most'], 4)).toEqual(['half', 'other', 'one', 'most']);
  });

  it('a step gets ayahs that hold its words, one that brings in a word not yet covered first, and never one it has used', () => {
    const { t } = make(pool, [1, 2, 3, 9]);
    const ids = (step: number[], n: number, used: string[] = []) => t.forStep(t.candidates(), step.map((w) => `w${w}`), n, new Set(used)).map((c) => c.example.id);
    expect(ids([9, 3], 4)).toEqual(['most', 'other']);
    expect(ids([1], 2, ['most'])).toEqual(['half', 'one']);
    expect(ids([11], 4)).toEqual([]);
  });

  it('two ayahs with the same text are not both given', () => {
    const twice = [ayah('first', ['A', 1, 'B'], {}, 1), ayah('second', ['A', 1, 'B'], {}, 2)];
    const { t } = make(twice, [1]);
    expect(t.forSection(t.candidates(), 5, new Set()).length).toBe(1);
  });
});

describe('a whole-ayah card', () => {
  it('Arabic to English: one target per studied word, each with meanings to choose from, saved under the way the settings ask', () => {
    const e = ayah('a', ['A', 1, 2, 'B']);
    const { t } = make([e], [1, 2], { reviewed: ['a|w1'] });
    const [c] = t.candidates();
    const typed = t.card(c, 'ar', 'step', { stage: 'st' });
    expect([formatOf(typed), typed.vocabId, typed.group, typed.exampleId, typed.stage, typed.practiceOnly]).toEqual(['ayah-typed', 'w1', ['w1', 'w2'], 'a', 'st', undefined]);
    for (const x of typed.ayahCard!.targets) {
      expect(x.meanings).toContain(x.vocabId);
      expect(new Set(x.meanings).size).toBe(x.meanings!.length);
      expect(x.meanings!.length).toBeGreaterThanOrEqual(2);
    }
    const self = make([e], [1, 2], { settings: { recallInput: 'self', arabicInput: 'select' } }).t;
    expect(formatOf(self.card(self.candidates()[0], 'ar', 'step'))).toBe('ayah-self');
    // With no confirmed link on the card, the whole card is practice.
    expect(self.card(self.candidates()[0], 'ar', 'step').practiceOnly).toBe(true);
  });

  it('English to Arabic: each gap offers the word as it stands in the ayah, once, among words that are not it', () => {
    const e = ayah('a', ['A', 1, 2, 'B', 3]);
    const { t } = make([e], [1, 2, 3]);
    const written = t.card(t.candidates()[0], 'en', 'extra');
    expect(formatOf(written)).toBe('ayah-fill');
    for (const x of written.ayahCard!.targets) {
      const right = targetText(e, x);
      expect(x.forms!.filter((f) => sameLetters(f, right)).length).toBe(1);
      expect(x.forms!.length).toBeGreaterThanOrEqual(3);
    }
    const chosen = make([e], [1, 2, 3], { settings: { recallInput: 'typed', arabicInput: 'select' } }).t;
    expect(formatOf(chosen.card(chosen.candidates()[0], 'en', 'extra'))).toBe('ayah-fill-chosen');
  });

  it('only a produced answer on a confirmed link could move a schedule', () => {
    expect(Object.entries(FORMATS).filter(([f]) => f.startsWith('ayah-')).map(([f, info]) => [f, info.taskType, info.skill, info.scoring])).toEqual([
      ['ayah-typed', 'context', 'context', true],
      ['ayah-self', 'context', 'context', true],
      ['ayah-chosen', 'recognition', 'context', false],
      ['ayah-fill', 'production', 'produce', true],
      ['ayah-fill-chosen', 'recognition', 'produce', false],
    ]);
    expect(isScoringItem({ format: 'ayah-typed', taskType: 'context', practiceOnly: true })).toBe(false);
  });

  it('the section alternates the two ways, and gives Arabic to English alone where there is no verse to read from', () => {
    const three = [ayah('a', ['A', 1, 2], {}, 1), ayah('b', ['A', 1, 'B'], {}, 2), ayah('c', [2, 'A', 'B', 'C'], {}, 3)];
    const ways = (verses: string[], w: 'both' | 'ar' | 'en') => buildTranslateSession({ translate: make(three, [1, 2], { verses }).t, ways: w, count: 3, done: new Set(), tags: { stage: 'translate' } }).map((i) => `${i.exampleId}:${i.ayahCard!.from}`);
    expect(ways(['quran:1:1', 'quran:1:2', 'quran:1:3'], 'both')).toEqual(['a:ar', 'b:en', 'c:ar']);
    expect(ways([], 'both')).toEqual(['a:ar', 'b:ar', 'c:ar']);
    expect(ways(['quran:1:2'], 'en')).toEqual(['b:en']);
    expect(ways([], 'en')).toEqual([]);
  });
});

describe('how far a translating stage has got', () => {
  const ev = (exampleId: string | null, skill: EventRow['skill'], vocabId: string, runSize?: number) => ({ exampleId, skill, vocabId, runSize }) as EventRow;
  it('counts each ayah once per direction, however many of its words were answered, and is done at the size it was built with', () => {
    const one = [ev('a', 'context', 'w1', 3), ev('a', 'context', 'w2', 3)];
    expect(translateProgress([])).toMatchObject({ done: 0, size: null, complete: false });
    expect(translateProgress(one)).toMatchObject({ done: 1, size: 3, ar: 1, en: 0, complete: false });
    const all = [...one, ev('a', 'produce', 'w1', 3), ev('b', 'produce', 'w2', 3)];
    expect(translateProgress(all)).toMatchObject({ done: 3, ar: 1, en: 2, complete: true });
    expect([...translateProgress(all).ayahs]).toEqual(['a', 'b']);
    // A word recalled on its own, where the step had no ayah, is a card of its own.
    expect(ayahCardKey(ev(null, 'recall', 'w5'))).toBe('w|w5');
  });
});

// ---------- Through the real write path ----------

async function course(reviewed: string[] = []): Promise<CourseData> {
  return { lessons: await db.lessons.orderBy('order').toArray(), vocab: await db.vocab.orderBy('courseOrder').toArray(), examples: await db.examples.toArray(), reviewedLinks: new Set(reviewed) };
}

async function pathAt(now: Date): Promise<PathState> {
  const c = await course();
  const [events, schedules, profile, settings, plans] = await Promise.all([db.events.toArray(), db.schedules.toArray(), db.profile.get('local'), db.settings.get('local'), db.plans.toArray()]);
  return buildPath({ lessons: c.lessons, vocab: c.vocab, events, schedules, profile: profile!, settings: settings!, plan: plans[0], now });
}

const stepsOf = (path: PathState): StepState[] => [...path.lessons.values()].flatMap((l) => l.steps).filter((s) => s.kind === 'step');

async function build(path: PathState, unitId: string, stage: StageKind, now: Date, opts: { reviewed?: string[]; verses?: boolean; translate?: boolean } = {}) {
  const c = await course(opts.reviewed);
  const [events, schedules, settings] = await Promise.all([db.events.toArray(), db.schedules.toArray(), db.settings.get('local')]);
  const step = stepsOf(path).find((s) => s.unitId === unitId)!;
  const known = new Set<string>([...schedules.filter((s) => s.skill === 'recall').map((s) => s.vocabId), ...events.filter((e) => e.taskType === 'teach').map((e) => e.vocabId)]);
  const seed = `${unitId}:${stage}:${now.getTime()}`;
  const translate = opts.translate === false ? undefined : translator({ course: c, knows: (id) => known.has(id), hasVerse: () => !!opts.verses, settings: settings!, seed });
  return buildStage({ course: c, step, stage, schedules, unitEvents: events.filter((e) => e.unitId === unitId), recentWords: [], known, settings: settings!, now, tz: TZ, seed, translate });
}

const answerOf = (s: SessionRow, item: SessionItem, t: number, over: Partial<Parameters<typeof submitAnswer>[0]> = {}) => ({ commandId: `${s.id}:${item.key}`, sessionId: s.id, itemKey: item.key, expectedRevision: s.revision, tabId: TAB, now: new Date(t), startedAt: new Date(t - 4000), activeMs: 4000, outcome: 'correct' as const, hintCount: 0, revealed: false, selfRating: item.taskType === 'teach' ? null : ('good' as const), ...over });

async function play(items: SessionItem[], now: Date, stopAfter = Number.POSITIVE_INFINITY): Promise<SessionRow> {
  let s = await startSession({ kind: 'stage', title: 'T', exam: false, items, budgetMinutes: null, scope: null }, TAB, now, true);
  let t = now.getTime();
  for (let n = 0; s.status === 'active' && n < stopAfter; n += 1) {
    const item = s.items[s.position];
    t += 5000;
    const outcome = item.taskType === 'teach' ? ('viewed' as const) : ('correct' as const);
    s = (await submitAnswer(answerOf(s, item, t, { outcome, also: (item.group ?? []).filter((id) => id !== item.vocabId).map((vocabId) => ({ vocabId, outcome })) }))).session;
  }
  return s;
}

async function sit(items: SessionItem[], now: Date): Promise<void> {
  let s = await startSession({ kind: 'check', title: 'C', exam: true, items, budgetMinutes: null, scope: null }, TAB, now, true);
  const byId = new Map((await db.vocab.toArray()).map((v) => [v.id, v] as [string, VocabRow]));
  let t = now.getTime();
  while (s.status === 'active') {
    const item = s.items[s.position];
    t += 5000;
    const typed = item.taskType !== 'recognition';
    s = await saveExamAnswer({ sessionId: s.id, itemKey: item.key, expectedRevision: s.revision, tabId: TAB, now: new Date(t), startedAt: new Date(t - 4000), activeMs: 4000, text: typed ? byId.get(item.vocabId)!.meanings[0] : null, choiceId: typed ? null : item.vocabId });
  }
  await finalizeExam(s.id, new Date(t + 1000));
}

/** Work a step up to, and not including, `until`. */
async function upTo(unitId: string, until: StageKind, now: Date): Promise<Date> {
  let t = now.getTime();
  for (let guard = 0; guard < 12; guard += 1) {
    const path = await pathAt(new Date(t));
    const step = stepsOf(path).find((s) => s.unitId === unitId)!;
    if (step.ready || !step.nextStage || step.nextStage === until) break;
    const built = await build(path, unitId, step.nextStage, new Date(t));
    if (built.exam) await sit(built.items, new Date(t));
    else await play(built.items, new Date(t));
    t += 10 * 60_000;
  }
  return new Date(t);
}

describe('the translating stage of a step', () => {
  beforeEach(async () => {
    ({ db } = await freshDb({ lessons: 2, wordsPerLesson: 6, withExamples: true, sharedExample: true }));
  });

  it('opens after "In the Qur’an", is made of whole ayahs that hold the step’s words, and the check waits for it', async () => {
    let now = await upTo('syn-l01#1', 'st', at('2026-10-09', '09:00:00'));
    let step = stepsOf(await pathAt(now))[0];
    expect([step.stages.s4, step.stages.st, step.stages.s6, step.nextStage]).toEqual(['done', 'open', 'locked', 'st']);
    expect(step.unmet.st).toEqual(step.words);

    const built = await build(await pathAt(now), 'syn-l01#1', 'st', now);
    expect(built).toMatchObject({ exam: false, kind: 'stage', stage: 'st' });
    expect(built.items.length).toBeGreaterThan(0);
    expect(built.items.every((i) => !!i.ayahCard && i.ayahCard.from === 'ar' && i.stage === 'st' && i.unitId === 'syn-l01#1' && i.runSize === built.items.length)).toBe(true);
    for (const i of built.items) expect(i.group!.some((id) => step.words.includes(id))).toBe(true);

    // One ayah done: the stage is under way, not finished, and coming back gives only what is left, never the same ayah.
    await play(built.items, now, 1);
    now = new Date(now.getTime() + 60_000);
    step = stepsOf(await pathAt(now))[0];
    const size = built.items.length;
    if (size > 1) {
      expect([step.stages.st, step.stages.s6]).toEqual(['open', 'locked']);
      const rest = await build(await pathAt(now), 'syn-l01#1', 'st', now);
      expect(rest.items.length).toBe(size - 1);
      expect(rest.items.map((i) => i.exampleId)).not.toContain(built.items[0].exampleId);
      expect(rest.items.every((i) => i.runSize === size)).toBe(true);
      await play(rest.items, now);
    }
    now = new Date(now.getTime() + 60_000);
    step = stepsOf(await pathAt(now))[0];
    expect([step.stages.st, step.unmet.st, step.stageDate.st]).toEqual(['done', [], '2026-10-09']);
    // Mixed practice is still to do; then the check opens.
    now = await upTo('syn-l01#1', 's6', now);
    expect(stepsOf(await pathAt(now))[0].stages.s6).toBe('open');
  });

  it('with the translation on the device, the last ayahs are filled in from the English; without it, every ayah is read in Arabic', async () => {
    const now = await upTo('syn-l01#1', 'st', at('2026-10-09', '09:00:00'));
    const withVerses = await build(await pathAt(now), 'syn-l01#1', 'st', now, { verses: true });
    const ways = withVerses.items.map((i) => i.ayahCard!.from);
    expect(ways.filter((w) => w === 'en').length).toBe(Math.min(PATH.translate.eachWay, ways.length));
    expect([...ways].sort()).toEqual(ways);
    const without = await build(await pathAt(now), 'syn-l01#1', 'st', now);
    expect(without.items.every((i) => i.ayahCard!.from === 'ar')).toBe(true);
  });

  it('a step none of whose words stands in an ayah recalls each word once instead, so the stage can still be finished', async () => {
    let now = await upTo('syn-l01#1', 'st', at('2026-10-09', '09:00:00'));
    const built = await build(await pathAt(now), 'syn-l01#1', 'st', now, { translate: false });
    const step = stepsOf(await pathAt(now))[0];
    expect(built.items.map((i) => [i.vocabId, formatOf(i), i.stage, i.runSize])).toEqual(step.words.map((w) => [w, 'typed-meaning', 'st', step.words.length]));
    await play(built.items, now);
    now = new Date(now.getTime() + 60_000);
    expect(stepsOf(await pathAt(now))[0].stages.st).toBe('done');
  });

  it('a step whose check was passed without it stays ready: the stage is open to go back to and holds nothing', async () => {
    // Answers as an older copy of the app would have left them: every stage but translating, then the check.
    let t = at('2026-10-09', '09:00:00').getTime();
    for (const stage of ['s1', 's2', 's3', 's4', 's5', 's6'] as StageKind[]) {
      const path = await pathAt(new Date(t));
      const built = await build(path, 'syn-l01#1', stage, new Date(t));
      if (built.exam) await sit(built.items, new Date(t));
      else await play(built.items, new Date(t));
      t += 10 * 60_000;
    }
    let path = await pathAt(new Date(t));
    let step = stepsOf(path)[0];
    expect([step.ready, step.stages.st, step.stages.s6, step.nextStage]).toEqual([true, 'open', 'done', null]);
    expect(path.current?.step.unitId).toBe('syn-l01#2');
    // Gone back to and done: it is done, and nothing else about the step has changed.
    await play((await build(path, 'syn-l01#1', 'st', new Date(t))).items, new Date(t));
    path = await pathAt(new Date(t + 600_000));
    step = stepsOf(path)[0];
    expect([step.ready, step.stages.st, path.current?.step.unitId]).toEqual([true, 'done', 'syn-l01#2']);
    // And it can be done again: a fresh set, with other ayahs where there are any.
    expect((await build(path, 'syn-l01#1', 'st', new Date(t + 600_000))).items.length).toBeGreaterThan(0);
  });
});

describe('saving a whole-ayah card', () => {
  beforeEach(async () => {
    ({ db } = await freshDb({ lessons: 2, wordsPerLesson: 6, withExamples: true, sharedExample: true }));
  });

  /** The ayah that holds two words: one from each lesson. */
  async function sharedCard(from: 'ar' | 'en', reviewed: string[]): Promise<SessionItem> {
    const c = await course(reviewed);
    const t = translator({ course: c, knows: () => true, hasVerse: () => true, settings: testSettings(), seed: 's' });
    const cand = t.candidates().find((x) => x.example.id === 'syn-ex-shared')!;
    return t.card(cand, from, 'extra', { stage: 'translate' });
  }

  it('saves one answer for each word, each under the way it was answered, and only a produced answer on a confirmed link moves a schedule', async () => {
    const card = await sharedCard('ar', ['syn-ex-shared|syn-syn-l01-002']);
    const [own, other] = card.group!;
    expect(card.ayahCard!.targets.map((x) => x.practice)).toEqual([false, true]);
    const now = at('2026-10-09');
    const s = await startSession({ kind: 'extra', title: 'T', exam: false, items: [card], budgetMinutes: null, scope: null }, TAB, now, true);
    await submitAnswer(answerOf(s, s.items[0], now.getTime() + 5000, { response: 'meaning 1', also: [{ vocabId: other, outcome: 'correct', format: 'ayah-typed', response: 'meaning 7' }] }));
    const saved = (await db.events.toArray()).sort((a, b) => a.commandId.localeCompare(b.commandId));
    expect(saved.map((e) => [e.vocabId, e.format, e.skill, e.outcome, e.scored, e.response, e.exampleId, e.stage])).toEqual([
      [own, 'ayah-typed', 'context', 'correct', true, 'meaning 1', 'syn-ex-shared', 'translate'],
      [other, 'ayah-typed', 'context', 'correct', false, 'meaning 7', 'syn-ex-shared', 'translate'],
    ]);
    // Only the confirmed word is on a schedule now, as its own skill.
    expect((await db.schedules.toArray()).map((r) => r.cardId)).toEqual([`${own}|context`]);
  });

  it('a meaning chosen from the list never moves a schedule, confirmed link or not; a studied word not found is a miss that does', async () => {
    const card = await sharedCard('ar', ['syn-ex-shared|syn-syn-l01-002', 'syn-ex-shared|syn-syn-l02-002']);
    const [own, other] = card.group!;
    const now = at('2026-10-09');
    const s = await startSession({ kind: 'extra', title: 'T', exam: false, items: [card], budgetMinutes: null, scope: null }, TAB, now, true);
    await submitAnswer(answerOf(s, s.items[0], now.getTime() + 5000, { format: 'ayah-chosen', also: [{ vocabId: other, outcome: 'incorrect', format: 'ayah-typed' }] }));
    const saved = new Map((await db.events.toArray()).map((e) => [e.vocabId, e]));
    expect([saved.get(own)!.format, saved.get(own)!.taskType, saved.get(own)!.scored, saved.get(own)!.rating]).toEqual(['ayah-chosen', 'recognition', false, null]);
    expect([saved.get(other)!.format, saved.get(other)!.scored, saved.get(other)!.rating]).toEqual(['ayah-typed', true, 'again']);
    // The card does not come back in its session: every answer of it was just on screen at once.
    expect((await db.sessions.get(s.id))!.status).toBe('completed');
  });

  it('English to Arabic is saved as producing the word: written counts on a confirmed link, chosen does not', async () => {
    const card = await sharedCard('en', ['syn-ex-shared|syn-syn-l01-002', 'syn-ex-shared|syn-syn-l02-002']);
    const [own, other] = card.group!;
    const now = at('2026-10-09');
    const s = await startSession({ kind: 'extra', title: 'T', exam: false, items: [card], budgetMinutes: null, scope: null }, TAB, now, true);
    await submitAnswer(answerOf(s, s.items[0], now.getTime() + 5000, { format: 'ayah-fill', also: [{ vocabId: other, outcome: 'correct', format: 'ayah-fill-chosen' }] }));
    const saved = new Map((await db.events.toArray()).map((e) => [e.vocabId, e]));
    expect([saved.get(own)!.format, saved.get(own)!.skill, saved.get(own)!.taskType, saved.get(own)!.scored]).toEqual(['ayah-fill', 'produce', 'production', true]);
    expect([saved.get(other)!.format, saved.get(other)!.skill, saved.get(other)!.taskType, saved.get(other)!.scored]).toEqual(['ayah-fill-chosen', 'produce', 'recognition', false]);
  });

  it('what a word was told before a reload stands: a checked miss cannot be handed in as right, nor a chosen answer as typed', async () => {
    const card = await sharedCard('ar', ['syn-ex-shared|syn-syn-l01-002', 'syn-ex-shared|syn-syn-l02-002']);
    const [own, other] = card.group!;
    const now = at('2026-10-09');
    const s = await startSession({ kind: 'extra', title: 'T', exam: false, items: [card], budgetMinutes: null, scope: null }, TAB, now, true);
    const first = { outcome: 'incorrect' as const, revealed: false, response: 'wrong', format: 'ayah-chosen' as const, also: [{ vocabId: other, outcome: 'incorrect' as const, format: 'ayah-typed' as const, response: 'nope' }] };
    await saveCheckpoint({ sessionId: s.id, itemKey: s.items[0].key, tabId: TAB, now: new Date(now.getTime() + 2000), patch: { exposed: true, first, close: first, ui: { finished: true } } });
    await submitAnswer(answerOf(s, s.items[0], now.getTime() + 5000, { format: 'ayah-typed', also: [{ vocabId: other, outcome: 'correct', format: 'ayah-typed', response: 'meaning 7' }] }));
    const saved = new Map((await db.events.toArray()).map((e) => [e.vocabId, e]));
    expect([saved.get(own)!.outcome, saved.get(own)!.format, saved.get(own)!.scored]).toEqual(['incorrect', 'ayah-chosen', false]);
    expect([saved.get(other)!.outcome, saved.get(other)!.format, saved.get(other)!.response, saved.get(other)!.rating]).toEqual(['incorrect', 'ayah-typed', 'nope', 'again']);
    // The learner's own "my answer meant the same" is the one thing that can change a checked miss, and it is saved as a correction.
    const again = await startSession({ kind: 'extra', title: 'T', exam: false, items: [{ ...card, key: '' }], budgetMinutes: null, scope: null }, TAB, new Date(now.getTime() + 60_000), true);
    const typedMiss = { ...first, format: 'ayah-typed' as const };
    await saveCheckpoint({ sessionId: again.id, itemKey: again.items[0].key, tabId: TAB, now: new Date(now.getTime() + 62_000), patch: { exposed: true, first: typedMiss, close: typedMiss } });
    await submitAnswer(answerOf(again, again.items[0], now.getTime() + 65_000, { manualOverride: true, format: 'ayah-typed', also: [{ vocabId: other, outcome: 'correct', manualOverride: true, format: 'ayah-typed' }] }));
    const later = (await db.events.toArray()).filter((e) => e.sessionId === again.id);
    expect(later.map((e) => [e.outcome, e.manualOverride]).sort()).toEqual([['correct', true], ['correct', true]]);
  });

  it('ending the session part-way saves the words already answered and nothing for a word not reached', async () => {
    const card = await sharedCard('ar', []);
    const [own, other] = card.group!;
    const now = at('2026-10-09');
    const s = await startSession({ kind: 'extra', title: 'T', exam: false, items: [card], budgetMinutes: null, scope: null }, TAB, now, true);
    // The second word was answered and told; the card's own word was never tapped.
    const close = { outcome: 'viewed' as const, revealed: false, response: null, also: [{ vocabId: other, outcome: 'correct' as const, format: 'ayah-typed' as const, response: 'meaning 7' }] };
    await saveCheckpoint({ sessionId: s.id, itemKey: s.items[0].key, tabId: TAB, now: new Date(now.getTime() + 2000), patch: { exposed: true, close, ui: { words: {} } } });
    await endSession(s.id, new Date(now.getTime() + 9000));
    const saved = await db.events.toArray();
    expect(saved.map((e) => [e.vocabId, e.outcome, e.format, e.closed, e.commandId])).toEqual([[other, 'correct', 'ayah-typed', true, `${s.id}:${s.items[0].key}`]]);
    expect(saved.some((e) => e.vocabId === own)).toBe(false);
  });
});

describe('the built-in course', () => {
  it('every step gets whole ayahs to translate, each well formed, in both directions', () => {
    const parsed = parsePack(JSON.parse(readFileSync(COURSE_FILES.pack, 'utf8'))).parsed!;
    const quran = buildQuranIndex(readFileSync('quran/text/quran-uthmani.txt', 'utf8'), JSON.parse(readFileSync(COURSE_FILES.links, 'utf8')) as LinksFile);
    const real: CourseData = { lessons: parsed.lessons, vocab: parsed.vocabulary, examples: parsed.examples, quran };
    const now = at('2026-10-09');
    const path = buildPath({ lessons: real.lessons, vocab: real.vocab, events: [], schedules: [], profile: { unlocks: [], timezone: TZ }, settings: testSettings(), plan: { assignmentLessonIds: [], newPerDay: 8, dailyMinutes: 10 }, now });
    const steps = stepsOf(path);
    const known = new Set<string>();
    let withAyahs = 0;
    let plain = 0;
    for (const step of steps) {
      // As the learner would be: everything up to and including this step has been met.
      step.words.forEach((w) => known.add(w));
      const translate = translator({ course: real, knows: (id) => known.has(id), hasVerse: () => true, settings: testSettings({ arabicInput: 'tiles' }), seed: step.unitId });
      const built = buildStage({ course: real, step, stage: 'st', schedules: [], unitEvents: [], recentWords: [], known, settings: testSettings(), now, tz: TZ, seed: step.unitId, translate });
      expect(built.items.length).toBeGreaterThan(0);
      expect(built.items.every((i) => i.runSize === built.items.length)).toBe(true);
      const cards = built.items.filter((i) => i.ayahCard);
      if (cards.length === 0) plain += 1;
      else withAyahs += 1;
      expect(cards.length === 0 || cards.length === built.items.length).toBe(true);
      expect(cards.length).toBeLessThanOrEqual(PATH.translate.eachWay * 2);
      for (const card of cards) {
        const example = quran.ayahs.find((a) => `quran:${a.surah}:${a.ayah}` === card.exampleId)!;
        const words = example.tokens.filter((_, n) => example.isWord[n]).length;
        expect(words).toBeGreaterThanOrEqual(PATH.translate.minWords);
        expect(words).toBeLessThanOrEqual(PATH.translate.maxWords);
        const targets = card.ayahCard!.targets;
        expect(card.group!.some((id) => step.words.includes(id))).toBe(true);
        expect(card.group!.every((id) => known.has(id))).toBe(true);
        let end = -1;
        for (const x of targets) {
          // In reading order, inside the text, never overlapping, and starting and ending on a word boundary.
          expect(x.at).toBeGreaterThan(end);
          end = x.at + x.length;
          expect(end).toBeLessThanOrEqual(example.text.length);
          expect(x.at === 0 || example.text[x.at - 1] === ' ').toBe(true);
          expect(end === example.text.length || example.text[end] === ' ').toBe(true);
          // Nothing here has been confirmed by a person, so nothing here can move a schedule.
          expect(x.practice).toBe(true);
          const right = example.text.slice(x.at, end);
          if (card.ayahCard!.from === 'ar') expect(x.meanings).toContain(x.vocabId);
          else expect(x.forms!.filter((f) => sameLetters(f, right)).length).toBe(1);
        }
      }
    }
    // Nearly every step has an ayah for its words; the few that do not fall back to recalling each word once.
    expect(withAyahs).toBeGreaterThan(steps.length * 0.9);
    expect(withAyahs + plain).toBe(steps.length);
  }, 120_000);
});

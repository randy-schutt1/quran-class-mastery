import { baseLetters } from '@/lib/arabic';
import { shuffled } from '@/lib/random';
import { studyDateOf } from '@/lib/time';
import { cardMaker, spellingKey } from './cards';
import { isVocabEligible } from './content';
import { meaningsOverlap } from './grading';
import { type StepState } from './path';
import { PATH } from './path-config';
import type { CourseData } from './planner';
import { buildPools, draw, type PoolName, type Pools } from './selection';
import type { EventRow, Format, ItemReason, ScheduleRow, SessionItem, SessionKind, SettingsRow, StageId, StageTag, VocabRow } from './types';

// What each stage of a step asks. A stage is a short session of its own.
// The cards are built here; whether the stage is done is decided in path.ts
// from the answers, never from the fact that a session ended.

export type StageKind = StageId | 'repair' | 's6r';

export interface StageInput {
  course: CourseData;
  step: StepState;
  stage: StageKind;
  schedules: ScheduleRow[];
  /** Answers already given in this step. */
  unitEvents: EventRow[];
  /** Words of the two steps before this one. */
  recentWords: string[];
  /** Words the learner has met: introduced in a step, or already on a schedule. */
  known: Set<string>;
  /** Words an earlier step went forward without. They are mixed in ahead of everything else. */
  carried?: string[];
  settings: Pick<SettingsRow, 'recallInput' | 'pathDepth' | 'arabicInput'>;
  now: Date;
  tz: string;
  seed: string;
  /** A two-language exercise for a word, where a mapping a person confirmed exists. */
  bilingual?: (vocab: VocabRow, seed: string, kind: 'meaning' | 'wording' | 'arabic') => SessionItem | null;
}

export interface StageSession {
  items: SessionItem[];
  exam: boolean;
  kind: SessionKind;
  stage: StageTag;
}

const REASON: Record<PoolName, ItemReason> = { weak: 'weak', due: 'due', recent: 'recent', older: 'older' };

/** Spread `extra` through `base` at even intervals. */
export function weave<T>(base: T[], extra: T[]): T[] {
  if (extra.length === 0) return [...base];
  const out: T[] = [];
  const stride = base.length / (extra.length + 1);
  let e = 0;
  base.forEach((b, i) => {
    out.push(b);
    if (e < extra.length && i + 1 < base.length && i + 1 >= Math.round(stride * (e + 1))) out.push(extra[e++]);
  });
  while (e < extra.length) out.push(extra[e++]);
  return out;
}

/** The first of several orderings in which no word is asked twice in a row. */
function unbunched(items: SessionItem[], seed: string): SessionItem[] {
  for (let t = 0; t < 10; t += 1) {
    const order = shuffled(items, `${seed}:${t}`);
    if (order.every((it, i) => i === 0 || order[i - 1].vocabId !== it.vocabId)) return order;
  }
  return shuffled(items, seed);
}

export function buildStage(input: StageInput): StageSession {
  const { course, step, stage, settings, seed } = input;
  const byId = new Map(course.vocab.map((v) => [v.id, v]));
  const vocabOf = (ids: string[]): VocabRow[] => ids.map((id) => byId.get(id)).filter((v): v is VocabRow => !!v && isVocabEligible(v));
  const stepWords = vocabOf(step.words);
  const inStep = new Set(stepWords.map((v) => v.id));
  const known = (id: string) => inStep.has(id) || input.known.has(id);
  const today = studyDateOf(input.now, input.tz);
  const depth = settings.pathDepth;
  const tagOf = (s: StageTag) => ({ unitId: step.unitId, stage: s });
  const make = cardMaker({ course, seed, known, recallInput: settings.recallInput });
  const { item, reps, recallFormat } = make;
  const recall = (v: VocabRow, reason: ItemReason, tags: Partial<SessionItem>, format: Format = recallFormat) => make.recall(v, reason, tags, format);
  const chooseMeaning = (v: VocabRow, tags: Partial<SessionItem>) => make.chooseMeaning(v, 'step', tags);
  const chooseArabic = (v: VocabRow, format: 'mc-arabic' | 'bank-arabic', wrongCount: number, tags: Partial<SessionItem>) => make.chooseArabic(v, format, wrongCount, 'step', tags);

  // ----- words in ayahs -----
  const inAyah = (v: VocabRow, tags: Partial<SessionItem>, both: boolean): SessionItem[] => {
    const out: SessionItem[] = [];
    const ayahs = make.ayahsFor(v);
    // With a confirmed mapping: in the step's own stage, the meaning of the word where it stands; in the mix, the Arabic for the English.
    const two = input.bilingual?.(v, `${seed}:bi:${v.id}`, both ? 'meaning' : 'arabic');
    if (two && !both) return [{ ...two, ...tags }];
    if (ayahs[0]) out.push(make.spot(v, ayahs[0], 'step', tags));
    if (both) {
      if (two) out.push({ ...two, ...tags });
      else if (ayahs[0]) {
        // The same ayah the word was just found in, now with the word left out. Which of several words fits an
        // unseen ayah cannot be worked out by a learner; which word stood in an ayah read a moment ago can be recalled.
        const c = make.cloze(v, ayahs[0], 'step', tags);
        if (c) out.push(c);
      }
    }
    if (out.length === 0) out.push(make.lookAlikeDrill(v, 'step', tags) ?? recall(v, 'step', tags));
    return out;
  };

  // ----- earlier words mixed in -----
  let pools: Pools | null = null;
  const taken = new Set<string>([...stepWords.map((v) => v.id), ...stepWords.map(spellingKey)]);
  const reviews = (count: number, order: PoolName[]): SessionItem[] => {
    if (count <= 0) return [];
    pools ??= buildPools({ course, schedules: input.schedules, exclude: inStep, recentWords: new Set(input.recentWords), carried: new Set(input.carried ?? []), now: input.now, tz: input.tz });
    return draw(pools, order, count, taken).map(({ vocab, from }) => recall(vocab, REASON[from], { stage: 'review' }));
  };

  /** Coming back to a step on a later day: one recall of each word first. It is a real next-day recall and counts as one. */
  const warmUp = (): SessionItem[] => {
    if (!step.lastDate || step.lastDate >= today) return [];
    const rows = new Map(input.schedules.filter((s) => s.skill === 'recall').map((s) => [s.vocabId, s]));
    return shuffled(reps(stepWords).filter((v) => rows.has(v.id) && rows.get(v.id)?.stats.lastAttemptDate !== today), `${seed}:warm`).map((v) => recall(v, 'step', tagOf('warmup')));
  };

  const pending = (s: StageId): VocabRow[] => {
    const left = vocabOf(step.unmet[s]);
    return left.length > 0 ? left : stepWords;
  };

  if (stage === 's1') {
    const tags = tagOf('s1');
    const groups = reps(pending('s1')).map((rep) => pending('s1').filter((v) => spellingKey(v) === spellingKey(rep)));
    const seq: SessionItem[] = [];
    const waiting: SessionItem[] = [];
    for (const g of groups) {
      for (const v of g) seq.push(item(v, 'teach', 'step', { ...tags, unitWords: step.words }));
      // Each word is asked about one group after it was shown, never straight away.
      const previous = waiting.shift();
      if (previous) seq.push(previous);
      waiting.push(chooseMeaning(g[0], tags));
    }
    seq.push(...waiting);
    // A board of pairs to close: this step's words and a couple from the step before. No two that share a meaning or letters.
    const board: VocabRow[] = [];
    for (const v of [...stepWords, ...vocabOf(input.recentWords).slice(-2)]) {
      if (board.length >= 7) break;
      if (!board.some((b) => baseLetters(b.arabic) === baseLetters(v.arabic) || meaningsOverlap(b.meanings, v.meanings))) board.push(v);
    }
    if (board.length >= 3) seq.push(item(board[0], 'match', 'step', { ...tags, group: board.map((v) => v.id) }));
    return { items: seq, exam: false, kind: 'stage', stage: 's1' };
  }

  if (stage === 's2') {
    const tags = tagOf('s2');
    const words = reps(pending('s2'));
    let first = shuffled(words, `${seed}:a`);
    if (first.length > 2 && first.every((v, i) => v.id === words[i].id)) first = [...first.slice(1), first[0]];
    const twice = depth === 'thorough';
    const extra = reviews(Math.min(4, Math.floor((first.length * (twice ? 2 : 1)) / 2.5)), ['weak', 'due', 'recent', 'older']);
    const make = (second: VocabRow[]) => weave([...first.map((v) => recall(v, 'step', tags)), ...second.map((v) => recall(v, 'step', tags))], extra);
    if (!twice) return { items: make([]), exam: false, kind: 'stage', stage: 's2' };
    // A word's two recalls need other cards between them; try a few orders before settling for the same order twice.
    const spaced = (seq: SessionItem[]) => words.every((v) => {
      const at = seq.map((it, i) => (it.vocabId === v.id ? i : -1)).filter((i) => i >= 0);
      return at.length < 2 || at[1] - at[0] - 1 >= PATH.recallSpacing;
    });
    for (let t = 0; t < 12; t += 1) {
      const seq = make(shuffled(first, `${seed}:b${t}`));
      if (spaced(seq)) return { items: seq, exam: false, kind: 'stage', stage: 's2' };
    }
    return { items: make(first), exam: false, kind: 'stage', stage: 's2' };
  }

  if (stage === 's3') {
    const tags = tagOf('s3');
    const firsts: SessionItem[] = [];
    const seconds: SessionItem[] = [];
    const handled = new Set<string>();
    for (const v of reps(pending('s3'))) {
      // Entries that share a meaning are one question: "tap every word listed as ...".
      if (handled.has(v.id)) continue;
      const a = chooseArabic(v, 'mc-arabic', 3, tags);
      (a.group ?? [v.id]).forEach((id) => handled.add(id));
      firsts.push(a);
      if (a.format !== 'mc-arabic') continue;
      const bank = chooseArabic(v, 'bank-arabic', 5, tags);
      seconds.push(bank);
      if (settings.arabicInput !== 'select' && !v.arabic.includes('...')) seconds.push(item(v, 'typed-arabic', 'step', tags));
    }
    const seq = weave([...warmUp(), ...shuffled(firsts, `${seed}:f`), ...shuffled(seconds, `${seed}:s`)], reviews(2, ['weak', 'due', 'recent', 'older']));
    return { items: seq, exam: false, kind: 'stage', stage: 's3' };
  }

  if (stage === 's4') {
    const tags = tagOf('s4');
    const made = reps(pending('s4')).map((v) => inAyah(v, tags, true));
    // Every word's first exercise, then every word's second, so that the two are apart.
    const seq = [...made.map((m) => m[0]), ...shuffled(made.flatMap((m) => m.slice(1)), `${seed}:s4b`)];
    return { items: weave([...warmUp(), ...seq], reviews(Math.min(3, Math.floor(seq.length / 3)), ['weak', 'due', 'recent', 'older'])), exam: false, kind: 'stage', stage: 's4' };
  }

  if (stage === 's5') {
    const tags = tagOf('s5');
    const mix = PATH.mix[depth];
    const words = shuffled(reps(stepWords), `${seed}:mix`);
    const cycle = ['recall', 'arabic', 'recall', 'ayah', 'arabic'] as const;
    const own: SessionItem[] = words.map((v, i) => {
      const kind = cycle[i % cycle.length];
      if (kind === 'arabic') return chooseArabic(v, 'bank-arabic', 5, tags);
      if (kind === 'ayah') return inAyah(v, tags, false)[0];
      return recall(v, 'step', tags);
    });
    // Top up to the step's share with a second recall of the words missed most in this step.
    const misses = (v: VocabRow) => input.unitEvents.filter((e) => e.vocabId === v.id && e.taskType !== 'teach' && e.outcome !== 'correct').length;
    const hardest = [...words].sort((a, b) => misses(b) - misses(a));
    for (let i = 0; own.length < mix.step && i < hardest.length; i += 1) if (own.find((it) => it.vocabId === hardest[i].id)?.format !== recallFormat) own.push(recall(hardest[i], 'step', tags));
    const others = [...reviews(mix.recent, ['recent']), ...reviews(mix.dueOrWeak, ['weak', 'due']), ...reviews(mix.older, ['older'])];
    const wanted = mix.recent + mix.dueOrWeak + mix.older;
    others.push(...reviews(wanted - others.length, ['recent', 'due', 'older', 'weak']));
    return { items: [...warmUp(), ...unbunched([...own, ...others], `${seed}:order`)], exam: false, kind: 'stage', stage: 's5' };
  }

  if (stage === 'repair') {
    const tags = tagOf('repair');
    const missed = reps(vocabOf(step.check.missed.length > 0 ? step.check.missed : step.unmet.s6));
    const missedIds = new Set(missed.map((v) => v.id));
    const spacers = [...shuffled(reps(stepWords).filter((v) => !missedIds.has(v.id)), `${seed}:sp`).map((v) => recall(v, 'step', tags)), ...reviews(7, ['weak', 'due', 'recent', 'older'])];
    const seq = [
      // Shown again beside what it is confused with (the teach card does that for a weak word).
      ...missed.map((v) => item(v, 'teach', 'weak', tags)),
      ...spacers.splice(0, PATH.returnDistance),
      ...shuffled(missed, `${seed}:r1`).map((v) => recall(v, 'weak', tags)),
      ...spacers.splice(0, PATH.recallSpacing),
      ...shuffled(missed, `${seed}:r2`).map((v) => recall(v, 'weak', tags)),
    ];
    return { items: seq, exam: false, kind: 'stage', stage: 'repair' };
  }

  // The check and its re-check: no hints, results at the end. Always typed, whatever the recall setting.
  const tag = stage === 's6r' ? 's6r' : 's6';
  const tags = tagOf(tag);
  const targets = reps(stage === 's6r' ? vocabOf(step.unmet.s6) : stepWords);
  const typed = shuffled(targets, `${seed}:t`).map((v) => item(v, 'typed-meaning', 'step', tags));
  const rest: SessionItem[] = [];
  if (stage === 's6') {
    const misses = (v: VocabRow) => input.unitEvents.filter((e) => e.vocabId === v.id && e.taskType !== 'teach' && e.outcome !== 'correct').length;
    for (const v of [...targets].sort((a, b) => misses(b) - misses(a))) {
      if (rest.length >= PATH.check.stepArabic) break;
      const a = chooseArabic(v, 'mc-arabic', 3, tags);
      if (a.format === 'mc-arabic') rest.push(a);
    }
    pools ??= buildPools({ course, schedules: input.schedules, exclude: inStep, recentWords: new Set(input.recentWords), carried: new Set(input.carried ?? []), now: input.now, tz: input.tz });
    rest.push(...draw(pools, ['recent', 'weak', 'due', 'older'], PATH.check.recentTyped, taken).map(({ vocab }) => item(vocab, 'typed-meaning', 'recent', tags)));
  }
  const all = [...typed, ...shuffled(rest, `${seed}:rest`)];
  return { items: all.map((it) => ({ ...it, runSize: all.length })), exam: true, kind: 'check', stage: tag };
}

// ---------- Checks and mixes across more than one step ----------

export interface WideInput {
  course: CourseData;
  schedules: ScheduleRow[];
  settings: Pick<SettingsRow, 'recallInput'>;
  now: Date;
  tz: string;
  seed: string;
}

/** Take one from each list in turn until there are enough. */
function roundRobin<T>(lists: T[][], count: number): T[] {
  const out: T[] = [];
  for (let round = 0; out.length < count && lists.some((l) => l.length > round); round += 1) for (const l of lists) if (l[round] !== undefined && out.length < count) out.push(l[round]);
  return out;
}

/**
 * The check across a whole lesson, taken on a later day than its last step.
 * No hints and results at the end. Words come evenly from every step.
 */
export function buildLessonCheck(input: WideInput & { lessonId: string; steps: string[][] }): SessionItem[] {
  const { course, seed } = input;
  const introduced = new Set(input.schedules.filter((s) => s.skill === 'recall').map((s) => s.vocabId));
  const make = cardMaker({ course, seed, known: (id) => introduced.has(id), recallInput: 'typed' });
  const tags = { unitId: `${input.lessonId}#check`, stage: 'lesson-check' as const };
  const lists = input.steps.map((ids) => shuffled(make.reps(ids.map((id) => make.byId.get(id)).filter((v): v is VocabRow => !!v && isVocabEligible(v))), `${seed}:${ids[0]}`));
  const words = roundRobin(lists, PATH.lessonCheckItems);
  const items = shuffled(words, `${seed}:order`).map((v, i) => {
    // About one in three is asked from the meaning.
    const arabic = i % 3 === 2 ? make.chooseArabic(v, 'mc-arabic', 3, 'quiz', tags) : null;
    return arabic?.format === 'mc-arabic' ? arabic : make.item(v, 'typed-meaning', 'quiz', tags);
  });
  return items.map((it) => ({ ...it, runSize: items.length }));
}

/**
 * The checkpoint for a part of the course: words from every lesson of it,
 * the weak ones and the ones never yet recalled on a later day first.
 */
export function buildPartCheck(input: WideInput & { partId: string; lessonIds: string[] }): SessionItem[] {
  const { course, seed } = input;
  const rows = new Map(input.schedules.filter((s) => s.skill === 'recall').map((s) => [s.vocabId, s]));
  const make = cardMaker({ course, seed, known: (id) => rows.has(id), recallInput: 'typed' });
  const tags = { unitId: `${input.partId}#check`, stage: 'part-check' as const };
  const need = (v: VocabRow): number => {
    const r = rows.get(v.id) as ScheduleRow;
    return r.stats.lastResult === 'fail' || (r.stats.recent.match(/[fh]/g) ?? []).length >= 2 ? 0 : r.stats.delayedCorrect === 0 ? 1 : 2;
  };
  const lists = input.lessonIds.map((lessonId) => {
    const words = make.reps(course.vocab.filter((v) => v.lessonId === lessonId && isVocabEligible(v) && rows.has(v.id)));
    return shuffled(words, `${seed}:${lessonId}`).sort((a, b) => need(a) - need(b) || (rows.get(a.id) as ScheduleRow).fsrs.stability - (rows.get(b.id) as ScheduleRow).fsrs.stability);
  });
  const words = roundRobin(lists, PATH.partCheckItems);
  const items = shuffled(words, `${seed}:order`).map((v, i) => {
    const turn = i % 4;
    if (turn === 1) return make.chooseMeaning(v, 'quiz', tags).format === 'mc-meaning' ? make.chooseMeaning(v, 'quiz', tags) : make.item(v, 'typed-meaning', 'quiz', tags);
    if (turn === 3) {
      const arabic = make.chooseArabic(v, 'mc-arabic', 3, 'quiz', tags);
      if (arabic.format === 'mc-arabic') return arabic;
    }
    return make.item(v, 'typed-meaning', 'quiz', tags);
  });
  return items.map((it) => ({ ...it, runSize: items.length }));
}

/**
 * The weekly mix: a spread across everything introduced, older words above
 * all. It is ordinary practice with feedback; what is missed shows up as weak.
 */
export function buildWeekly(input: WideInput): SessionItem[] {
  const { course, seed } = input;
  const introduced = new Set(input.schedules.filter((s) => s.skill === 'recall').map((s) => s.vocabId));
  const make = cardMaker({ course, seed, known: (id) => introduced.has(id), recallInput: input.settings.recallInput });
  const pools = buildPools({ course, schedules: input.schedules, exclude: new Set(), recentWords: new Set(), carried: new Set(), now: input.now, tz: input.tz });
  const taken = new Set<string>();
  const half = Math.ceil(PATH.weeklyItems / 2);
  const picked = [...draw(pools, ['older'], half, taken), ...draw(pools, ['weak', 'due'], Math.ceil(half / 2), taken), ...draw(pools, ['recent'], PATH.weeklyItems, taken)];
  picked.push(...draw(pools, ['older', 'due', 'weak', 'recent'], PATH.weeklyItems - picked.length, taken));
  const tags = { unitId: 'weekly#mix', stage: 'weekly' as const };
  return shuffled(picked.slice(0, PATH.weeklyItems), `${seed}:order`).map(({ vocab, from }, i) => {
    const turn = i % 5;
    const ayah = turn === 3 ? make.ayahsFor(vocab)[0] : undefined;
    if (ayah) return make.spot(vocab, ayah, REASON[from], tags);
    if (turn === 1) return make.chooseArabic(vocab, 'bank-arabic', 5, REASON[from], tags);
    return make.recall(vocab, REASON[from], tags);
  });
}

import { baseLetters } from '@/lib/arabic';
import { shuffled } from '@/lib/random';
import { studyDateOf } from '@/lib/time';
import { isVocabEligible } from './content';
import { itemShape } from './formats';
import { meaningsOverlap } from './grading';
import { type StepState } from './path';
import { PATH } from './path-config';
import { contextOptionsFor, exampleOf, lookAlikes, pickDistractors, sameSpelling, spellingKey, type ContextOption, type CourseData } from './planner';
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
  settings: Pick<SettingsRow, 'recallInput' | 'pathDepth' | 'arabicInput'>;
  now: Date;
  tz: string;
  seed: string;
  /** A two-language exercise for a word, where a reviewed mapping exists. */
  bilingual?: (vocab: VocabRow, seed: string) => SessionItem | null;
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
  const item = (v: VocabRow, format: Format, reason: ItemReason, extra: Partial<SessionItem> = {}): SessionItem => ({ key: '', ...itemShape(v.id, format), reason, state: 'pending', ...extra });

  /** One representative per written form, in course order: entries spelled alike are one prompt. */
  const reps = (words: VocabRow[]): VocabRow[] => {
    const seen = new Set<string>();
    return words.filter((v) => (seen.has(spellingKey(v)) ? false : (seen.add(spellingKey(v)), true)));
  };
  const twinsOf = (v: VocabRow) => sameSpelling(course.vocab, v).filter((t) => isVocabEligible(t) && known(t.id));
  /** Entries written differently that the course lists with the same meaning, one per spelling. */
  const partnersOf = (v: VocabRow) => reps(course.vocab.filter((o) => o.id !== v.id && isVocabEligible(o) && known(o.id) && spellingKey(o) !== spellingKey(v) && meaningsOverlap(o.meanings, v.meanings)));

  const recallFormat: Format = settings.recallInput === 'self' ? 'flash-meaning' : 'typed-meaning';
  const recall = (v: VocabRow, reason: ItemReason, tags: Partial<SessionItem>, format: Format = recallFormat): SessionItem => {
    const twins = twinsOf(v);
    const wrong = pickDistractors(course, v, `${seed}:down:${v.id}`, 'meaning', 3);
    return item(v, format, reason, {
      ...tags,
      ...(twins.length > 0 ? { group: [v.id, ...twins.map((t) => t.id)] } : {}),
      // A missed typed answer comes back first as a choice. Not for a spelling with several meanings: that is a "choose all".
      ...(twins.length === 0 && wrong.length > 0 ? { stepDown: { format: 'mc-meaning' as Format, choices: shuffled([v.id, ...wrong], `${seed}:downo:${v.id}`) } } : {}),
    });
  };

  const chooseMeaning = (v: VocabRow, tags: Partial<SessionItem>): SessionItem => {
    const twins = twinsOf(v);
    const wrong = pickDistractors(course, v, `${seed}:m:${v.id}`, 'meaning', 3);
    if (twins.length > 0) {
      const group = [v.id, ...twins.map((t) => t.id)];
      return item(v, 'contrast', 'step', { ...tags, ask: 'meaning', group, choices: shuffled([...group, ...wrong.slice(0, Math.max(2, 4 - group.length))], `${seed}:mo:${v.id}`) });
    }
    return item(v, 'mc-meaning', 'step', { ...tags, choices: shuffled([v.id, ...wrong], `${seed}:mo:${v.id}`) });
  };

  const chooseArabic = (v: VocabRow, format: 'mc-arabic' | 'bank-arabic', wrongCount: number, tags: Partial<SessionItem>): SessionItem => {
    const partners = partnersOf(v);
    const wrong = pickDistractors(course, v, `${seed}:a:${format}:${v.id}`, 'arabic', wrongCount);
    if (partners.length > 0) {
      const group = [v.id, ...partners.map((p) => p.id)];
      return item(v, 'contrast', 'step', { ...tags, ask: 'arabic', group, choices: shuffled([...group, ...wrong.slice(0, Math.max(2, wrongCount + 1 - group.length))], `${seed}:ao:${format}:${v.id}`) });
    }
    // Nothing plausible to choose between: fall back to saying it aloud and grading oneself.
    if (wrong.length === 0) return item(v, 'say-arabic', 'step', tags);
    return item(v, format, 'step', { ...tags, choices: shuffled([v.id, ...wrong], `${seed}:ao:${format}:${v.id}`) });
  };

  // ----- words in ayahs -----
  const segmentText = (o: ContextOption): string | null => exampleOf(course, o.exampleId)?.segments[o.segmentIndex]?.text ?? null;
  /** Ayahs for a word, those where it stands alone (no particle written onto it) first. */
  const ayahsFor = (v: VocabRow): ContextOption[] => {
    const all = contextOptionsFor(course, v.id).slice(0, 6);
    const plain = all.filter((o) => baseLetters(segmentText(o) ?? '') === baseLetters(v.arabic));
    const rest = all.filter((o) => !plain.includes(o));
    return [...shuffled(plain, `${seed}:ay:${v.id}`), ...shuffled(rest, `${seed}:ay2:${v.id}`)];
  };
  const spot = (v: VocabRow, o: ContextOption, tags: Partial<SessionItem>): SessionItem => item(v, 'spot-form', 'step', { ...tags, exampleId: o.exampleId, segmentIndex: o.segmentIndex });
  const cloze = (v: VocabRow, o: ContextOption, tags: Partial<SessionItem>): SessionItem | null => {
    const target = segmentText(o);
    if (!target) return null;
    const wrong = pickDistractors(course, v, `${seed}:c:${v.id}`, 'arabic', 6);
    // Every choice is a word as it stands in the Qur'an text, so the style of writing gives nothing away.
    const fromText: { id: string; text: string }[] = [];
    for (const id of wrong) {
      if (fromText.length >= 3) break;
      const other = byId.get(id);
      const first = other ? contextOptionsFor(course, id)[0] : undefined;
      const text = first ? segmentText(first) : null;
      if (!text || baseLetters(text) === baseLetters(target) || fromText.some((p) => baseLetters(p.text) === baseLetters(text))) continue;
      fromText.push({ id, text });
    }
    // Failing that, every choice (the right one too) is shown as the course writes it.
    const pairs = fromText.length >= 2 ? [{ id: v.id, text: target }, ...fromText] : [v.id, ...wrong.slice(0, 3)].map((id) => ({ id, text: (byId.get(id) as VocabRow).arabic }));
    if (pairs.length < 2) return null;
    const order = shuffled(pairs, `${seed}:co:${v.id}`);
    return item(v, 'cloze-ar', 'step', { ...tags, exampleId: o.exampleId, segmentIndex: o.segmentIndex, choices: order.map((p) => p.id), options: order.map((p) => p.text) });
  };
  /** Told apart from the entries written with the same letters. */
  const lookAlikeDrill = (v: VocabRow, tags: Partial<SessionItem>): SessionItem | null => {
    const alike = reps(lookAlikes(course.vocab, v).filter((o) => isVocabEligible(o) && spellingKey(o) !== spellingKey(v) && !meaningsOverlap(o.meanings, v.meanings)));
    if (alike.length === 0) return null;
    return item(v, 'contrast', 'step', { ...tags, ask: 'arabic', group: [v.id], choices: shuffled([v.id, ...alike.slice(0, 3).map((o) => o.id)], `${seed}:la:${v.id}`) });
  };
  const inAyah = (v: VocabRow, tags: Partial<SessionItem>, both: boolean): SessionItem[] => {
    const out: SessionItem[] = [];
    const ayahs = twinsOf(v).length > 0 ? [] : ayahsFor(v);
    const two = input.bilingual?.(v, `${seed}:bi:${v.id}`);
    if (ayahs[0]) out.push(spot(v, ayahs[0], tags));
    if (both) {
      if (two) out.push({ ...two, ...tags });
      else if (ayahs[0]) {
        // The same ayah the word was just found in, now with the word left out. Which of several words fits an
        // unseen ayah cannot be worked out by a learner; which word stood in an ayah read a moment ago can be recalled.
        const c = cloze(v, ayahs[0], tags);
        if (c) out.push(c);
      }
    }
    if (out.length === 0) out.push(lookAlikeDrill(v, tags) ?? recall(v, 'step', tags));
    return out;
  };

  // ----- earlier words mixed in -----
  let pools: Pools | null = null;
  const taken = new Set<string>([...stepWords.map((v) => v.id), ...stepWords.map(spellingKey)]);
  const reviews = (count: number, order: PoolName[]): SessionItem[] => {
    if (count <= 0) return [];
    pools ??= buildPools({ course, schedules: input.schedules, exclude: inStep, recentWords: new Set(input.recentWords), carried: new Set(), now: input.now, tz: input.tz });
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
    pools ??= buildPools({ course, schedules: input.schedules, exclude: inStep, recentWords: new Set(input.recentWords), carried: new Set(), now: input.now, tz: input.tz });
    rest.push(...draw(pools, ['recent', 'weak', 'due', 'older'], PATH.check.recentTyped, taken).map(({ vocab }) => item(vocab, 'typed-meaning', 'recent', tags)));
  }
  const all = [...typed, ...shuffled(rest, `${seed}:rest`)];
  return { items: all.map((it) => ({ ...it, runSize: all.length })), exam: true, kind: 'check', stage: tag };
}

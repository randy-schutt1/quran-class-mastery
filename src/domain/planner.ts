import { baseLetters } from '@/lib/arabic';
import { shuffled } from '@/lib/random';
import { isVocabEligible, usableSegmentIndex } from './content';
import { meaningsOverlap } from './grading';
import { isWeak } from './mastery';
import { contextChoices, quranExampleId, type QuranIndex } from './quran';
import { isDue } from './scheduler';
import { cardIdOf, type ExampleRow, type ItemReason, type LessonRow, type PlanRow, type ProfileRow, type ScheduleRow, type SessionItem, type SettingsRow, type Skill, type TaskType, type VocabRow } from './types';

// Session planning. Priority: overdue and due reviews, observed weak words,
// the class assignment, new words within the time budget, then transfer to
// context. One card per word per session, so sibling prompts cannot leak.

export const DEFAULT_SECONDS = { review: 12, teach: 14, support: 8 } as const;
export const MIN_ATTEMPTS_FOR_PACE = 20;

export interface CourseData {
  lessons: LessonRow[];
  vocab: VocabRow[];
  examples: ExampleRow[];
  /** The whole Qur'an linked to this course, when available. */
  quran?: QuranIndex | null;
}

export interface LessonAccess {
  lessonId: string;
  unlocked: boolean;
  reason: 'first' | 'prerequisites-covered' | 'class-jump' | 'locked';
  eligible: number;
  quarantined: number;
  introduced: number;
  /** Every usable word has been introduced. Coverage only; says nothing about retention. */
  covered: boolean;
}

export function lessonAccess(course: CourseData, schedules: ScheduleRow[], profile: Pick<ProfileRow, 'unlocks'>): Map<string, LessonAccess> {
  const introduced = new Set(schedules.filter((s) => s.skill === 'recall').map((s) => s.vocabId));
  const byLesson = new Map<string, VocabRow[]>();
  for (const v of course.vocab) byLesson.set(v.lessonId, [...(byLesson.get(v.lessonId) ?? []), v]);
  const out = new Map<string, LessonAccess>();
  const jumps = new Set(profile.unlocks.map((u) => u.lessonId));
  for (const l of [...course.lessons].sort((a, b) => a.order - b.order)) {
    const words = (byLesson.get(l.id) ?? []).filter((v) => !v.retired);
    const eligible = words.filter(isVocabEligible);
    const intro = eligible.filter((v) => introduced.has(v.id)).length;
    const prereqs = l.prerequisiteIds.filter((id) => out.has(id));
    const prereqsCovered = prereqs.every((id) => out.get(id)?.covered);
    const reason: LessonAccess['reason'] = prereqs.length === 0 ? 'first' : prereqsCovered ? 'prerequisites-covered' : jumps.has(l.id) ? 'class-jump' : 'locked';
    out.set(l.id, {
      lessonId: l.id,
      unlocked: reason !== 'locked',
      reason,
      eligible: eligible.length,
      quarantined: words.length - eligible.length,
      introduced: intro,
      covered: eligible.length > 0 && intro === eligible.length,
    });
  }
  return out;
}

export function inScope(plan: Pick<PlanRow, 'scope'>, lesson: LessonRow): boolean {
  if (plan.scope.mode === 'parts') return plan.scope.partIds.includes(lesson.partId);
  if (plan.scope.mode === 'lessons') return plan.scope.lessonIds.includes(lesson.id);
  return true;
}

/** Entries that share this entry's exact spelling (the prompt alone cannot tell them apart). */
export function sameSpelling(vocab: VocabRow[], v: VocabRow): VocabRow[] {
  return vocab.filter((o) => o.id !== v.id && !o.retired && o.arabic.normalize('NFC') === v.arabic.normalize('NFC'));
}

/** Entries with the same consonant letters: easy to confuse, useful to contrast. */
export function lookAlikes(vocab: VocabRow[], v: VocabRow): VocabRow[] {
  const letters = baseLetters(v.arabic);
  if (!letters) return [];
  return vocab.filter((o) => o.id !== v.id && !o.retired && baseLetters(o.arabic) === letters);
}

/** One key per written form: entries that share it cannot be told apart by the Arabic alone. */
export const spellingKey = (v: Pick<VocabRow, 'arabic'>): string => v.arabic.normalize('NFC');

/**
 * Plausible wrong choices that cannot also be right. A choice is left out if
 * its meaning is one the course lists for the target's spelling (under the
 * target or under an entry spelled the same), or if it is written with the
 * target's letters. So neither direction can offer two acceptable answers.
 */
export function pickDistractors(course: CourseData, target: VocabRow, seed: string, mode: 'meaning' | 'arabic' = 'meaning', count = 3): string[] {
  const lessonPart = new Map(course.lessons.map((l) => [l.id, l.partId]));
  const targetLetters = baseLetters(target.arabic);
  const acceptable = [...target.meanings, ...sameSpelling(course.vocab, target).flatMap((t) => t.meanings)];
  const usable = course.vocab.filter((v) => v.id !== target.id && isVocabEligible(v) && !meaningsOverlap(v.meanings, acceptable) && baseLetters(v.arabic) !== targetLetters);
  const tiers = [
    usable.filter((v) => v.lessonId === target.lessonId),
    usable.filter((v) => v.lessonId !== target.lessonId && lessonPart.get(v.lessonId) === lessonPart.get(target.lessonId)),
    usable.filter((v) => lessonPart.get(v.lessonId) !== lessonPart.get(target.lessonId)),
  ];
  const chosen: VocabRow[] = [];
  for (const tier of tiers) {
    for (const cand of shuffled(tier, `${seed}:${mode}:${tier.length}`)) {
      if (chosen.length >= count) break;
      // Two choices must not read the same either: not the same meaning, not the same letters.
      const clash = chosen.some((c) => meaningsOverlap(c.meanings, cand.meanings) || baseLetters(c.arabic) === baseLetters(cand.arabic));
      if (!clash) chosen.push(cand);
    }
    if (chosen.length >= count) break;
  }
  return chosen.map((c) => c.id);
}

export function contextExampleFor(course: CourseData, vocabId: string, seed: string): { exampleId: string; segmentIndex: number } | null {
  const own = course.examples.map((e) => ({ exampleId: e.id, segmentIndex: usableSegmentIndex(e, vocabId), ayah: quranExampleId(e) })).filter((o) => o.segmentIndex >= 0);
  // The course's own examples, plus short ayahs from the rest of the Qur'an that contain the word.
  const taken = new Set(own.map((o) => o.ayah));
  const wider = course.quran ? contextChoices(course.quran, vocabId).filter((o) => !taken.has(o.exampleId)) : [];
  const options = [...own.map(({ exampleId, segmentIndex }) => ({ exampleId, segmentIndex })), ...wider.map(({ exampleId, segmentIndex }) => ({ exampleId, segmentIndex }))];
  if (options.length === 0) return null;
  return shuffled(options, seed)[0];
}

const taskForSkill = (skill: Skill): TaskType => (skill === 'recall' ? 'flashcard' : skill === 'produce' ? 'production' : 'context');

let keyCounter = 0;
export function makeItem(course: CourseData, v: VocabRow, skill: Skill, reason: ItemReason, seed: string, taskType?: TaskType): SessionItem | null {
  const task = taskType ?? taskForSkill(skill);
  keyCounter += 1;
  const item: SessionItem = { key: `${Date.now().toString(36)}${keyCounter.toString(36)}`, cardId: cardIdOf(v.id, skill), vocabId: v.id, skill, taskType: task, reason, state: 'pending' };
  if (task === 'context') {
    const ex = contextExampleFor(course, v.id, `${seed}:${v.id}`);
    if (!ex) return null;
    item.exampleId = ex.exampleId;
    item.segmentIndex = ex.segmentIndex;
  }
  if (task === 'recognition') {
    const distractors = pickDistractors(course, v, `${seed}:${v.id}`);
    if (distractors.length < 2) return null;
    item.choices = shuffled([v.id, ...distractors], `${seed}:${v.id}:order`);
  }
  return item;
}

export interface DailyPlanInput {
  now: Date;
  seed: string;
  course: CourseData;
  plan: PlanRow;
  profile: ProfileRow;
  settings: SettingsRow;
  schedules: ScheduleRow[];
  /** New words already introduced on today's study date. */
  introducedToday: number;
  /** Observed seconds per scored attempt, when there is enough history. */
  observedSeconds: number | null;
  /** Override for the session length; defaults to the plan's daily minutes. */
  minutes?: number;
}

export interface DailyPlan {
  items: SessionItem[];
  info: {
    budgetMinutes: number;
    estimatedMinutes: number;
    paceBasis: 'observed' | 'default';
    secondsPerReview: number;
    counts: Record<ItemReason, number>;
    dueTotal: number;
    dueIncluded: number;
    /** Reviews that did not fit this session. */
    backlog: number;
    backlogSessions: number;
    newAvailable: number;
    newIncluded: number;
    /** Why no new words were added, when none were. */
    newHeldBack: string | null;
    empty: 'no-content' | 'nothing-due' | null;
    nextDueAt: string | null;
  };
}

const emptyCounts = (): Record<ItemReason, number> => ({ overdue: 0, due: 0, weak: 0, class: 0, new: 0, transfer: 0, relearn: 0, extra: 0, quiz: 0, step: 0, recent: 0, older: 0, filler: 0 });

/** Split new words into groups of three to five, never leaving a group of one or two when avoidable. */
export function chunkIntroductions<T>(items: T[]): T[][] {
  if (items.length === 0) return [];
  const count = Math.ceil(items.length / 5);
  const base = Math.floor(items.length / count);
  let extra = items.length % count;
  const out: T[][] = [];
  let at = 0;
  for (let c = 0; c < count; c += 1) {
    const size = base + (extra > 0 ? 1 : 0);
    extra -= 1;
    out.push(items.slice(at, at + size));
    at += size;
  }
  return out;
}

/**
 * Teach a small group of new words, then test them in the same order, with
 * reviews placed in between as spacing. A word is never tested immediately
 * after it is shown unless it is the only item in the session.
 */
export function interleave(reviews: SessionItem[], introductions: SessionItem[][]): SessionItem[] {
  if (introductions.length === 0) return [...reviews];
  const out: SessionItem[] = [];
  const chunks = chunkIntroductions(introductions);
  let r = 0;
  while (r < Math.min(3, reviews.length)) out.push(reviews[r++]);
  chunks.forEach((chunk, c) => {
    const chunksLeft = chunks.length - c;
    // Reviews still unplaced are shared out over the remaining groups, half
    // before the tests of this group and half after.
    const share = Math.ceil((reviews.length - r) / chunksLeft);
    const before = Math.ceil(share / 2);
    for (const steps of chunk) out.push(steps[0]);
    for (let k = 0; k < before && r < reviews.length; k += 1) out.push(reviews[r++]);
    const depth = Math.max(...chunk.map((steps) => steps.length));
    for (let step = 1; step < depth; step += 1) for (const steps of chunk) if (steps[step]) out.push(steps[step]);
    for (let k = before; k < share && r < reviews.length; k += 1) out.push(reviews[r++]);
  });
  while (r < reviews.length) out.push(reviews[r++]);
  return out;
}

/** Steps used to introduce one word. Beginners get an unscored recognition step first. */
export function introductionSteps(course: CourseData, v: VocabRow, profile: Pick<ProfileRow, 'readingComfort'>, reason: ItemReason, seed: string): SessionItem[] {
  const steps: SessionItem[] = [];
  const teach = makeItem(course, v, 'recall', reason, seed, 'teach');
  if (teach) steps.push(teach);
  if (profile.readingComfort === 'new') {
    const support = makeItem(course, v, 'recall', reason, seed, 'recognition');
    if (support) steps.push(support);
  }
  const recall = makeItem(course, v, 'recall', reason, seed, 'flashcard');
  if (recall) steps.push(recall);
  return steps;
}

export function buildDailyPlan(input: DailyPlanInput): DailyPlan {
  const { now, seed, course, plan, profile, schedules } = input;
  const minutes = input.minutes ?? plan.dailyMinutes;
  const secondsPerReview = input.observedSeconds ?? DEFAULT_SECONDS.review;
  const budgetSeconds = minutes * 60;
  const counts = emptyCounts();

  const vocabById = new Map(course.vocab.map((v) => [v.id, v]));
  const lessonById = new Map(course.lessons.map((l) => [l.id, l]));
  const access = lessonAccess(course, schedules, profile);
  const enabled = new Set<Skill>(profile.enabledSkills.length ? profile.enabledSkills : ['recall']);
  const eligibleVocab = course.vocab.filter(isVocabEligible);

  const info = (items: SessionItem[], extra: Partial<DailyPlan['info']>): DailyPlan => ({
    items,
    info: {
      budgetMinutes: minutes,
      estimatedMinutes: Math.round((estimateSeconds(items, secondsPerReview) / 60) * 10) / 10,
      paceBasis: input.observedSeconds ? 'observed' : 'default',
      secondsPerReview,
      counts,
      dueTotal: 0,
      dueIncluded: 0,
      backlog: 0,
      backlogSessions: 0,
      newAvailable: 0,
      newIncluded: 0,
      newHeldBack: null,
      empty: null,
      nextDueAt: null,
      ...extra,
    },
  });

  if (eligibleVocab.length === 0) return info([], { empty: 'no-content' });

  const live = schedules.filter((s) => {
    const v = vocabById.get(s.vocabId);
    return !!v && isVocabEligible(v) && enabled.has(s.skill);
  });
  const due = live.filter((s) => isDue(s, now)).sort((a, b) => a.due.localeCompare(b.due));
  const dayAgo = now.getTime() - 86_400_000;

  // One card per word, and one per written form: entries spelled the same would be the same prompt twice.
  const used = new Set<string>();
  const claim = (v: VocabRow) => {
    used.add(v.id);
    used.add(spellingKey(v));
  };
  const taken = (v: VocabRow) => used.has(v.id) || used.has(spellingKey(v));
  const reviews: SessionItem[] = [];
  let spent = 0;
  const take = (s: ScheduleRow, reason: ItemReason): boolean => {
    const v = vocabById.get(s.vocabId);
    if (!v || taken(v)) return false;
    const item = makeItem(course, v, s.skill, reason, seed);
    if (!item) return false;
    reviews.push(item);
    claim(v);
    spent += secondsPerReview;
    counts[reason] += 1;
    return true;
  };

  // 1. Due reviews, most overdue first, bounded by the time budget.
  let dueIncluded = 0;
  for (const s of due) {
    if (spent + secondsPerReview > budgetSeconds && dueIncluded > 0) break;
    if (take(s, new Date(s.due).getTime() < dayAgo ? 'overdue' : 'due')) dueIncluded += 1;
  }
  const dueDistinct = new Set(due.map((s) => s.vocabId)).size;
  const backlog = Math.max(0, dueDistinct - dueIncluded);
  const perSession = Math.max(1, Math.floor(budgetSeconds / secondsPerReview));

  // 2. Weak words not yet due: at most a fifth of the session.
  const weakCap = Math.max(1, Math.floor(perSession * 0.2));
  let weakTaken = 0;
  if (backlog === 0) {
    for (const s of live.filter((x) => !isDue(x, now) && isWeak(x)).sort((a, b) => a.due.localeCompare(b.due))) {
      if (weakTaken >= weakCap || spent + secondsPerReview > budgetSeconds) break;
      if (take(s, 'weak')) weakTaken += 1;
    }
  }

  // 3 + 4. New words: the class assignment first, then course order.
  const introducedIds = new Set(schedules.filter((s) => s.skill === 'recall').map((s) => s.vocabId));
  const assignment = new Set(plan.assignmentLessonIds);
  const fresh = eligibleVocab
    .filter((v) => {
      const lesson = lessonById.get(v.lessonId);
      if (!lesson || introducedIds.has(v.id)) return false;
      if (assignment.has(v.lessonId)) return true;
      return inScope(plan, lesson) && !!access.get(v.lessonId)?.unlocked;
    })
    .sort((a, b) => Number(assignment.has(b.lessonId)) - Number(assignment.has(a.lessonId)) || a.courseOrder - b.courseOrder);

  const introductions: SessionItem[][] = [];
  let newHeldBack: string | null = null;
  const allowance = Math.max(0, plan.newPerDay - input.introducedToday);
  if (fresh.length === 0) newHeldBack = introducedIds.size >= eligibleVocab.length ? 'Every available word has been introduced.' : 'No unlocked lesson has new words. Open the next lesson on the Path.';
  else if (backlog > 0) newHeldBack = 'Reviews come first: new words wait until the due reviews fit in one session.';
  else if (allowance === 0) newHeldBack = `Today's limit of ${plan.newPerDay} new words is reached.`;
  else {
    for (const v of fresh) {
      if (introductions.length >= allowance) break;
      const steps = introductionSteps(course, v, profile, assignment.has(v.lessonId) ? 'class' : 'new', seed);
      const cost = steps.reduce((n, s) => n + secondsFor(s, secondsPerReview), 0);
      if (spent + cost > budgetSeconds && (introductions.length > 0 || reviews.length > 0)) break;
      if (taken(v) || steps.length === 0) continue;
      introductions.push(steps);
      claim(v);
      spent += cost;
      counts[steps[0].reason] += 1;
    }
    if (introductions.length === 0) newHeldBack = 'Reviews used the whole time budget today.';
  }

  // 5. Transfer: open one further skill for words already recalled after a delay.
  const transferCap = backlog > 0 ? 0 : 3;
  let transfer = 0;
  const have = new Set(schedules.map((s) => s.cardId));
  for (const s of live.filter((x) => x.skill === 'recall' && x.stats.delayedCorrect >= 1).sort((a, b) => a.introducedAt.localeCompare(b.introducedAt))) {
    if (transfer >= transferCap || spent + secondsPerReview > budgetSeconds) break;
    const v = vocabById.get(s.vocabId);
    if (!v || taken(v)) continue;
    const next = (['context', 'produce'] as Skill[]).find((skill) => enabled.has(skill) && !have.has(cardIdOf(v.id, skill)));
    if (!next) continue;
    const item = makeItem(course, v, next, 'transfer', seed);
    if (!item) continue;
    reviews.push(item);
    claim(v);
    spent += secondsPerReview;
    counts.transfer += 1;
    transfer += 1;
  }

  const ordered = interleave(shuffledKeepingOverdueFirst(reviews, seed), introductions);
  const nextDue = live.filter((s) => !isDue(s, now)).sort((a, b) => a.due.localeCompare(b.due))[0]?.due ?? null;
  return info(ordered, {
    dueTotal: dueDistinct,
    dueIncluded,
    backlog,
    backlogSessions: backlog > 0 ? Math.ceil(dueDistinct / perSession) : 0,
    newAvailable: fresh.length,
    newIncluded: introductions.length,
    newHeldBack: introductions.length > 0 ? null : newHeldBack,
    empty: ordered.length === 0 ? 'nothing-due' : null,
    nextDueAt: nextDue,
  });
}

function shuffledKeepingOverdueFirst(items: SessionItem[], seed: string): SessionItem[] {
  const overdue = items.filter((i) => i.reason === 'overdue');
  const rest = items.filter((i) => i.reason !== 'overdue');
  return [...shuffled(overdue, `${seed}:o`), ...shuffled(rest, `${seed}:r`)];
}

export function secondsFor(item: SessionItem, secondsPerReview: number): number {
  if (item.taskType === 'teach') return DEFAULT_SECONDS.teach;
  if (item.taskType === 'recognition') return DEFAULT_SECONDS.support;
  return secondsPerReview;
}

export function estimateSeconds(items: SessionItem[], secondsPerReview: number): number {
  return items.filter((i) => i.state === 'pending').reduce((n, i) => n + secondsFor(i, secondsPerReview), 0);
}

// ---------- Other session kinds ----------

export interface LessonSessionInput {
  now: Date;
  seed: string;
  course: CourseData;
  profile: ProfileRow;
  settings: SettingsRow;
  schedules: ScheduleRow[];
  lessonId: string;
}

/** Next small batch of a lesson plus that lesson's due reviews. */
export function buildLessonSession(input: LessonSessionInput): { items: SessionItem[]; newWords: number; reviews: number; mode: 'learn' | 'review' | 'empty' } {
  const { course, schedules, seed, now, profile, settings, lessonId } = input;
  const words = course.vocab.filter((v) => v.lessonId === lessonId && isVocabEligible(v)).sort((a, b) => a.order - b.order);
  const byCard = new Map(schedules.map((s) => [s.cardId, s]));
  const fresh = words.filter((v) => !byCard.has(cardIdOf(v.id, 'recall'))).slice(0, Math.max(1, settings.batchSize));
  const dueItems = words
    .map((v) => byCard.get(cardIdOf(v.id, 'recall')))
    .filter((s): s is ScheduleRow => !!s && isDue(s, now))
    .slice(0, 15)
    .map((s) => makeItem(course, course.vocab.find((v) => v.id === s.vocabId) as VocabRow, 'recall', 'due', seed))
    .filter((i): i is SessionItem => !!i);
  if (fresh.length > 0) {
    const intro = fresh.map((v) => introductionSteps(course, v, profile, 'new', seed)).filter((s) => s.length > 0);
    return { items: interleave(dueItems, intro), newWords: intro.length, reviews: dueItems.length, mode: 'learn' };
  }
  if (dueItems.length > 0) return { items: dueItems, newWords: 0, reviews: dueItems.length, mode: 'review' };
  // Everything introduced and nothing due: optional extra practice, labelled as early.
  const extra = shuffled(words, seed)
    .slice(0, 12)
    .map((v) => makeItem(course, v, 'recall', 'extra', seed))
    .filter((i): i is SessionItem => !!i);
  return { items: extra, newWords: 0, reviews: extra.length, mode: extra.length ? 'review' : 'empty' };
}

export type QuizMode = 'recognition' | 'typed' | 'flashcard' | 'context' | 'production' | 'mixed';

export interface QuizInput {
  seed: string;
  course: CourseData;
  schedules: ScheduleRow[];
  mode: QuizMode;
  count: number;
  lessonIds: string[] | null;
  /** Include words that have not been introduced (class preparation, checkpoints). */
  includeNew: boolean;
  onlyWeak?: boolean;
}

export function buildQuiz(input: QuizInput): SessionItem[] {
  const { course, schedules, seed, mode, count } = input;
  const introduced = new Set(schedules.filter((s) => s.skill === 'recall').map((s) => s.vocabId));
  const weak = new Set(schedules.filter((s) => isWeak(s) || s.stats.lastResult === 'fail').map((s) => s.vocabId));
  const scope = input.lessonIds ? new Set(input.lessonIds) : null;
  const pool = shuffled(
    course.vocab.filter((v) => isVocabEligible(v) && (!scope || scope.has(v.lessonId)) && (input.includeNew || introduced.has(v.id)) && (!input.onlyWeak || weak.has(v.id))),
    seed,
  );
  const items: SessionItem[] = [];
  const cycle: { skill: Skill; task: TaskType }[] =
    mode === 'mixed'
      ? [
          { skill: 'recall', task: 'typed' },
          { skill: 'recall', task: 'recognition' },
          { skill: 'context', task: 'context' },
        ]
      : mode === 'recognition'
        ? [{ skill: 'recall', task: 'recognition' }]
        : mode === 'typed'
          ? [{ skill: 'recall', task: 'typed' }]
          : mode === 'flashcard'
            ? [{ skill: 'recall', task: 'flashcard' }]
            : mode === 'context'
              ? [{ skill: 'context', task: 'context' }]
              : [{ skill: 'produce', task: 'production' }];
  let i = 0;
  const asked = new Set<string>();
  for (const v of pool) {
    if (items.length >= count) break;
    if (asked.has(spellingKey(v))) continue;
    asked.add(spellingKey(v));
    // Try the preferred task for this slot, then fall back within the cycle.
    for (let k = 0; k < cycle.length; k += 1) {
      const c = cycle[(i + k) % cycle.length];
      const item = makeItem(course, v, c.skill, 'quiz', seed, c.task);
      if (item) {
        items.push(item);
        break;
      }
    }
    i += 1;
  }
  return items;
}

/** Weak-word repair: re-read the entry with its look-alikes, then recall it. */
export function buildRepair(input: { seed: string; course: CourseData; schedules: ScheduleRow[]; profile: ProfileRow; limit: number }): SessionItem[] {
  const { course, schedules, seed } = input;
  const byId = new Map(course.vocab.map((v) => [v.id, v]));
  const targets = schedules
    .filter((s) => s.skill === 'recall' && (isWeak(s) || s.stats.lastResult === 'fail'))
    .sort((a, b) => (b.stats.recent.match(/[fh]/g)?.length ?? 0) - (a.stats.recent.match(/[fh]/g)?.length ?? 0))
    .map((s) => byId.get(s.vocabId))
    .filter((v): v is VocabRow => !!v && isVocabEligible(v))
    .slice(0, input.limit);
  const steps = targets.map((v) => [makeItem(course, v, 'recall', 'weak', seed, 'teach'), makeItem(course, v, 'recall', 'weak', seed, 'flashcard')].filter((i): i is SessionItem => !!i));
  return interleave([], steps);
}

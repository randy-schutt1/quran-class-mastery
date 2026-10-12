import type { EventRow } from './types';

// Reviewed teaching content: the gate, with nothing behind it.
//
// The course teaches words. It does not teach why a form fits where it stands
// (number, gender, what a demonstrative points at, what a particle does). That
// teaching would be new instructional content about the Qur'an's language, and
// this app does not write such content itself and does not show any that a
// qualified person has not reviewed.
//
// So this file holds only the shape reviewed content would have to take and
// the rule for when it may be shown. No concept card exists in the app, no
// screen reads this file, and nothing here can be switched on by a setting.
// The shape and the rule are tested with invented data
// (tests/unit/concepts.test.ts). See docs/learning-upgrades-run/pilot-spec.md.

/** Who looked at what, and what they decided. An agent's check is recorded here too, and never counts as approval. */
export interface ConceptReview {
  reviewer: string;
  /** `agent` is this app's build agent or any other automated check. */
  role: 'teacher' | 'scholar' | 'owner' | 'agent';
  /** What qualifies them to judge this: a sentence in their own words. */
  qualification: string;
  reviewedAt: string;
  scope: ReviewScope[];
  decision: 'approved' | 'changes-requested' | 'rejected';
  note?: string;
}

export type ReviewScope = 'explanation' | 'examples' | 'contextual-sense' | 'answer-variants' | 'rubric';

export interface ConceptSource {
  title: string;
  /** Where in it: a page, a section, a paragraph. */
  locator: string;
  /** The file's checksum, when the source is a file the owner holds. */
  sha256?: string | null;
}

/** On what basis this text may be shown, and how widely. */
export interface ConceptRights {
  basis: 'owner-authored' | 'reviewer-authored' | 'licensed' | 'permission' | 'unknown';
  holder: string;
  /** The widest place it may appear. The hosted app can be fetched by anyone who has its address. */
  scope: 'this-mac' | 'owner-devices' | 'hosted-app';
  evidence: string;
  decidedAt: string;
}

/**
 * A short explanation tied to words the learner is already working on.
 *
 * It holds no Arabic of its own. Every Arabic word or ayah it speaks of is
 * named by the id of a course entry or of an ayah, and is drawn from the
 * course or the Qur'an text exactly as stored. That way nothing here can
 * misquote either, and a card cannot bring in text nobody checked.
 */
export interface ConceptCard {
  id: string;
  lessonId: string;
  /** When its wording last changed. A review older than this does not cover it. */
  updatedAt: string;
  title: string;
  /** Plain prose, in English. No Arabic script. */
  explanation: string;
  /** The course entries the explanation is about. All in `lessonId`. */
  vocabularyIds: string[];
  /** What tells two or more of those entries apart, one line each. */
  contrasts: { vocabularyIds: string[]; point: string }[];
  /** Where it can be seen: an ayah by id, and which marked word of it. */
  examples: { exampleId: string; segmentIndex: number; note: string }[];
  sources: ConceptSource[];
  reviews: ConceptReview[];
  rights: ConceptRights;
  /** Invented, for tests. Never shown, whatever else it carries. */
  synthetic?: boolean;
}

const ARABIC = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;
const SCOPE_WIDTH: Record<ConceptRights['scope'], number> = { 'this-mac': 0, 'owner-devices': 1, 'hosted-app': 2 };
/** What a person must have approved before a card is shown. A card with examples needs those approved as well. */
const NEEDED: ReviewScope[] = ['explanation'];

export interface ConceptContext {
  /** The usable entries of the card's lesson. */
  lessonVocabulary: ReadonlySet<string>;
  /** Ayahs a card may point at: course examples and ayahs of the text, by id. */
  exampleIds: ReadonlySet<string>;
}

/** What is wrong with a card as a record. Empty when it is well formed. Says nothing yet about whether it may be shown. */
export function conceptProblems(card: ConceptCard, ctx: ConceptContext): string[] {
  const problems: string[] = [];
  if (!card.id.trim() || !card.title.trim() || !card.explanation.trim()) problems.push('The card needs an id, a title and an explanation.');
  for (const [name, text] of [['title', card.title], ['explanation', card.explanation], ...card.contrasts.map((c, i) => [`contrast ${i + 1}`, c.point]), ...card.examples.map((e, i) => [`example note ${i + 1}`, e.note])] as [string, string][]) {
    if (ARABIC.test(text)) problems.push(`The ${name} contains Arabic script. Arabic is shown only from the course or the Qur'an text, by id.`);
  }
  if (card.vocabularyIds.length === 0) problems.push('The card is not tied to any word.');
  for (const id of card.vocabularyIds) if (!ctx.lessonVocabulary.has(id)) problems.push(`"${id}" is not a usable word of the card's lesson.`);
  for (const c of card.contrasts) {
    if (c.vocabularyIds.length < 2) problems.push('A contrast needs at least two words.');
    for (const id of c.vocabularyIds) if (!card.vocabularyIds.includes(id)) problems.push(`A contrast names "${id}", which is not one of the card's words.`);
  }
  for (const e of card.examples) if (!ctx.exampleIds.has(e.exampleId)) problems.push(`"${e.exampleId}" is not an ayah the app holds.`);
  if (card.sources.length === 0) problems.push('The card names no source.');
  if (Number.isNaN(Date.parse(card.updatedAt))) problems.push('The card has no date.');
  return problems;
}

/**
 * May this card be shown in a copy of the app as widely available as `place`?
 * Only when all of these hold, and `why` lists each that does not:
 *   - the record is well formed;
 *   - it is not test data;
 *   - a teacher or scholar approved its explanation, and its examples and
 *     their sense in context where it has any, after its wording last changed,
 *     and nobody qualified has since rejected it or asked for changes;
 *   - the rights to show it are recorded and reach `place`.
 * The owner's own approval, or an agent's, is recorded and is not enough: the
 * point of the gate is a second, qualified reader.
 */
export function mayShow(card: ConceptCard, ctx: ConceptContext, place: ConceptRights['scope']): { ok: boolean; why: string[] } {
  const why = conceptProblems(card, ctx);
  if (card.synthetic) why.push('This card is test data.');
  const changed = Date.parse(card.updatedAt);
  const current = card.reviews.filter((r) => (r.role === 'teacher' || r.role === 'scholar') && Date.parse(r.reviewedAt) >= changed);
  const needed: ReviewScope[] = [...NEEDED, ...(card.examples.length > 0 ? (['examples', 'contextual-sense'] as ReviewScope[]) : [])];
  for (const scope of needed) {
    const about = current.filter((r) => r.scope.includes(scope)).sort((a, b) => a.reviewedAt.localeCompare(b.reviewedAt));
    const last = about[about.length - 1];
    if (!last) why.push(`No teacher or scholar has reviewed its ${scope.replace('-', ' ')} since it was last changed.`);
    else if (last.decision !== 'approved') why.push(`Its ${scope.replace('-', ' ')} was last marked "${last.decision}" by ${last.reviewer}.`);
  }
  if (card.rights.basis === 'unknown') why.push('The rights to show it are not recorded.');
  else if (!card.rights.evidence.trim()) why.push('The rights to show it have no evidence recorded.');
  else if (SCOPE_WIDTH[card.rights.scope] < SCOPE_WIDTH[place]) why.push(`It may be shown no more widely than "${card.rights.scope}", and this copy is "${place}".`);
  return { ok: why.length === 0, why };
}

// ---------- Passages held back for assessment ----------
//
// A passage can only show whether the learner understands something new if
// they have never been shown it. So the passages of an assessment are named
// before it starts, kept out of every practice session, and checked against
// the answer log: an ayah that has appeared on any saved card is no longer
// unseen, and is not used.

export interface ReservedSet {
  id: string;
  /** When the set was fixed. Nothing may be added to it afterwards. */
  fixedAt: string;
  /** Ayahs by id, as the app names them: a course example, or `quran:surah:ayah`. */
  exampleIds: string[];
}

/** Reserved ayahs that have already appeared on a saved card, with when. Any such ayah is no longer unseen. */
export function reservedLeaks(set: ReservedSet, events: Pick<EventRow, 'exampleId' | 'happenedAt'>[]): Map<string, string> {
  const reserved = new Set(set.exampleIds);
  const leaks = new Map<string, string>();
  for (const e of events) {
    if (!e.exampleId || !reserved.has(e.exampleId)) continue;
    const first = leaks.get(e.exampleId);
    if (!first || e.happenedAt < first) leaks.set(e.exampleId, e.happenedAt);
  }
  return leaks;
}

/** The ayahs of a set that can still be used: those that have appeared on no saved card. */
export function stillUnseen(set: ReservedSet, events: Pick<EventRow, 'exampleId' | 'happenedAt'>[]): string[] {
  const leaks = reservedLeaks(set, events);
  return set.exampleIds.filter((id) => !leaks.has(id));
}

/** Keep reserved ayahs out of a list of ayahs offered for practice. Every place that picks an ayah for practice would pass its choices through this. */
export function withoutReserved<T extends { exampleId: string }>(choices: T[], sets: ReservedSet[]): T[] {
  const reserved = new Set(sets.flatMap((s) => s.exampleIds));
  return choices.filter((c) => !reserved.has(c.exampleId));
}

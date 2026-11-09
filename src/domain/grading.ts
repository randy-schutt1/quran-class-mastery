import { foldLatin } from '@/lib/arabic';
import type { Outcome, Rating, TaskType } from './types';

// Typed-answer checking and the rating policy. The approved gloss is never the
// only acceptable string: optional parts, slashes and the infinitive "to" are
// expanded, the learner can add personal accepted answers, and a manual
// "my answer meant the same" correction is always available before saving.

export function normalizeAnswer(text: string): string {
  return foldLatin(text)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function expandParentheses(text: string): string[] {
  const m = /\(([^()]*)\)/.exec(text);
  if (!m) return [text];
  const before = text.slice(0, m.index);
  const after = text.slice(m.index + m[0].length);
  const without = expandParentheses(before + after);
  const withInner = expandParentheses(before + m[1] + after);
  // "Left (hand)" also reads naturally as "left hand".
  const spaced = expandParentheses(`${before} ${m[1]} ${after}`);
  return [...without, ...withInner, ...spaced];
}

function alternatives(meaning: string): string[] {
  const out = new Set<string>([meaning]);
  for (const part of meaning.split('/')) out.add(part);
  const arrowParts = meaning.split(/→|->/);
  if (arrowParts.length > 1) {
    out.add(arrowParts[0]);
    out.add(arrowParts.join(' '));
  }
  const commaParts = meaning.split(',').map((p) => p.trim());
  if (commaParts.length > 1 && commaParts.every((p) => /^to\s/i.test(p))) commaParts.forEach((p) => out.add(p));
  return [...out];
}

// Building the accepted forms of a gloss is the same work every time, and the
// planner compares every entry with every other when it picks answer choices.
// The result for a list of meanings is kept. Callers only read the set.
const acceptedCache = new Map<string, Set<string>>();

export function acceptedAnswers(meanings: string[], extra: string[] = []): Set<string> {
  const key = extra.length === 0 ? meanings.join('\u0001') : null;
  const kept = key !== null ? acceptedCache.get(key) : undefined;
  if (kept) return kept;
  const accepted = new Set<string>();
  for (const meaning of [...meanings, ...extra]) {
    for (const alt of alternatives(meaning)) {
      for (const variant of expandParentheses(alt)) {
        const n = normalizeAnswer(variant);
        if (!n) continue;
        accepted.add(n);
        const stripped = n.replace(/^(to|the|a|an) /, '');
        if (stripped) accepted.add(stripped);
      }
    }
  }
  if (key !== null) {
    if (acceptedCache.size > 5000) acceptedCache.clear();
    acceptedCache.set(key, accepted);
  }
  return accepted;
}

export function gradeTyped(input: string, meanings: string[], extra: string[] = []): { matched: boolean; normalized: string } {
  const normalized = normalizeAnswer(input);
  if (!normalized) return { matched: false, normalized };
  const accepted = acceptedAnswers(meanings, extra);
  const stripped = normalized.replace(/^(to|the|a|an) /, '');
  return { matched: accepted.has(normalized) || accepted.has(stripped), normalized };
}

// Two questions are asked of a pair of entries, and they need different answers.
//
// "Could this one also be taken for that one?" keeps a word out of the wrong
// choices. Erring on the side of yes costs nothing: the word is simply not
// offered. So it is broad: every accepted answer, every step of an arrow
// ("A → B → C" also offers B and C), and the head of a comma phrase ("A, B"
// also offers A).
//
// "Is this one also right?" names a second right answer on a card. Erring on
// the side of yes marks a wrong word right. So it is narrow: one whole listed
// meaning must be the same. A slash is not split, because in some glosses it
// joins a phrase rather than offering a choice ("A/ no B" does not mean A). A
// qualifier written apart in brackets keeps senses apart ("A (b)" is not "A"),
// one attached to the word does not ("A(s)" is "A"). A question mark keeps a
// question word apart from the same word that asks nothing ("A?" is not "A");
// dots and exclamation marks do not count.

function lenientParts(meaning: string): string[] {
  const out: string[] = [];
  const arrows = meaning.split(/→|->|←|<-/);
  if (arrows.length > 1) for (const step of arrows) out.push(...step.split('/'));
  const comma = meaning.split(',');
  if (comma.length > 1) out.push(comma[0]);
  return out;
}

const lenientCache = new Map<string, Set<string>>();

function lenientForms(meanings: string[]): Set<string> {
  const key = meanings.join('\u0001');
  const kept = lenientCache.get(key);
  if (kept) return kept;
  const forms = new Set(acceptedAnswers(meanings));
  for (const part of meanings.flatMap(lenientParts)) {
    for (const variant of expandParentheses(part)) {
      const n = normalizeAnswer(variant);
      if (!n) continue;
      forms.add(n);
      const stripped = n.replace(/^(to|the|a|an) /, '');
      if (stripped) forms.add(stripped);
    }
  }
  if (lenientCache.size > 5000) lenientCache.clear();
  lenientCache.set(key, forms);
  return forms;
}

/** Could one entry be taken for the other? Keeps a plausibly right word out of the wrong choices. */
export function meaningsOverlap(a: string[], b: string[]): boolean {
  const sa = lenientForms(a);
  const sb = lenientForms(b);
  const [small, large] = sa.size <= sb.size ? [sa, sb] : [sb, sa];
  for (const x of small) if (large.has(x)) return true;
  return false;
}

const ATTACHED = /(\S)\(([^()]*)\)/g;

function strictKeys(meaning: string): string[] {
  const folded = foldLatin(meaning);
  const variants = [folded];
  if (/\S\([^()]*\)/.test(folded)) variants.push(folded.replace(ATTACHED, '$1'), folded.replace(ATTACHED, '$1$2'));
  return variants
    .map((v) =>
      v
        .replace(/[.…!]/g, '')
        .replace(/\s*\?/g, '?')
        .replace(/\s*\/\s*/g, '/')
        .replace(/\(\s+/g, '(')
        .replace(/\s+\)/g, ')')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter(Boolean);
}

/** Does the course list the two entries with the same meaning? Only then is one also right where the other is asked for. */
export function sameListedMeaning(a: string[], b: string[]): boolean {
  const keys = new Set(a.flatMap(strictKeys));
  return b.some((m) => strictKeys(m).some((k) => keys.has(k)));
}

/** Only retrieval that the learner produced can move a schedule. */
export function isScoringTask(task: TaskType): boolean {
  return task === 'flashcard' || task === 'typed' || task === 'production' || task === 'context';
}

export interface AttemptFacts {
  taskType: TaskType;
  outcome: Outcome;
  hintCount: number;
  revealed: boolean;
  selfRating?: Rating | null;
  /** The word is new today, or its answer was just on screen: "Easy" is not on offer. */
  capAtGood?: boolean;
}

export function isUnaided(a: AttemptFacts): boolean {
  return a.outcome === 'correct' && a.hintCount === 0 && !a.revealed;
}

/**
 * Again = wrong, revealed or hinted. Hard / Good / Easy are available only for
 * an unaided correct answer, so a wrong answer can never be recorded as Hard.
 */
export function resolveRating(a: AttemptFacts): Rating | null {
  if (!isScoringTask(a.taskType)) return null;
  if (!isUnaided(a)) return 'again';
  const rating = a.selfRating && a.selfRating !== 'again' ? a.selfRating : 'good';
  // An answer seconds after reading a word says nothing about next week.
  return a.capAtGood && rating === 'easy' ? 'good' : rating;
}

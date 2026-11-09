import { cardIdOf, type Format, type SessionItem, type Skill, type TaskType } from './types';

// Every exercise the app can show, and how its answers are kept.
//
// An answer is stored under one of the six task types that every copy of the
// app has always known, with the exercise itself in the optional `format`
// field. That is what lets a phone on an older copy, an old backup and the
// sync database read answers from a newer exercise without any change.
//
// `scoring` is the standing rule: only an answer the learner produced can move
// a schedule. Anything chosen from options never does.

export interface FormatInfo {
  taskType: TaskType;
  skill: Skill;
  scoring: boolean;
  label: string;
}

export const FORMATS: Record<Format, FormatInfo> = {
  teach: { taskType: 'teach', skill: 'recall', scoring: false, label: 'New word' },
  'mc-meaning': { taskType: 'recognition', skill: 'recall', scoring: false, label: 'Choose the meaning' },
  'mc-arabic': { taskType: 'recognition', skill: 'produce', scoring: false, label: 'Choose the Arabic' },
  match: { taskType: 'recognition', skill: 'recall', scoring: false, label: 'Matching' },
  'typed-meaning': { taskType: 'typed', skill: 'recall', scoring: true, label: 'Typed meaning' },
  'flash-meaning': { taskType: 'flashcard', skill: 'recall', scoring: true, label: 'Flashcard' },
  'bank-arabic': { taskType: 'recognition', skill: 'produce', scoring: false, label: 'Word bank' },
  'say-arabic': { taskType: 'production', skill: 'produce', scoring: true, label: 'Say the Arabic' },
  'typed-arabic': { taskType: 'production', skill: 'produce', scoring: true, label: 'Write the Arabic' },
  'spot-form': { taskType: 'recognition', skill: 'context', scoring: false, label: 'Find the word' },
  'cloze-ar': { taskType: 'recognition', skill: 'context', scoring: false, label: 'Arabic gap-fill' },
  'context-meaning': { taskType: 'context', skill: 'context', scoring: true, label: 'Meaning in the ayah' },
  'context-typed': { taskType: 'context', skill: 'context', scoring: true, label: 'Meaning in the ayah, typed' },
  'cloze-en': { taskType: 'recognition', skill: 'context', scoring: false, label: 'Complete the translation' },
  'cloze-en-ar': { taskType: 'recognition', skill: 'produce', scoring: false, label: 'Arabic for the English' },
  contrast: { taskType: 'recognition', skill: 'recall', scoring: false, label: 'Tell them apart' },
  // The same gap, with the Arabic written or built from letters instead of chosen: production, so it can move a schedule.
  'cloze-en-ar-typed': { taskType: 'production', skill: 'produce', scoring: true, label: 'Write the Arabic for the English' },
  // Shown, with nothing asked: where the published translation words an ayah's word differently from the course.
  // Kept as a "shown" card, so it is never counted as an answer, right or wrong, by any copy of the app.
  notice: { taskType: 'teach', skill: 'context', scoring: false, label: 'Notice the wording' },
  // A whole ayah. Each word of it that is asked is saved as its own answer, under the way it was answered:
  // a meaning typed or self-marked and an Arabic word written are produced, so they can move a schedule where a
  // person has confirmed the link; a meaning or a word chosen from options never does.
  'ayah-typed': { taskType: 'context', skill: 'context', scoring: true, label: 'Translate an ayah: meaning typed' },
  'ayah-self': { taskType: 'context', skill: 'context', scoring: true, label: 'Translate an ayah: meaning, self-marked' },
  'ayah-chosen': { taskType: 'recognition', skill: 'context', scoring: false, label: 'Translate an ayah: meaning chosen' },
  'ayah-fill': { taskType: 'production', skill: 'produce', scoring: true, label: 'Fill in an ayah: Arabic written' },
  'ayah-fill-chosen': { taskType: 'recognition', skill: 'produce', scoring: false, label: 'Fill in an ayah: Arabic chosen' },
  // The games. Played against a clock, so never evidence of recall: none of them moves a schedule, and an older copy
  // of the app reads them as multiple choice.
  'game-meaning': { taskType: 'recognition', skill: 'recall', scoring: false, label: 'Word Rush: meaning' },
  'game-arabic': { taskType: 'recognition', skill: 'produce', scoring: false, label: 'Word Rush: Arabic' },
  'game-find': { taskType: 'recognition', skill: 'context', scoring: false, label: 'Ayah Hunt' },
  // One form of a verb (from the Top 500 Words list, found in the Qur'an), and which form it is. Chosen: practice.
  'verb-form': { taskType: 'recognition', skill: 'recall', scoring: false, label: 'Name the verb form' },
};

/** An answer given in a game round. */
export function isGameAnswer(x: { format?: Format; taskType: TaskType; stage?: string | null }): boolean {
  return x.stage === 'game' || formatOf(x).startsWith('game-');
}

/** A card that asks about a whole ayah, several words at once. */
export function isAyahCard(x: { format?: Format; taskType: TaskType }): boolean {
  return formatOf(x).startsWith('ayah-');
}

/** A card that shows a word as new. A notice is shown too, but introduces nothing. */
export function isIntroduction(x: { format?: Format; taskType: TaskType }): boolean {
  return x.taskType === 'teach' && x.format !== 'notice';
}

const LEGACY: Record<TaskType, Format> = {
  teach: 'teach',
  flashcard: 'flash-meaning',
  typed: 'typed-meaning',
  recognition: 'mc-meaning',
  production: 'say-arabic',
  context: 'context-meaning',
};

/** The exercise an item or event stands for. Ones saved before formats existed are read from their task type. */
export function formatOf(x: { format?: Format; taskType: TaskType }): Format {
  return x.format && FORMATS[x.format] ? x.format : (LEGACY[x.taskType] ?? 'mc-meaning');
}

/** Could this card move a schedule? Selection never can, and nor can content nobody has reviewed. */
export function isScoringItem(item: Pick<SessionItem, 'format' | 'taskType' | 'practiceOnly'>): boolean {
  return FORMATS[formatOf(item)].scoring && !item.practiceOnly;
}

/** A recall-type exercise, whether or not this particular answer moved a schedule. */
export function isRecallFormat(x: { format?: Format; taskType: TaskType }): boolean {
  return FORMATS[formatOf(x)].scoring;
}

const SELF_GRADED: ReadonlySet<Format> = new Set<Format>(['flash-meaning', 'say-arabic', 'context-meaning', 'ayah-self']);

/**
 * An exercise the learner marks themselves: the answer is shown and they say
 * how it went. Nothing checked it, so it is reported as self-reported, apart
 * from answers the app checked.
 */
export function isSelfGraded(x: { format?: Format; taskType: TaskType }): boolean {
  return SELF_GRADED.has(formatOf(x));
}

/** A card that puts the word and its meaning on screen the moment it is drawn, with nothing asked first. */
export function showsAnswerAtOnce(x: { format?: Format; taskType: TaskType }): boolean {
  return x.taskType === 'teach';
}

/** The fields that follow from a format, for building a session item. */
export function itemShape(vocabId: string, format: Format): Pick<SessionItem, 'cardId' | 'vocabId' | 'skill' | 'taskType' | 'format'> {
  const f = FORMATS[format];
  return { cardId: cardIdOf(vocabId, f.skill), vocabId, skill: f.skill, taskType: f.taskType, format };
}

// Core domain types. Content (what the course says) and learning records
// (what the learner did) are separate families and never mixed.

// ---------- Content ----------

/**
 * source-provided: text inherited from the pack, optionally supported by
 *   automated or agent checks, but not confirmed by the owner or a teacher.
 * source-checked: compared against its source with a recorded method.
 * needs-review: a check failed or could not be completed; kept out of scored practice.
 * rejected: the owner ruled it out.
 */
export type ContentStatus = 'source-provided' | 'source-checked' | 'needs-review' | 'rejected';

export type Checker = 'agent-automated' | 'agent-visual' | 'owner';

export interface Evidence {
  checkedBy: Checker;
  checkedAt: string;
  scope: string;
  method: string;
  outcome: string;
  sourceId?: string | null;
  pdfPage?: number | null;
  printedPage?: number | null;
  note?: string;
}

export interface SourceInfo {
  id: string;
  title: string;
  fileName: string | null;
  sha256: string | null;
  bytes: number | null;
  pages: number | null;
  printedPageOffset: number | null;
  role: string;
  rightsNote: string | null;
}

export interface OutlineSlot {
  slotId: string;
  kind: 'lesson' | 'reference';
  lessonId: string | null;
  status: 'in-pack' | 'not-in-pack';
  title?: string;
  note?: string;
  sourceRef?: { sourceId: string; pdfPages: number[]; printedPages: number[] };
}

export interface OutlinePart {
  id: string;
  order: number;
  title: string;
  range?: string;
  slots: OutlineSlot[];
}

export interface PackRow {
  id: string;
  version: string;
  title: string;
  schemaVersion: number;
  legacy: boolean;
  createdAt: string;
  importedAt: string;
  activatedAt: string;
  fileHash: string;
  derivedFrom?: { id: string; schemaVersion: number; sha256: string; note?: string } | null;
  sources: SourceInfo[];
  outline: OutlinePart[];
  counts: { lessons: number; vocabulary: number; examples: number };
}

export interface LessonRow {
  id: string;
  partId: string;
  order: number;
  title: string;
  prerequisiteIds: string[];
  vocabularyIds: string[];
  sourceRef: { sourceId: string; pdfPages: number[]; printedPages: number[] };
}

export interface SpellingNote {
  code: string;
  basis: string;
  note: string;
}

export interface VocabRow {
  id: string;
  lessonId: string;
  /** Position inside its lesson, 1-based. */
  order: number;
  /** Position in the whole course. */
  courseOrder: number;
  arabic: string;
  meanings: string[];
  category: string;
  morphology?: Record<string, string>;
  exampleIds: string[];
  sourceRef: { sourceId: string; pdfPage: number | null; printedPage: number | null; label: string | null };
  inheritedVerified: boolean;
  status: ContentStatus;
  spellingNotes: SpellingNote[];
  evidence: Evidence[];
  /** Content revision of this record; bumped on every text edit. */
  rev: number;
  retired?: boolean;
  /** The published lists this entry is on (a source id each), when it is on any. */
  lists?: string[];
  /** As a list prints it. Shown only when Settings asks for transliteration. */
  transliteration?: string;
  /** How often the word occurs: as a list states it, and as counted in the grammar file or the text (`countedBy`), in verses. */
  frequency?: { sourceId: string; book: number | null; counted: number | null; countedBy: string | null };
  /** A verb's forms as a list gives them, each one found as written in the Qur'an; `place` is an ayah where it stands. */
  forms?: Partial<Record<VerbFormName, { arabic: string; place: string | null }>>;
  /**
   * How an entry added after the course is linked to the Qur'an text, so that it never takes a word from the course:
   * "after", only to words no course entry has; "over", a phrase laid over the words, each keeping its own link.
   */
  linkAs?: 'over' | 'after';
}

export const VERB_FORM_NAMES = ['past', 'present', 'imperative', 'activeParticiple', 'verbalNoun'] as const;
export type VerbFormName = (typeof VERB_FORM_NAMES)[number];

export interface ExampleSegment {
  text: string;
  /** Where the text starts in the ayah, when known. Without it the first place the text occurs is used. */
  at?: number;
  vocabularyId: string;
  occurrences: number;
  linkStatus: ContentStatus;
  linkNotes: string[];
  /** A phrase laid over words that have segments of their own (see LINK_KIND.over in quran.ts). */
  over?: true;
}

export interface ExampleRow {
  id: string;
  surah: number;
  ayah: number;
  arabicText: string;
  translation: string | null;
  translationSource?: string | null;
  segments: ExampleSegment[];
  sourceRef: { sourceId: string; label: string };
  inheritedVerified: boolean;
  status: ContentStatus;
  evidence: Evidence[];
  rev: number;
  retired?: boolean;
}

export interface ContentHistoryRow {
  id?: number;
  entityType: 'vocab' | 'example' | 'lesson' | 'pack';
  entityId: string;
  rev: number;
  snapshot: unknown;
  changedAt: string;
  changedBy: Checker | 'import';
  reason: string;
}

// ---------- Learning ----------

/** recall: Arabic to meaning. produce: meaning to Arabic. context: the word inside a checked ayah. */
export type Skill = 'recall' | 'produce' | 'context';
export const SKILLS: Skill[] = ['recall', 'produce', 'context'];

export type TaskType = 'teach' | 'flashcard' | 'typed' | 'recognition' | 'production' | 'context';
/**
 * The exercise actually shown. It is stored beside the task type, which stays
 * one of the six kinds every build knows, so older copies, backups and the
 * sync database read new answers without change. See domain/formats.ts.
 */
export type Format =
  | 'teach'
  | 'mc-meaning'
  | 'mc-arabic'
  | 'match'
  | 'typed-meaning'
  | 'flash-meaning'
  | 'bank-arabic'
  | 'say-arabic'
  | 'typed-arabic'
  | 'spot-form'
  | 'cloze-ar'
  | 'context-meaning'
  | 'context-typed'
  | 'cloze-en'
  | 'cloze-en-ar'
  | 'contrast'
  | 'notice'
  | 'cloze-en-ar-typed'
  | 'ayah-typed'
  | 'ayah-self'
  | 'ayah-chosen'
  | 'ayah-fill'
  | 'ayah-fill-chosen'
  | 'game-meaning'
  | 'game-arabic'
  | 'game-find'
  | 'verb-form';
/**
 * The seven stages of a Path step. `st` is translating whole ayahs; it was
 * added after the other six and sits between `s4` and `s5`.
 */
export type StageId = 's1' | 's2' | 's3' | 's4' | 'st' | 's5' | 's6';
/**
 * Where an answer was given: a stage, or one of the other kinds of practice the Path starts. `translate` is the
 * Translate section, outside any step; `game` is a round of one of the games, which never moves a schedule.
 */
export type StageTag = StageId | 's6r' | 'repair' | 'warmup' | 'review' | 'lesson-check' | 'part-check' | 'weekly' | 'placement' | 'translate' | 'game';
export type Rating = 'again' | 'hard' | 'good' | 'easy';
export type Outcome = 'correct' | 'incorrect' | 'revealed' | 'viewed';

export interface FsrsState {
  due: string;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  reps: number;
  lapses: number;
  learning_steps: number;
  state: number;
  last_review?: string;
}

export interface CardStats {
  attempts: number;
  /** Correct, no hint, no reveal, on a recall-type task. */
  unaidedCorrect: number;
  /** Attempts made at least one study day after the previous attempt on this card. */
  delayedAttempts: number;
  delayedCorrect: number;
  /** Distinct study dates with an eligible unaided success. */
  successDates: string[];
  /** Days between the latest eligible success and the attempt before it. */
  lastSuccessGapDays: number | null;
  lastAttemptAt: string | null;
  lastAttemptDate: string | null;
  lastResult: 'success' | 'assisted' | 'fail' | null;
  /** Most recent results, newest last: s = unaided success, h = assisted, f = fail. */
  recent: string;
  /** First time the retention milestone policy was satisfied. Never cleared. */
  milestoneAt: string | null;
}

export interface ScheduleRow {
  cardId: string;
  vocabId: string;
  skill: Skill;
  algorithm: string;
  retention: number;
  due: string;
  fsrs: FsrsState;
  introducedAt: string;
  lastEventId: string | null;
  stats: CardStats;
  revision: number;
}

export interface EventRow {
  id: string;
  /** Idempotency key. Unique: a repeated command can never create a second event. */
  commandId: string;
  sessionId: string | null;
  cardId: string;
  vocabId: string;
  skill: Skill;
  taskType: TaskType;
  outcome: Outcome;
  /** Scheduler rating, present only when the attempt advanced the schedule. */
  rating: Rating | null;
  hintCount: number;
  revealed: boolean;
  /** Correct with no hint and no reveal. */
  unaided: boolean;
  /** Advanced the per-skill schedule. Recognition and teaching never do. */
  scored: boolean;
  /** The same card was already attempted earlier in this session. */
  repeatInSession: boolean;
  /** The answer had been shown in this session before this attempt. */
  afterTeach: boolean;
  manualOverride: boolean;
  exam: boolean;
  exampleId: string | null;
  response: string | null;
  confidence: number | null;
  startedAt: string;
  happenedAt: string;
  studyDate: string;
  timezone: string;
  activeMs: number;
  activeByDate: Record<string, number>;
  /** Study days since the previous attempt on this card, null for the first. */
  gapDays: number | null;
  contentRev: number;
  retention: number;
  // Everything below was added with the Path stages. All of it is optional, so
  // events written before then, or by an older copy, are still whole.
  format?: Format;
  /** The Path step this answer belongs to, as `lessonId#n`. */
  unitId?: string | null;
  stage?: StageTag | null;
  /** The words of the step, written on the cards that introduce them. */
  unitWords?: string[];
  /** A recall exercise that did not move the schedule, because the day's one attempt had been used. */
  practice?: boolean;
  /** 2: at most one schedule-moving attempt per card per study day. */
  rules?: number;
  /** Cards answered since this word's answer was last on screen in this session; null if it had not been. */
  sinceExposure?: number | null;
  mappingId?: string | null;
  /** For written Arabic: how close the letters were. Marks are never required. */
  spelling?: 'exact' | 'letters' | 'near' | 'wrong' | null;
  /** How many questions the check this answer belongs to had. */
  runSize?: number;
  // Added with first-response protection (after 0.10.0). All optional: an answer saved
  // before then, or by an older copy, carries none of them and is still whole.
  /**
   * 1: the first response, the hints and any "show me" on this card were saved
   * before the screen showed anything in return, so an interruption could not
   * turn a seen answer into a clean first try. Absent: saved before that
   * protection existed, where an interruption between checking and saving left
   * no record. Nothing is assumed about such an answer either way.
   */
  guard?: number;
  /** The card was drawn again from its saved checkpoint before it was saved: after a reload, a reopening, or in another tab. */
  restored?: boolean;
  /** Saved because the session was ended with this card's answer or a hint already on screen, not by the learner going on. */
  closed?: boolean;
  /**
   * When a card about this word was last saved before this one, by the answers
   * this device held at the time. Nearly every saved card shows the answer, so
   * this is the last recorded sight of it; it knows nothing of a card that was
   * shown and never answered, or of another device that has not synced.
   * null: no earlier card was on record.
   */
  lastSeenAt?: string | null;
  /**
   * The card was one that came back in its session: a missed card returning
   * (in an easier form first, where it has one), or its confirmation. Such an
   * answer is a repeat, never a first try. Absent on a card's first showing,
   * and on answers saved before this was recorded.
   */
  returned?: 'step-down' | 'retry' | 'confirm';
  // Added with 0.13.0. Optional: older answers and older copies carry none.
  /**
   * Given in a check or exam that was finished or ended with questions left
   * unanswered. Such a sitting is not a check taken: its answers count as
   * study and move schedules as any answer does, but never toward passing.
   */
  partial?: boolean;
}

/** What a card's first answer was, as it was checked, or what stands for it if the session is ended. */
export interface CheckpointAnswer {
  outcome: Outcome;
  revealed: boolean;
  response: string | null;
  /** The other words answered on the same card. On a whole-ayah card each carries how it was answered. */
  also?: { vocabId: string; outcome: Outcome; format?: Format; response?: string | null }[];
  /** On a whole-ayah card: how the card's own word was answered, when that differs from the card's format. */
  format?: Format;
  spelling?: EventRow['spelling'];
}

/**
 * What a card had already shown or been told, saved on the session before the
 * screen shows it. It is not an answer: nothing is scored from it until the
 * card is saved. It is what lets a reload, a reopening or another tab draw the
 * card exactly as it was, so that an answer seen once cannot be given back as
 * a first try.
 */
export interface ItemCheckpoint {
  v: 1;
  /** When the first of these was saved. */
  at: string;
  /** When the latest was saved: the last moment the learner did something on the card. */
  last: string;
  /** When the card's clock started, and the active time on it at the latest save. */
  startedAt: string;
  activeMs: number;
  /** Hints shown. Only ever goes up. */
  hints: number;
  /** The answer itself has been on screen: feedback after a check, "show me", a card turned over, a word shown to be read. */
  exposed: boolean;
  /** The first answer, as it was checked, before any feedback. Written once and never replaced. */
  first?: CheckpointAnswer;
  /** What is saved for the card if the session is ended with it still on screen. Absent: nothing is. */
  close?: CheckpointAnswer;
  /** What the screen needs to draw itself again as it was. Never read for scoring. */
  ui?: Record<string, unknown>;
  /** The card was drawn again from this record. */
  restored?: boolean;
}

export type SessionKind = 'daily' | 'lesson' | 'quiz' | 'exam' | 'repair' | 'classprep' | 'extra' | 'stage' | 'check';
export type SessionStatus = 'active' | 'grading' | 'completed' | 'abandoned';
export type ItemReason = 'overdue' | 'due' | 'weak' | 'class' | 'new' | 'transfer' | 'relearn' | 'extra' | 'quiz' | 'step' | 'recent' | 'older' | 'filler';

export interface ExamResponse {
  text: string | null;
  choiceId: string | null;
  answeredAt: string;
  startedAt: string;
  activeMs: number;
  /** Set on the results screen for typed answers the learner judges equivalent. */
  override?: 'correct' | 'incorrect';
}

export interface SessionItem {
  key: string;
  cardId: string;
  vocabId: string;
  skill: Skill;
  taskType: TaskType;
  reason: ItemReason;
  exampleId?: string;
  segmentIndex?: number;
  choices?: string[];
  state: 'pending' | 'done';
  eventId?: string;
  response?: ExamResponse;
  requeueOf?: string;
  format?: Format;
  unitId?: string;
  stage?: StageTag;
  unitWords?: string[];
  /** What to show for each choice when the choices are words of an ayah rather than course entries. Parallel to `choices`. */
  options?: string[];
  /** The words on a matching board, or every right answer of a "choose all" question. */
  group?: string[];
  /** In a "choose all" question: whether the choices show meanings or Arabic. */
  ask?: 'meaning' | 'arabic';
  /** The easier form a missed card comes back in first. */
  /** The easier form a missed card first returns in. `bare` drops the ayah: the word is then asked on its own. */
  stepDown?: { format: Format; choices: string[]; bare?: boolean };
  /** Set when the card is answered: it was wrong, hinted or shown. Decides whether it returns. */
  missed?: boolean;
  /** Why this card was added after the session was built. */
  returnKind?: 'step-down' | 'retry' | 'confirm' | 'filler';
  /** The content behind this card has not been reviewed, so the answer is practice and moves no schedule. */
  practiceOnly?: boolean;
  mappingId?: string;
  runSize?: number;
  /** A gap-fill in an ayah the learner has not just read names the missing word by its course meaning. */
  cue?: 'meaning';
  /** The verb form a "which form is this?" card shows (domain/verb-forms.ts); `options` holds the names offered. */
  verbForm?: VerbFormName;
  /** A whole ayah to translate: the words of it that are asked. See domain/translate.ts. */
  ayahCard?: AyahCard;
  /** What the card has shown so far, saved before it was shown. Removed when the card is saved. */
  checkpoint?: ItemCheckpoint;
}

/** One word (or, for a phrase, run of words) of an ayah that a whole-ayah card asks about. */
export interface AyahTarget {
  /** Where it starts in the ayah's text, and how long it is. */
  at: number;
  length: number;
  /** The entry it is a form of. */
  vocabId: string;
  /** Other entries the course lists under the same spelling; any of their meanings is accepted too. */
  shared?: string[];
  /** Nobody has confirmed that the word carries the entry's meaning in this ayah, so its answer moves no schedule. */
  practice: boolean;
  /** Meanings to choose from (entry ids), the right one among them. */
  meanings?: string[];
  /** Words of the text to choose from, the right one among them. */
  forms?: string[];
}

export interface AyahCard {
  /** `ar`: read the Arabic, give the meanings. `en`: read the translation, fill in the Arabic. */
  from: 'ar' | 'en';
  targets: AyahTarget[];
}

export interface SessionRow {
  id: string;
  kind: SessionKind;
  status: SessionStatus;
  title: string;
  exam: boolean;
  planVersion: number;
  budgetMinutes: number | null;
  scope: { lessonIds?: string[]; partId?: string; label?: string; unitId?: string; stage?: StageTag } | null;
  items: SessionItem[];
  position: number;
  startedAt: string;
  updatedAt: string;
  endedAt: string | null;
  ownerTabId: string;
  heartbeatAt: string;
  revision: number;
}

export interface PlanRow {
  id: string;
  version: number;
  createdAt: string;
  /** First study date this plan applies to. */
  effectiveDate: string;
  dailyMinutes: number;
  /** 0 = Sunday … 6 = Saturday. */
  weekdays: number[];
  scope: { mode: 'course' | 'parts' | 'lessons'; partIds: string[]; lessonIds: string[] };
  classDate: string | null;
  assignmentLessonIds: string[];
  /** Upper bound on new words per day; the planner may introduce fewer. */
  newPerDay: number;
  preferredTime: string | null;
}

export type ReadingComfort = 'new' | 'slow' | 'comfortable';

export interface ProfileRow {
  id: 'local';
  createdAt: string;
  locale: string;
  timezone: string;
  readingComfort: ReadingComfort;
  enabledSkills: Skill[];
  onboardedAt: string | null;
  /** Lessons opened ahead of their prerequisites. Never counted as mastery. */
  unlocks: { lessonId: string; at: string; reason: string }[];
  /** When the owner last changed the choices above. Absent while they are still the defaults nobody chose. The newest stands across the profile's devices. */
  updatedAt?: string;
}

export interface WordsListState {
  query: string;
  part: string;
  lesson: string;
  category: string;
  stage: string;
  due: string;
  status: string;
  skill: string;
  favorites: boolean;
  sort: string;
  /** A published list the entry is on (a source id), or empty for any. From 2026.11.09-1. */
  list?: string;
}

export interface SettingsRow {
  id: 'local';
  schemaVersion: number;
  theme: 'system' | 'light' | 'dark';
  arabicScale: number;
  showTransliteration: boolean;
  diacritics: 'full' | 'hide-on-prompts';
  audio: 'off';
  hintsEnabled: boolean;
  retentionTarget: number;
  idleSeconds: number;
  batchSize: number;
  masteryMinDays: number;
  masteryMinGapDays: number;
  celebrations: boolean;
  showXp: boolean;
  wordsList: WordsListState | null;
  /** How much practice a Path step carries. */
  pathDepth: 'standard' | 'thorough';
  /** How Arabic is supplied in meaning-to-Arabic exercises. Choosing is always available. */
  arabicInput: 'select' | 'tiles' | 'keyboard';
  /** 'typed': the app checks a typed meaning. 'self': turn the card and grade yourself. */
  recallInput: 'typed' | 'self';
  /** A new step waits while this many words have not yet been recalled on a later day. */
  maxUnconfirmed: number;
  /** The share of a check that must be right to pass it, as a percentage. For the step check and the lesson check. */
  checkPassPct: number;
  /** When the owner last changed a setting that travels with the profile. Absent while nothing has been changed. */
  updatedAt?: string;
}

/** The settings that are the same on every device of the profile. The rest (where the Words list was left) belongs to the device. */
export const PROFILE_SETTINGS = ['theme', 'arabicScale', 'showTransliteration', 'diacritics', 'hintsEnabled', 'retentionTarget', 'idleSeconds', 'batchSize', 'masteryMinDays', 'masteryMinGapDays', 'celebrations', 'showXp', 'pathDepth', 'arabicInput', 'recallInput', 'maxUnconfirmed', 'checkPassPct'] as const satisfies readonly (keyof SettingsRow)[];

export interface DayRow {
  studyDate: string;
  timezone: string;
  goalMinutes: number;
  planVersion: number;
  plannedDay: boolean;
  firstEventAt: string;
  /** Running projection of active study time; rebuildable from events. */
  activeMs: number;
  teachMs: number;
  attempts: number;
  /** Set once when the goal is reached and never revoked by later plan edits. */
  goalMetAt: string | null;
}

export interface AnnotationRow {
  vocabId: string;
  favorite: boolean;
  note: string;
  transliteration: string;
  mnemonic: string;
  acceptedAnswers: string[];
  updatedAt: string;
}

export interface MilestoneRow {
  id: string;
  kind: 'consistency' | 'coverage' | 'retention' | 'start';
  title: string;
  detail: string;
  achievedAt: string;
  studyDate: string;
  seenAt: string | null;
  /** Set when this row was put together from two devices' versions, so that the result is sent on. */
  updatedAt?: string;
}

export interface LibraryFileRow {
  id: string;
  name: string;
  mime: string;
  size: number;
  sha256: string;
  sourceId: string | null;
  addedAt: string;
}

export interface AuditRow {
  id?: number;
  at: string;
  action: string;
  entity: string;
  result: 'ok' | 'failed' | 'cancelled';
  detail: string;
}

export interface ErrorRow {
  id?: number;
  at: string;
  where: string;
  message: string;
  stack: string;
}

export interface SnapshotRow {
  id?: number;
  createdAt: string;
  reason: string;
  envelope: string;
}

export const cardIdOf = (vocabId: string, skill: Skill): string => `${vocabId}|${skill}`;

export const DEFAULT_SETTINGS: SettingsRow = {
  id: 'local',
  schemaVersion: 1,
  theme: 'system',
  arabicScale: 1,
  showTransliteration: false,
  diacritics: 'full',
  audio: 'off',
  hintsEnabled: true,
  retentionTarget: 0.9,
  idleSeconds: 60,
  batchSize: 5,
  masteryMinDays: 3,
  masteryMinGapDays: 7,
  celebrations: true,
  showXp: true,
  wordsList: null,
  pathDepth: 'thorough',
  arabicInput: 'select',
  recallInput: 'typed',
  maxUnconfirmed: 15,
  checkPassPct: 80,
};

export const DAILY_MINUTE_CHOICES = [5, 10, 15, 20, 30] as const;

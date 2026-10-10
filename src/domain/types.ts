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
}

export interface ExampleSegment {
  text: string;
  /** Where the text starts in the ayah, when known. Without it the first place the text occurs is used. */
  at?: number;
  vocabularyId: string;
  occurrences: number;
  linkStatus: ContentStatus;
  linkNotes: string[];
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
}

export type SessionKind = 'daily' | 'lesson' | 'quiz' | 'exam' | 'repair' | 'classprep' | 'extra';
export type SessionStatus = 'active' | 'grading' | 'completed' | 'abandoned';
export type ItemReason = 'overdue' | 'due' | 'weak' | 'class' | 'new' | 'transfer' | 'relearn' | 'extra' | 'quiz';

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
}

export interface SessionRow {
  id: string;
  kind: SessionKind;
  status: SessionStatus;
  title: string;
  exam: boolean;
  planVersion: number;
  budgetMinutes: number | null;
  scope: { lessonIds?: string[]; partId?: string; label?: string } | null;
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
}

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
};

export const DAILY_MINUTE_CHOICES = [5, 10, 15, 20, 30] as const;

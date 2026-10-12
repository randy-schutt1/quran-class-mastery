// Every number the Path runs on, in one place. These are starting values
// chosen in docs/path-audit-and-spec.md, not findings: change them here when
// the learner's own results say so.

export const PATH = {
  /** Words in a step. The learner's batch size setting can lower this, never raise it. */
  stepSize: 5,
  /** Step size when a step would hold two or more easily confused entries. */
  confusableStepSize: 4,
  minStepSize: 3,
  /** A hard step is followed by one smaller: check below this share, or this many words carried. */
  hardStepBelow: 0.6,
  hardStepCarried: 2,

  /** A missed card comes back after at least this many other cards. */
  returnDistance: 3,
  /** After a recovered miss, one more answer in the original form this many cards later. */
  confirmDistance: 5,
  /** Returns caused by a miss, per card. */
  maxMissReturns: 2,
  /** Cards added for one word in one session, of every kind. */
  maxExtrasPerWord: 4,
  /** Cards added to one session in all. */
  maxExtrasPerSession: 12,
  /** Review cards borrowed to keep a return at its distance, per session. */
  maxFillers: 6,
  /** A word missed this many times in one of the first three stages no longer holds that stage: it is carried into the next, which opens with it. */
  stageCarryMisses: 2,
  /** Two cards about the same word in one stage stand at least this many other cards apart, where the stage is long enough. */
  siblingGap: 4,
  /** At most this many "notice the wording" cards in one stage. They ask nothing, so a few are enough. */
  maxNotices: 2,

  /** A recall counts toward readiness when this many cards have passed since the answer was on screen. */
  spacedAfter: 3,
  /** Cards between a word's two recalls in the Recall stage. */
  recallSpacing: 4,

  /** Share of a stage's cards drawn from outside the step: one in this many. */
  reviewEvery: 3,
  mix: { thorough: { step: 6, recent: 3, dueOrWeak: 2, older: 1 }, standard: { step: 4, recent: 2, dueOrWeak: 1, older: 1 } },
  check: { stepTyped: 'all', stepArabic: 3, recentTyped: 2 },
  /** Check runs (the check and its re-checks) after which a step goes forward with its missed words carried. */
  maxCheckRuns: 3,

  /** "Recent": introduced in this many earlier steps, or this many study days, without a next-day recall yet. */
  recentSteps: 2,
  recentDays: 3,

  /** A lesson or part check passes at this share. */
  passShare: 0.8,
  lessonCheckItems: 15,
  partCheckItems: 25,
  weeklyItems: 20,
  weeklyEveryDays: 7,
  weeklyEveryWords: 40,
  /** Lessons that may be ready without a passed lesson check before the next lesson waits. */
  maxOpenLessonChecks: 2,

  /**
   * Translating whole ayahs. `eachWay` ayahs are read in Arabic and as many are filled in from the translation.
   * An ayah is used when it has between `minWords` and `maxWords` words.
   */
  translate: { eachWay: 2, minWords: 3, maxWords: 18, sectionChoices: [3, 5, 8] },

  /** Planned days missed after which the first session back is reviews only. */
  comebackAfterDays: 3,

  /** "Needs another approach": this many misses in the last eight scored answers, or this many lapses. */
  leechMisses: 4,
  leechLapses: 4,
} as const;

export type Depth = keyof typeof PATH.mix;

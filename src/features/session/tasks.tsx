'use client';

import { Lightbulb } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AlsoAnswer, CheckpointPatch } from '@/domain/evidence';
import { AyahSource, AyahText, WordArabic } from '@/components/arabic';
import { Button, inputClass, Notice } from '@/components/ui';
import { formatOf } from '@/domain/formats';
import { acceptedAnswers, gradeTyped, normalizeAnswer } from '@/domain/grading';
import { STAGE_HELP, STAGE_LABEL, stageOf } from '@/domain/mastery';
import { lookAlikes, sameSpelling } from '@/domain/planner';
import { predictedRecall } from '@/domain/scheduler';
import type { CheckpointAnswer, ItemCheckpoint, ItemReason, Outcome, Rating, SessionItem, VocabRow } from '@/domain/types';
import { formatRelativeDue, studyDateOf } from '@/lib/time';
import { spanText } from '@/domain/bilingual';
import { saveAnnotation } from '@/services/plans';
import { policyOf } from '@/services/study';
import type { StudyData } from '../data';
import { VerseText } from './verse';

export interface AnswerDraft {
  outcome: Outcome;
  hintCount: number;
  revealed: boolean;
  selfRating?: Rating | null;
  response?: string | null;
  manualOverride?: boolean;
  /** The other words answered on the same card. */
  also?: AlsoAnswer[];
  spelling?: 'exact' | 'letters' | 'near' | 'wrong' | null;
}

export interface TaskProps {
  item: SessionItem;
  vocab: VocabRow;
  data: StudyData;
  busy: boolean;
  onAnswer: (draft: AnswerDraft) => void;
  onInteract: () => void;
  /** The word's answer was on screen earlier in this session, on a card that showed it. */
  shownEarlier?: boolean;
  /** What this card had already shown when it was drawn: set after a reload, a reopening, or in another tab. */
  checkpoint?: ItemCheckpoint;
  /**
   * Save what the card is about to show, before it shows it. Resolves false if
   * that could not be saved, in which case the card shows nothing new: the
   * session screen says why.
   */
  onCheckpoint: (patch: CheckpointPatch) => Promise<boolean>;
}

/**
 * Save, then show. Every exercise uses this for the moment it gives something
 * away: feedback after a check, a hint, the answer. `show` runs only once
 * `patch` is on the session row, so what the screen shows is never ahead of
 * what a reload would bring back. While a save is under way nothing else starts.
 */
export function useGuard(onCheckpoint: TaskProps['onCheckpoint']): { saving: boolean; guard: (patch: CheckpointPatch, show: () => void) => void } {
  const [saving, setSaving] = useState(false);
  const under = useRef(false);
  const guard = (patch: CheckpointPatch, show: () => void) => {
    if (under.current) return;
    under.current = true;
    setSaving(true);
    void onCheckpoint(patch).then((ok) => {
      under.current = false;
      setSaving(false);
      if (ok) show();
    });
  };
  return { saving, guard };
}

/** What a card kept for drawing itself again, read as the shape the card expects. */
export function savedUi<T extends object>(checkpoint: ItemCheckpoint | undefined): Partial<T> {
  return (checkpoint?.ui ?? {}) as Partial<T>;
}

const checkedAs = (right: boolean, response: string | null, also?: AlsoAnswer[]): CheckpointAnswer => ({ outcome: right ? 'correct' : 'incorrect', revealed: false, response, ...(also ? { also: also.map((a) => ({ vocabId: a.vocabId, outcome: a.outcome })) } : {}) });
const shownAs = (response: string | null = null, also?: AlsoAnswer[]): CheckpointAnswer => ({ outcome: 'revealed', revealed: true, response, ...(also ? { also: also.map((a) => ({ vocabId: a.vocabId, outcome: a.outcome })) } : {}) });
/** A hint was taken and no answer followed: saved, if the session ends there, as not recalled. */
const HINT_ONLY: CheckpointAnswer = { outcome: 'incorrect', revealed: false, response: null };
export const answerFor = { checked: checkedAs, shown: shownAs, hintOnly: HINT_ONLY };

/**
 * "Easy" is not offered on the day a word is introduced, nor right after its
 * answer was shown: a recall that soon says nothing about whether it will
 * last. (An "Easy" that reaches the scheduler in those cases is saved as Good.)
 */
export function easyOffered(item: SessionItem, data: StudyData, shownEarlier = false): boolean {
  const row = data.scheduleByCard.get(item.cardId);
  if (!row || shownEarlier) return false;
  return studyDateOf(row.introducedAt, data.profile.timezone) !== studyDateOf(new Date(), data.profile.timezone);
}

const REASON_TEXT: Record<ItemReason, string> = {
  overdue: 'This review was due more than a day ago, so it comes first.',
  due: 'This review is due now according to its schedule.',
  weak: 'You missed this more than once recently, so it is back early.',
  class: 'This word is in your class assignment.',
  new: 'This is the next new word on your course path.',
  transfer: 'You recalled this word after a gap, so it is being tried in a new way.',
  relearn: 'You missed this a moment ago. It returns once more in this session; this repeat is practice and does not count as delayed recall.',
  extra: 'Optional extra practice. This card was not due yet.',
  quiz: 'Part of the quiz you started.',
  step: 'One of the words of the step you are working on.',
  recent: 'Introduced in the last few days and not yet recalled on a later day, so it is mixed in.',
  older: 'An older word, mixed in so that earlier lessons stay in play.',
  filler: 'Added so that the card you missed has other cards in front of it before it returns.',
};

export function Answer({ vocab, data, show = 'meaning' }: { vocab: VocabRow; data: StudyData; show?: 'meaning' | 'arabic' | 'both' }) {
  const twins = sameSpelling(data.vocab, vocab);
  const note = data.annotations.get(vocab.id);
  return (
    <div className="settle mt-4 border-t border-line pt-4 text-center">
      {show !== 'meaning' ? <WordArabic text={vocab.arabic} size="word" className="block" /> : null}
      {show !== 'arabic' ? <p className="text-xl font-semibold">{vocab.meanings.join(' / ')}</p> : null}
      {data.settings.showTransliteration && note?.transliteration ? <p className="mt-1 text-sm italic text-ink-soft">Your transliteration: {note.transliteration}</p> : null}
      {twins.length > 0 ? (
        <p className="mt-2 text-sm text-ink-soft">
          Same spelling, other entries in your course: {twins.map((t) => t.meanings.join(' / ')).join('; ')}
        </p>
      ) : null}
      {note?.mnemonic ? <p className="mt-2 text-sm">Your reminder: {note.mnemonic}</p> : null}
    </div>
  );
}

export function WhyThis({ item, data, now }: { item: SessionItem; data: StudyData; now: Date }) {
  const row = data.scheduleByCard.get(item.cardId);
  const tz = data.profile.timezone;
  const stage = stageOf(row, now, tz, policyOf(data.settings), item.skill === 'recall' && data.met.has(item.vocabId));
  const predicted = row ? predictedRecall(row, now) : null;
  return (
    <details className="mt-5 text-sm">
      <summary className="inline-flex min-h-11 cursor-pointer items-center text-ink-soft underline underline-offset-2">Why this card?</summary>
      <div className="rounded-[var(--radius-control)] bg-surface-2 p-3">
        <p>{REASON_TEXT[item.reason]}</p>
        <p className="mt-1">
          Stage: {STAGE_LABEL[stage]}. {STAGE_HELP[stage]}
        </p>
        {row ? (
          <p className="mt-1">
            {row.stats.attempts} scored {row.stats.attempts === 1 ? 'attempt' : 'attempts'}, {row.stats.delayedCorrect} unaided after a gap. Scheduled: {formatRelativeDue(row.due, now, tz)}.
            {predicted !== null ? ` The scheduler estimates about ${Math.round(predicted * 100)}% chance of recall right now; that is a prediction, not a measurement.` : ''}
          </p>
        ) : (
          <p className="mt-1">No schedule yet. It starts with your first scored recall; reading a word or choosing among answers does not start one.</p>
        )}
      </div>
    </details>
  );
}

function hintsFor(vocab: VocabRow): string[] {
  const first = [...acceptedAnswers([vocab.meanings[0].split('/')[0]])].sort((a, b) => b.length - a.length)[0] ?? '';
  const words = first.split(' ');
  const pattern = words.map((w) => `${w[0]}${' _'.repeat(Math.max(0, w.length - 1))}`).join('   ');
  return [`It is in the list “${vocab.category}”.`, `Starts like this: ${pattern}`];
}

export type HintSupport = 'near' | 'far' | 'none';

/**
 * Hints are support, and support fades. A word still being learned has the
 * hint one tap away. Once it has been recalled on a later day the hint is a
 * tap further off, behind "I am stuck". At its retention milestone it is
 * asked without hints.
 */
export function hintSupport(item: SessionItem, data: StudyData): HintSupport {
  if (!data.settings.hintsEnabled) return 'none';
  const stage = stageOf(data.scheduleByCard.get(item.cardId), new Date(), data.profile.timezone, policyOf(data.settings));
  return stage === 'maintaining' ? 'none' : stage === 'strengthening' ? 'far' : 'near';
}

export function HintBar({ vocab, support, hints, onHint }: { vocab: VocabRow; support: HintSupport; hints: number; onHint: () => void }) {
  const all = useMemo(() => hintsFor(vocab), [vocab]);
  const [asked, setAsked] = useState(false);
  if (support === 'none') return null;
  if (support === 'far' && !asked && hints === 0) {
    return (
      <div className="mt-4">
        <button type="button" onClick={() => setAsked(true)} className="inline-flex min-h-11 items-center text-sm text-ink-soft underline underline-offset-2">
          I am stuck
        </button>
      </div>
    );
  }
  return (
    <div className="mt-4">
      {hints > 0 ? (
        <ul className="mb-2 space-y-1 text-sm" aria-live="polite">
          {all.slice(0, hints).map((h) => (
            <li key={h} className="rounded-md bg-gold-wash px-3 py-1.5">
              {h}
            </li>
          ))}
        </ul>
      ) : null}
      {hints < all.length ? (
        <button type="button" onClick={onHint} className="inline-flex min-h-11 items-center gap-1.5 text-sm text-ink-soft underline underline-offset-2">
          <Lightbulb aria-hidden className="h-4 w-4" />
          {hints === 0 ? 'Give me a hint' : 'Another hint'}
        </button>
      ) : null}
      {hints > 0 ? <p className="text-xs text-ink-soft">With a hint, this answer is saved as assisted, not as unaided recall.</p> : null}
    </div>
  );
}

export function GradeRow({ assisted, busy, onGrade, easy = true }: { assisted: boolean; busy: boolean; onGrade: (outcome: Outcome, rating: Rating | null) => void; easy?: boolean }) {
  if (assisted) {
    return (
      <div className="mt-5 grid grid-cols-2 gap-2">
        <Button busy={busy} onClick={() => onGrade('incorrect', null)}>
          Still missed it
        </Button>
        <Button busy={busy} variant="primary" onClick={() => onGrade('correct', null)}>
          Got it with the hint
        </Button>
      </div>
    );
  }
  return (
    <fieldset className="mt-5">
      <legend className="mb-2 text-sm font-semibold">How did it go? Be honest: this sets the next review.</legend>
      <div className={`grid gap-2 ${easy ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'}`}>
        <Button busy={busy} variant="danger" onClick={() => onGrade('incorrect', null)}>
          Missed it
        </Button>
        <Button busy={busy} onClick={() => onGrade('correct', 'hard')}>
          Hard
        </Button>
        <Button busy={busy} variant="primary" onClick={() => onGrade('correct', 'good')}>
          Good
        </Button>
        {easy ? (
          <Button busy={busy} onClick={() => onGrade('correct', 'easy')}>
            Easy
          </Button>
        ) : null}
      </div>
      <p className="mt-2 text-xs text-ink-soft">
        Missed it = wrong or blank. Hard = right, with effort. Good = right.{easy ? ' Easy = right at once.' : ' “Easy” is offered from the day after a word is introduced.'}
      </p>
    </fieldset>
  );
}

export function Prompt({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div className="text-center">
      <p className="text-sm font-medium text-ink-soft">{label}</p>
      <div className="mt-3 border-b-2 border-gold/50 pb-3">{children}</div>
    </div>
  );
}

/** Same-spelling entries the learner has met. Until all of them have been introduced, nothing asks for "all". */
export function knownTwins(data: StudyData, vocab: VocabRow): { all: VocabRow[]; allKnown: boolean } {
  const all = sameSpelling(data.vocab, vocab);
  return { all, allKnown: all.length > 0 && all.every((t) => data.recallByVocab.has(t.id)) };
}

function twinNote(data: StudyData, vocab: VocabRow): ReactNode {
  const { all, allKnown } = knownTwins(data, vocab);
  return allKnown ? <p className="mt-2 text-center text-sm text-ink-soft">This spelling has {all.length + 1} entries in your course. Recall them all.</p> : null;
}

// ---------- Teach ----------

export function TeachTask({ item, vocab, data, busy, onAnswer, onInteract }: TaskProps) {
  const repair = item.reason === 'weak';
  const similar = lookAlikes(data.vocab, vocab).filter((o) => o.arabic !== vocab.arabic);
  const note = data.annotations.get(vocab.id);
  const [mnemonic, setMnemonic] = useState(note?.mnemonic ?? '');
  const done = async () => {
    if (mnemonic.trim() !== (note?.mnemonic ?? '')) await saveAnnotation(vocab.id, { mnemonic: mnemonic.trim() });
    onAnswer({ outcome: 'viewed', hintCount: 0, revealed: false });
  };
  return (
    <div>
      <Prompt label={repair ? 'Look at this one again. You will be asked to recall it shortly.' : data.recallByVocab.has(vocab.id) ? 'A word you have met. Read it again, then you will be asked for its meaning.' : 'New word. Read it, then you will be asked to recall it.'}>
        <WordArabic text={vocab.arabic} size="prompt" className="block" />
      </Prompt>
      <p className="mt-4 text-center text-2xl font-semibold">{vocab.meanings.join(' / ')}</p>
      {sameSpelling(data.vocab, vocab).length > 0 ? (
        <p className="mt-3 text-center text-sm">Same spelling elsewhere in your course: {sameSpelling(data.vocab, vocab).map((t) => t.meanings.join(' / ')).join('; ')}</p>
      ) : null}
      {similar.length > 0 ? (
        <div className="mt-4 rounded-[var(--radius-control)] bg-surface-2 p-3 text-sm">
          <p className="font-semibold">Easy to confuse with</p>
          <ul className="mt-1 space-y-1">
            {similar.slice(0, 4).map((o) => (
              <li key={o.id} className="flex items-center justify-between gap-3">
                <span>{o.meanings.join(' / ')}</span>
                <WordArabic text={o.arabic} size="row" />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {vocab.spellingNotes.length > 0 ? <p className="mt-3 text-sm text-ink-soft">Spelling note: {vocab.spellingNotes[0].note}</p> : null}
      <div className="mt-4">
        <label htmlFor="mnemonic" className="block text-sm font-medium">
          Your own reminder (optional)
        </label>
        <input id="mnemonic" className={`${inputClass} mt-1`} value={mnemonic} maxLength={500} onChange={(e) => { setMnemonic(e.target.value); onInteract(); }} placeholder="A sound, picture or link that helps you" />
      </div>
      <Button className="mt-5 w-full" variant="primary" busy={busy} onClick={() => void done()}>
        I have read it
      </Button>
    </div>
  );
}

// ---------- Flashcard (Arabic to meaning) and production (meaning to Arabic) ----------

/**
 * A two-sided card. One side shows at a time; tapping it (or Space / Enter)
 * turns it over, and it can be turned back as often as wanted. The answer side
 * is not in the page at all until the first turn. Grading appears after that.
 */
export function FlashTask({ item, vocab, data, busy, onAnswer, onInteract, shownEarlier, checkpoint, onCheckpoint }: TaskProps) {
  const production = item.taskType === 'production';
  // A card that had been turned over comes back turned over: its answer has been seen.
  const [side, setSide] = useState<'front' | 'back'>(checkpoint?.exposed ? 'back' : 'front');
  const [turned, setTurned] = useState(!!checkpoint?.exposed);
  const [hints, setHints] = useState(checkpoint?.hints ?? 0);
  const [attempt, setAttempt] = useState(savedUi<{ attempt: string }>(checkpoint).attempt ?? '');
  const { saving, guard } = useGuard(onCheckpoint);
  const hide = data.settings.diacritics === 'hide-on-prompts';
  const twins = sameSpelling(data.vocab, vocab);
  const sameGloss = production ? data.vocab.filter((o) => o.id !== vocab.id && o.meanings.join('|') === vocab.meanings.join('|')) : [];
  const note = data.annotations.get(vocab.id);
  const flip = () => {
    onInteract();
    if (turned) {
      setSide((s) => (s === 'front' ? 'back' : 'front'));
      return;
    }
    // The first turn shows the answer. If the session ends before the card is marked, it is saved as shown.
    guard({ exposed: true, close: answerFor.shown(production ? attempt.trim() || null : null), ui: { attempt } }, () => {
      setSide('back');
      setTurned(true);
    });
  };
  const meaning = <span className="text-3xl font-bold">{vocab.meanings.join(' / ')}</span>;
  const arabic = (hideMarks: boolean) => <WordArabic text={vocab.arabic} size="prompt" hideMarks={hideMarks} className="block" />;

  return (
    <div>
      <button type="button" className="flip" onClick={flip} aria-busy={saving} aria-label={side === 'front' ? 'Flip card to see the answer' : 'Flip card back to the question'}>
        <span className="flip-inner" data-side={side}>
          <span className="flip-face" aria-hidden={side !== 'front'}>
            <span className="text-sm font-medium text-ink-soft">{production ? 'Say or write the Arabic for' : 'What does this mean?'}</span>
            {production ? meaning : arabic(hide)}
            {!production && knownTwins(data, vocab).allKnown ? <span className="text-sm text-ink-soft">This spelling has {twins.length + 1} entries in your course. Recall them all.</span> : null}
            {production && sameGloss.length > 0 ? <span className="text-sm text-ink-soft">This meaning has {sameGloss.length + 1} entries in your course. Recall them all.</span> : null}
            <span className="mt-2 text-xs text-ink-soft">Answer in your head or aloud, then tap the card to turn it over</span>
          </span>
          <span className="flip-face flip-back" aria-hidden={side !== 'back'}>
            {turned ? (
              <>
                <span className="text-sm font-medium text-ink-soft">Answer</span>
                {production ? arabic(false) : meaning}
                {production ? <span className="text-lg">{vocab.meanings.join(' / ')}</span> : <WordArabic text={vocab.arabic} size="row" className="text-ink-soft" />}
                {!production && twins.length > 0 ? <span className="text-sm">Same spelling, other entries: {twins.map((t) => t.meanings.join(' / ')).join('; ')}</span> : null}
                {production && sameGloss.length > 0 ? (
                  <span className="text-sm">
                    Also listed with this meaning: {sameGloss.map((o) => <WordArabic key={o.id} text={o.arabic} size="row" className="mx-1" />)}
                  </span>
                ) : null}
                {data.settings.showTransliteration && note?.transliteration ? <span className="text-sm italic text-ink-soft">Your transliteration: {note.transliteration}</span> : null}
                {note?.mnemonic ? <span className="text-sm">Your reminder: {note.mnemonic}</span> : null}
                <span className="mt-2 text-xs text-ink-soft">Tap to turn back</span>
              </>
            ) : null}
          </span>
        </span>
      </button>

      {production && !turned ? (
        <div className="mt-4">
          <label htmlFor="produce" className="block text-sm font-medium">
            Type it if you like (optional, not checked automatically)
          </label>
          <input id="produce" lang="ar" dir="rtl" className={`${inputClass} arabic mt-1 text-2xl`} value={attempt} onChange={(e) => { setAttempt(e.target.value); onInteract(); }} autoComplete="off" autoCorrect="off" spellCheck={false} />
        </div>
      ) : null}

      {!turned ? (
        !production ? <HintBar vocab={vocab} support={hintSupport(item, data)} hints={hints} onHint={() => { onInteract(); guard({ hints: hints + 1, close: answerFor.hintOnly }, () => setHints(hints + 1)); }} /> : null
      ) : (
        <div aria-live="polite">
          {production && attempt.trim() ? (
            <p className="mt-3 text-center text-sm text-ink-soft">
              You typed: <span lang="ar" dir="rtl" className="arabic arabic-row">{attempt}</span>
            </p>
          ) : null}
          <GradeRow
            assisted={hints > 0}
            easy={easyOffered(item, data, shownEarlier)}
            busy={busy}
            onGrade={(outcome, rating) =>
              onAnswer({
                outcome,
                hintCount: hints,
                revealed: false,
                selfRating: rating,
                response: production ? attempt.trim() || null : null,
                // One card stands for every known entry with this spelling; each gets the same answer.
                also: (item.group ?? []).filter((id) => id !== vocab.id).map((vocabId) => ({ vocabId, outcome })),
              })
            }
          />
        </div>
      )}
    </div>
  );
}

// ---------- Context: the word inside a checked ayah ----------

export function ContextTask({ item, vocab, data, busy, onAnswer, onInteract, shownEarlier, checkpoint, onCheckpoint }: TaskProps) {
  const [shown, setShown] = useState(!!checkpoint?.exposed);
  const [gaveUp, setGaveUp] = useState(!!savedUi<{ gaveUp: boolean }>(checkpoint).gaveUp);
  const { saving, guard } = useGuard(onCheckpoint);
  const show = (gave: boolean) => {
    onInteract();
    guard({ exposed: true, close: answerFor.shown(), ui: { gaveUp: gave } }, () => {
      setGaveUp(gave);
      setShown(true);
    });
  };
  const example = item.exampleId ? data.exampleById.get(item.exampleId) : undefined;
  if (!example) {
    return (
      <Notice tone="warn" title="This example is no longer available">
        It was removed or held back for review after this session was built.
        <Button className="mt-2" busy={busy} onClick={() => onAnswer({ outcome: 'revealed', hintCount: 0, revealed: true })}>
          Skip this card
        </Button>
      </Notice>
    );
  }
  return (
    <div>
      <p className="text-center text-sm font-medium text-ink-soft">What does the highlighted word mean in your course list?</p>
      <div className="mt-3 rounded-[var(--radius-card)] border border-line bg-surface px-3 py-4">
        <AyahText example={example} segmentIndex={item.segmentIndex ?? null} />
        <AyahSource example={example} />
      </div>
      {!shown ? (
        <>
          <div className="mt-5 grid grid-cols-2 gap-2">
            <Button disabled={saving} onClick={() => show(true)}>I don&rsquo;t know</Button>
            <Button variant="primary" disabled={saving} onClick={() => show(false)}>
              Show answer
            </Button>
          </div>
        </>
      ) : (
        <>
          <Answer vocab={vocab} data={data} show="both" />
          <p className="mt-3 text-center text-xs text-ink-soft">
            This is the course gloss for the highlighted word. The ayah&rsquo;s wording was checked against a published Uthmani text; {data.translation ? 'the gloss is your course’s meaning for the word, not a translation of the ayah.' : 'this app stores no translation of the ayah and offers none.'}
            {item.practiceOnly ? ' Nobody has confirmed that the word carries this meaning in this ayah, so this answer is practice and moves no schedule.' : ''}
          </p>
          {gaveUp ? (
            <Button className="mt-5 w-full" variant="primary" busy={busy} onClick={() => onAnswer({ outcome: 'revealed', hintCount: 0, revealed: true })}>
              Continue
            </Button>
          ) : (
            <GradeRow assisted={false} easy={easyOffered(item, data, shownEarlier)} busy={busy} onGrade={(outcome, rating) => onAnswer({ outcome, hintCount: 0, revealed: false, selfRating: rating })} />
          )}
        </>
      )}
    </div>
  );
}

// ---------- Typed meaning ----------

export function TypedTask({ item, vocab, data, busy, onAnswer, onInteract, checkpoint, onCheckpoint }: TaskProps) {
  // What was typed and how it was checked come back as they were: the first answer stands.
  const was = savedUi<{ text: string; result: 'correct' | 'wrong' | 'gave-up' }>(checkpoint);
  const [text, setText] = useState(was.text ?? '');
  const [hints, setHints] = useState(checkpoint?.hints ?? 0);
  const [result, setResult] = useState<'correct' | 'wrong' | 'gave-up' | null>(was.result ?? null);
  const { saving, guard } = useGuard(onCheckpoint);
  const [rating, setRating] = useState<Rating>('good');
  const [remember, setRemember] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const hide = data.settings.diacritics === 'hide-on-prompts';
  const note = data.annotations.get(vocab.id);
  const twins = sameSpelling(data.vocab, vocab);
  // In an ayah: a context card, or a recall that is asked where the word stands (saved against the word's own recall card).
  const example = (item.taskType === 'context' || formatOf(item) === 'context-typed') && item.exampleId ? data.exampleById.get(item.exampleId) : undefined;
  // With a confirmed mapping the verse is shown with its words for this word left out, and those words are a right answer too.
  const mapping = item.mappingId ? (data.mappings.get(vocab.id)?.find((m) => m.id === item.mappingId) ?? null) : null;
  const published = mapping && data.translation ? spanText(data.translation, mapping) : '';
  const extra = useMemo(() => [...(note?.acceptedAnswers ?? []), ...twins.flatMap((t) => t.meanings), ...(published ? [published] : [])], [note, twins, published]);

  useEffect(() => {
    inputRef.current?.focus();
  }, [item.key]);

  // If the wrong answer is the meaning of a different course word, say which.
  const confusedWith = useMemo(() => {
    if (result !== 'wrong') return null;
    const n = normalizeAnswer(text);
    if (!n) return null;
    return data.vocab.find((o) => o.id !== vocab.id && acceptedAnswers(o.meanings).has(n)) ?? null;
  }, [result, text, data.vocab, vocab.id]);

  const check = () => {
    if (!text.trim()) return;
    onInteract();
    const matched = gradeTyped(text, vocab.meanings, extra).matched;
    const answer = answerFor.checked(matched, text.trim());
    guard({ exposed: true, first: answer, close: answer, ui: { text, result: matched ? 'correct' : 'wrong' } }, () => setResult(matched ? 'correct' : 'wrong'));
  };
  const giveUp = () => {
    onInteract();
    guard({ exposed: true, close: answerFor.shown(text.trim() || null), ui: { text, result: 'gave-up' } }, () => setResult('gave-up'));
  };
  const commit = async (outcome: Outcome, manualOverride = false) => {
    if (manualOverride && remember) await saveAnnotation(vocab.id, { acceptedAnswers: [...(note?.acceptedAnswers ?? []), text.trim()] });
    onAnswer({ outcome, hintCount: hints, revealed: result === 'gave-up', selfRating: outcome === 'correct' && hints === 0 ? rating : null, response: text.trim() || null, manualOverride });
  };

  return (
    <div>
      {example ? (
        <>
          <div className="rounded-[var(--radius-card)] border border-line bg-surface px-3 py-4">
            <AyahText example={example} segmentIndex={item.segmentIndex ?? null} />
            <AyahSource example={example} confirmed={!!mapping} />
          </div>
          {mapping && data.translation && item.exampleId ? (
            <div className="mt-3 rounded-[var(--radius-card)] border border-line bg-surface px-3 py-3">
              <VerseText translation={data.translation} exampleId={item.exampleId} span={mapping.english} hide={result === null} />
            </div>
          ) : null}
        </>
      ) : (
        <Prompt label="Type the meaning">
          <WordArabic text={vocab.arabic} size="prompt" hideMarks={hide && result === null} className="block" />
        </Prompt>
      )}
      {twinNote(data, vocab)}
      <form
        className="mt-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (result === null) check();
        }}
      >
        <label htmlFor="typed-answer" className="block text-sm font-medium">
          {example ? 'Meaning of the highlighted word' : 'Meaning in English'}
        </label>
        <div className="mt-1 flex gap-2">
          <input ref={inputRef} id="typed-answer" className={inputClass} value={text} readOnly={result !== null} onChange={(e) => { setText(e.target.value); onInteract(); }} autoComplete="off" autoCapitalize="none" spellCheck={false} enterKeyHint="done" />
          {result === null ? (
            <Button type="submit" variant="primary" disabled={!text.trim() || saving}>
              Check
            </Button>
          ) : null}
        </div>
      </form>

      {result === null ? (
        <>
          <HintBar vocab={vocab} support={example ? 'none' : hintSupport(item, data)} hints={hints} onHint={() => { onInteract(); guard({ hints: hints + 1, close: answerFor.hintOnly }, () => setHints(hints + 1)); }} />
          <button type="button" className="mt-2 inline-flex min-h-11 items-center text-sm text-ink-soft underline underline-offset-2" disabled={saving} onClick={giveUp}>
            I don&rsquo;t know, show me
          </button>
        </>
      ) : null}

      {result === 'correct' ? (
        <div aria-live="polite">
          <Notice tone="good" className="mt-4" title={hints > 0 ? 'Correct, with a hint' : 'Correct'}>
            Approved meaning: {vocab.meanings.join(' / ')}
            {published ? <span className="mt-1 block">A valid meaning. The published translation reads “{published}” here, shown above.</span> : null}
          </Notice>
          <Answer vocab={vocab} data={data} show={example ? 'both' : 'meaning'} />
          {hints === 0 ? (
            <fieldset className="mt-4">
              <legend className="mb-2 text-sm font-semibold">How hard was that?</legend>
              <div className="grid grid-cols-3 gap-2">
                {(['hard', 'good', 'easy'] as Rating[]).map((r) => (
                  <label key={r} className={`flex min-h-11 cursor-pointer items-center justify-center rounded-[var(--radius-control)] border text-sm capitalize has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-[var(--focus)] ${rating === r ? 'border-emerald bg-emerald-wash font-semibold' : 'border-line'}`}>
                    <input type="radio" name="typed-rating" className="sr-only" checked={rating === r} onChange={() => setRating(r)} />
                    {r}
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}
          <Button className="mt-4 w-full" variant="primary" busy={busy} onClick={() => void commit('correct')}>
            Continue
          </Button>
        </div>
      ) : null}

      {result === 'wrong' || result === 'gave-up' ? (
        <div aria-live="polite">
          <Notice tone={result === 'wrong' ? 'error' : 'info'} className="mt-4" title={result === 'wrong' ? 'Not the approved meaning' : 'Here is the answer'}>
            Approved meaning: <strong>{vocab.meanings.join(' / ')}</strong>
            {confusedWith ? (
              <span className="mt-1 block">
                Your answer is the meaning of a different word in your course: <WordArabic text={confusedWith.arabic} size="row" /> ({confusedWith.meanings.join(' / ')}).
              </span>
            ) : null}
          </Notice>
          <Answer vocab={vocab} data={data} show={example ? 'both' : 'meaning'} />
          {result === 'wrong' ? (
            <div className="mt-4 rounded-[var(--radius-control)] border border-line p-3">
              <p className="text-sm">If your answer means the same thing, count it. The check only knows the exact wording in the pack.</p>
              <label className="mt-2 flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" className="h-5 w-5" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                Always accept &ldquo;{text.trim()}&rdquo; for this word
              </label>
              <Button className="mt-1" busy={busy} onClick={() => void commit('correct', true)}>
                My answer meant the same
              </Button>
            </div>
          ) : null}
          <Button className="mt-4 w-full" variant="primary" busy={busy} onClick={() => void commit(result === 'wrong' ? 'incorrect' : 'revealed')}>
            Continue
          </Button>
        </div>
      ) : null}
    </div>
  );
}

// ---------- Recognition (introductory support, never moves a schedule) ----------

export function RecognitionTask({ item, vocab, data, busy, onAnswer, onInteract, checkpoint, onCheckpoint }: TaskProps) {
  const [picked, setPicked] = useState<string | null>(savedUi<{ picked: string }>(checkpoint).picked ?? null);
  const { saving, guard } = useGuard(onCheckpoint);
  const pick = (id: string) => {
    onInteract();
    const answer = answerFor.checked(id === vocab.id, id);
    guard({ exposed: true, first: answer, close: answer, ui: { picked: id } }, () => setPicked(id));
  };
  const hide = data.settings.diacritics === 'hide-on-prompts';
  const choices = (item.choices ?? []).map((id) => data.vocabById.get(id)).filter((v): v is VocabRow => !!v);
  const correct = picked === vocab.id;
  return (
    <div>
      <Prompt label="Choose the meaning">
        <WordArabic text={vocab.arabic} size="prompt" hideMarks={hide && picked === null} className="block" />
      </Prompt>
      <fieldset className="mt-4" disabled={picked !== null || saving}>
        <legend className="sr-only">Possible meanings</legend>
        <div className="grid gap-2">
          {choices.map((c) => {
            const isPick = picked === c.id;
            const isRight = picked !== null && c.id === vocab.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => pick(c.id)}
                aria-pressed={isPick}
                className={`flex min-h-12 items-center justify-between gap-2 rounded-[var(--radius-control)] border px-4 py-2 text-left ${isRight ? 'border-emerald bg-emerald-wash font-semibold' : isPick ? 'border-danger bg-danger-wash' : 'border-line bg-surface hover:border-ink-soft'}`}
              >
                <span>{c.meanings.join(' / ')}</span>
                {isRight ? <span className="text-sm">Correct answer</span> : isPick ? <span className="text-sm">Your choice</span> : null}
              </button>
            );
          })}
        </div>
      </fieldset>
      {picked !== null ? (
        <div aria-live="polite">
          <Notice tone={correct ? 'good' : 'error'} className="mt-4" title={correct ? 'Correct' : 'Not this one'}>
            {correct ? 'Recognising a word is a first step. Recall without choices comes next and is what the schedule counts.' : `The meaning is: ${vocab.meanings.join(' / ')}`}
            {!correct && data.vocabById.get(picked) ? (
              <span className="mt-1 block">
                &ldquo;{data.vocabById.get(picked)?.meanings.join(' / ')}&rdquo; is a different word in your course: <WordArabic text={data.vocabById.get(picked)?.arabic ?? ''} size="row" />.
              </span>
            ) : null}
          </Notice>
          <Button className="mt-4 w-full" variant="primary" busy={busy} onClick={() => onAnswer({ outcome: correct ? 'correct' : 'incorrect', hintCount: 0, revealed: false, response: picked })}>
            Continue
          </Button>
        </div>
      ) : null}
    </div>
  );
}

// ---------- Exam variants: collect an answer, show nothing ----------

export function ExamTask({ item, vocab, data, busy, onSave, onInteract }: { item: SessionItem; vocab: VocabRow; data: StudyData; busy: boolean; onSave: (answer: { text: string | null; choiceId: string | null }) => void; onInteract: () => void }) {
  const [text, setText] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const example = item.exampleId ? data.exampleById.get(item.exampleId) : undefined;
  const choices = (item.choices ?? []).map((id) => data.vocabById.get(id)).filter((v): v is VocabRow => !!v);
  useEffect(() => {
    inputRef.current?.focus();
  }, [item.key]);
  if (item.taskType === 'recognition') {
    const arabic = formatOf(item) === 'mc-arabic';
    return (
      <div>
        <Prompt label={arabic ? 'Choose the Arabic for' : 'Choose the meaning'}>{arabic ? <span className="text-3xl font-bold">{vocab.meanings.join(' / ')}</span> : <WordArabic text={vocab.arabic} size="prompt" className="block" />}</Prompt>
        <fieldset className="mt-4">
          <legend className="sr-only">Possible answers</legend>
          <div className={arabic ? 'grid grid-cols-2 gap-2' : 'grid gap-2'}>
            {choices.map((c) => (
              <label key={c.id} className={`flex min-h-12 cursor-pointer items-center rounded-[var(--radius-control)] border px-4 py-2 has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-[var(--focus)] ${arabic ? 'justify-center' : ''} ${picked === c.id ? 'border-emerald bg-emerald-wash font-semibold' : 'border-line bg-surface'}`}>
                <input type="radio" name="exam-choice" className="sr-only" checked={picked === c.id} onChange={() => { setPicked(c.id); onInteract(); }} />
                {arabic ? <WordArabic text={c.arabic} size="row" /> : c.meanings.join(' / ')}
              </label>
            ))}
          </div>
        </fieldset>
        <Button className="mt-5 w-full" variant="primary" busy={busy} disabled={picked === null} onClick={() => onSave({ text: null, choiceId: picked })}>
          Save answer and go on
        </Button>
      </div>
    );
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ text: text.trim(), choiceId: null });
      }}
    >
      {example ? (
        <div className="rounded-[var(--radius-card)] border border-line bg-surface px-3 py-4">
          <AyahText example={example} segmentIndex={item.segmentIndex ?? null} />
          <AyahSource example={example} />
        </div>
      ) : (
        <Prompt label="Type the meaning">
          <WordArabic text={vocab.arabic} size="prompt" className="block" />
        </Prompt>
      )}
      <label htmlFor="exam-answer" className="mt-4 block text-sm font-medium">
        {example ? 'Meaning of the highlighted word' : 'Meaning in English'}
      </label>
      <input ref={inputRef} id="exam-answer" className={`${inputClass} mt-1`} value={text} onChange={(e) => { setText(e.target.value); onInteract(); }} autoComplete="off" autoCapitalize="none" spellCheck={false} />
      <div className="mt-5 grid grid-cols-2 gap-2">
        <Button busy={busy} onClick={() => onSave({ text: '', choiceId: null })}>
          Leave blank
        </Button>
        <Button type="submit" variant="primary" busy={busy} disabled={!text.trim()}>
          Save answer and go on
        </Button>
      </div>
    </form>
  );
}

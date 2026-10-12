'use client';

import { useState } from 'react';
import { Arabic, AyahSource, AyahText } from '@/components/arabic';
import { Button, Notice } from '@/components/ui';
import { spanText } from '@/domain/bilingual';
import { formatOf } from '@/domain/formats';
import { Answer, answerFor, savedUi, useGuard, type TaskProps } from './tasks';
import { ArabicInputTask, AyahGap } from './tasks2';
import { mappingOf, noticeOf, VerseText } from './verse';

// Two-language exercises: a word of an ayah beside the words that render it
// in the published translation, in either direction.

/**
 * Either direction of a two-language gap-fill, chosen from options.
 *   cloze-en     the ayah whole with its word marked; the verse with its words left out
 *   cloze-en-ar  the verse whole with its words marked; the ayah with its word left out
 */
export function BilingualTask({ item, vocab, data, busy, onAnswer, onInteract, checkpoint, onCheckpoint }: TaskProps) {
  const [picked, setPicked] = useState<number | null>(savedUi<{ picked: number }>(checkpoint).picked ?? null);
  const { saving, guard } = useGuard(onCheckpoint);
  const example = item.exampleId ? data.exampleById.get(item.exampleId) : undefined;
  const mapping = mappingOf(data, item, vocab);
  const translation = data.translation;
  if (!example || !mapping || !translation || !item.exampleId) {
    return (
      <Notice tone="warn" title="This exercise is no longer available">
        The translation or the confirmed link it was built from is not in this copy of the app.
        <Button className="mt-2" busy={busy} onClick={() => onAnswer({ outcome: 'revealed', hintCount: 0, revealed: true })}>
          Skip this card
        </Button>
      </Notice>
    );
  }
  // Written, not chosen: the same two texts above, and the letters or the keyboard below.
  if (formatOf(item) === 'cloze-en-ar-typed') {
    const word = example.segments[item.segmentIndex ?? 0]?.text ?? vocab.arabic;
    return (
      <ArabicInputTask
        item={item}
        vocab={vocab}
        data={data}
        busy={busy}
        onAnswer={onAnswer}
        onInteract={onInteract}
        checkpoint={checkpoint}
        onCheckpoint={onCheckpoint}
        inAyah={word}
        lead={(answered) => (
          <>
            <p className="text-center text-sm font-medium text-ink-soft">Read the English. Write the Arabic word that stands where the marked words are. Marks are not needed.</p>
            <div className="mt-3 rounded-[var(--radius-card)] border border-line bg-surface px-3 py-4">
              {answered ? <AyahText example={example} segmentIndex={item.segmentIndex ?? null} /> : <AyahGap example={example} segmentIndex={item.segmentIndex ?? 0} />}
              <AyahSource example={example} />
            </div>
            <div className="mt-3 rounded-[var(--radius-card)] border border-line bg-surface px-3 py-3">
              <VerseText translation={translation} exampleId={item.exampleId as string} span={mapping.english} credit={false} />
            </div>
          </>
        )}
      />
    );
  }
  const toArabic = formatOf(item) === 'cloze-en-ar';
  const answered = picked !== null;
  const rightAt = (item.choices ?? []).indexOf(vocab.id);
  const right = picked === rightAt;
  return (
    <div>
      <p className="text-center text-sm font-medium text-ink-soft">{toArabic ? 'Read the English. Which Arabic word stands where the marked words are?' : 'Read the Arabic. Which words complete the published translation?'}</p>
      <div className="mt-3 rounded-[var(--radius-card)] border border-line bg-surface px-3 py-4">
        {toArabic && !answered ? <AyahGap example={example} segmentIndex={item.segmentIndex ?? 0} /> : <AyahText example={example} segmentIndex={item.segmentIndex ?? null} />}
        <AyahSource example={example} />
      </div>
      <div className="mt-3 rounded-[var(--radius-card)] border border-line bg-surface px-3 py-3">
        <VerseText translation={translation} exampleId={item.exampleId} span={mapping.english} hide={!toArabic && !answered} credit={false} />
      </div>
      <fieldset className="mt-4" disabled={answered || saving}>
        <legend className="sr-only">Possible answers</legend>
        <div className={toArabic ? 'grid grid-cols-2 gap-2' : 'grid gap-2'}>
          {(item.options ?? []).map((text, i) => {
            const state = !answered ? 'border-line bg-surface hover:border-ink-soft' : i === rightAt ? 'border-emerald bg-emerald-wash font-semibold' : i === picked ? 'border-danger bg-danger-wash' : 'border-line bg-surface';
            return (
              <button
                key={i}
                type="button"
                aria-pressed={picked === i}
                onClick={() => {
                  onInteract();
                  const answer = answerFor.checked(i === rightAt, text);
                  guard({ exposed: true, first: answer, close: answer, ui: { picked: i } }, () => setPicked(i));
                }} className={`flex min-h-12 w-full items-center rounded-[var(--radius-control)] border px-3 py-2 ${toArabic ? 'justify-center' : 'text-left'} ${state}`}>
                {toArabic ? <Arabic size="row">{text}</Arabic> : <span>{text}</span>}
              </button>
            );
          })}
        </div>
      </fieldset>
      {answered ? (
        <div aria-live="polite">
          <Notice tone={right ? 'good' : 'error'} className="mt-4" title={right ? 'Correct' : 'Not this one'}>
            {toArabic ? 'The ayah is shown whole above, exactly as in the text.' : 'The verse is shown whole above, exactly as published. Your course’s own meaning for the word is below; the two need not be the same words.'}
          </Notice>
          <Answer vocab={vocab} data={data} show="both" />
          <Button className="mt-4 w-full" variant="primary" busy={busy} onClick={() => onAnswer({ outcome: right ? 'correct' : 'incorrect', hintCount: 0, revealed: false, response: item.options?.[picked] ?? null })}>
            Continue
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Nothing to answer. Where a person marked the published translation as
 * wording an ayah's word differently from the course, the two are shown side
 * by side, so that the difference is met here and not as a surprise later.
 * It is saved as a card that was shown: never as an answer, right or wrong.
 */
export function NoticeTask({ item, vocab, data, busy, onAnswer }: TaskProps) {
  const example = item.exampleId ? data.exampleById.get(item.exampleId) : undefined;
  const link = noticeOf(data, item, vocab);
  const translation = data.translation;
  const done = () => onAnswer({ outcome: 'viewed', hintCount: 0, revealed: false });
  if (!example || !link || !translation || !item.exampleId) {
    return (
      <Notice tone="warn" title="This note is no longer available">
        The translation or the link it was built from is not in this copy of the app.
        <Button className="mt-2" busy={busy} onClick={done}>
          Skip this card
        </Button>
      </Notice>
    );
  }
  return (
    <div>
      <p className="text-center text-sm font-medium text-ink-soft">Notice the wording. There is nothing to answer.</p>
      <div className="mt-3 rounded-[var(--radius-card)] border border-line bg-surface px-3 py-4">
        <AyahText example={example} segmentIndex={item.segmentIndex ?? null} />
        <AyahSource example={example} />
      </div>
      <div className="mt-3 rounded-[var(--radius-card)] border border-line bg-surface px-3 py-3">
        <VerseText translation={translation} exampleId={item.exampleId} span={link.english} credit={false} />
      </div>
      <Notice tone="info" className="mt-4" title="Two wordings for one word">
        Your course lists the marked word as <strong>{vocab.meanings.join(' / ')}</strong>. In this verse the published translation has <strong>&ldquo;{spanText(translation, link)}&rdquo;</strong> where it stands. A translation words each verse as a whole, so the two need not match. Both are shown so the difference does not come as a surprise. Nothing here is scored.
      </Notice>
      <Answer vocab={vocab} data={data} show="both" />
      <Button className="mt-4 w-full" variant="primary" busy={busy} onClick={done}>
        Continue
      </Button>
    </div>
  );
}

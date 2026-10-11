'use client';

import { useState } from 'react';
import { Arabic, AyahSource, AyahText } from '@/components/arabic';
import { Button, Notice } from '@/components/ui';
import { formatOf } from '@/domain/formats';
import { Answer, type TaskProps } from './tasks';
import { AyahGap } from './tasks2';
import { mappingOf, VerseText } from './verse';

// Two-language exercises: a word of an ayah beside the words that render it
// in the published translation, in either direction.

/**
 * Either direction of a two-language gap-fill, chosen from options.
 *   cloze-en     the ayah whole with its word marked; the verse with its words left out
 *   cloze-en-ar  the verse whole with its words marked; the ayah with its word left out
 */
export function BilingualTask({ item, vocab, data, busy, onAnswer, onInteract }: TaskProps) {
  const [picked, setPicked] = useState<number | null>(null);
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
        <VerseText translation={translation} exampleId={item.exampleId} span={mapping.english} hide={!toArabic && !answered} />
      </div>
      <fieldset className="mt-4" disabled={answered}>
        <legend className="sr-only">Possible answers</legend>
        <div className={toArabic ? 'grid grid-cols-2 gap-2' : 'grid gap-2'}>
          {(item.options ?? []).map((text, i) => {
            const state = !answered ? 'border-line bg-surface hover:border-ink-soft' : i === rightAt ? 'border-emerald bg-emerald-wash font-semibold' : i === picked ? 'border-danger bg-danger-wash' : 'border-line bg-surface';
            return (
              <button key={i} type="button" aria-pressed={picked === i} onClick={() => { setPicked(i); onInteract(); }} className={`flex min-h-12 w-full items-center rounded-[var(--radius-control)] border px-3 py-2 ${toArabic ? 'justify-center' : 'text-left'} ${state}`}>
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

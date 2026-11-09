'use client';

import { useState } from 'react';
import { WordArabic } from '@/components/arabic';
import { Button, Notice } from '@/components/ui';
import { VERB_FORM_LABEL, verbFormsOf } from '@/domain/verb-forms';
import type { VerbFormName } from '@/domain/types';
import { answerFor, Prompt, savedUi, useGuard, type TaskProps } from './tasks';

// One form of a verb, and which form it is. The forms and their names are the Top 500 Words list's; each form shown
// was found as written in the Qur'an. Chosen from names, so it is practice and never moves a schedule.

const optionClass = (state: 'idle' | 'right' | 'wrong') =>
  `flex min-h-12 w-full items-center rounded-[var(--radius-control)] border px-3 py-2 text-left ${
    state === 'right' ? 'border-emerald bg-emerald-wash font-semibold' : state === 'wrong' ? 'border-danger bg-danger-wash' : 'border-line bg-surface hover:border-ink-soft'
  }`;

export function VerbFormTask({ item, vocab, busy, onAnswer, onInteract, checkpoint, onCheckpoint }: TaskProps) {
  const [picked, setPicked] = useState<VerbFormName | null>(savedUi<{ picked: VerbFormName }>(checkpoint).picked ?? null);
  const { saving, guard } = useGuard(onCheckpoint);
  const forms = verbFormsOf(vocab);
  const shown = forms.find((f) => f.name === item.verbForm);
  const names = (item.options ?? []).filter((n): n is VerbFormName => n in VERB_FORM_LABEL);
  if (!shown || names.length < 2) {
    return (
      <Notice tone="warn" title="This form is no longer in the course">
        The course was updated after this session was built.
        <Button className="mt-2" busy={busy} onClick={() => onAnswer({ outcome: 'revealed', hintCount: 0, revealed: true })}>
          Skip this card
        </Button>
      </Notice>
    );
  }
  const right = picked === shown.name;
  const pick = (name: VerbFormName) => {
    onInteract();
    const answer = answerFor.checked(name === shown.name, name);
    guard({ exposed: true, first: answer, close: answer, ui: { picked: name } }, () => setPicked(name));
  };
  return (
    <div>
      <Prompt label="Which form of the verb is this?">
        <WordArabic text={shown.arabic} size="word" className="block" />
      </Prompt>
      <p className="mt-2 text-center text-sm text-ink-soft">
        A form of <WordArabic text={vocab.arabic} size="row" /> ({vocab.meanings.join(' / ')})
      </p>
      <div role="group" aria-label="Forms" className="mt-4 grid gap-2">
        {names.map((name) => {
          const state = picked === null ? 'idle' : name === shown.name ? 'right' : name === picked ? 'wrong' : 'idle';
          return (
            <button key={name} type="button" className={optionClass(state)} disabled={picked !== null || saving} aria-pressed={picked === name} onClick={() => pick(name)}>
              {VERB_FORM_LABEL[name]}
            </button>
          );
        })}
      </div>
      {picked !== null ? (
        <div aria-live="polite">
          <Notice tone={right ? 'good' : 'error'} className="mt-4" title={right ? 'Correct' : 'Not this one'}>
            {right ? undefined : `It is the ${VERB_FORM_LABEL[shown.name].toLowerCase()}.`}
          </Notice>
          <div className="settle mt-4 border-t border-line pt-4">
            <p className="text-center text-sm font-medium text-ink-soft">The forms of this verb in the list</p>
            <dl className="mt-2 grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-1">
              {forms.map((f) => (
                <div key={f.name} className="contents">
                  <dt className="text-sm text-ink-soft">{VERB_FORM_LABEL[f.name]}</dt>
                  <dd className="text-right">
                    <WordArabic text={f.arabic} size="row" />
                  </dd>
                </div>
              ))}
            </dl>
          </div>
          <Button className="mt-4 w-full" variant="primary" busy={busy} onClick={() => onAnswer({ outcome: right ? 'correct' : 'incorrect', hintCount: 0, revealed: false, response: picked })}>
            Continue
          </Button>
        </div>
      ) : null}
    </div>
  );
}

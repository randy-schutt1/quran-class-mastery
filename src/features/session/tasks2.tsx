'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Arabic, AyahSource, AyahText, WordArabic } from '@/components/arabic';
import { Button, inputClass, Notice } from '@/components/ui';
import { entryParts } from '@/domain/cards';
import { isVocabEligible } from '@/domain/content';
import { formatOf } from '@/domain/formats';
import { gradeTyped, meaningsOverlap } from '@/domain/grading';
import { attachedAt, MARK_ONLY } from '@/domain/quran';
import type { ExampleRow, Outcome, SessionItem, VocabRow } from '@/domain/types';
import { compareWritten, decoyLetters, lettersOf, sameLetters, type Spelling } from '@/lib/arabic-match';
import { hashString, shuffled } from '@/lib/random';
import type { StudyData } from '../data';
import { Answer, answerFor, Prompt, savedUi, useGuard, type TaskProps } from './tasks';

// The exercises added with the Path stages. Each one says what it is asking
// for, checks the answer itself, and afterwards shows the word and, for an
// ayah, its full text exactly as stored.

function Verdict({ right, children }: { right: boolean; children?: ReactNode }) {
  return (
    <Notice tone={right ? 'good' : 'error'} className="mt-4" title={right ? 'Correct' : 'Not this one'}>
      {children}
    </Notice>
  );
}

const optionClass = (state: 'idle' | 'right' | 'wrong' | 'picked' | 'missed') =>
  `flex min-h-12 w-full items-center justify-between gap-2 rounded-[var(--radius-control)] border px-3 py-2 text-left ${
    state === 'right' ? 'border-emerald bg-emerald-wash font-semibold' : state === 'wrong' ? 'border-danger bg-danger-wash' : state === 'picked' ? 'border-emerald bg-emerald-wash' : state === 'missed' ? 'border-emerald border-dashed' : 'border-line bg-surface hover:border-ink-soft'
  }`;

// ---------- One answer from several: the Arabic for a meaning, or the missing word of an ayah ----------

/**
 * Choose the Arabic for a meaning (four choices, or six in the word bank),
 * choose the word missing from an ayah, or tell a word from the ones written
 * with the same letters. Chosen answers never move a schedule.
 */
export function ChoiceTask({ item, vocab, data, busy, onAnswer, onInteract, checkpoint, onCheckpoint }: TaskProps) {
  const [picked, setPicked] = useState<string | null>(savedUi<{ picked: string }>(checkpoint).picked ?? null);
  const { saving, guard } = useGuard(onCheckpoint);
  const pick = (id: string) => {
    onInteract();
    const answer = answerFor.checked(id === vocab.id, id);
    guard({ exposed: true, first: answer, close: answer, ui: { picked: id } }, () => setPicked(id));
  };
  const format = formatOf(item);
  const example = item.exampleId ? data.exampleById.get(item.exampleId) : undefined;
  const choices = (item.choices ?? []).map((id, i) => ({ id, vocab: data.vocabById.get(id), text: item.options?.[i] })).filter((c): c is { id: string; vocab: VocabRow; text: string | undefined } => !!c.vocab);
  const right = picked === vocab.id;
  const pickedWord = picked ? data.vocabById.get(picked) : undefined;
  const gap = format === 'cloze-ar' && example;
  const label = gap
    ? item.cue === 'meaning'
      ? `One word is left out of this ayah: the one your course lists as “${vocab.meanings.join(' / ')}”. Which of these is it, as it stands here?`
      : 'You found a word in this ayah a moment ago. Which word is missing now?'
    : format === 'contrast'
      ? 'These are easy to mix up. Which one means'
      : 'Choose the Arabic for';

  return (
    <div>
      {gap ? (
        <>
          <p className="text-center text-sm font-medium text-ink-soft">{label}</p>
          <div className="mt-3 rounded-[var(--radius-card)] border border-line bg-surface px-3 py-4">
            {picked === null ? <AyahGap example={example} segmentIndex={item.segmentIndex ?? 0} /> : <AyahText example={example} segmentIndex={item.segmentIndex ?? null} />}
            <AyahSource example={example} />
          </div>
        </>
      ) : (
        <Prompt label={label}>
          <span className="text-3xl font-bold">{vocab.meanings.join(' / ')}</span>
        </Prompt>
      )}
      <fieldset className="mt-4" disabled={picked !== null || saving}>
        <legend className="sr-only">Possible answers</legend>
        <div className="grid grid-cols-2 gap-2">
          {choices.map((c) => {
            const isRight = picked !== null && c.id === vocab.id;
            const isPick = picked === c.id;
            return (
              <button key={c.id} type="button" aria-pressed={isPick} onClick={() => pick(c.id)} className={`${optionClass(isRight ? 'right' : isPick ? 'wrong' : 'idle')} !justify-center`}>
                <Arabic size="row">{c.text ?? c.vocab.arabic}</Arabic>
                {isRight ? <span className="sr-only">Correct answer</span> : isPick ? <span className="sr-only">Your choice</span> : null}
              </button>
            );
          })}
        </div>
      </fieldset>
      {picked !== null ? (
        <div aria-live="polite">
          <Verdict right={right}>
            {right ? (gap ? 'The ayah is shown whole above, exactly as in the text.' : 'Chosen from options. Recalling it without them is what the schedule counts.') : 'The right one is marked.'}
            {!right && !gap && pickedWord ? (
              <span className="mt-1 block">
                You chose <WordArabic text={pickedWord.arabic} size="row" />, which your course lists as &ldquo;{pickedWord.meanings.join(' / ')}&rdquo;.
              </span>
            ) : null}
          </Verdict>
          <Answer vocab={vocab} data={data} show="both" />
          {format === 'contrast' ? (
            <div className="mt-3 rounded-[var(--radius-control)] bg-surface-2 p-3 text-sm">
              <p className="font-semibold">{choices.every((c) => sameLetters(c.vocab.arabic, vocab.arabic)) ? 'The same letters. Only the marks tell them apart:' : 'Side by side, to see where they differ:'}</p>
              <ul className="mt-1 space-y-1">
                {choices.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-3">
                    <span>{c.vocab.meanings.join(' / ')}</span>
                    <WordArabic text={c.vocab.arabic} size="row" />
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {!gap && format !== 'contrast' ? <AlsoListed data={data} vocab={vocab} /> : null}
          {gap ? <Attached data={data} item={item} /> : null}
          {gap ? <p className="mt-2 text-center text-xs text-ink-soft">Shown is your course&rsquo;s meaning for this word. The app gives no translation of the ayah here.</p> : null}
          <Button className="mt-4 w-full" variant="primary" busy={busy} onClick={() => onAnswer({ outcome: right ? 'correct' : 'incorrect', hintCount: 0, revealed: false, response: picked })}>
            Continue
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Other entries the course lists with the same meaning. The card asked for one
 * of them and never offered the others as wrong choices; here they are named,
 * so the learner knows the meaning has more than one word.
 */
function AlsoListed({ data, vocab }: { data: StudyData; vocab: VocabRow }) {
  const seen = new Set<string>([vocab.arabic.normalize('NFC')]);
  const others = data.vocab.filter((o) => o.id !== vocab.id && isVocabEligible(o) && meaningsOverlap(o.meanings, vocab.meanings) && !seen.has(o.arabic.normalize('NFC')) && !!seen.add(o.arabic.normalize('NFC')));
  if (others.length === 0) return null;
  return (
    <p className="mt-2 text-center text-sm">
      Also listed with this meaning:{' '}
      {others.slice(0, 3).map((o, i) => (
        <span key={o.id}>
          {i > 0 ? '; ' : ''}
          <WordArabic text={o.arabic} size="row" />
        </span>
      ))}
      .
    </p>
  );
}

/**
 * An entry the course lists in more than one word, built from word tiles. The
 * frame is the entry as the course writes it, with its words left out: a slash
 * between alternatives, brackets round a second form, an arrow, a gap. The
 * learner puts the words in, in order; a couple of tiles do not belong. It is
 * a choice from what is on screen, so it moves no schedule.
 */
export function WordTilesTask({ item, vocab, data, busy, onAnswer, onInteract, checkpoint, onCheckpoint }: TaskProps) {
  const tiles = item.options ?? [];
  const parts = useMemo(() => entryParts(vocab.arabic) ?? [], [vocab.arabic]);
  const target = useMemo(() => parts.filter((p) => p.word).map((p) => p.text), [parts]);
  const [used, setUsed] = useState<number[]>(savedUi<{ used: number[] }>(checkpoint).used ?? []);
  const [checked, setChecked] = useState(!!checkpoint?.first);
  const { saving, guard } = useGuard(onCheckpoint);
  const built = used.map((i) => tiles[i]);
  const full = built.length >= target.length;
  const right = built.length === target.length && built.every((w, i) => w === target[i]);
  // Which word of the entry each part of the frame stands for, counting words only.
  const slotOf = useMemo(() => parts.map((p, i) => (p.word ? parts.slice(0, i).filter((q) => q.word).length : -1)), [parts]);
  return (
    <div>
      <Prompt label="Put the words in, in order. Some words do not belong.">
        <span className="text-3xl font-bold">{vocab.meanings.join(' / ')}</span>
      </Prompt>
      <div dir="rtl" className="mt-4 flex min-h-16 flex-wrap items-center justify-center gap-2 rounded-[var(--radius-control)] border border-line bg-surface px-3 py-2" role="status" aria-label="Your words so far">
        {parts.map((p, i) => {
          if (!p.word) {
            return (
              <Arabic key={i} size="row" className="text-ink-soft">
                {p.text}
              </Arabic>
            );
          }
          const word = built[slotOf[i]];
          return (
            <span key={i} className={`inline-flex min-h-12 min-w-14 items-center justify-center rounded-[var(--radius-control)] border px-2 ${word ? 'border-line' : 'border-dashed border-line'}`}>
              {word ? <Arabic size="row">{word}</Arabic> : <span className="sr-only">empty</span>}
            </span>
          );
        })}
      </div>
      {!checked ? (
        <>
          <div className="mt-3 flex flex-wrap justify-center gap-2" dir="rtl">
            {tiles.map((w, i) => (
              <button key={i} type="button" disabled={used.includes(i) || full} onClick={() => { setUsed((u) => [...u, i]); onInteract(); }} className="flex min-h-12 min-w-12 items-center justify-center rounded-[var(--radius-control)] border border-line bg-surface px-3 disabled:opacity-30">
                <Arabic size="row">{w}</Arabic>
              </button>
            ))}
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2">
            <Button onClick={() => setUsed((u) => u.slice(0, -1))} disabled={used.length === 0}>
              Undo
            </Button>
            <Button onClick={() => setUsed([])} disabled={used.length === 0}>
              Clear
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                onInteract();
                const answer = answerFor.checked(right, built.join(' ') || null);
                guard({ exposed: true, first: answer, close: answer, ui: { used } }, () => setChecked(true));
              }}
              disabled={!full || saving}
            >
              Check
            </Button>
          </div>
        </>
      ) : (
        <div aria-live="polite">
          <Verdict right={right}>{right ? 'Built from the words on screen. Recalling it without them is what the schedule counts.' : 'The entry as your course writes it is shown below.'}</Verdict>
          <Answer vocab={vocab} data={data} show="both" />
          <AlsoListed data={data} vocab={vocab} />
          <Button className="mt-4 w-full" variant="primary" busy={busy} onClick={() => onAnswer({ outcome: right ? 'correct' : 'incorrect', hintCount: 0, revealed: false, response: built.join(' ') || null })}>
            Continue
          </Button>
        </div>
      )}
    </div>
  );
}

/**
 * Names the short words written onto the word in this ayah ("and", "in", "for"
 * and the like), where the links say there are any, so the longer written form
 * is not a puzzle. Each is a course entry of its own, shown as the course lists it.
 */
function Attached({ data, item }: { data: StudyData; item: SessionItem }) {
  const parts = item.exampleId ? attachedAt(data.quran, item.exampleId, item.segmentIndex ?? 0).map((id) => data.vocabById.get(id)).filter((v): v is VocabRow => !!v) : [];
  if (parts.length === 0) return null;
  return (
    <p className="mt-2 text-center text-sm">
      Joined onto it here:{' '}
      {parts.map((p, i) => (
        <span key={p.id}>
          {i > 0 ? '; ' : ''}
          <WordArabic text={p.arabic} size="row" /> ({p.meanings.join(' / ')})
        </span>
      ))}
      .
    </p>
  );
}

/** The ayah with one word left out. The stored text is not changed: the word is simply not drawn until the card is answered. */
export function AyahGap({ example, segmentIndex }: { example: ExampleRow; segmentIndex: number }) {
  const seg = example.segments[segmentIndex];
  const at = seg ? (seg.at ?? example.arabicText.indexOf(seg.text)) : -1;
  if (!seg || at < 0) return <AyahText example={example} segmentIndex={null} />;
  return (
    <Arabic as="p" size="ayah" className="text-center">
      {example.arabicText.slice(0, at)}
      <span className="ayah-gap" role="img" aria-label="missing word" />
      {example.arabicText.slice(at + seg.text.length)}
    </Arabic>
  );
}

// ---------- Every right answer: a spelling with several meanings, or a meaning with several words ----------

export function SelectAllTask({ item, vocab, data, busy, onAnswer, onInteract, checkpoint, onCheckpoint }: TaskProps) {
  const [picked, setPicked] = useState<Set<string>>(() => new Set(savedUi<{ picked: string[] }>(checkpoint).picked ?? []));
  const [checked, setChecked] = useState(!!checkpoint?.first);
  const { saving, guard } = useGuard(onCheckpoint);
  const meanings = item.ask !== 'arabic';
  const correct = useMemo(() => new Set(item.group ?? [vocab.id]), [item.group, vocab.id]);
  const choices = (item.choices ?? []).map((id) => data.vocabById.get(id)).filter((v): v is VocabRow => !!v);
  const exact = picked.size === correct.size && [...picked].every((id) => correct.has(id));
  const toggle = (id: string) => {
    onInteract();
    setPicked((p) => {
      const next = new Set(p);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const outcome: Outcome = exact ? 'correct' : 'incorrect';
  const also = [...correct].filter((id) => id !== vocab.id).map((vocabId) => ({ vocabId, outcome }));
  const check = () => {
    onInteract();
    const answer = answerFor.checked(exact, [...picked].join(','), also);
    guard({ exposed: true, first: answer, close: answer, ui: { picked: [...picked] } }, () => setChecked(true));
  };
  return (
    <div>
      <Prompt label={meanings ? `Your course lists this spelling ${correct.size} times. Tap every meaning it gives.` : `Your course lists ${correct.size} words with this meaning. Tap every one.`}>
        {meanings ? <WordArabic text={vocab.arabic} size="prompt" className="block" /> : <span className="text-3xl font-bold">{vocab.meanings.join(' / ')}</span>}
      </Prompt>
      <fieldset className="mt-4" disabled={checked}>
        <legend className="sr-only">Choose all that apply</legend>
        <div className={meanings ? 'grid gap-2' : 'grid grid-cols-2 gap-2'}>
          {choices.map((c) => {
            const on = picked.has(c.id);
            const isRight = correct.has(c.id);
            const state = !checked ? (on ? 'picked' : 'idle') : isRight ? (on ? 'right' : 'missed') : on ? 'wrong' : 'idle';
            return (
              <button key={c.id} type="button" aria-pressed={on} onClick={() => toggle(c.id)} className={`${optionClass(state)} ${meanings ? '' : '!justify-center'}`}>
                {meanings ? <span>{c.meanings.join(' / ')}</span> : <Arabic size="row">{c.arabic}</Arabic>}
                {checked && isRight ? <span className="text-sm">{on ? 'Right' : 'Also right'}</span> : checked && on ? <span className="text-sm">Not listed</span> : null}
              </button>
            );
          })}
        </div>
      </fieldset>
      {!checked ? (
        <Button className="mt-4 w-full" variant="primary" disabled={picked.size === 0 || saving} onClick={check}>
          Check
        </Button>
      ) : (
        <div aria-live="polite">
          <Verdict right={exact}>{exact ? 'You found every one.' : 'All the right ones are marked.'}</Verdict>
          <Button
            className="mt-4 w-full"
            variant="primary"
            busy={busy}
            onClick={() => onAnswer({ outcome, hintCount: 0, revealed: false, response: [...picked].join(','), also })}
          >
            Continue
          </Button>
        </div>
      )}
    </div>
  );
}

// ---------- Matching ----------

/**
 * A board of pairs. Tap a word and a meaning, in either order. A pair counts
 * as known only if it was matched without a wrong try on either of its halves.
 */
export function MatchTask({ item, vocab, data, busy, onAnswer, onInteract, checkpoint, onCheckpoint }: TaskProps) {
  const was = savedUi<{ matched: string[]; slips: string[] }>(checkpoint);
  const { guard } = useGuard(onCheckpoint);
  const pairs = useMemo(() => (item.group ?? [vocab.id]).map((id) => data.vocabById.get(id)).filter((v): v is VocabRow => !!v), [item.group, vocab.id, data.vocabById]);
  const left = useMemo(() => shuffled(pairs, `${item.key}:l`), [pairs, item.key]);
  const rightSide = useMemo(() => shuffled(pairs, `${item.key}:r`), [pairs, item.key]);
  const [a, setA] = useState<string | null>(null);
  const [m, setM] = useState<string | null>(null);
  // Pairs already matched and wrong tries already made come back as they were: a reload does not hand out a clean board.
  const [matched, setMatched] = useState<Set<string>>(() => new Set(was.matched ?? []));
  const [slips, setSlips] = useState<Set<string>>(() => new Set(was.slips ?? []));
  const [flash, setFlash] = useState<{ a: string; m: string } | null>(null);
  const [said, setSaid] = useState('');

  const tryPair = (arabicId: string | null, meaningId: string | null) => {
    if (!arabicId || !meaningId) return;
    const pair = arabicId === meaningId;
    const nextMatched = pair ? new Set(matched).add(arabicId) : matched;
    const nextSlips = pair ? slips : new Set(slips).add(arabicId).add(meaningId);
    // Once the last pair is made the board is an answer; until then only what has been tried is kept.
    const whole = nextMatched.size === pairs.length;
    const answer = whole ? answerFor.checked(!nextSlips.has(vocab.id), null, pairs.filter((v) => v.id !== vocab.id).map((v) => ({ vocabId: v.id, outcome: nextSlips.has(v.id) ? ('incorrect' as const) : ('correct' as const) }))) : undefined;
    guard({ ui: { matched: [...nextMatched], slips: [...nextSlips] }, ...(answer ? { exposed: true, first: answer, close: answer } : {}) }, () => {
      if (pair) {
        setMatched(nextMatched);
        setSaid('Matched.');
      } else {
        setSlips(nextSlips);
        setFlash({ a: arabicId, m: meaningId });
        setSaid('Not a pair.');
        window.setTimeout(() => setFlash(null), 500);
      }
      setA(null);
      setM(null);
    });
  };
  const pickA = (id: string) => {
    onInteract();
    if (m) tryPair(id, m);
    else setA(a === id ? null : id);
  };
  const pickM = (id: string) => {
    onInteract();
    if (a) tryPair(a, id);
    else setM(m === id ? null : id);
  };
  const done = matched.size === pairs.length;
  const cell = (id: string, selected: boolean, wrong: boolean) =>
    `flex min-h-12 w-full items-center justify-center rounded-[var(--radius-control)] border px-2 py-1.5 text-center ${matched.has(id) ? 'border-emerald bg-emerald-wash opacity-70' : wrong ? 'border-danger bg-danger-wash' : selected ? 'border-emerald bg-emerald-wash font-semibold' : 'border-line bg-surface hover:border-ink-soft'}`;

  return (
    <div>
      <p className="text-center text-sm font-medium text-ink-soft">Match each word to its meaning. Tap one, then its partner.</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <ul className="space-y-2" aria-label="Arabic words">
          {left.map((v) => (
            <li key={v.id}>
              <button type="button" disabled={matched.has(v.id)} aria-pressed={a === v.id} onClick={() => pickA(v.id)} className={cell(v.id, a === v.id, flash?.a === v.id)}>
                <Arabic size="row">{v.arabic}</Arabic>
              </button>
            </li>
          ))}
        </ul>
        <ul className="space-y-2" aria-label="Meanings">
          {rightSide.map((v) => (
            <li key={v.id}>
              <button type="button" disabled={matched.has(v.id)} aria-pressed={m === v.id} onClick={() => pickM(v.id)} className={`${cell(v.id, m === v.id, flash?.m === v.id)} text-sm`}>
                {v.meanings.join(' / ')}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {said}
      </p>
      <p className="mt-3 text-center text-sm text-ink-soft">
        {matched.size} of {pairs.length} matched{slips.size > 0 ? `, ${slips.size} ${slips.size === 1 ? 'word' : 'words'} with a wrong try` : ''}.
      </p>
      {done && slips.size > 0 ? (
        <div className="mt-3 rounded-[var(--radius-control)] bg-surface-2 p-3 text-sm" aria-live="polite">
          <p className="font-semibold">Matched after a wrong try</p>
          <ul className="mt-1 space-y-1">
            {pairs.filter((v) => slips.has(v.id)).map((v) => (
              <li key={v.id} className="flex items-center justify-between gap-3">
                <span>{v.meanings.join(' / ')}</span>
                <WordArabic text={v.arabic} size="row" />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {done ? (
        <Button
          className="mt-3 w-full"
          variant="primary"
          busy={busy}
          onClick={() =>
            onAnswer({
              outcome: slips.has(vocab.id) ? 'incorrect' : 'correct',
              hintCount: 0,
              revealed: false,
              also: pairs.filter((v) => v.id !== vocab.id).map((v) => ({ vocabId: v.id, outcome: slips.has(v.id) ? 'incorrect' : 'correct' })),
            })
          }
        >
          Continue
        </Button>
      ) : null}
    </div>
  );
}

// ---------- Find the word in the ayah ----------

/**
 * The ayah with every word tappable. The learner is shown the course word and
 * finds its form in the ayah. This asks about the written form only, which is
 * what the links between the Qur'an and the course actually establish.
 */
export function SpotTask({ item, vocab, data, busy, onAnswer, onInteract, checkpoint, onCheckpoint }: TaskProps) {
  const [picked, setPicked] = useState<number | null>(savedUi<{ picked: number }>(checkpoint).picked ?? null);
  const { saving, guard } = useGuard(onCheckpoint);
  const example = item.exampleId ? data.exampleById.get(item.exampleId) : undefined;
  const tokens = useMemo(() => {
    if (!example) return [];
    const out: { text: string; start: number }[] = [];
    let at = 0;
    for (const t of example.arabicText.split(' ')) {
      out.push({ text: t, start: at });
      at += t.length + 1;
    }
    return out;
  }, [example]);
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
  const seg = example.segments[item.segmentIndex ?? 0];
  const from = seg ? (seg.at ?? example.arabicText.indexOf(seg.text)) : -1;
  const to = from + (seg?.text.length ?? 0);
  const isTarget = (t: { text: string; start: number }) => from >= 0 && t.start < to && t.start + t.text.length > from;
  const right = picked !== null && isTarget(tokens[picked]);
  return (
    <div>
      <Prompt label="Find this word in the ayah and tap it">
        <WordArabic text={vocab.arabic} size="word" className="block" />
      </Prompt>
      <div className="mt-3 rounded-[var(--radius-card)] border border-line bg-surface px-2 py-3">
        <Arabic as="p" size="ayah" className="text-center">
          {tokens.map((t, i) => {
            if (!t.text) return null;
            const gapAfter = i < tokens.length - 1 ? ' ' : '';
            if (MARK_ONLY.test(t.text)) return <span key={i}>{t.text}{gapAfter}</span>;
            const state = picked === null ? undefined : isTarget(t) ? 'right' : picked === i ? 'wrong' : undefined;
            return (
              <span key={i}>
                <button
                  type="button"
                  className="ayah-token"
                  data-state={state}
                  disabled={picked !== null || saving}
                  aria-pressed={picked === i}
                  onClick={() => {
                    onInteract();
                    const answer = answerFor.checked(isTarget(t), t.text);
                    guard({ exposed: true, first: answer, close: answer, ui: { picked: i } }, () => setPicked(i));
                  }}
                >
                  {t.text}
                </button>
                {gapAfter}
              </span>
            );
          })}
        </Arabic>
        <AyahSource example={example} />
      </div>
      {picked !== null ? (
        <div aria-live="polite">
          <Verdict right={right}>{right ? (seg && seg.text !== vocab.arabic ? 'In the ayah it is written a little differently: marks change, and a short word such as “and” or “in” can be joined on.' : undefined) : 'The word is marked in the ayah.'}</Verdict>
          <Answer vocab={vocab} data={data} show="meaning" />
          <Attached data={data} item={item} />
          <Button className="mt-4 w-full" variant="primary" busy={busy} onClick={() => onAnswer({ outcome: right ? 'correct' : 'incorrect', hintCount: 0, revealed: false, response: tokens[picked]?.text ?? null })}>
            Continue
          </Button>
        </div>
      ) : null}
    </div>
  );
}

// ---------- A spelling with several known entries, typed ----------

/** One Arabic prompt, one box for each meaning the course lists under it. The order of the answers does not matter. */
export function TypedGroupTask({ item, vocab, data, busy, onAnswer, onInteract, checkpoint, onCheckpoint }: TaskProps) {
  const members = useMemo(() => (item.group ?? [vocab.id]).map((id) => data.vocabById.get(id)).filter((v): v is VocabRow => !!v), [item.group, vocab.id, data.vocabById]);
  const was = savedUi<{ texts: string[]; got: Record<string, boolean>; gaveUp: boolean }>(checkpoint);
  const [texts, setTexts] = useState<string[]>(() => was.texts ?? members.map(() => ''));
  const [result, setResult] = useState<Map<string, boolean> | null>(() => (was.got ? new Map(Object.entries(was.got)) : null));
  const [gaveUp, setGaveUp] = useState(!!was.gaveUp);
  const { saving, guard } = useGuard(onCheckpoint);
  const typed = () => texts.map((t) => t.trim()).filter(Boolean).join(' | ') || null;
  const others = members.filter((v) => v.id !== vocab.id);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => {
    first.current?.focus();
  }, [item.key]);

  const check = () => {
    onInteract();
    // Each answer may satisfy one entry, whichever box it was typed in.
    const got = new Map<string, boolean>(members.map((v) => [v.id, false]));
    for (const t of texts) {
      const hit = members.find((v) => !got.get(v.id) && gradeTyped(t, v.meanings, data.annotations.get(v.id)?.acceptedAnswers ?? []).matched);
      if (hit) got.set(hit.id, true);
    }
    const answer = answerFor.checked(!!got.get(vocab.id), typed(), others.map((v) => ({ vocabId: v.id, outcome: got.get(v.id) ? ('correct' as const) : ('incorrect' as const) })));
    guard({ exposed: true, first: answer, close: answer, ui: { texts, got: Object.fromEntries(got) } }, () => setResult(got));
  };
  const giveUp = () => {
    onInteract();
    guard({ exposed: true, close: answerFor.shown(typed(), others.map((v) => ({ vocabId: v.id, outcome: 'revealed' as const }))), ui: { texts, gaveUp: true } }, () => setGaveUp(true));
  };
  const commit = (all: boolean | null) => {
    const outcomeOf = (id: string): Outcome => (gaveUp ? 'revealed' : (all ?? result?.get(id)) ? 'correct' : 'incorrect');
    // "My answers meant the same" corrects only the entries the check did not accept; each is saved as a correction.
    const corrected = (id: string) => all === true && !result?.get(id);
    onAnswer({
      outcome: outcomeOf(vocab.id),
      hintCount: 0,
      revealed: gaveUp,
      selfRating: 'good',
      response: typed(),
      manualOverride: corrected(vocab.id),
      also: others.map((v) => ({ vocabId: v.id, outcome: outcomeOf(v.id), ...(corrected(v.id) ? { manualOverride: true } : {}) })),
    });
  };
  const allRight = !!result && [...result.values()].every(Boolean);
  const shown = result !== null || gaveUp;

  return (
    <div>
      <Prompt label={`This spelling has ${members.length} entries in your course. Give each meaning.`}>
        <WordArabic text={vocab.arabic} size="prompt" className="block" />
      </Prompt>
      <form
        className="mt-4 space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!shown) check();
        }}
      >
        {members.map((v, i) => (
          <div key={v.id}>
            <label htmlFor={`typed-${i}`} className="block text-sm font-medium">
              Meaning {i + 1}
            </label>
            <input ref={i === 0 ? first : undefined} id={`typed-${i}`} className={`${inputClass} mt-1`} value={texts[i]} readOnly={shown} onChange={(e) => { const next = [...texts]; next[i] = e.target.value; setTexts(next); onInteract(); }} autoComplete="off" autoCapitalize="none" spellCheck={false} />
          </div>
        ))}
        {!shown ? (
          <Button type="submit" variant="primary" className="w-full" disabled={texts.every((t) => !t.trim()) || saving}>
            Check
          </Button>
        ) : null}
      </form>
      {!shown ? (
        <button type="button" className="mt-2 inline-flex min-h-11 items-center text-sm text-ink-soft underline underline-offset-2" disabled={saving} onClick={giveUp}>
          I don&rsquo;t know, show me
        </button>
      ) : (
        <div aria-live="polite">
          <Notice tone={gaveUp ? 'info' : allRight ? 'good' : 'error'} className="mt-4" title={gaveUp ? 'Here are the answers' : allRight ? 'Correct' : 'Not all of them'}>
            <ul className="mt-1 space-y-0.5">
              {members.map((v) => (
                <li key={v.id}>
                  {v.meanings.join(' / ')}
                  {result ? (result.get(v.id) ? ': given' : ': not given') : ''}
                </li>
              ))}
            </ul>
          </Notice>
          {result && !allRight ? (
            <Button className="mt-3" busy={busy} onClick={() => commit(true)}>
              My answers meant the same
            </Button>
          ) : null}
          <Button className="mt-3 w-full" variant="primary" busy={busy} onClick={() => commit(null)}>
            Continue
          </Button>
        </div>
      )}
    </div>
  );
}

// ---------- Writing the Arabic: letter tiles, or the keyboard ----------

/**
 * Optional. The word counts as known when its letters are right; vowel marks
 * are never required, and how close the spelling was is saved separately.
 */
/**
 * Write the Arabic, from letter tiles or the keyboard. By default the word is
 * the course entry, asked for from its meaning. Given `inAyah`, it is the word
 * as it stands in an ayah: `lead` then draws the ayah and the verse above (it is
 * told when the answer is out, so it can show the ayah whole), and
 * the entry's own dictionary form is accepted as the right word too, with the
 * form in the ayah shown afterwards.
 */
export function ArabicInputTask({ item, vocab, data, busy, onAnswer, onInteract, checkpoint, onCheckpoint, inAyah, lead }: TaskProps & { inAyah?: string; lead?: (answered: boolean) => ReactNode }) {
  const tiles = data.settings.arabicInput !== 'keyboard';
  const target = inAyah ?? vocab.arabic;
  const was = savedUi<{ text: string; used: number[]; tries: number; verdict: Spelling | null; gaveUp: boolean }>(checkpoint);
  const [text, setText] = useState(was.text ?? '');
  const [used, setUsed] = useState<number[]>(was.used ?? []);
  const [tries, setTries] = useState(was.tries ?? 0);
  const [verdict, setVerdict] = useState<Spelling | null>(was.verdict ?? null);
  const [gaveUp, setGaveUp] = useState(!!was.gaveUp);
  const { saving, guard } = useGuard(onCheckpoint);
  const letters = useMemo(() => {
    const own = lettersOf(target);
    return shuffled([...own, ...decoyLetters(target, own.length > 5 ? 3 : 2, hashString(item.key + vocab.id))], `${item.key}:tiles`);
  }, [target, vocab.id, item.key]);
  const built = tiles ? used.map((i) => letters[i]).join('') : text;
  // In an ayah the word may carry an ending or a joined-on particle. Writing the word itself is still the right word.
  const listedAs = (v: Spelling | null) => !!inAyah && v !== null && v !== 'exact' && v !== 'letters' && sameLetters(built, vocab.arabic);
  const asListed = listedAs(verdict);
  // The word as listed settles the card at once. It can stand one letter from the form in the ayah, and "try once
  // more" was then never offered and nothing else was either: the card had no way on.
  const settles = (v: Spelling | null, n: number) => v !== null && (v !== 'near' || n > 1 || listedAs(v));
  const final = settles(verdict, tries);
  const right = verdict === 'exact' || verdict === 'letters' || asListed;

  const check = () => {
    onInteract();
    const v = compareWritten(built, target);
    const n = tries + 1;
    const ok = v === 'exact' || v === 'letters' || listedAs(v);
    // "One letter out, try once more" gives nothing away; the verdict that settles the card does.
    const answer = settles(v, n) ? { ...answerFor.checked(ok, built || null), spelling: v } : undefined;
    guard({ ui: { text, used, tries: n, verdict: v }, hints: n > 1 ? 1 : 0, ...(answer ? { exposed: true, first: answer, close: answer } : {}) }, () => {
      setTries(n);
      setVerdict(v);
    });
  };
  const again = () => {
    setVerdict(null);
    setUsed([]);
    setText('');
  };
  const giveUp = () => {
    onInteract();
    guard({ exposed: true, close: answerFor.shown(built || null), ui: { text, used, gaveUp: true } }, () => setGaveUp(true));
  };
  const shown = final || gaveUp;

  return (
    <div>
      {lead ? (
        lead(shown)
      ) : (
        <Prompt label={tiles ? 'Build the Arabic for this from the letters. Marks are not needed.' : 'Write the Arabic for this. Marks are not needed.'}>
          <span className="text-3xl font-bold">{vocab.meanings.join(' / ')}</span>
        </Prompt>
      )}
      {tiles ? (
        <>
          <div className="mt-4 flex min-h-16 items-center justify-center rounded-[var(--radius-control)] border border-line bg-surface px-3" role="status" aria-label="Your word so far">
            <Arabic size="word">{built || ' '}</Arabic>
          </div>
          {!shown && verdict === null ? (
            <>
              <div className="mt-3 flex flex-wrap justify-center gap-2" dir="rtl">
                {letters.map((l, i) => (
                  <button key={i} type="button" disabled={used.includes(i)} onClick={() => { setUsed((u) => [...u, i]); onInteract(); }} aria-label={`Letter ${l}`} className="flex h-12 w-12 items-center justify-center rounded-[var(--radius-control)] border border-line bg-surface disabled:opacity-30">
                    <Arabic size="row">{l}</Arabic>
                  </button>
                ))}
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2">
                <Button onClick={() => setUsed((u) => u.slice(0, -1))} disabled={used.length === 0}>
                  Undo
                </Button>
                <Button onClick={() => setUsed([])} disabled={used.length === 0}>
                  Clear
                </Button>
                <Button variant="primary" onClick={check} disabled={used.length === 0 || saving}>
                  Check
                </Button>
              </div>
            </>
          ) : null}
        </>
      ) : !shown && verdict === null ? (
        <form
          className="mt-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) check();
          }}
        >
          <label htmlFor="write-arabic" className="block text-sm font-medium">
            Arabic
          </label>
          <div className="mt-1 flex gap-2">
            <input id="write-arabic" lang="ar" dir="rtl" className={`${inputClass} arabic text-2xl`} value={text} onChange={(e) => { setText(e.target.value); onInteract(); }} autoComplete="off" autoCorrect="off" spellCheck={false} />
            <Button type="submit" variant="primary" disabled={!text.trim() || saving}>
              Check
            </Button>
          </div>
        </form>
      ) : null}

      {verdict === 'near' && !final ? (
        <Notice tone="warn" className="mt-4" title="Very close: one letter is out" action={<Button variant="primary" onClick={again}>Try once more</Button>}>
          This is not counted as a miss. Have one more go.
        </Notice>
      ) : null}
      {!shown && verdict === null ? (
        <button type="button" className="mt-2 inline-flex min-h-11 items-center text-sm text-ink-soft underline underline-offset-2" disabled={saving} onClick={giveUp}>
          I don&rsquo;t know, show me
        </button>
      ) : null}
      {shown ? (
        <div aria-live="polite">
          <Notice tone={gaveUp ? 'info' : right ? 'good' : 'error'} className="mt-4" title={gaveUp ? 'Here is the word' : right ? 'Correct' : 'Not this word'}>
            {asListed ? 'That is the word. In this ayah it is written a little differently, as shown above.' : right ? (verdict === 'exact' ? 'Letters and marks both right.' : 'The letters are right. The marks are shown below; they are not required.') : null}
          </Notice>
          <Answer vocab={vocab} data={data} show="both" />
          <Button
            className="mt-4 w-full"
            variant="primary"
            busy={busy}
            onClick={() => onAnswer({ outcome: gaveUp ? 'revealed' : right ? 'correct' : 'incorrect', hintCount: tries > 1 ? 1 : 0, revealed: gaveUp, selfRating: 'good', response: built || null, spelling: gaveUp ? null : verdict })}
          >
            Continue
          </Button>
        </div>
      ) : null}
    </div>
  );
}

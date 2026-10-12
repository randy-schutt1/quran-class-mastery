'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { Arabic, AyahSource } from '@/components/arabic';
import { Button, inputClass, Notice } from '@/components/ui';
import type { AlsoAnswer } from '@/domain/evidence';
import { formatOf } from '@/domain/formats';
import { gradeTyped } from '@/domain/grading';
import { sameSpelling } from '@/domain/planner';
import { quranExampleId } from '@/domain/quran';
import { targetAt, targetText, tokensOf } from '@/domain/translate';
import type { AyahTarget, CheckpointAnswer, ExampleRow, Format, Outcome, VocabRow } from '@/domain/types';
import { compareWritten, decoyLetters, lettersOf, sameLetters } from '@/lib/arabic-match';
import { hashString, shuffled } from '@/lib/random';
import type { StudyData } from '../data';
import { QUIET_LINK, savedUi, useGuard, type AnswerDraft, type TaskProps } from './tasks';
import { VerseText, VerseUnder } from './verse';

// A whole ayah on one card, in either direction (owner, 2026-10-12).
//
// Each word asked is answered and checked on its own, and each is saved as an
// answer of its own when the card is left. What a word has been told (its
// feedback) is written to the card's checkpoint before it is drawn, like on
// every other card, so a reload brings the card back with those words already
// answered as they were.

/** One asked word of the ayah, once it has been answered. */
interface Word {
  /** How it was answered: typed, self-marked, chosen, written. */
  mode: Format;
  text: string | null;
  outcome: Outcome;
  /** Self-marked: the meaning is on screen and the learner has not yet said how it went. */
  open?: boolean;
  /** A studied word the learner did not tap before saying they had found them all. */
  missed?: boolean;
}

type Words = Record<number, Word>;
interface Saved {
  words: Words;
  finished: boolean;
}

interface PerVocab {
  vocabId: string;
  outcome: Outcome;
  format: Format;
  response: string | null;
  corrected: boolean;
}

/**
 * One answer for each entry on the card. An entry that stands twice in the
 * ayah is right only if every one of its words was; `counted` are the words
 * the learner corrected by hand ("my answer meant the same").
 */
function perVocab(targets: AyahTarget[], words: Words, base: Format, counted: Set<number> = new Set()): PerVocab[] {
  const out: PerVocab[] = [];
  targets.forEach((t, n) => {
    const w = words[n];
    if (!w) return;
    const outcome: Outcome = counted.has(n) ? 'correct' : w.outcome;
    const own = out.find((o) => o.vocabId === t.vocabId);
    if (!own) {
      out.push({ vocabId: t.vocabId, outcome, format: w.missed ? base : w.mode, response: w.text, corrected: counted.has(n) });
      return;
    }
    const rank = (o: Outcome) => (o === 'incorrect' ? 0 : o === 'revealed' ? 1 : 2);
    if (rank(outcome) < rank(own.outcome)) own.outcome = outcome;
    if (w.text) own.response = own.response ? `${own.response} | ${w.text}` : w.text;
    own.corrected = own.corrected || counted.has(n);
  });
  return out;
}

/** What the card is saved as, for its checkpoint. Before it is finished, a word not yet answered is not saved at all. */
function checkpointOf(targets: AyahTarget[], words: Words, base: Format): CheckpointAnswer | undefined {
  const all = perVocab(targets, words, base);
  if (all.length === 0) return undefined;
  const own = all.find((a) => a.vocabId === targets[0].vocabId);
  const also = all.filter((a) => a !== own).map((a) => ({ vocabId: a.vocabId, outcome: a.outcome, format: a.format, response: a.response }));
  // `viewed` for the card's own word says only that it was not reached: nothing is saved for it (services/study.ts).
  return own ? { outcome: own.outcome, revealed: own.outcome === 'revealed', response: own.response, format: own.format, also } : { outcome: 'viewed', revealed: false, response: null, also };
}

function draftOf(targets: AyahTarget[], words: Words, base: Format, counted: Set<number>): AnswerDraft {
  const all = perVocab(targets, words, base, counted);
  const own = all.find((a) => a.vocabId === targets[0].vocabId) as PerVocab;
  const also: AlsoAnswer[] = all.filter((a) => a !== own).map((a) => ({ vocabId: a.vocabId, outcome: a.outcome, format: a.format, response: a.response, ...(a.corrected && a.outcome === 'correct' ? { manualOverride: true } : {}) }));
  return { outcome: own.outcome, hintCount: 0, revealed: own.outcome === 'revealed', selfRating: 'good', response: own.response, format: own.format, manualOverride: own.corrected && own.outcome === 'correct', also };
}

function Gone({ busy, onSkip, children }: { busy: boolean; onSkip: () => void; children: ReactNode }) {
  return (
    <Notice tone="warn" title="This ayah can no longer be shown">
      {children}
      <Button className="mt-2" busy={busy} onClick={onSkip}>
        Skip this card
      </Button>
    </Notice>
  );
}

const VERDICT: Record<string, string> = { correct: 'Right', incorrect: 'Not right', revealed: 'Shown', missed: 'Not found' };

/** The words asked so far (or, at the end, all of them), each with the course's meaning and how it went. */
function WordList({ example, targets, words, data, counted, onCount, title }: { example: ExampleRow; targets: AyahTarget[]; words: Words; data: StudyData; counted: Set<number>; onCount?: (n: number) => void; title: string }) {
  const rows = targets.map((t, n) => ({ t, n, w: words[n] })).filter((r) => r.w && !r.w.open);
  if (rows.length === 0) return null;
  return (
    <section aria-label={title} className="mt-4">
      <h3 className="text-sm font-semibold">{title}</h3>
      <ul className="mt-1 divide-y divide-line rounded-[var(--radius-control)] border border-line">
        {rows.map(({ t, n, w }) => {
          const v = data.vocabById.get(t.vocabId);
          const others = (t.shared ?? []).map((id) => data.vocabById.get(id)).filter((o): o is VocabRow => !!o);
          const right = counted.has(n) || w.outcome === 'correct';
          const verdict = counted.has(n) ? 'Counted as right' : VERDICT[w.missed ? 'missed' : w.outcome];
          return (
            <li key={n} className="px-3 py-2">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <Arabic size="row">{targetText(example, t)}</Arabic>
                <span className={`text-sm font-semibold ${right ? 'text-emerald-strong' : 'text-danger'}`}>{verdict}</span>
              </div>
              <p className="text-sm">
                {v?.meanings.join(' / ')}
                {others.length > 0 ? <span className="text-ink-soft"> (this spelling is also listed as: {others.map((o) => o.meanings.join(' / ')).join('; ')})</span> : null}
              </p>
              {w.text && !right ? <p className="text-sm text-ink-soft">You gave: {/[؀-ۿ]/.test(w.text) ? <Arabic size="row">{w.text}</Arabic> : `“${w.text}”`}</p> : null}
              {onCount && w.mode === 'ayah-typed' && w.outcome === 'incorrect' && !w.missed && !counted.has(n) ? (
                <button type="button" className={QUIET_LINK} onClick={() => onCount(n)}>
                  My answer meant the same
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** What counts and what does not, said once the card is finished. */
function PracticeNote({ targets }: { targets: AyahTarget[] }) {
  const practice = targets.filter((t) => t.practice).length;
  if (practice === 0) return null;
  return (
    <p className="mt-3 text-xs text-ink-soft">
      {practice === targets.length
        ? 'Nobody has confirmed that these words carry their course meanings in this ayah, so every answer here is practice and moves no schedule.'
        : `For ${practice} of these ${targets.length} words nobody has confirmed that the word carries its course meaning in this ayah. Those answers are practice and move no schedule.`}
    </p>
  );
}

// ---------- Arabic to English: find the studied words and give their meanings ----------

export function AyahMeaningsTask({ item, data, busy, onAnswer, onInteract, checkpoint, onCheckpoint }: TaskProps) {
  const example = item.exampleId ? data.exampleById.get(item.exampleId) : undefined;
  const base = formatOf(item);
  const was = savedUi<Saved>(checkpoint);
  const [words, setWords] = useState<Words>(was.words ?? {});
  const [finished, setFinished] = useState(!!was.finished);
  const [active, setActive] = useState<number | null>(() => {
    const open = Object.entries(was.words ?? {}).find(([, w]) => w.open);
    return open ? Number(open[0]) : null;
  });
  const [choosing, setChoosing] = useState(false);
  const [text, setText] = useState('');
  const [stray, setStray] = useState<string | null>(null);
  const [counted, setCounted] = useState<Set<number>>(new Set());
  const { saving, guard } = useGuard(onCheckpoint);
  const tokens = useMemo(() => (example ? tokensOf(example.arabicText) : []), [example]);
  const targets = useMemo(() => item.ayahCard?.targets ?? [], [item.ayahCard]);

  if (!example || targets.length === 0) {
    return (
      <Gone busy={busy} onSkip={() => onAnswer({ outcome: 'revealed', hintCount: 0, revealed: true, format: 'ayah-chosen' })}>
        It was removed or held back for review after this session was built.
      </Gone>
    );
  }

  const save = (next: Words, show: () => void, done = false) => {
    onInteract();
    const answer = checkpointOf(targets, next, base);
    guard({ exposed: true, ui: { words: next, finished: done }, ...(answer ? { close: answer } : {}), ...(done && answer ? { first: answer } : {}) }, () => {
      setWords(next);
      show();
    });
  };
  const close = () => {
    setActive(null);
    setChoosing(false);
    setText('');
  };
  const settle = (n: number, w: Word) => save({ ...words, [n]: w }, close);
  const tap = (tokenIndex: number) => {
    const n = targetAt(targets, tokens[tokenIndex]);
    onInteract();
    if (n < 0) {
      setStray(tokens[tokenIndex].text);
      close();
      return;
    }
    setStray(null);
    if (words[n] && !words[n].open) return;
    setActive(n);
    setChoosing(false);
    setText('');
  };
  const finish = () => {
    const next: Words = { ...words };
    targets.forEach((_, n) => {
      if (!next[n] || next[n].open) next[n] = next[n]?.open ? { ...next[n], open: false } : { mode: base, text: null, outcome: 'incorrect', missed: true };
    });
    save(next, () => { close(); setStray(null); setFinished(true); }, true);
  };

  const target = active !== null ? targets[active] : null;
  const vocab = target ? data.vocabById.get(target.vocabId) : undefined;
  const accepted = (t: AyahTarget, v: VocabRow): string[] => [
    ...(data.annotations.get(v.id)?.acceptedAnswers ?? []),
    ...sameSpelling(data.vocab, v).flatMap((o) => o.meanings),
    ...(t.shared ?? []).flatMap((id) => data.vocabById.get(id)?.meanings ?? []),
  ];
  const self = base === 'ayah-self' && !choosing;
  const peeked = active !== null && !!words[active]?.open;

  return (
    <div>
      <p className="text-center text-sm font-medium text-ink-soft">
        {finished ? 'Every word of this ayah that you have studied is marked.' : 'Tap each word you have studied and give its meaning. When you have found them all, say so.'}
      </p>
      <div className="mt-3 rounded-[var(--radius-card)] border border-line bg-surface px-2 py-3">
        <Arabic as="p" size="ayah" className="text-center">
          {tokens.map((t, i) => {
            const gapAfter = i < tokens.length - 1 ? ' ' : '';
            if (!t.word) return <span key={i}>{t.text}{gapAfter}</span>;
            const n = targetAt(targets, t);
            const w = n >= 0 ? words[n] : undefined;
            const state = !w || w.open ? undefined : w.missed ? 'missed' : counted.has(n) || w.outcome === 'correct' ? 'right' : 'wrong';
            return (
              <span key={i}>
                <button type="button" className="ayah-token" data-at={t.start} data-state={state} disabled={finished || saving || !!state} aria-pressed={n >= 0 && n === active} onClick={() => tap(i)}>
                  {t.text}
                </button>
                {gapAfter}
              </span>
            );
          })}
        </Arabic>
        {/* The card asks what the words mean, so the verse waits until they have all been given or shown. */}
        {finished ? <VerseUnder data={data} example={example} /> : null}
        <AyahSource example={example} />
      </div>

      {stray && !finished ? (
        <p className="mt-3 text-center text-sm text-ink-soft" role="status">
          <Arabic size="row">{stray}</Arabic> is not one of your words yet.
        </p>
      ) : null}

      {target && vocab && !finished ? (
        <div className="mt-4 rounded-[var(--radius-control)] border border-line p-3">
          <p className="text-sm font-medium">
            What does <Arabic size="row">{targetText(example, target)}</Arabic> mean?
          </p>
          {choosing ? (
            <fieldset className="mt-2" disabled={saving}>
              <legend className="sr-only">Possible meanings</legend>
              <div className="grid gap-2">
                {(target.meanings ?? []).map((id) => (
                  <button key={id} type="button" className="flex min-h-12 items-center rounded-[var(--radius-control)] border border-line bg-surface px-4 py-2 text-left hover:border-ink-soft" onClick={() => settle(active as number, { mode: 'ayah-chosen', text: data.vocabById.get(id)?.meanings.join(' / ') ?? id, outcome: id === target.vocabId ? 'correct' : 'incorrect' })}>
                    {data.vocabById.get(id)?.meanings.join(' / ')}
                  </button>
                ))}
              </div>
            </fieldset>
          ) : self ? (
            peeked ? (
              <div aria-live="polite">
                <p className="mt-2 text-lg font-semibold">{vocab.meanings.join(' / ')}</p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <Button disabled={saving} onClick={() => settle(active as number, { mode: 'ayah-self', text: null, outcome: 'incorrect' })}>
                    Missed it
                  </Button>
                  <Button variant="primary" disabled={saving} onClick={() => settle(active as number, { mode: 'ayah-self', text: null, outcome: 'correct' })}>
                    Knew it
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <p className="mt-1 text-sm text-ink-soft">Say it to yourself, then look.</p>
                {/* Until it is marked, a meaning that has been looked at is saved as shown. */}
                <Button className="mt-2 w-full" variant="primary" disabled={saving} onClick={() => save({ ...words, [active as number]: { mode: 'ayah-self', text: null, outcome: 'revealed', open: true } }, () => undefined)}>
                  Show the meaning
                </Button>
              </>
            )
          ) : (
            <form
              className="mt-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!text.trim()) return;
                settle(active as number, { mode: 'ayah-typed', text: text.trim(), outcome: gradeTyped(text, vocab.meanings, accepted(target, vocab)).matched ? 'correct' : 'incorrect' });
              }}
            >
              <label htmlFor="ayah-meaning" className="sr-only">
                Meaning in English
              </label>
              <div className="flex gap-2">
                <input id="ayah-meaning" autoFocus className={inputClass} value={text} onChange={(e) => { setText(e.target.value); onInteract(); }} autoComplete="off" autoCapitalize="none" spellCheck={false} enterKeyHint="done" />
                <Button type="submit" variant="primary" disabled={!text.trim() || saving}>
                  Check
                </Button>
              </div>
            </form>
          )}
          {!peeked ? (
            <div className="mt-1 flex flex-wrap items-center justify-between gap-x-6">
              {choosing ? (
                <button type="button" className={QUIET_LINK} disabled={saving} onClick={() => setChoosing(false)}>
                  {base === 'ayah-self' ? 'Say it instead' : 'Type it instead'}
                </button>
              ) : (target.meanings?.length ?? 0) > 1 ? (
                <button type="button" className={QUIET_LINK} disabled={saving} onClick={() => setChoosing(true)}>
                  Choose instead
                </button>
              ) : null}
              <button type="button" className={QUIET_LINK} disabled={saving} onClick={() => settle(active as number, { mode: choosing ? 'ayah-chosen' : base, text: null, outcome: 'revealed' })}>
                I don&rsquo;t know
              </button>
            </div>
          ) : null}
          {choosing ? <p className="text-xs text-ink-soft">A meaning chosen from a list is practice: it moves no schedule.</p> : null}
        </div>
      ) : null}

      <div aria-live="polite">
        <WordList example={example} targets={targets} words={words} data={data} counted={counted} onCount={finished ? (n) => setCounted(new Set([...counted, n])) : undefined} title={finished ? 'Your words in this ayah' : 'Answered so far'} />
      </div>

      {finished ? (
        <>
          <PracticeNote targets={targets} />
          <Button className="mt-4 w-full" variant="primary" busy={busy} onClick={() => onAnswer(draftOf(targets, words, base, counted))}>
            Continue
          </Button>
        </>
      ) : (
        <Button className="mt-4 w-full" variant={active === null ? 'primary' : 'secondary'} disabled={saving || peeked} onClick={finish}>
          I have found them all
        </Button>
      )}
    </div>
  );
}

// ---------- English to Arabic: the verse, and the ayah with the studied words left out ----------

/** Letter tiles or the keyboard for one word. Gives back what was written; checks nothing itself. */
function Writer({ target, seed, tiles, disabled, onWrite }: { target: string; seed: string; tiles: boolean; disabled: boolean; onWrite: (text: string) => void }) {
  const [text, setText] = useState('');
  const [used, setUsed] = useState<number[]>([]);
  const letters = useMemo(() => {
    const own = lettersOf(target);
    return shuffled([...own, ...decoyLetters(target, own.length > 5 ? 3 : 2, hashString(seed))], `${seed}:tiles`);
  }, [target, seed]);
  if (!tiles) {
    return (
      <form
        className="mt-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) onWrite(text.trim());
        }}
      >
        <label htmlFor="ayah-arabic" className="sr-only">
          The Arabic word
        </label>
        <div className="flex gap-2">
          <input id="ayah-arabic" autoFocus lang="ar" dir="rtl" className={`${inputClass} arabic text-2xl`} value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" autoCorrect="off" spellCheck={false} />
          <Button type="submit" variant="primary" disabled={!text.trim() || disabled}>
            Check
          </Button>
        </div>
      </form>
    );
  }
  const built = used.map((i) => letters[i]).join('');
  return (
    <>
      <div className="mt-2 flex min-h-14 items-center justify-center rounded-[var(--radius-control)] border border-line bg-surface px-3" role="status" aria-label="Your word so far">
        <Arabic size="word">{built || ' '}</Arabic>
      </div>
      <div className="mt-2 flex flex-wrap justify-center gap-2" dir="rtl">
        {letters.map((l, i) => (
          <button key={i} type="button" disabled={used.includes(i)} onClick={() => setUsed((u) => [...u, i])} aria-label={`Letter ${l}`} className="flex h-12 w-12 items-center justify-center rounded-[var(--radius-control)] border border-line bg-surface disabled:opacity-30">
            <Arabic size="row">{l}</Arabic>
          </button>
        ))}
      </div>
      <div className="mt-2 grid grid-cols-3 gap-2">
        <Button onClick={() => setUsed((u) => u.slice(0, -1))} disabled={used.length === 0}>
          Undo
        </Button>
        <Button onClick={() => setUsed([])} disabled={used.length === 0}>
          Clear
        </Button>
        <Button variant="primary" onClick={() => onWrite(built)} disabled={used.length === 0 || disabled}>
          Check
        </Button>
      </div>
    </>
  );
}

export function AyahFillTask({ item, data, busy, onAnswer, onInteract, checkpoint, onCheckpoint }: TaskProps) {
  const example = item.exampleId ? data.exampleById.get(item.exampleId) : undefined;
  const base = formatOf(item);
  const was = savedUi<Saved>(checkpoint);
  const targets = useMemo(() => item.ayahCard?.targets ?? [], [item.ayahCard]);
  const [words, setWords] = useState<Words>(was.words ?? {});
  const [finished, setFinished] = useState(!!was.finished);
  const firstOpen = (w: Words) => {
    const n = targets.findIndex((_, i) => !w[i]);
    return n < 0 ? null : n;
  };
  const [active, setActive] = useState<number | null>(() => firstOpen(was.words ?? {}));
  const [choosing, setChoosing] = useState(false);
  const { saving, guard } = useGuard(onCheckpoint);
  const tokens = useMemo(() => (example ? tokensOf(example.arabicText) : []), [example]);
  const translation = data.translation;
  const verseId = example ? quranExampleId(example) : '';

  if (!example || targets.length === 0 || !translation || !translation.byAyah.has(verseId.slice('quran:'.length))) {
    return (
      <Gone busy={busy} onSkip={() => onAnswer({ outcome: 'revealed', hintCount: 0, revealed: true, format: 'ayah-fill-chosen' })}>
        The translation it is read from is not in this copy of the app.
      </Gone>
    );
  }

  const save = (next: Words) => {
    onInteract();
    const done = targets.every((_, n) => !!next[n]);
    const answer = checkpointOf(targets, next, base);
    guard({ exposed: true, ui: { words: next, finished: done }, ...(answer ? { close: answer } : {}), ...(done && answer ? { first: answer } : {}) }, () => {
      setWords(next);
      setChoosing(false);
      setActive(done ? null : firstOpen(next));
      if (done) setFinished(true);
    });
  };
  const target = active !== null ? targets[active] : null;
  const vocab = target ? data.vocabById.get(target.vocabId) : undefined;
  const right = target ? targetText(example, target) : '';
  // A phrase is chosen, not spelled out letter by letter.
  const written = base === 'ayah-fill' && !choosing && !right.includes(' ');
  const write = (built: string) => {
    if (active === null || !vocab) return;
    const v = compareWritten(built, right);
    // The word as the course lists it is the right word too: in the ayah it may carry an ending or a joined-on particle.
    const ok = v === 'exact' || v === 'letters' || sameLetters(built, vocab.arabic);
    save({ ...words, [active]: { mode: 'ayah-fill', text: built, outcome: ok ? 'correct' : 'incorrect' } });
  };
  const showRest = () => {
    const next: Words = { ...words };
    targets.forEach((_, n) => {
      if (!next[n]) next[n] = { mode: base, text: null, outcome: 'revealed' };
    });
    save(next);
  };
  const seen = new Set<number>();

  return (
    <div>
      <p className="text-center text-sm font-medium text-ink-soft">{finished ? 'The ayah is shown whole, exactly as in the text.' : 'Read the English. Fill in each word of the ayah that is left out. Marks are not needed.'}</p>
      <div className="mt-3 rounded-[var(--radius-card)] border border-line bg-surface px-3 py-3">
        <VerseText translation={translation} exampleId={verseId} span={null} credit={false} />
      </div>
      <div className="mt-3 rounded-[var(--radius-card)] border border-line bg-surface px-2 py-3">
        <Arabic as="p" size="ayah" className="text-center">
          {tokens.map((t, i) => {
            const gapAfter = i < tokens.length - 1 ? ' ' : '';
            const n = t.word ? targetAt(targets, t) : -1;
            if (n < 0) return <span key={i}>{t.text}{gapAfter}</span>;
            const w = words[n];
            if (w) {
              return (
                <span key={i}>
                  <span className="ayah-token" data-state={w.outcome === 'correct' ? 'right' : w.outcome === 'revealed' ? 'missed' : 'wrong'}>{t.text}</span>
                  {gapAfter}
                </span>
              );
            }
            // A phrase is one gap, drawn where its first word stands.
            if (seen.has(n)) return null;
            seen.add(n);
            return (
              <span key={i}>
                <button type="button" className="ayah-blank" data-at={t.start} aria-label={`Missing word ${n + 1} of ${targets.length}`} aria-pressed={n === active} disabled={saving} onClick={() => { onInteract(); setActive(n); setChoosing(false); }} />
                {gapAfter}
              </span>
            );
          })}
        </Arabic>
        <AyahSource example={example} />
      </div>

      {target && vocab && !finished ? (
        <div className="mt-4 rounded-[var(--radius-control)] border border-line p-3" key={active}>
          <p className="text-sm font-medium">
            Missing word {(active as number) + 1} of {targets.length}
          </p>
          {written ? (
            <Writer target={right} seed={`${item.key}:${active}`} tiles={data.settings.arabicInput !== 'keyboard'} disabled={saving} onWrite={write} />
          ) : (
            <fieldset className="mt-2" disabled={saving}>
              <legend className="sr-only">Possible words</legend>
              <div className="grid grid-cols-2 gap-2">
                {(target.forms ?? []).map((f, i) => (
                  <button key={i} type="button" className="flex min-h-12 items-center justify-center rounded-[var(--radius-control)] border border-line bg-surface px-3 py-2 hover:border-ink-soft" onClick={() => save({ ...words, [active as number]: { mode: 'ayah-fill-chosen', text: f, outcome: sameLetters(f, right) ? 'correct' : 'incorrect' } })}>
                    <Arabic size="row">{f}</Arabic>
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          <div className="mt-1 flex flex-wrap items-center justify-between gap-x-6">
            {base === 'ayah-fill' && !right.includes(' ') && (target.forms?.length ?? 0) > 1 ? (
              <button type="button" className={QUIET_LINK} disabled={saving} onClick={() => setChoosing(!choosing)}>
                {choosing ? 'Write it instead' : 'Choose instead'}
              </button>
            ) : null}
            <button type="button" className={QUIET_LINK} disabled={saving} onClick={() => save({ ...words, [active as number]: { mode: written ? 'ayah-fill' : 'ayah-fill-chosen', text: null, outcome: 'revealed' } })}>
              Show me
            </button>
          </div>
          {!written ? <p className="text-xs text-ink-soft">A word chosen from a list is practice: it moves no schedule.</p> : null}
        </div>
      ) : null}

      <div aria-live="polite">
        <WordList example={example} targets={targets} words={words} data={data} counted={new Set()} title={finished ? 'The words that were left out' : 'Filled in so far'} />
      </div>

      {finished ? (
        <>
          <PracticeNote targets={targets} />
          <Button className="mt-4 w-full" variant="primary" busy={busy} onClick={() => onAnswer(draftOf(targets, words, base, new Set()))}>
            Continue
          </Button>
        </>
      ) : (
        <Button className="mt-4 w-full" disabled={saving} onClick={showRest}>
          Show the rest
        </Button>
      )}
    </div>
  );
}

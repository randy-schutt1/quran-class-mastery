'use client';

import { Pause, Play } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { WordArabic } from '@/components/arabic';
import { Button, Notice, Panel, Segmented } from '@/components/ui';
import { GAME, rushDeck, rushWords, type RushCard, type RushWay } from '@/domain/games';
import { comboOf, XP } from '@/domain/xp';
import { markOnScreen } from '@/lib/on-screen';
import { newRoundId, saveGameAnswers } from '@/services/games';
import { logError } from '@/services/logs';
import { describeStorageError } from '@/storage/db';
import type { StudyData } from '../data';
import { courseOf } from '../session-start';
import { formatClock, useCountdown } from './clock';

const WAYS: { value: RushWay; label: string; hint: string }[] = [
  { value: 'both', label: 'Both ways', hint: 'Turn and turn about' },
  { value: 'meaning', label: 'Arabic to meaning', hint: 'Choose the meaning' },
  { value: 'arabic', label: 'Meaning to Arabic', hint: 'Choose the Arabic' },
];

const choiceClass = (state: 'idle' | 'right' | 'wrong') =>
  `flex min-h-12 w-full items-center justify-center gap-2 rounded-[var(--radius-control)] border px-3 py-2 text-center ${
    state === 'right' ? 'border-emerald bg-emerald-wash font-semibold' : state === 'wrong' ? 'border-danger bg-danger-wash' : 'border-line bg-surface hover:border-ink-soft'
  }`;

interface Tally {
  score: number;
  answers: number;
  right: number;
  run: number;
  bestRun: number;
}

const NO_TALLY: Tally = { score: 0, answers: 0, right: 0, run: 0, bestRun: 0 };

type Phase = 'ready' | 'playing' | 'over';

interface Round {
  id: string;
  deck: RushCard[];
}

/** Word Rush: a minute of words, each answered by choosing. Every answer is saved before its result is shown. */
export function WordRush({ data, best, onLeave }: { data: StudyData; best: number; onLeave: () => void }) {
  const [way, setWay] = useState<RushWay>('both');
  const [phase, setPhase] = useState<Phase>('ready');
  const [round, setRound] = useState<Round | null>(null);
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [tally, setTally] = useState<Tally>(NO_TALLY);
  const [paused, setPaused] = useState(false);
  const [saving, setSaving] = useState(false);
  // The best before this round: the live figure already counts the round under way.
  const [bestBefore, setBestBefore] = useState(best);
  const [error, setError] = useState<string | null>(null);
  const shownAt = useRef(new Date());
  const next = useRef<number | null>(null);

  const words = rushWords({ course: courseOf(data), met: data.met, schedules: data.schedules, openSession: data.openSession, now: new Date(), tz: data.profile.timezone });
  const enough = words.ids.length >= GAME.rush.minWords;

  const end = useCallback(() => {
    if (next.current !== null) window.clearTimeout(next.current);
    next.current = null;
    setPicked(null);
    setPhase('over');
  }, []);
  const clock = useCountdown(phase === 'playing' && !paused && !error, end);

  // While a round is under way, nothing reloads the page and nothing from other devices is applied under it.
  useEffect(() => {
    if (phase !== 'playing') return;
    markOnScreen('game', true);
    return () => markOnScreen('game', false);
  }, [phase]);
  // A round pauses itself when the app goes to the background.
  useEffect(() => {
    if (phase !== 'playing') return;
    const onVis = () => {
      if (document.visibilityState === 'hidden') setPaused(true);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [phase]);
  useEffect(() => () => {
    if (next.current !== null) window.clearTimeout(next.current);
  }, []);

  const start = () => {
    const id = newRoundId();
    setBestBefore(best);
    setRound({ id, deck: rushDeck(courseOf(data), words.ids, way, id) });
    setIndex(0);
    setPicked(null);
    setTally(NO_TALLY);
    setPaused(false);
    setError(null);
    clock.reset(GAME.rush.seconds * 1000);
    shownAt.current = new Date();
    setPhase('playing');
  };

  const card = round && index < round.deck.length ? round.deck[index] : null;

  const choose = async (choice: string) => {
    if (!round || !card || picked !== null || saving || phase !== 'playing') return;
    const right = choice === card.vocabId;
    const now = new Date();
    setSaving(true);
    try {
      await saveGameAnswers([{ roundId: round.id, n: index, format: card.format, vocabId: card.vocabId, outcome: right ? 'correct' : 'incorrect', response: choice, again: card.again, startedAt: shownAt.current, happenedAt: now, activeMs: now.getTime() - shownAt.current.getTime() }]);
    } catch (err) {
      void logError('game.rush', err);
      setError(`${describeStorageError(err)} The answer was not saved; the round is paused.`);
      setSaving(false);
      return;
    }
    setSaving(false);
    setTally((t) => {
      const run = right ? t.run + 1 : 0;
      return { score: t.score + (right ? XP.game.rushRight * comboOf(run) : 0), answers: t.answers + 1, right: t.right + (right ? 1 : 0), run, bestRun: Math.max(t.bestRun, run) };
    });
    setPicked(choice);
    next.current = window.setTimeout(() => {
      next.current = null;
      // A deck far longer than a minute needs; should it ever run out, the round is over.
      if (index + 1 >= round.deck.length) return end();
      setPicked(null);
      setIndex(index + 1);
      shownAt.current = new Date();
    }, right ? GAME.rush.rightMs : GAME.rush.wrongMs);
  };

  if (phase === 'ready') {
    return (
      <Panel aria-labelledby="rush-title">
        <h2 id="rush-title" className="text-lg font-semibold">Word Rush</h2>
        <p className="mt-1 text-sm text-ink-soft">
          One minute. Each word is answered by choosing; {XP.game.rushRight} points a word, twice that after {XP.game.comboX2After} right in a row and three times after {XP.game.comboX3After}. A miss starts the run again.
        </p>
        {enough ? (
          <>
            <div className="mt-3">
              <Segmented legend="Which way" value={way} onChange={setWay} options={WAYS} columns={1} />
            </div>
            <p className="mt-3 text-sm">
              {words.ids.length} of your words are in play.
              {words.heldBack > 0 ? ` ${words.heldBack} more ${words.heldBack === 1 ? 'is' : 'are'} due for review today and ${words.heldBack === 1 ? 'is' : 'are'} kept out, so the game does not answer ${words.heldBack === 1 ? 'it' : 'them'} for you.` : ''}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="primary" onClick={start}>Start</Button>
              <Button onClick={onLeave}>Back to games</Button>
            </div>
          </>
        ) : (
          <>
            <p className="mt-3 text-sm">
              Word Rush needs at least {GAME.rush.minWords} words you have met that are not due for review today; {words.ids.length} {words.ids.length === 1 ? 'is' : 'are'} ready now.
              {words.heldBack > 0 ? ` ${words.heldBack} more are due today: today’s session comes first.` : ' Meet more words on the Path.'}
            </p>
            <Button className="mt-3" onClick={onLeave}>Back to games</Button>
          </>
        )}
      </Panel>
    );
  }

  if (phase === 'over') {
    const newBest = tally.score > bestBefore && tally.answers > 0;
    return (
      <Panel aria-labelledby="rush-over">
        <h2 id="rush-over" className="text-xl font-bold">Time!</h2>
        <p className="mt-2 text-3xl font-bold tabular-nums">{tally.score} points</p>
        {newBest ? <p className="mt-1 font-semibold text-gold">A new best for Word Rush.</p> : bestBefore > 0 ? <p className="mt-1 text-sm text-ink-soft">Your best is {bestBefore}.</p> : null}
        <p className="mt-2 text-sm">
          {tally.right} of {tally.answers} right; longest run {tally.bestRun}.
        </p>
        <p className="mt-1 text-sm text-ink-soft">Every answer is saved and counts as study time. None of them changes when a word comes up for review. The games earn at most {XP.game.dailyCap} points a day.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="primary" onClick={start} disabled={!enough}>Play again</Button>
          <Button onClick={onLeave}>Back to games</Button>
        </div>
      </Panel>
    );
  }

  const combo = comboOf(tally.run + 1);
  const choices = card ? card.choices.map((id) => data.vocabById.get(id)).filter((v): v is NonNullable<typeof v> => !!v) : [];
  const target = card ? data.vocabById.get(card.vocabId) : undefined;
  return (
    <Panel aria-labelledby="rush-live">
      <h2 id="rush-live" className="sr-only">Word Rush</h2>
      <div className="flex items-center justify-between gap-3">
        <p role="timer" aria-live="off" aria-label="Time left" className="text-2xl font-bold tabular-nums">{formatClock(clock.left)}</p>
        <p className="text-right text-sm">
          <span className="block text-lg font-bold tabular-nums">{tally.score}</span>
          <span className="text-ink-soft">points{tally.run > 0 ? `, ${tally.run} in a row` : ''}</span>
        </p>
      </div>
      {combo > 1 && !paused ? (
        <p className="mt-1 text-center text-sm font-semibold text-gold" aria-live="polite">
          ×{combo} for the next right answer
        </p>
      ) : null}
      {error ? (
        <Notice tone="error" className="mt-3" title="Could not save" action={<Button onClick={onLeave}>Back to games</Button>}>
          {error}
        </Notice>
      ) : paused ? (
        <div className="mt-6 text-center">
          <p className="text-lg font-semibold">Paused</p>
          <p className="text-sm text-ink-soft">The clock is stopped and the word is hidden.</p>
          <Button className="mt-3" variant="primary" onClick={() => { shownAt.current = new Date(); setPaused(false); }}>
            <Play aria-hidden className="h-4 w-4" /> Resume
          </Button>
        </div>
      ) : card && target ? (
        <div className="mt-4">
          {card.format === 'game-meaning' ? (
            <div className="text-center">
              <p className="text-sm text-ink-soft">What does it mean?</p>
              <WordArabic text={target.arabic} size="prompt" className="mt-1 block" />
            </div>
          ) : (
            <div className="text-center">
              <p className="text-sm text-ink-soft">Which is the Arabic?</p>
              <p className="mt-1 text-xl font-semibold" data-rush-prompt>
                {target.meanings.join(' / ')}
              </p>
            </div>
          )}
          <div role="group" aria-label={card.format === 'game-meaning' ? 'Possible meanings' : 'Possible words'} className="mt-4 grid gap-2">
            {choices.map((v) => {
              const state = picked === null ? 'idle' : v.id === card.vocabId ? 'right' : v.id === picked ? 'wrong' : 'idle';
              return (
                <button key={v.id} type="button" className={choiceClass(state)} disabled={picked !== null || saving} onClick={() => void choose(v.id)}>
                  {card.format === 'game-meaning' ? <span>{v.meanings.join(' / ')}</span> : <WordArabic text={v.arabic} size="row" />}
                </button>
              );
            })}
          </div>
          <p className="sr-only" aria-live="polite">{picked === null ? '' : picked === card.vocabId ? 'Right' : 'Not this one; the right answer is marked'}</p>
        </div>
      ) : null}
      {!error && !paused ? (
        <div className="mt-4 flex justify-end">
          <Button onClick={() => setPaused(true)}>
            <Pause aria-hidden className="h-4 w-4" /> Pause
          </Button>
        </div>
      ) : null}
    </Panel>
  );
}

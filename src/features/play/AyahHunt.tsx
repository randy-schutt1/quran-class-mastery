'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Arabic, AyahSource } from '@/components/arabic';
import { Button, Notice, Panel } from '@/components/ui';
import { GAME, huntAyahs, huntSeconds } from '@/domain/games';
import { targetAt, tokensOf, type Candidate } from '@/domain/translate';
import { XP } from '@/domain/xp';
import { markOnScreen } from '@/lib/on-screen';
import { newRoundId, saveGameAnswers, type GameAnswerInput } from '@/services/games';
import { logError } from '@/services/logs';
import { describeStorageError } from '@/storage/db';
import type { StudyData } from '../data';
import { translatorOf } from '../session-start';
import { formatClock, useCountdown } from './clock';

type Phase = 'ready' | 'playing' | 'between' | 'over';

interface Round {
  id: string;
  ayahs: Candidate[];
}

/**
 * Ayah Hunt: an ayah, and every word in it that the learner has studied to be
 * tapped before the time runs out. A tap on any other word costs time and
 * saves nothing. Found words are saved as they are tapped; the ones not found
 * are saved as missed when the ayah ends. Nothing here moves a schedule.
 */
export function AyahHunt({ data, best, onLeave }: { data: StudyData; best: number; onLeave: () => void }) {
  const [phase, setPhase] = useState<Phase>('ready');
  const [round, setRound] = useState<Round | null>(null);
  const [at, setAt] = useState(0);
  const [found, setFound] = useState<Set<number>>(new Set());
  const [missed, setMissed] = useState<Set<number>>(new Set());
  const [stray, setStray] = useState<string | null>(null);
  const [score, setScore] = useState(0);
  const [tally, setTally] = useState({ found: 0, words: 0, whole: 0 });
  const [saving, setSaving] = useState(false);
  // The best before this round: the live figure already counts the round under way.
  const [bestBefore, setBestBefore] = useState(best);
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const n = useRef(0);
  const shownAt = useRef(new Date());

  // The ayahs to choose from are read only between rounds: the whole text is gone through.
  const idle = phase === 'ready' || phase === 'over';
  const pool = useMemo(() => (idle ? translatorOf(data, 'hunt:pool').candidates() : []), [data, idle]);
  const candidate = round ? round.ayahs[at] : null;
  const tokens = useMemo(() => (candidate ? tokensOf(candidate.example.arabicText) : []), [candidate]);
  const targets = useMemo(() => candidate?.targets ?? [], [candidate]);

  const save = async (answers: Omit<GameAnswerInput, 'roundId' | 'n' | 'format' | 'again' | 'response'>[]): Promise<boolean> => {
    if (!round) return false;
    const inputs = answers.map((a) => ({ ...a, roundId: round.id, n: n.current++, format: 'game-find' as const, again: false, response: null }));
    setSaving(true);
    try {
      await saveGameAnswers(inputs);
      return true;
    } catch (err) {
      n.current -= inputs.length;
      void logError('game.hunt', err);
      setError(`${describeStorageError(err)} Nothing more was saved; the round is stopped.`);
      return false;
    } finally {
      setSaving(false);
    }
  };

  // What has been found in the ayah on screen, read by the clock when it runs out.
  const foundRef = useRef<Set<number>>(new Set());
  const ending = useRef(false);

  const endAyah = useCallback(async () => {
    if (!round || !candidate || ending.current) return;
    ending.current = true;
    const left = targets.map((_, i) => i).filter((i) => !foundRef.current.has(i));
    const when = new Date();
    const ok = left.length === 0 || (await save(left.map((i) => ({ vocabId: targets[i].vocabId, outcome: 'incorrect' as const, exampleId: candidate.example.id, runSize: targets.length, startedAt: shownAt.current, happenedAt: when, activeMs: 0 }))));
    ending.current = false;
    if (!ok) return;
    setMissed(new Set(left));
    setStray(null);
    setTally((t) => ({ found: t.found + targets.length - left.length, words: t.words + targets.length, whole: t.whole + (left.length === 0 ? 1 : 0) }));
    setPhase('between');
    // save is a plain function over the round on screen; the round and ayah are its inputs here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round, candidate, targets]);

  const clock = useCountdown(phase === 'playing' && !paused && !error, () => void endAyah());

  // The clock stops when the app goes to the background.
  useEffect(() => {
    if (phase !== 'playing') return;
    const onVis = () => {
      if (document.visibilityState === 'hidden') setPaused(true);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [phase]);

  useEffect(() => {
    if (phase !== 'playing' && phase !== 'between') return;
    markOnScreen('game', true);
    return () => markOnScreen('game', false);
  }, [phase]);

  const show = (r: Round, i: number) => {
    foundRef.current = new Set();
    setFound(new Set());
    setMissed(new Set());
    setStray(null);
    setPaused(false);
    setAt(i);
    clock.reset(huntSeconds(r.ayahs[i].words) * 1000);
    shownAt.current = new Date();
    setPhase('playing');
  };

  const start = () => {
    const id = newRoundId();
    setBestBefore(best);
    const r = { id, ayahs: huntAyahs(pool, id) };
    if (r.ayahs.length === 0) return;
    n.current = 0;
    setRound(r);
    setScore(0);
    setTally({ found: 0, words: 0, whole: 0 });
    setError(null);
    show(r, 0);
  };

  const tap = async (tokenIndex: number) => {
    if (phase !== 'playing' || !candidate || saving) return;
    const i = targetAt(targets, tokens[tokenIndex]);
    if (i < 0) {
      setStray(tokens[tokenIndex].text);
      clock.take(GAME.hunt.strayPenaltySec * 1000);
      return;
    }
    if (foundRef.current.has(i)) return;
    setStray(null);
    const now = new Date();
    const ok = await save([{ vocabId: targets[i].vocabId, outcome: 'correct', exampleId: candidate.example.id, runSize: targets.length, startedAt: shownAt.current, happenedAt: now, activeMs: now.getTime() - shownAt.current.getTime() }]);
    if (!ok) return;
    shownAt.current = now;
    const next = new Set(foundRef.current).add(i);
    foundRef.current = next;
    setFound(next);
    const whole = next.size === targets.length;
    setScore((s) => s + XP.game.huntFound + (whole && targets.length >= 2 ? XP.game.huntAllBonus : 0));
    if (whole) void endAyah();
  };

  if (phase === 'ready') {
    return (
      <Panel aria-labelledby="hunt-title">
        <h2 id="hunt-title" className="text-lg font-semibold">Ayah Hunt</h2>
        <p className="mt-1 text-sm text-ink-soft">
          {GAME.hunt.ayahs} ayahs. Tap every word you have studied before the time runs out: {XP.game.huntFound} points a word, {XP.game.huntAllBonus} more for finding all of them in an ayah. A tap on any other word costs {GAME.hunt.strayPenaltySec} seconds.
        </p>
        {pool.length === 0 ? (
          <p className="mt-3 text-sm">No ayah of a usable length holds a word you have met yet. Meet more words on the Path and ayahs open up.</p>
        ) : (
          <p className="mt-3 text-sm">{pool.length.toLocaleString()} ayahs hold at least one of your words.</p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="primary" onClick={start} disabled={pool.length === 0}>Start</Button>
          <Button onClick={onLeave}>Back to games</Button>
        </div>
      </Panel>
    );
  }

  if (phase === 'over' || !round || !candidate) {
    const newBest = score > bestBefore && tally.words > 0;
    return (
      <Panel aria-labelledby="hunt-over">
        <h2 id="hunt-over" className="text-xl font-bold">Round over</h2>
        <p className="mt-2 text-3xl font-bold tabular-nums">{score} points</p>
        {newBest ? <p className="mt-1 font-semibold text-gold">A new best for Ayah Hunt.</p> : bestBefore > 0 ? <p className="mt-1 text-sm text-ink-soft">Your best is {bestBefore}.</p> : null}
        <p className="mt-2 text-sm">
          {tally.found} of {tally.words} of your words found; every one of them in {tally.whole} of {round?.ayahs.length ?? 0} ayahs.
        </p>
        <p className="mt-1 text-sm text-ink-soft">Every word found or missed is saved and counts as study time. None of them changes when a word comes up for review. The games earn at most {XP.game.dailyCap} points a day.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="primary" onClick={start} disabled={pool.length === 0}>Play again</Button>
          <Button onClick={onLeave}>Back to games</Button>
        </div>
      </Panel>
    );
  }

  const between = phase === 'between';
  const last = at + 1 >= round.ayahs.length;
  return (
    <Panel aria-labelledby="hunt-live">
      <h2 id="hunt-live" className="sr-only">Ayah Hunt</h2>
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-ink-soft">
          Ayah {at + 1} of {round.ayahs.length}
          {!between ? (
            <span role="timer" aria-live="off" aria-label="Time left" className="mt-0.5 block text-2xl font-bold tabular-nums text-ink">
              {formatClock(clock.left)}
            </span>
          ) : null}
        </p>
        <p className="text-right text-sm">
          <span className="block text-lg font-bold tabular-nums">{score}</span>
          <span className="text-ink-soft">points</span>
        </p>
      </div>
      {error ? (
        <Notice tone="error" className="mt-3" title="Could not save" action={<Button onClick={onLeave}>Back to games</Button>}>
          {error}
        </Notice>
      ) : paused ? (
        <div className="mt-6 text-center">
          <p className="text-lg font-semibold">Paused</p>
          <p className="text-sm text-ink-soft">The clock stopped while the app was in the background, and the ayah is hidden.</p>
          <Button className="mt-3" variant="primary" onClick={() => setPaused(false)}>Resume</Button>
        </div>
      ) : (
        <>
          <p className="mt-3 text-center text-sm font-medium text-ink-soft">{between ? (missed.size === 0 ? 'You found every one.' : `Found ${found.size} of ${targets.length}. The ones missed are marked.`) : 'Tap every word you have studied.'}</p>
          <div className="mt-2 rounded-[var(--radius-card)] border border-line bg-surface px-2 py-3">
            <Arabic as="p" size="ayah" className="text-center">
              {tokens.map((t, i) => {
                const gapAfter = i < tokens.length - 1 ? ' ' : '';
                if (!t.word) return <span key={i}>{t.text}{gapAfter}</span>;
                const k = targetAt(targets, t);
                const state = k >= 0 && found.has(k) ? 'right' : k >= 0 && missed.has(k) ? 'missed' : undefined;
                return (
                  <span key={i}>
                    <button type="button" className="ayah-token" data-at={t.start} data-state={state} disabled={between || saving || !!state} onClick={() => void tap(i)}>
                      {t.text}
                    </button>
                    {gapAfter}
                  </span>
                );
              })}
            </Arabic>
            <AyahSource example={candidate.example} />
          </div>
          {stray && !between ? (
            <p className="mt-3 text-center text-sm text-ink-soft" role="status">
              <Arabic size="row">{stray}</Arabic> is not one of your words yet. {GAME.hunt.strayPenaltySec} seconds off.
            </p>
          ) : null}
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            {between ? (
              <Button variant="primary" onClick={() => (last ? setPhase('over') : show(round, at + 1))}>
                {last ? 'See your score' : 'Next ayah'}
              </Button>
            ) : (
              <>
                <Button onClick={() => setPaused(true)}>Pause</Button>
                <Button variant="primary" busy={saving} onClick={() => void endAyah()}>
                  I have found them all
                </Button>
              </>
            )}
          </div>
        </>
      )}
    </Panel>
  );
}

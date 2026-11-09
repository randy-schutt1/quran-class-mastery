'use client';

import { useMemo, useState } from 'react';
import { Button, EmptyState, LinkButton, Loading, Notice, PageTitle, Panel } from '@/components/ui';
import { gameRounds, personalBests, totalXp, type GameKind } from '@/domain/xp';
import { formatDateShort } from '@/lib/time';
import { QuranCredit } from '../ayahs/QuranAyahs';
import { useEvents, useStudyData } from '../data';
import { AyahHunt } from './AyahHunt';
import { LevelBar } from './LevelBar';
import { WordRush } from './WordRush';

const NAME: Record<GameKind, string> = { rush: 'Word Rush', hunt: 'Ayah Hunt' };

/** The games: points and a reason to come back, with words already met. Nothing here moves a schedule. */
export function PlayScreen() {
  const { data } = useStudyData();
  const events = useEvents();
  const [game, setGame] = useState<GameKind | null>(null);

  const rounds = useMemo(() => (events ? gameRounds(events).rounds : []), [events]);
  const bests = useMemo(() => personalBests(rounds), [rounds]);
  const points = useMemo(() => (events && data ? totalXp(events, data.days).total : 0), [events, data]);

  if (!data || !events) return <Loading />;
  if (data.vocab.length === 0) {
    return (
      <>
        <PageTitle title="Games" />
        <EmptyState title="No course is installed" action={<LinkButton href="/" variant="primary">Import your course</LinkButton>}>
          The games use the words of your course.
        </EmptyState>
      </>
    );
  }

  const exam = data.openSession?.exam ?? false;
  const leave = () => setGame(null);

  return (
    <div>
      <PageTitle title="Games" lead="Quick rounds with the words you have met, for points. They count as study time and never change when a word comes up for review." />

      {data.settings.showXp && !game ? (
        <Panel className="mb-3" aria-label="Your level">
          <LevelBar total={points} />
        </Panel>
      ) : null}

      {exam && !game ? (
        <Notice tone="info" className="mb-3" title="An exam or check is open" action={<LinkButton href="/session/" variant="primary">Resume it</LinkButton>}>
          Finish it first: a game could show you its answers.
        </Notice>
      ) : null}

      {game === 'rush' ? (
        <WordRush data={data} best={bests.rush?.score ?? 0} onLeave={leave} />
      ) : game === 'hunt' ? (
        <AyahHunt data={data} best={bests.hunt?.score ?? 0} onLeave={leave} />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Panel aria-labelledby="g-rush">
              <h2 id="g-rush" className="text-lg font-semibold">Word Rush</h2>
              <p className="mt-1 text-sm text-ink-soft">One minute of words: choose the meaning, or the Arabic. Answers in a row score more.</p>
              <p className="mt-2 text-sm">{bests.rush ? `Best: ${bests.rush.score} points.` : 'Not played yet.'}</p>
              <Button className="mt-3" variant="primary" disabled={exam} onClick={() => setGame('rush')}>Play Word Rush</Button>
            </Panel>
            <Panel aria-labelledby="g-hunt">
              <h2 id="g-hunt" className="text-lg font-semibold">Ayah Hunt</h2>
              <p className="mt-1 text-sm text-ink-soft">Five ayahs: find every word you have studied before the time runs out.</p>
              <p className="mt-2 text-sm">{bests.hunt ? `Best: ${bests.hunt.score} points.` : 'Not played yet.'}</p>
              <Button className="mt-3" variant="primary" disabled={exam} onClick={() => setGame('hunt')}>Play Ayah Hunt</Button>
            </Panel>
          </div>

          {rounds.length > 0 ? (
            <Panel className="mt-3" aria-labelledby="g-recent">
              <h2 id="g-recent" className="font-semibold">Recent rounds</h2>
              <ul className="mt-2 divide-y divide-line text-sm">
                {[...rounds].reverse().slice(0, 8).map((r) => (
                  <li key={r.id} className="flex items-baseline justify-between gap-3 py-1.5">
                    <span>
                      {NAME[r.game]}, {formatDateShort(r.studyDate)}
                      <span className="block text-xs text-ink-soft">{r.right} of {r.answers} right{r.game === 'rush' ? `, longest run ${r.bestRun}` : `, every word in ${r.ayahsWhole} of ${r.ayahs} ayahs`}</span>
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums">{r.score}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}
        </>
      )}

      {data.quran ? <QuranCredit className="mt-4" /> : null}
    </div>
  );
}

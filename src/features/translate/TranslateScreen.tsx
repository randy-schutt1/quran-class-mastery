'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Button, EmptyState, LinkButton, Loading, Notice, PageTitle, Panel, Segmented, Stat } from '@/components/ui';
import { isAyahCard } from '@/domain/formats';
import { PATH } from '@/domain/path-config';
import { quranExampleId } from '@/domain/quran';
import { useLive } from '@/lib/use-live';
import { getDb } from '@/storage/db';
import { QuranCredit } from '../ayahs/QuranAyahs';
import { useStudyData } from '../data';
import { startTranslate, translatedAyahs, translatorOf } from '../session-start';
import { StartFeedback } from '../shared/OpenSessionDialog';
import { useStart } from '../shared/useStart';
import { RepeatedAyahs } from './RepeatedAyahs';

type Ways = 'both' | 'ar' | 'en';

/**
 * Whole ayahs to translate, outside the Path: every word the learner has met,
 * in the ayahs where the largest share of the words are theirs.
 */
export function TranslateScreen() {
  const { data } = useStudyData();
  const events = useLive(() => getDb().events.filter((e) => isAyahCard(e)).toArray(), []).data;
  const s = useStart();
  const [ways, setWays] = useState<Ways>('both');
  const [count, setCount] = useState<number>(PATH.translate.sectionChoices[0]);

  const pool = useMemo(() => (data ? translatorOf(data, 'translate:overview').candidates() : []), [data]);
  const done = useMemo(() => translatedAyahs(events ?? []), [events]);

  if (!data || !events) return <Loading />;
  if (data.vocab.length === 0) {
    return (
      <>
        <PageTitle title="Translate ayahs" />
        <EmptyState title="No course is installed" action={<LinkButton href="/" variant="primary">Import your course</LinkButton>}>
          Translating draws on the words of your course.
        </EmptyState>
      </>
    );
  }

  const verses = data.translation?.byAyah;
  const withVerse = pool.filter((c) => verses?.has(quranExampleId(c.example).slice('quran:'.length))).length;
  const whole = pool.filter((c) => c.covered === c.words).length;
  const half = pool.filter((c) => c.covered * 2 >= c.words).length;
  const way: Ways = withVerse === 0 ? 'ar' : ways;
  const available = way === 'en' ? withVerse : pool.length;

  return (
    <div>
      <PageTitle title="Translate ayahs" lead="Whole ayahs, in both directions, from the words you have studied so far." />
      <StartFeedback s={s} />

      {data.openSession ? (
        <Notice tone="info" className="mb-4" title="A session is in progress" action={<LinkButton href="/session/" variant="primary">Resume it</LinkButton>}>
          {data.openSession.title}: {data.openSession.items.filter((i) => i.state === 'done').length} of {data.openSession.items.length} cards done.
        </Notice>
      ) : null}

      {pool.length === 0 ? (
        <EmptyState title="No ayah to translate yet" action={<LinkButton href="/path/" variant="primary">Go to the Path</LinkButton>}>
          An ayah opens here once it holds a word you have met. Meet your first words on the Path.
        </EmptyState>
      ) : (
        <>
          <Panel>
            <div className="grid grid-cols-3 gap-3">
              <Stat value={pool.length.toLocaleString()} label="ayahs with a word of yours" note={`of ${PATH.translate.minWords} to ${PATH.translate.maxWords} words`} />
              <Stat value={half.toLocaleString()} label="where half the words are yours" />
              <Stat value={whole.toLocaleString()} label="where every word is" />
            </div>
            <p className="mt-3 text-sm text-ink-soft">
              &ldquo;Yours&rdquo; means a form of a course word you have met. It does not say you remember it. The ayahs with the largest share of your words come first, and ones you have not translated before come ahead of ones you have ({done.size.toLocaleString()} so far).
            </p>
          </Panel>

          <Panel className="mt-4">
            <h2 className="text-lg font-semibold">Start a session</h2>
            <div className="mt-3 space-y-4">
              {withVerse > 0 ? (
                <Segmented
                  legend="Which way"
                  value={way}
                  onChange={setWays}
                  columns={1}
                  options={[
                    { value: 'both', label: 'Both ways, in turn', hint: 'One ayah read in Arabic, the next filled in from the English.' },
                    { value: 'ar', label: 'Arabic to English', hint: 'The ayah is shown plain. Tap each word you have studied and give its meaning. A studied word you do not tap is a miss.' },
                    { value: 'en', label: 'English to Arabic', hint: 'The translation is shown, and the ayah with your words left out. Fill each one in.' },
                  ]}
                />
              ) : (
                <Notice tone="info" title="Arabic to English only on this device">
                  English to Arabic reads from the verse translation, which is not on this device at the moment.{' '}
                  <Link className="underline underline-offset-2" href="/admin/">
                    Owner tools
                  </Link>{' '}
                  says why, and how it arrives.
                </Notice>
              )}
              <Segmented legend="How many ayahs" value={count} onChange={setCount} options={PATH.translate.sectionChoices.map((n) => ({ value: n as number, label: String(n) }))} />
            </div>
            <Button className="mt-4 w-full sm:w-auto" variant="primary" busy={s.busy} disabled={available === 0} onClick={() => s.start((replace) => startTranslate(data, events, way, count, replace))}>
              Translate {Math.min(count, available)} {Math.min(count, available) === 1 ? 'ayah' : 'ayahs'}
            </Button>
            <p className="mt-3 text-sm text-ink-soft">
              What counts: a meaning you type or an Arabic word you write moves that word&rsquo;s schedule only where you have confirmed, in Owner tools, that the word carries its course meaning in that ayah. The links from the text to your course were made by rule and have not been reviewed, so every other answer is saved as practice, and the card says which is which. Anything chosen from a list is practice too.
            </p>
          </Panel>
          <RepeatedAyahs data={data} events={events} s={s} count={count} />
          {data.quran ? <QuranCredit className="mt-4" /> : null}
        </>
      )}
    </div>
  );
}

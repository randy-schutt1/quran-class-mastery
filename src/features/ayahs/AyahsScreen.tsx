'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ayahRef, AyahWords, WordArabic } from '@/components/arabic';
import { Bar, Button, EmptyState, LinkButton, Loading, PageTitle, Panel } from '@/components/ui';
import { ayahOverview, type AyahProgress } from '@/domain/ayahs';
import { useNow } from '@/lib/use-live';
import { studyDateOf } from '@/lib/time';
import { useStudyData, type StudyData } from '../data';
import { startQuiz } from '../session-start';
import { StartFeedback } from '../shared/OpenSessionDialog';
import { QuranAyahs } from './QuranAyahs';
import { useStart } from '../shared/useStart';

const PAGE = 15;

function AyahCard({ a, data, isNew }: { a: AyahProgress; data: StudyData; isNew: boolean }) {
  const [active, setActive] = useState<number | null>(null);
  const picked = active !== null ? data.vocabById.get(a.example.segments[active].vocabularyId) : undefined;
  const more = a.usable.length - a.known.length;
  return (
    <Panel as="li">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold">{ayahRef(a.example)}</p>
        <p className="text-sm text-ink-soft">
          {isNew ? <span className="mr-2 rounded-full bg-emerald px-2 py-0.5 text-xs font-semibold text-on-emerald">Opened today</span> : null}
          {a.known.length} of {a.usable.length} course {a.usable.length === 1 ? 'word' : 'words'} here {a.known.length === 1 ? 'is one' : 'are ones'} you have started
        </p>
      </div>
      <AyahWords example={a.example} indexes={a.known} active={active} onPick={(i) => setActive(active === i ? null : i)} className="mt-2" />
      <div className="mt-2 min-h-11 text-center" aria-live="polite">
        {picked ? (
          <Link href={`/word/?id=${encodeURIComponent(picked.id)}`} className="inline-flex min-h-11 items-center gap-3 rounded-[var(--radius-control)] bg-surface-2 px-3">
            <WordArabic text={picked.arabic} size="row" />
            <span className="font-semibold">{picked.meanings.join(' / ')}</span>
          </Link>
        ) : (
          <p className="pt-2.5 text-sm text-ink-soft">Say what each highlighted word means, then tap it to check.</p>
        )}
      </div>
      {more > 0 ? <p className="mt-1 text-center text-xs text-ink-soft">{more} more course {more === 1 ? 'word' : 'words'} in this ayah will light up as you learn {more === 1 ? 'it' : 'them'}.</p> : null}
    </Panel>
  );
}

export function AyahsScreen() {
  const { data } = useStudyData();
  const now = useNow();
  const s = useStart();
  const [shown, setShown] = useState(PAGE);
  const overview = useMemo(() => (data ? ayahOverview(data.examples, data.vocabById, data.recallByVocab) : null), [data]);
  if (!data || !overview) return <Loading />;
  const today = studyDateOf(now, data.profile.timezone);

  if (data.vocab.length === 0) {
    return (
      <>
        <PageTitle title="Words in ayahs" />
        <EmptyState title="No course is installed" action={<LinkButton href="/" variant="primary">Go to Today</LinkButton>}>
          Ayahs appear here once a course is installed and you have started learning its words.
        </EmptyState>
      </>
    );
  }

  // The built-in course comes with the whole Qur'an linked to it. A course imported by hand has only its own examples.
  if (data.quran) return <QuranAyahs data={data} quran={data.quran} />;

  return (
    <div>
      <PageTitle title="Words in ayahs" lead="Ayahs open as you learn. Each one appears when you have learned the first of its course words, and more of its words light up as you learn them." />
      <StartFeedback s={s} />

      <Panel>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <p className="text-2xl font-bold tabular-nums">{overview.open.length}</p>
            <p className="text-sm font-medium">Ayahs open</p>
            <p className="text-xs text-ink-soft">of {overview.total}</p>
          </div>
          <div>
            <p className="text-2xl font-bold tabular-nums">{overview.knownWords}</p>
            <p className="text-sm font-medium">Words you can spot</p>
          </div>
          <div>
            <p className="text-2xl font-bold tabular-nums">{overview.complete}</p>
            <p className="text-sm font-medium">Fully lit</p>
            <p className="text-xs text-ink-soft">every course word started</p>
          </div>
        </div>
        <div className="mt-3">
          <Bar value={overview.open.length} max={overview.total} label={`${overview.open.length} of ${overview.total} ayahs open`} />
        </div>
        <p className="mt-2 text-sm text-ink-soft">
          {overview.closed > 0 ? `${overview.closed} more ${overview.closed === 1 ? 'ayah opens' : 'ayahs open'} as you learn their words.` : 'Every ayah in your course is open.'} Only ayahs whose wording was checked against a published text are used, and no translation is shown because none is stored.
        </p>
        {overview.open.length > 0 ? (
          <Button className="mt-3" variant="primary" busy={s.busy} onClick={() => s.start((replace) => startQuiz(data, { mode: 'context', count: 10, lessonIds: null, includeNew: false, exam: false, title: 'Words in ayahs' }, replace))}>
            Practise words in these ayahs
          </Button>
        ) : null}
      </Panel>

      {overview.open.length === 0 ? (
        <div className="mt-4">
          <EmptyState title="Your first ayah opens with your first words" action={<LinkButton href="/" variant="primary">Start today&rsquo;s session</LinkButton>}>
            Learn a few words and come back: the ayahs that contain them will be here, with those words highlighted.
          </EmptyState>
        </div>
      ) : (
        <ul className="mt-4 space-y-3">
          {overview.open.slice(0, shown).map((a) => (
            <AyahCard key={a.example.id} a={a} data={data} isNew={!!a.openedAt && studyDateOf(a.openedAt, data.profile.timezone) === today} />
          ))}
        </ul>
      )}
      {overview.open.length > shown ? (
        <Button className="mt-3 w-full" onClick={() => setShown((n) => n + PAGE)}>
          Show {Math.min(PAGE, overview.open.length - shown)} more ({overview.open.length - shown} not shown)
        </Button>
      ) : null}
    </div>
  );
}

'use client';

import Link from 'next/link';
import { useMemo, useState, type ReactNode } from 'react';
import { Arabic, AyahText, WordArabic } from '@/components/arabic';
import { Bar, Button, EmptyState, LinkButton, PageTitle, Panel } from '@/components/ui';
import { translationCredit } from '@/domain/alignment';
import { isVocabEligible } from '@/domain/content';
import { exampleFromAyah, quranOverview, type AyahReading, type QuranIndex } from '@/domain/quran';
import { useTranslation, type StudyData } from '../data';
import { startQuiz } from '../session-start';
import { StartFeedback } from '../shared/OpenSessionDialog';
import { useStart } from '../shared/useStart';

const PAGE = 15;

/** "Has started this entry, and the entry is in use". Words not yet started are never highlighted. */
export function knowsOf(data: StudyData): (vocabId: string) => boolean {
  return (id) => {
    const v = data.vocabById.get(id);
    return !!v && isVocabEligible(v) && data.recallByVocab.has(id);
  };
}

/** Where the text and the matching come from. Tanzil's licence asks for this wherever its text is shown. */
export function QuranCredit({ className = '' }: { className?: string }) {
  // The verse translation is credited here too, in a copy that carries it.
  const translation = useTranslation()?.index ?? null;
  return (
    <p className={`text-sm text-ink-soft ${className}`}>
      Qur&rsquo;an text:{' '}
      <a className="underline" href="https://tanzil.net" target="_blank" rel="noreferrer">
        Tanzil Project (tanzil.net)
      </a>
      , Uthmani, unchanged. Words are matched to your course by rule, using the grammar notes of the{' '}
      <a className="underline" href="https://corpus.quran.com" target="_blank" rel="noreferrer">
        Quranic Arabic Corpus
      </a>
      . Nobody has checked the matches. A highlighted word is a form of the course word; its meaning in a given ayah can differ from the one you learned.
      {translation ? (
        <>
          {' '}
          English verse translation, where one is shown: {translationCredit(translation.source)},{' '}
          <a className="underline" href={translation.source.page} target="_blank" rel="noreferrer">
            quranenc.com
          </a>
          , unchanged. It is used only through links a person has confirmed.
        </>
      ) : null}
    </p>
  );
}

function AyahCard({ reading, data }: { reading: AyahReading; data: StudyData }) {
  const [active, setActive] = useState<number | null>(null);
  const a = reading.ayah;
  const picked = active !== null ? (reading.known.get(active) ?? []).map((id) => data.vocabById.get(id)).filter((v): v is NonNullable<typeof v> => !!v) : [];
  const parts: ReactNode[] = [];
  a.tokens.forEach((token, i) => {
    if (i > 0) parts.push(' ');
    parts.push(
      reading.known.has(i) ? (
        <button key={i} type="button" className="ayah-word" aria-pressed={active === i} onClick={() => setActive(active === i ? null : i)}>
          {token}
        </button>
      ) : (
        token
      ),
    );
  });
  const left = a.words - reading.readable;
  return (
    <Panel as="li">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold">
          Qur&rsquo;an {a.surah}:{a.ayah}
        </p>
        <p className="text-sm text-ink-soft">
          {left === 0 ? <span className="mr-2 rounded-full bg-emerald px-2 py-0.5 text-xs font-semibold text-on-emerald">Every word</span> : null}
          You know {reading.readable} of {a.words} {a.words === 1 ? 'word' : 'words'}
        </p>
      </div>
      <Arabic as="p" size="ayah" className="mt-2 text-center">
        {parts}
      </Arabic>
      <div className="mt-2 min-h-11 text-center" aria-live="polite">
        {picked.length > 0 ? (
          <span className="inline-flex flex-wrap justify-center gap-2">
            {picked.map((v) => (
              <Link key={v.id} href={`/word/?id=${encodeURIComponent(v.id)}`} className="inline-flex min-h-11 items-center gap-3 rounded-[var(--radius-control)] bg-surface-2 px-3">
                <WordArabic text={v.arabic} size="row" />
                <span className="font-semibold">{v.meanings.join(' / ')}</span>
              </Link>
            ))}
          </span>
        ) : (
          <p className="pt-2.5 text-sm text-ink-soft">Say what each highlighted word means, then tap it to check.</p>
        )}
      </div>
    </Panel>
  );
}

/** Words in ayahs, drawn from the whole Qur'an: what the learner can already pick out, most complete ayahs first. */
export function QuranAyahs({ data, quran }: { data: StudyData; quran: QuranIndex }) {
  const s = useStart();
  const [shown, setShown] = useState(PAGE);
  const overview = useMemo(() => quranOverview(quran, knowsOf(data)), [quran, data]);
  const share = overview.words > 0 ? (100 * overview.readableWords) / overview.words : 0;

  return (
    <div>
      <PageTitle title="Words in ayahs" lead="Every ayah of the Qur&rsquo;an that has a word you have started learning. The ones you can read most of come first, and more words light up as you learn them." />
      <StartFeedback s={s} />

      <Panel>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <p className="text-2xl font-bold tabular-nums">{overview.all.toLocaleString()}</p>
            <p className="text-sm font-medium">Every word known</p>
            <p className="text-xs text-ink-soft">ayahs</p>
          </div>
          <div>
            <p className="text-2xl font-bold tabular-nums">{overview.half.toLocaleString()}</p>
            <p className="text-sm font-medium">Half or more</p>
            <p className="text-xs text-ink-soft">ayahs</p>
          </div>
          <div>
            <p className="text-2xl font-bold tabular-nums">{overview.open.length.toLocaleString()}</p>
            <p className="text-sm font-medium">At least one word</p>
            <p className="text-xs text-ink-soft">of {overview.total.toLocaleString()} ayahs</p>
          </div>
        </div>
        <div className="mt-3">
          <Bar value={overview.readableWords} max={overview.words} label={`${overview.readableWords.toLocaleString()} of ${overview.words.toLocaleString()} words`} />
        </div>
        <p className="mt-2 text-sm text-ink-soft">
          {overview.readableWords.toLocaleString()} of the Qur&rsquo;an&rsquo;s {overview.words.toLocaleString()} words ({share < 10 ? share.toFixed(1) : Math.round(share)}%) are forms of words you have started. Started is not the same as remembered: Progress shows what has held up after a gap.
        </p>
        {overview.open.length > 0 ? (
          <Button className="mt-3" variant="primary" busy={s.busy} onClick={() => s.start((replace) => startQuiz(data, { mode: 'context', count: 10, lessonIds: null, includeNew: false, exam: false, title: 'Words in ayahs' }, replace))}>
            Practise words in ayahs
          </Button>
        ) : null}
      </Panel>

      {overview.open.length === 0 ? (
        <div className="mt-4">
          <EmptyState title="Your first ayahs open with your first words" action={<LinkButton href="/" variant="primary">Start today&rsquo;s session</LinkButton>}>
            Learn a few words and come back: every ayah that contains them will be here, with those words highlighted.
          </EmptyState>
        </div>
      ) : (
        <ul className="mt-4 space-y-3">
          {overview.open.slice(0, shown).map((r) => (
            <AyahCard key={r.ayah.index} reading={r} data={data} />
          ))}
        </ul>
      )}
      {overview.open.length > shown ? (
        <Button className="mt-3 w-full" onClick={() => setShown((n) => n + PAGE)}>
          Show {Math.min(PAGE, overview.open.length - shown)} more ({(overview.open.length - shown).toLocaleString()} not shown)
        </Button>
      ) : null}
      <QuranCredit className="mt-4" />
    </div>
  );
}

const WORD_PAGE = 5;

/** On a word's page: where that word occurs across the Qur'an, shortest ayahs first. */
export function QuranWordAyahs({ quran, vocabId }: { quran: QuranIndex; vocabId: string }) {
  const [shown, setShown] = useState(WORD_PAGE);
  const found = useMemo(() => {
    const list = (quran.byVocab.get(vocabId) ?? []).map((i) => quran.ayahs[i]);
    return list.sort((x, y) => x.words - y.words || x.index - y.index);
  }, [quran, vocabId]);
  if (found.length === 0) {
    return <p className="mt-1 text-sm text-ink-soft">No ayah was matched to this entry as a word of its own. Particles that are written onto other words, and a few entries that do not occur in this form, have none.</p>;
  }
  return (
    <>
      <p className="mt-1 text-sm text-ink-soft">
        A form of this word was matched in {found.length.toLocaleString()} {found.length === 1 ? 'ayah' : 'ayahs'}. Shortest first.
      </p>
      <ul className="mt-2 space-y-3">
        {found.slice(0, shown).map((a) => {
          const example = exampleFromAyah(a);
          const at = example.segments.findIndex((seg) => seg.vocabularyId === vocabId);
          return (
            <li key={a.index} className="rounded-[var(--radius-control)] border border-line px-3 py-3">
              <AyahText example={example} segmentIndex={at >= 0 ? at : null} />
              <p className="mt-1 text-center text-sm text-ink-soft">
                Qur&rsquo;an {a.surah}:{a.ayah}
              </p>
            </li>
          );
        })}
      </ul>
      {found.length > shown ? (
        <Button className="mt-3 w-full" onClick={() => setShown((n) => n + WORD_PAGE * 2)}>
          Show more ({(found.length - shown).toLocaleString()} not shown)
        </Button>
      ) : null}
      <QuranCredit className="mt-3" />
    </>
  );
}

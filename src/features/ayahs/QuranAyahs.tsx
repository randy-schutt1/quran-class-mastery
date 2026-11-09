'use client';

import Link from 'next/link';
import { useMemo, useState, type ReactNode } from 'react';
import { Arabic, AyahText, WordArabic } from '@/components/arabic';
import { Bar, Button, Disclosure, EmptyState, LinkButton, PageTitle, Panel, Segmented } from '@/components/ui';
import { translationCredit } from '@/domain/alignment';
import { isVocabEligible } from '@/domain/content';
import { corpusCoverage, exampleFromAyah, heldSet, quranOverview, startedSet, type AyahReading, type QuranIndex } from '@/domain/quran';
import { policyOf } from '@/services/study';
import { useTranslation, type StudyData } from '../data';
import { startQuiz } from '../session-start';
import { StartFeedback } from '../shared/OpenSessionDialog';
import { useStart } from '../shared/useStart';

const PAGE = 15;

/** The entries lit by default: usable and started. See domain/quran.ts, startedSet. */
export function knowsOf(data: StudyData): (vocabId: string) => boolean {
  return startedSet(data.vocabById, data.recallByVocab);
}

/** The narrower set: recalled after a gap and not since lapsed. See domain/quran.ts, heldSet. */
export function heldOf(data: StudyData, now: Date): (vocabId: string) => boolean {
  return heldSet(data.vocabById, data.recallByVocab, now, data.profile.timezone, policyOf(data.settings));
}

type View = 'started' | 'held';
const VIEW_WORDS: Record<View, string> = { started: 'words you have started', held: 'words you have recalled after a gap' };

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

function AyahCard({ reading, data, view }: { reading: AyahReading; data: StudyData; view: View }) {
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
          {left === 0 ? <span className="mr-2 rounded-full bg-emerald px-2 py-0.5 text-xs font-semibold text-on-emerald">Every word linked</span> : null}
          {reading.readable} of {a.words} {a.words === 1 ? 'word is a form' : 'words are forms'} of {VIEW_WORDS[view]}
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
          <p className="pt-2.5 text-sm text-ink-soft">Say what each highlighted word means in your course, then tap it to check.</p>
        )}
      </div>
    </Panel>
  );
}

/** Words in ayahs, drawn from the whole Qur'an: the forms linked to what the learner has started, most complete ayahs first. */
export function QuranAyahs({ data, quran }: { data: StudyData; quran: QuranIndex }) {
  const s = useStart();
  const [shown, setShown] = useState(PAGE);
  const [view, setView] = useState<View>('started');
  const overview = useMemo(() => quranOverview(quran, view === 'held' ? heldOf(data, new Date()) : knowsOf(data)), [quran, data, view]);
  // The same count over every usable entry of the course: what the links could reach at most.
  const course = useMemo(() => corpusCoverage(quran, (id) => { const v = data.vocabById.get(id); return !!v && isVocabEligible(v); }), [quran, data.vocabById]);
  // The workbook's entries alone, before the common words were added (2026.11.09-1), and the phrases laid over words.
  const workbook = useMemo(() => corpusCoverage(quran, (id) => { const v = data.vocabById.get(id); return !!v && isVocabEligible(v) && !v.linkAs; }), [quran, data.vocabById]);
  const phrases = useMemo(() => {
    const all = data.vocab.filter((v) => v.linkAs === 'over' && isVocabEligible(v));
    const started = all.filter((v) => data.recallByVocab.has(v.id));
    return { all: all.length, started: started.length, ayahs: new Set(started.flatMap((v) => quran.byVocab.get(v.id) ?? [])).size };
  }, [quran, data.vocab, data.recallByVocab]);
  const pct = (n: number) => { const share = overview.words > 0 ? (100 * n) / overview.words : 0; return `${share < 10 ? share.toFixed(1) : Math.round(share)}%`; };
  const started = data.recallByVocab.size > 0;

  return (
    <div>
      <PageTitle title="Words in ayahs" lead="Every ayah of the Qur&rsquo;an that has a form of a word you have started. The ayahs with the largest share of such words come first, and more words light up as you start them." />
      <StartFeedback s={s} />

      <Panel>
        <Segmented
          legend="Light up"
          value={view}
          onChange={(v) => { setView(v); setShown(PAGE); }}
          options={[
            { value: 'started', label: 'Words started', hint: 'Answered from memory at least once, right or wrong.' },
            { value: 'held', label: 'Recalled after a gap', hint: 'Recalled unaided on a later day, and not since missed or overdue.' },
          ]}
        />
        <div className="mt-4 grid grid-cols-3 gap-3">
          <div>
            <p className="text-2xl font-bold tabular-nums">{overview.all.toLocaleString()}</p>
            <p className="text-sm font-medium">Every word linked</p>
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
          {overview.readableWords.toLocaleString()} of the Qur&rsquo;an&rsquo;s {overview.words.toLocaleString()} words ({pct(overview.readableWords)}) are forms of {VIEW_WORDS[view]}.
          {overview.attachedOnlyWords > 0 ? ` In ${overview.attachedOnlyWords.toLocaleString()} more, only a short word written onto the word (such as “and”, “in” or “for”) is one of them; the word itself is not, and is not counted.` : ''}
        </p>
        <p className="mt-2 text-sm">
          These are links between written forms, made by rule and checked by nobody. A highlighted word is a form of a course word. That does not say you remember the word, or that it means here what your course lists{view === 'started' ? ': a word counts as started from its first recall answer, right or wrong' : ''}. Progress shows what has held up after a gap.
        </p>
        {overview.open.length > 0 ? (
          <Button className="mt-3" variant="primary" busy={s.busy} onClick={() => s.start((replace) => startQuiz(data, { mode: 'context', count: 10, lessonIds: null, includeNew: false, exam: false, title: 'Words in ayahs' }, replace))}>
            Practise words in ayahs
          </Button>
        ) : null}
      </Panel>

      <Disclosure id="quran-coverage" title="How far the course&rsquo;s words reach" className="mt-3" hint="The whole course against the whole text, and what the count leaves out.">
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div>
            <dt className="text-ink-soft">Words that are a form of a course entry</dt>
            <dd className="text-lg font-bold tabular-nums">{course.wholeLinked.toLocaleString()} ({pct(course.wholeLinked)})</dd>
          </div>
          <div>
            <dt className="text-ink-soft">Counting words with only an attached particle</dt>
            <dd className="text-lg font-bold tabular-nums">{course.anyLinked.toLocaleString()} ({pct(course.anyLinked)})</dd>
          </div>
        </dl>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-ink-soft">
          <li>Out of {course.words.toLocaleString()} words: every word of all {course.ayahs.toLocaleString()} ayahs of the Uthmani text as shown here. Pause and prostration signs are not counted as words, and nor is the basmala printed before a surah&rsquo;s first ayah.</li>
          <li>{course.wordsInUnlinkedAyahs.toLocaleString()} of those words are in ayahs with no link at all, among them the few ayahs where the text and the grammar file divide the words differently. They stay in the total and can never be linked.</li>
          <li>A word is counted once, however many course entries it is linked to. Entries held back for review are left out.</li>
          <li>The second figure is larger because it adds words where only a particle written onto them is a course entry. Knowing the particle does not give the word.</li>
          <li>Both count links between written forms. Neither is a share of the Qur&rsquo;an that is understood, and neither is the workbook&rsquo;s own figure, which states no method.</li>
          {workbook.wholeLinked !== course.wholeLinked ? <li>The workbook&rsquo;s own entries alone: {workbook.wholeLinked.toLocaleString()} words ({pct(workbook.wholeLinked)}). The rest are the common words added from the Top 500 Words list, linked only to words no workbook entry has.</li> : null}
          {phrases.all > 0 ? <li>The {phrases.all.toLocaleString()} common phrases are laid over words already counted here, so they add none. You have started {phrases.started.toLocaleString()} of them{phrases.started > 0 ? `; they stand in ${phrases.ayahs.toLocaleString()} ${phrases.ayahs === 1 ? 'ayah' : 'ayahs'}` : ''}.</li> : null}
        </ul>
      </Disclosure>

      {overview.open.length === 0 ? (
        <div className="mt-4">
          {view === 'held' && started ? (
            <EmptyState title="No word has been recalled after a gap yet" action={<Button onClick={() => setView('started')}>Show words started</Button>}>
              A word appears here once you have recalled it unaided on a later day than you last answered it. It leaves again if it is then missed or left well past its review date.
            </EmptyState>
          ) : (
            <EmptyState title="Your first ayahs open with your first words" action={<LinkButton href="/" variant="primary">Start today&rsquo;s session</LinkButton>}>
              Start a few words and come back: every ayah that contains a form of them will be here, with those words highlighted. A word is started when you first answer it from memory; reading it or choosing it from options is not enough.
            </EmptyState>
          )}
        </div>
      ) : (
        <ul className="mt-4 space-y-3">
          {overview.open.slice(0, shown).map((r) => (
            <AyahCard key={r.ayah.index} reading={r} data={data} view={view} />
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

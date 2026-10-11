'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AyahText, ayahRef, WordArabic } from '@/components/arabic';
import { Button, Field, inputClass, Notice, Panel, Segmented } from '@/components/ui';
import { candidatesFor, glossMatchOf, spanHasGloss, translationCredit, versePieces, type Candidate, type GlossMatch, type MappingReview, type MappingsFile, type Span } from '@/domain/alignment';
import { isVocabEligible } from '@/domain/content';
import { formatDateShort, studyDateOf } from '@/lib/time';
import { useLive } from '@/lib/use-live';
import { downloadText } from '@/services/backup';
import { logError } from '@/services/logs';
import { filesNow, refreshPrivateFiles, subscribeFiles } from '@/services/private-files';
import { syncStatus } from '@/services/sync';
import { clearMappingReview, loadCandidates, mappingReviews, saveMappingReview, subscribeTranslation, translationAbsence } from '@/services/translation';
import type { StudyData } from '../data';
import { VerseText } from '../session/verse';

// Owner tools: confirm, adjust or reject the link between a word of an ayah
// and the words that render it in the translation. The app proposes; a person
// decides. Only a confirmed link is ever used in an exercise.
//
// Where the marked words are not the course's own meaning for the word, the
// person also says which it is: the same meaning in other words, or a
// different wording. The second kind is only ever shown as a note.

type Filter = 'todo' | 'confirmed' | 'rejected' | 'all';
const PAGE = 12;

/** The words of a verse a span may start or end on: plain text only, never brackets or footnote marks. */
function verseWords(text: string): Span[] {
  const out: Span[] = [];
  for (const piece of versePieces(text)) {
    if (piece.kind !== 'text') continue;
    for (const m of piece.text.matchAll(/[\p{L}\p{M}\p{N}'’-]+/gu)) out.push({ start: piece.start + m.index, end: piece.start + m.index + m[0].length });
  }
  return out;
}

function CandidateCard({ c, review, data }: { c: Candidate; review: MappingReview | undefined; data: StudyData }) {
  const translation = data.translation;
  const example = data.exampleById.get(c.exampleId);
  const vocab = data.vocabById.get(c.vocabId);
  // Where the course meaning stands more than once, the place an independent gloss agrees with is offered first.
  const [choice, setChoice] = useState(c.supported?.[0] ?? 0);
  const [adjusting, setAdjusting] = useState(false);
  const [range, setRange] = useState<[number, number] | null>(null);
  const [busy, setBusy] = useState(false);
  if (!translation || !example || !vocab) return null;
  const verse = translation.byAyah.get(c.exampleId.slice('quran:'.length));
  if (!verse) return null;
  const words = verseWords(verse.text);
  const picked: Span | null = range ? { start: words[range[0]].start, end: words[range[1]].end } : null;
  // Where the course meaning is not in the verse, a word of the independent gloss may be: that place is shown, for the reviewer to judge.
  const suggestion = c.spans.length === 0 ? (c.suggested?.[choice] ?? c.suggested?.[0] ?? null) : null;
  const span = review?.english ?? picked ?? c.spans[choice] ?? suggestion;

  // Are the chosen words ones the course lists for this word? If so there is nothing more to decide.
  const pickedIsCourse = picked ? spanHasGloss(verse.text, picked, vocab.meanings) : false;
  const decided: GlossMatch | null = review?.status === 'reviewed' ? glossMatchOf(review, vocab.meanings, translation) : null;

  const save = (status: MappingReview['status'], english: Span | null, glossMatch?: GlossMatch) => {
    setBusy(true);
    saveMappingReview({ id: c.id, vocabId: c.vocabId, exampleId: c.exampleId, segmentIndex: c.segmentIndex, token: c.token, status, english, reviewedBy: 'owner', reviewedAt: new Date().toISOString(), translationVersion: translation.source.version, translationSha256: translation.sha256, ...(glossMatch ? { glossMatch } : {}) })
      .catch((err) => void logError('mapping.save', err))
      .finally(() => {
        setBusy(false);
        setAdjusting(false);
        setRange(null);
      });
  };
  const tapWord = (i: number) => setRange((r) => (!r || r[0] !== r[1] ? [i, i] : [Math.min(r[0], i), Math.max(r[0], i)]));

  return (
    <Panel as="li">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm">
          Course meaning: <strong>{vocab.meanings.join(' / ')}</strong> <WordArabic text={vocab.arabic} size="row" className="ml-1" />
          {c.gloss ? (
            <span className="mt-0.5 block text-ink-soft">
              Word-by-word gloss of this word: &ldquo;{c.gloss}&rdquo;
              {c.supported && c.supported.length > 0 ? ', which agrees with the place marked' : ''}
            </span>
          ) : c.supported && c.supported.length > 0 ? (
            <span className="mt-0.5 block text-ink-soft">A second, word-by-word source agrees with the place marked.</span>
          ) : null}
        </p>
        <span className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${review?.status === 'reviewed' ? 'border-emerald text-emerald-strong' : review?.status === 'rejected' ? 'border-danger text-danger' : 'border-line text-ink-soft'}`}>
          {decided === 'divergent' ? 'Marked by you as a different wording' : decided === 'synonym' ? 'Confirmed by you: same meaning, other words' : review?.status === 'reviewed' ? 'Confirmed by you' : review?.status === 'rejected' ? 'Rejected by you' : c.kind === 'unique' ? 'Meaning appears once' : c.kind === 'ambiguous' ? `Meaning appears ${c.spans.length} times` : 'Meaning does not appear'}
        </span>
      </div>
      <div className="mt-2 rounded-[var(--radius-control)] border border-line px-2 py-2">
        <AyahText example={example} segmentIndex={c.segmentIndex} className="!text-[1.5rem]" />
        <p className="text-center text-xs text-ink-soft">{ayahRef(example)}</p>
      </div>
      <div className="mt-2">
        <VerseText translation={translation} exampleId={c.exampleId} span={span} />
      </div>

      {review ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <p className="text-sm text-ink-soft">
            Decided {formatDateShort(studyDateOf(review.reviewedAt, data.profile.timezone))}.{decided === 'divergent' ? ' Shown as a note beside your course’s meaning. Never asked, never scored.' : decided === 'synonym' ? ' Used in exercises; their wording is accepted as an answer.' : ''}
          </p>
          <Button busy={busy} onClick={() => void clearMappingReview(c.id)}>
            Undo
          </Button>
        </div>
      ) : adjusting ? (
        <div className="mt-3">
          <p className="text-sm">Tap the first word, then the last word, of what renders the marked Arabic word. Words in brackets and footnote marks cannot be chosen.</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {words.map((w, i) => {
              const on = !!range && i >= range[0] && i <= range[1];
              return (
                <button key={w.start} type="button" aria-pressed={on} onClick={() => tapWord(i)} className={`min-h-11 rounded-[var(--radius-control)] border px-2.5 text-sm ${on ? 'border-emerald bg-emerald-wash font-semibold' : 'border-line'}`}>
                  {verse.text.slice(w.start, w.end)}
                </button>
              );
            })}
          </div>
          {picked && !pickedIsCourse ? (
            <p className="mt-3 text-sm">
              These are not words your course lists for this word. Say which it is. <strong>Same meaning:</strong> the link is used in exercises and their wording is accepted as an answer. <strong>A different wording:</strong> the translators put it another way here; it is shown as a note beside your course&rsquo;s meaning and is never asked or scored.
            </p>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            {picked && !pickedIsCourse ? (
              <>
                <Button variant="primary" busy={busy} onClick={() => save('reviewed', picked, 'synonym')}>
                  Same meaning, other words
                </Button>
                <Button busy={busy} onClick={() => save('reviewed', picked, 'divergent')}>
                  A different wording here
                </Button>
              </>
            ) : (
              <Button variant="primary" busy={busy} disabled={!picked} onClick={() => save('reviewed', picked)}>
                Confirm these words
              </Button>
            )}
            <Button onClick={() => { setAdjusting(false); setRange(null); }}>Cancel</Button>
          </div>
        </div>
      ) : (
        <div className="mt-3">
          {c.kind === 'ambiguous' ? (
            <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
              <span>Which one renders the marked word?</span>
              {c.spans.map((s, i) => (
                <button key={s.start} type="button" aria-pressed={choice === i} onClick={() => setChoice(i)} className={`min-h-11 rounded-[var(--radius-control)] border px-3 ${choice === i ? 'border-emerald bg-emerald-wash font-semibold' : 'border-line'}`}>
                  {i + 1}
                </button>
              ))}
            </div>
          ) : null}
          {c.kind === 'divergent' ? (
            <p className="mb-2 text-sm text-ink-soft">
              The translators used other words here than your course lists.{' '}
              {suggestion
                ? `The word marked is where a word of ${c.gloss ? 'the word-by-word gloss' : 'a second, word-by-word source’s gloss'} stands. If that is what renders the Arabic word, say whether it means the same as your course’s meaning; or mark other words, or reject the link.`
                : 'You can mark their words and then say whether they mean the same, or reject the link.'}
            </p>
          ) : null}
          {suggestion && (c.suggested?.length ?? 0) > 1 ? (
            <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
              <span>That gloss&rsquo;s words stand in more than one place:</span>
              {(c.suggested ?? []).map((sp, i) => (
                <button key={sp.start} type="button" aria-pressed={choice === i} onClick={() => setChoice(i)} className={`min-h-11 rounded-[var(--radius-control)] border px-3 ${choice === i ? 'border-emerald bg-emerald-wash font-semibold' : 'border-line'}`}>
                  {i + 1}
                </button>
              ))}
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {c.spans.length > 0 ? (
              <Button variant="primary" busy={busy} onClick={() => save('reviewed', c.spans[choice])}>
                Confirm
              </Button>
            ) : null}
            {suggestion ? (
              <>
                <Button variant="primary" busy={busy} onClick={() => save('reviewed', suggestion, 'synonym')}>
                  Same meaning, other words
                </Button>
                <Button busy={busy} onClick={() => save('reviewed', suggestion, 'divergent')}>
                  A different wording here
                </Button>
              </>
            ) : null}
            <Button onClick={() => setAdjusting(true)}>{c.spans.length > 0 || suggestion ? 'Mark other words' : 'Mark the words'}</Button>
            <Button variant="danger" busy={busy} onClick={() => save('rejected', null)}>
              Reject
            </Button>
          </div>
        </div>
      )}
    </Panel>
  );
}

const pct = (received: number, total: number) => Math.min(100, Math.round((received / Math.max(1, total)) * 100));

/**
 * Why the translation is not on this device, and what brings it. The owner may
 * use it for personal study only, so it is not in the hosted app: it comes from
 * the owner's private storage, to a device that has the sync code.
 */
function TranslationAbsent({ data }: { data: StudyData }) {
  const storage = useSyncExternalStore(subscribeFiles, filesNow, filesNow);
  const why = useSyncExternalStore(subscribeTranslation, translationAbsence, () => null);
  const sources = data.pack?.sources ?? [];
  const again = (
    <Button className="mt-2" onClick={() => void refreshPrivateFiles(sources)}>
      Try again
    </Button>
  );
  const offered = storage.manifest?.translation ?? null;
  let body: ReactNode;
  if (!data.quran) {
    body = <p>The ayahs of the Qur&rsquo;an linked to your course are not loaded in this copy, and translation links are made on those. They come with the built-in course.</p>;
  } else if (why === 'not-expected') {
    body = <p>This copy of the app was built without naming a translation, so it accepts none. A copy built from the project with the course built in names one.</p>;
  } else if (storage.phase === 'unavailable') {
    body = <p>This copy of the app is not connected to your database, so it has nowhere to fetch the translation from. The copy at your hosted address is.</p>;
  } else if (storage.phase === 'off') {
    body = (
      <p>
        It is kept in your private storage, for your personal use, and reaches a device once the device has your sync code. Nobody without the code can fetch it.{' '}
        <Link className="underline underline-offset-2" href="/settings/#sync">
          In Settings, turn on sync
        </Link>{' '}
        on your first device, or paste your code on this one. The translation then arrives by itself.
      </p>
    );
  } else if (storage.phase === 'idle' || storage.phase === 'working') {
    body = (
      <p role="status">
        {storage.doing ? `Arriving from your private storage: ${storage.doing.name}, ${pct(storage.doing.received, storage.doing.total)}%.` : 'Asking your private storage for it.'}
      </p>
    );
  } else if (storage.phase === 'refused') {
    body = <p>Your file storage does not accept this device&rsquo;s sync code, so the translation cannot be fetched here.</p>;
  } else if (storage.phase === 'offline' || storage.phase === 'failed') {
    body = (
      <>
        {storage.problems.map((text) => (
          <p key={text}>{text}</p>
        ))}
        {again}
      </>
    );
  } else if (!offered) {
    body = (
      <p>
        Your private storage holds no translation yet. On the Mac that holds the project, run <code>npm run translation:fetch</code> and then <code>npm run files:upload</code>. It then arrives here by itself.
      </p>
    );
  } else if (why === 'other-version') {
    body = (
      <>
        <p>
          Your private storage holds version {offered.version} of the translation, which is not the version this copy of the app was made for. Links count positions in one exact text, so no other is used. On the Mac that holds the project, run <code>npm run files:upload</code> to store the version the app names.
        </p>
        {again}
      </>
    );
  } else {
    body = (
      <>
        <p>It should be here by now and is not.</p>
        {again}
      </>
    );
  }
  return (
    <Notice tone={storage.phase === 'refused' || storage.phase === 'failed' ? 'error' : 'info'} title="The English verse translation is not on this device yet">
      {body}
      <p className="mt-2">Until it is here, every stage uses exercises that need no translation, and nothing is shown as a translation of an ayah.</p>
    </Notice>
  );
}

export function TranslationReview({ data }: { data: StudyData }) {
  const reviews = useLive(mappingReviews, []).data;
  const sync = useLive(syncStatus, []).data;
  const firstOpen = data.lessons.find((l) => data.vocab.some((v) => v.lessonId === l.id && data.recallByVocab.has(v.id)))?.id ?? data.lessons[0]?.id ?? '';
  const [lessonId, setLessonId] = useState(firstOpen);
  const [filter, setFilter] = useState<Filter>('todo');
  const [shown, setShown] = useState(PAGE);
  const quran = data.quran;
  const translation = data.translation;

  // The proposals as the alignment script wrote them, when this copy carries them and they belong to the course
  // installed here. Otherwise they are worked out on the spot by the same code.
  const [scripted, setScripted] = useState<Map<string, Candidate[]> | null>(null);
  const translationSha = translation?.sha256;
  const packHash = data.pack?.fileHash;
  useEffect(() => {
    let live = true;
    if (!translationSha) return;
    void loadCandidates().then((file) => {
      if (!live) return;
      if (!file || file.sources.course.sha256 !== packHash) return setScripted(null);
      const byEntry = new Map<string, Candidate[]>();
      for (const c of file.candidates) byEntry.set(c.vocabId, [...(byEntry.get(c.vocabId) ?? []), c]);
      setScripted(byEntry);
    });
    return () => {
      live = false;
    };
  }, [translationSha, packHash]);

  const candidates = useMemo(() => {
    if (!quran || !translation) return [];
    const rank = { unique: 0, ambiguous: 1, divergent: 2 } as const;
    return data.vocab
      .filter((v) => v.lessonId === lessonId && isVocabEligible(v))
      .flatMap((v) => (scripted ? (scripted.get(v.id) ?? []) : candidatesFor(v, quran, translation)))
      .sort((a, b) => rank[a.kind] - rank[b.kind]);
  }, [data.vocab, lessonId, quran, translation, scripted]);

  if (!translation || !quran) return <TranslationAbsent data={data} />;

  const byId = new Map((reviews ?? []).map((r) => [r.id, r]));
  const counts = { unique: 0, ambiguous: 0, divergent: 0 };
  for (const c of candidates) counts[c.kind] += 1;
  const mine = candidates.filter((c) => byId.has(c.id));
  const meaningsOf = (vocabId: string) => data.vocabById.get(vocabId)?.meanings ?? [];
  // Confirmed links an exercise may ask about, apart from those marked as a different wording, which are only shown.
  const askable = (c: Candidate) => {
    const r = byId.get(c.id);
    return r?.status === 'reviewed' && glossMatchOf(r, meaningsOf(c.vocabId), translation) !== 'divergent';
  };
  const confirmed = mine.filter(askable).length;
  const noted = mine.filter((c) => byId.get(c.id)?.status === 'reviewed' && !askable(c)).length;
  const list = candidates.filter((c) => {
    const r = byId.get(c.id);
    return filter === 'all' ? true : filter === 'todo' ? !r : filter === 'confirmed' ? r?.status === 'reviewed' : r?.status === 'rejected';
  });
  const words = new Set(candidates.map((c) => c.vocabId)).size;
  const covered = new Set(mine.filter(askable).map((c) => c.vocabId)).size;

  const exportAll = () => {
    const file: MappingsFile = { format: 'qcm-translation-links', version: 1, translation: { key: translation.source.key, version: translation.source.version, sha256: translation.sha256 }, mappings: [...(reviews ?? [])].sort((a, b) => a.id.localeCompare(b.id)) };
    downloadText('translation-links.json', `${JSON.stringify(file, null, 1)}\n`);
  };

  return (
    <div>
      <Notice tone="info" title="What this is for">
        A link ties one word of an ayah to the words that render it in the translation. The app proposes a link where your course’s meaning for the word appears in the verse. You confirm it, mark other words, or reject it. Only confirmed links are used, in gap-fill exercises in both directions. Where the translators worded a word differently from your course, you can mark that too: it is then shown as a note and never asked or scored. The app works out none of this for itself and treats nothing here as checked until you have decided.
      </Notice>
      <p className="mt-3 text-sm text-ink-soft">{translationCredit(translation.source)}. Its text is shown and stored unchanged.</p>
      {candidates.some((c) => c.gloss) ? (
        <p className="mt-1 text-sm text-ink-soft">
          Word-by-word glosses: the{' '}
          <a className="underline" href="https://corpus.quran.com" target="_blank" rel="noreferrer">
            Quranic Arabic Corpus
          </a>
          , as evidence for these decisions only. They are never an answer and never shown in an exercise.
        </p>
      ) : candidates.some((c) => (c.supported?.length ?? 0) > 0 || (c.suggested?.length ?? 0) > 0) ? (
        <p className="mt-1 text-sm text-ink-soft">
          Second source for some proposals: the word-by-word English of the{' '}
          <a className="underline" href="https://corpus.quran.com" target="_blank" rel="noreferrer">
            Quranic Arabic Corpus
          </a>
          . It was read on the Mac where the proposals were made, and only the places it points at are here, not its words. It is evidence for these decisions only, never an answer and never shown in an exercise.
        </p>
      ) : null}

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label="Lesson">
          {({ id }) => (
            <select id={id} className={inputClass} value={lessonId} onChange={(e) => { setLessonId(e.target.value); setShown(PAGE); }}>
              {data.lessons.map((l) => (
                <option key={l.id} value={l.id}>
                  {data.pack?.outline.find((p) => p.id === l.partId)?.title}: {l.title}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Segmented legend="Show" value={filter} onChange={(f) => { setFilter(f); setShown(PAGE); }} columns={2} options={[{ value: 'todo', label: 'To decide' }, { value: 'confirmed', label: 'Confirmed' }, { value: 'rejected', label: 'Rejected' }, { value: 'all', label: 'All' }]} />
      </div>

      <p className="mt-3 text-sm" role="status">
        {candidates.length} possible links for {words} {words === 1 ? 'word' : 'words'} of this lesson, in the shortest ayahs each occurs in. The course meaning appears once in {counts.unique}, more than once in {counts.ambiguous}, and not at all in {counts.divergent}. You have confirmed {confirmed}, covering {covered} of {words} words{noted > 0 ? `, and marked ${noted} as a different wording` : ''}. Two confirmed links for a word are enough for its exercises.
      </p>
      <p className="mt-1 text-xs text-ink-soft">{scripted ? 'These proposals were made by the alignment script (npm run translation:align) from this exact course and translation.' : 'These proposals were worked out on this device just now. The alignment script (npm run translation:align) makes the same ones ahead of time.'}</p>

      <ul className="mt-3 space-y-3">
        {list.slice(0, shown).map((c) => (
          <CandidateCard key={c.id} c={c} review={byId.get(c.id)} data={data} />
        ))}
      </ul>
      {list.length === 0 ? <p className="mt-3 text-sm text-ink-soft">Nothing in this list.</p> : null}
      {list.length > shown ? (
        <Button className="mt-3" onClick={() => setShown(shown + PAGE)}>
          Show {Math.min(PAGE, list.length - shown)} more
        </Button>
      ) : null}

      <Panel className="mt-5">
        <h3 className="font-semibold">Carry your decisions to every copy</h3>
        <p className="mt-1 text-sm text-ink-soft">
          Decisions are saved on this device and travel to your other devices with sync.{' '}
          {sync?.on
            ? sync.pendingDecisions > 0
              ? `${sync.pendingDecisions} ${sync.pendingDecisions === 1 ? 'is' : 'are'} waiting to be sent.`
              : 'All of them are in the cloud copy.'
            : 'Sync is off on this device, so they stay here until it is turned on.'}{' '}
          {(reviews ?? []).length} {(reviews ?? []).length === 1 ? 'decision' : 'decisions'} on this device. To build them into the app as well, download them and run <code>npm run translation:links -- --apply translation-links.json</code> in the project.
        </p>
        <Button className="mt-3" disabled={(reviews ?? []).length === 0} onClick={exportAll}>
          Download decisions
        </Button>
      </Panel>
    </div>
  );
}

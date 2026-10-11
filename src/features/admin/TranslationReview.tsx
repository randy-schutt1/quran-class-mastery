'use client';

import { useMemo, useState } from 'react';
import { AyahText, ayahRef, WordArabic } from '@/components/arabic';
import { Button, Field, inputClass, Notice, Panel, Segmented } from '@/components/ui';
import { candidatesFor, translationCredit, versePieces, type Candidate, type MappingReview, type MappingsFile, type Span } from '@/domain/alignment';
import { isVocabEligible } from '@/domain/content';
import { useLive } from '@/lib/use-live';
import { downloadText } from '@/services/backup';
import { logError } from '@/services/logs';
import { clearMappingReview, mappingReviews, saveMappingReview } from '@/services/translation';
import type { StudyData } from '../data';
import { VerseText } from '../session/verse';

// Owner tools: confirm, adjust or reject the link between a word of an ayah
// and the words that render it in the translation. The app proposes; a person
// decides. Only a confirmed link is ever used in an exercise.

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
  const [choice, setChoice] = useState(0);
  const [adjusting, setAdjusting] = useState(false);
  const [range, setRange] = useState<[number, number] | null>(null);
  const [busy, setBusy] = useState(false);
  if (!translation || !example || !vocab) return null;
  const verse = translation.byAyah.get(c.exampleId.slice('quran:'.length));
  if (!verse) return null;
  const words = verseWords(verse.text);
  const picked: Span | null = range ? { start: words[range[0]].start, end: words[range[1]].end } : null;
  const span = review?.english ?? picked ?? c.spans[choice] ?? null;

  const save = (status: MappingReview['status'], english: Span | null) => {
    setBusy(true);
    saveMappingReview({ id: c.id, vocabId: c.vocabId, exampleId: c.exampleId, segmentIndex: c.segmentIndex, token: c.token, status, english, reviewedBy: 'owner', reviewedAt: new Date().toISOString(), translationVersion: translation.source.version, translationSha256: translation.sha256 })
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
        </p>
        <span className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${review?.status === 'reviewed' ? 'border-emerald text-emerald-strong' : review?.status === 'rejected' ? 'border-danger text-danger' : 'border-line text-ink-soft'}`}>
          {review?.status === 'reviewed' ? 'Confirmed by you' : review?.status === 'rejected' ? 'Rejected by you' : c.kind === 'unique' ? 'Meaning appears once' : c.kind === 'ambiguous' ? `Meaning appears ${c.spans.length} times` : 'Meaning does not appear'}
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
          <p className="text-sm text-ink-soft">Decided {review.reviewedAt.slice(0, 10)}.</p>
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
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="primary" busy={busy} disabled={!picked} onClick={() => save('reviewed', picked)}>
              Confirm these words
            </Button>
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
          {c.kind === 'divergent' ? <p className="mb-2 text-sm text-ink-soft">The translators used other words here than your course lists. You can mark their words, or reject the link. A link confirmed this way accepts their wording and your course’s meaning alike.</p> : null}
          <div className="flex flex-wrap gap-2">
            {c.spans.length > 0 ? (
              <Button variant="primary" busy={busy} onClick={() => save('reviewed', c.spans[choice])}>
                Confirm
              </Button>
            ) : null}
            <Button onClick={() => setAdjusting(true)}>{c.spans.length > 0 ? 'Mark other words' : 'Mark the words'}</Button>
            <Button variant="danger" busy={busy} onClick={() => save('rejected', null)}>
              Reject
            </Button>
          </div>
        </div>
      )}
    </Panel>
  );
}

export function TranslationReview({ data }: { data: StudyData }) {
  const reviews = useLive(mappingReviews, []).data;
  const firstOpen = data.lessons.find((l) => data.vocab.some((v) => v.lessonId === l.id && data.recallByVocab.has(v.id)))?.id ?? data.lessons[0]?.id ?? '';
  const [lessonId, setLessonId] = useState(firstOpen);
  const [filter, setFilter] = useState<Filter>('todo');
  const [shown, setShown] = useState(PAGE);
  const quran = data.quran;
  const translation = data.translation;

  const candidates = useMemo(() => {
    if (!quran || !translation) return [];
    const rank = { unique: 0, ambiguous: 1, divergent: 2 } as const;
    return data.vocab
      .filter((v) => v.lessonId === lessonId && isVocabEligible(v))
      .flatMap((v) => candidatesFor(v, quran, translation))
      .sort((a, b) => rank[a.kind] - rank[b.kind]);
  }, [data.vocab, lessonId, quran, translation]);

  if (!translation || !quran) {
    return (
      <Notice tone="info" title="This copy of the app does not carry an English verse translation">
        <p>Two-language exercises need one, and none is built in by default. On the Mac that holds the project:</p>
        <ol className="mt-1 list-decimal pl-5">
          <li>
            <code>npm run translation:fetch</code> downloads the translation from QuranEnc.com and records its version and checksum.
          </li>
          <li>
            Build with <code>QCM_BUNDLE_TRANSLATION=1</code> to carry it in that copy.
          </li>
        </ol>
        <p className="mt-2">It is left out of the hosted copy until the publisher’s permission is settled. Until then every stage uses exercises that need no translation, and nothing is shown as a translation of an ayah.</p>
      </Notice>
    );
  }

  const byId = new Map((reviews ?? []).map((r) => [r.id, r]));
  const counts = { unique: 0, ambiguous: 0, divergent: 0 };
  for (const c of candidates) counts[c.kind] += 1;
  const mine = candidates.filter((c) => byId.has(c.id));
  const confirmed = mine.filter((c) => byId.get(c.id)?.status === 'reviewed').length;
  const list = candidates.filter((c) => {
    const r = byId.get(c.id);
    return filter === 'all' ? true : filter === 'todo' ? !r : filter === 'confirmed' ? r?.status === 'reviewed' : r?.status === 'rejected';
  });
  const words = new Set(candidates.map((c) => c.vocabId)).size;
  const covered = new Set(mine.filter((c) => byId.get(c.id)?.status === 'reviewed').map((c) => c.vocabId)).size;

  const exportAll = () => {
    const file: MappingsFile = { format: 'qcm-translation-links', version: 1, translation: { key: translation.source.key, version: translation.source.version, sha256: translation.sha256 }, mappings: [...(reviews ?? [])].sort((a, b) => a.id.localeCompare(b.id)) };
    downloadText('translation-links.json', `${JSON.stringify(file, null, 1)}\n`);
  };

  return (
    <div>
      <Notice tone="info" title="What this is for">
        A link ties one word of an ayah to the words that render it in the translation. The app proposes a link where your course’s meaning for the word appears in the verse. You confirm it, mark other words, or reject it. Only confirmed links are used, in gap-fill exercises in both directions. The app works out none of this for itself and treats nothing here as checked until you have decided.
      </Notice>
      <p className="mt-3 text-sm text-ink-soft">{translationCredit(translation.source)}. Its text is shown and stored unchanged.</p>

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
        {candidates.length} possible links for {words} {words === 1 ? 'word' : 'words'} of this lesson, in the shortest ayahs each occurs in. The course meaning appears once in {counts.unique}, more than once in {counts.ambiguous}, and not at all in {counts.divergent}. You have confirmed {confirmed}, covering {covered} of {words} words. Two confirmed links for a word are enough for its exercises.
      </p>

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
          Decisions are saved on this device and included in backups. To build them into the app, download them and run <code>npm run translation:links -- --apply translation-links.json</code> in the project. {(reviews ?? []).length} {(reviews ?? []).length === 1 ? 'decision' : 'decisions'} on this device.
        </p>
        <Button className="mt-3" disabled={(reviews ?? []).length === 0} onClick={exportAll}>
          Download decisions
        </Button>
      </Panel>
    </div>
  );
}

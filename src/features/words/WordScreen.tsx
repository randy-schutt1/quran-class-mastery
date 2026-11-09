'use client';

import { Star } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { ayahRef, AyahText, WordArabic } from '@/components/arabic';
import { Button, EmptyState, inputClass, LinkButton, Loading, Notice, Panel, StageBadge, StatusBadge } from '@/components/ui';
import { isVocabEligible, usableSegmentIndex } from '@/domain/content';
import { formatOf, FORMATS, isGameAnswer } from '@/domain/formats';
import { needsAnotherApproach, STAGE_HELP, stageOf } from '@/domain/mastery';
import { PATH } from '@/domain/path-config';
import { lookAlikes, sameSpelling } from '@/domain/planner';
import { predictedRecall } from '@/domain/scheduler';
import { cardIdOf, type AnnotationRow, type EventRow, type Skill, type VocabRow } from '@/domain/types';
import { useLive, useNow } from '@/lib/use-live';
import { formatDateShort, formatRelativeDue } from '@/lib/time';
import { logError } from '@/services/logs';
import { saveAnnotation } from '@/services/plans';
import { policyOf } from '@/services/study';
import { describeStorageError, getDb } from '@/storage/db';
import { QuranWordAyahs } from '../ayahs/QuranAyahs';
import { useStudyData, type StudyData } from '../data';
import { LIST_TITLE } from './WordsScreen';
import { VERB_FORM_LABEL, verbFormsOf } from '@/domain/verb-forms';

const SKILL_LABEL: Record<Skill, string> = { recall: 'Arabic to meaning', produce: 'Meaning to Arabic', context: 'In an ayah' };
const TASK_LABEL: Record<string, string> = { teach: 'Read as a new word', flashcard: 'Flashcard', typed: 'Typed', recognition: 'Multiple choice', production: 'Meaning to Arabic', context: 'In an ayah' };

function outcomeText(e: EventRow): string {
  if (e.taskType === 'teach') return 'viewed';
  if (e.outcome === 'correct') return e.unaided ? (e.repeatInSession ? 'correct (same-session repeat)' : 'correct, unaided') : 'correct with a hint';
  return e.outcome === 'revealed' ? 'shown the answer' : 'missed';
}

function Word() {
  const id = useSearchParams().get('id') ?? '';
  const { data } = useStudyData();
  if (!data) return <Loading />;
  const v = data.vocabById.get(id);
  if (!v) {
    return (
      <EmptyState title="That word is not in your course" action={<LinkButton href="/words/" variant="primary">Back to Words</LinkButton>}>
        The link may be from an older course pack.
      </EmptyState>
    );
  }
  return <WordDetail key={v.id} v={v} data={data} />;
}

function WordDetail({ v, data }: { v: VocabRow; data: StudyData }) {
  const id = v.id;
  const now = useNow();
  const history = useLive(() => getDb().events.where('vocabId').equals(id).toArray(), [id]).data;
  const note = data.annotations.get(id);
  const [draft, setDraft] = useState<Pick<AnnotationRow, 'note' | 'mnemonic' | 'transliteration'>>(() => ({ note: note?.note ?? '', mnemonic: note?.mnemonic ?? '', transliteration: note?.transliteration ?? '' }));
  const [newAnswer, setNewAnswer] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const tz = data.profile.timezone;
  const policy = policyOf(data.settings);
  const eligible = isVocabEligible(v);
  const examples = v.exampleIds.map((x) => data.exampleById.get(x)).filter((e): e is NonNullable<typeof e> => !!e);
  const usable = examples.map((e) => ({ e, i: usableSegmentIndex(e, v.id) })).filter((x) => x.i >= 0);
  const twins = sameSpelling(data.vocab, v);
  const similar = lookAlikes(data.vocab, v).filter((o) => o.arabic !== v.arabic);
  const dirty = draft.note !== (note?.note ?? '') || draft.mnemonic !== (note?.mnemonic ?? '') || draft.transliteration !== (note?.transliteration ?? '');

  const save = async (patch: Partial<Omit<AnnotationRow, 'vocabId' | 'updatedAt'>>, message: string) => {
    setError(null);
    try {
      await saveAnnotation(v.id, patch);
      setSaved(message);
      window.setTimeout(() => setSaved(null), 2500);
    } catch (err) {
      void logError('word.annotation', err);
      setError(describeStorageError(err));
    }
  };

  const recent = [...(history ?? [])].sort((a, b) => b.happenedAt.localeCompare(a.happenedAt)).slice(0, 12);

  return (
    <div>
      <p className="mb-2 text-sm">
        <Link href="/words/" className="inline-flex min-h-11 items-center text-emerald-strong underline underline-offset-2">
          Back to Words
        </Link>
      </p>

      <Panel>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold">{v.meanings.join(' / ')}</h1>
            <p className="text-sm text-ink-soft">{v.category}{v.morphology?.measure && v.morphology.measure !== v.category ? `, ${v.morphology.measure}` : ''}</p>
          </div>
          <Button variant="quiet" aria-pressed={!!note?.favorite} onClick={() => void save({ favorite: !note?.favorite }, note?.favorite ? 'Removed from favourites' : 'Added to favourites')} className="px-3">
            <Star aria-hidden className={`h-5 w-5 ${note?.favorite ? 'fill-gold text-gold' : ''}`} />
            <span>{note?.favorite ? 'Favourite' : 'Add favourite'}</span>
          </Button>
        </div>
        <div className="mt-3 border-b-2 border-gold/50 pb-2 text-center">
          <WordArabic text={v.arabic} size="prompt" className="block" />
        </div>
        {data.settings.showTransliteration && note?.transliteration ? <p className="mt-2 text-center text-sm italic text-ink-soft">Your transliteration: {note.transliteration}</p> : null}
        {data.settings.showTransliteration && v.transliteration ? <p className="mt-1 text-center text-sm italic text-ink-soft">As the list writes it: {v.transliteration}</p> : null}
        <FromTheLists v={v} />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <StatusBadge status={v.status} />
          <span className="text-sm text-ink-soft">
            {v.evidence.some((e) => e.checkedBy === 'owner') ? 'You have reviewed this entry.' : v.evidence.length > 0 ? `${v.evidence.length} automated or agent ${v.evidence.length === 1 ? 'check' : 'checks'} on record; not reviewed by you.` : 'No checks on record. The pack’s own “verified” flag is an inherited claim.'}
          </span>
        </div>
        {!eligible ? (
          <Notice tone="warn" className="mt-3" title="Held back from practice" action={<LinkButton href={`/admin/?review=${encodeURIComponent(v.id)}`}>Review it in Owner tools</LinkButton>}>
            {v.evidence.find((e) => e.note)?.note ?? 'A check on this entry did not pass, so it is not practised or counted until you decide.'}
          </Notice>
        ) : null}
        {needsAnotherApproach(data.recallByVocab.get(v.id), { misses: PATH.leechMisses, lapses: PATH.leechLapses }) ? (
          <Notice tone="warn" className="mt-3" title="This word needs another approach">
            It has been missed again and again, and more of the same drill is unlikely to fix it. Try one of these: write your own reminder below; read it in a few ayahs further down this page; compare it with the entries it resembles; or, if you keep giving a wording that means the same, add it to the accepted answers. It no longer holds a Path step back, and it is still reviewed.
          </Notice>
        ) : null}
        {v.spellingNotes.map((n) => (
          <Notice key={n.code} tone="info" className="mt-3" title="Spelling note">
            {n.note}
          </Notice>
        ))}
        {twins.length > 0 ? <p className="mt-3 text-sm">Same spelling, other entries: {twins.map((t) => t.meanings.join(' / ')).join('; ')}.</p> : null}
        {similar.length > 0 ? (
          <div className="mt-3 text-sm">
            <p className="font-semibold">Easy to confuse with</p>
            <ul className="mt-1 divide-y divide-line">
              {similar.slice(0, 6).map((o) => (
                <li key={o.id}>
                  <Link href={`/word/?id=${encodeURIComponent(o.id)}`} className="flex min-h-11 items-center justify-between gap-3">
                    <span>{o.meanings.join(' / ')}</span>
                    <WordArabic text={o.arabic} size="row" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </Panel>

      <Panel className="mt-3" aria-labelledby="word-skills">
        <h2 id="word-skills" className="font-semibold">Your record, by skill</h2>
        <ul className="mt-2 divide-y divide-line text-sm">
          {(Object.keys(SKILL_LABEL) as Skill[]).map((skill) => {
            const row = data.scheduleByCard.get(cardIdOf(v.id, skill));
            // Being shown a word is meeting it for recall; the other skills start with their own first answer.
            const stage = stageOf(row, now, tz, policy, skill === 'recall' && data.met.has(v.id));
            const predicted = row ? predictedRecall(row, now) : null;
            const off = !data.profile.enabledSkills.includes(skill);
            return (
              <li key={skill} className="py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{SKILL_LABEL[skill]}</span>
                  <StageBadge stage={stage} />
                </div>
                <p className="text-ink-soft">
                  {row
                    ? `${row.stats.attempts} scored ${row.stats.attempts === 1 ? 'attempt' : 'attempts'}; ${row.stats.delayedCorrect} of ${row.stats.delayedAttempts} unaided after a gap; unaided on ${row.stats.successDates.length} separate ${row.stats.successDates.length === 1 ? 'day' : 'days'}. Next review ${formatRelativeDue(row.due, now, tz)}.`
                    : skill === 'context' && usable.length === 0
                      ? 'No usable ayah example for this word.'
                      : off
                        ? 'Not started. This skill is switched off in Settings.'
                        : STAGE_HELP[stage]}
                  {predicted !== null ? ` Scheduler’s estimate of recall now: about ${Math.round(predicted * 100)}% (a prediction).` : ''}
                </p>
              </li>
            );
          })}
        </ul>
        {recent.length > 0 ? (
          <details className="mt-2 text-sm">
            <summary className="inline-flex min-h-11 cursor-pointer items-center underline underline-offset-2">Recent attempts ({recent.length})</summary>
            <ul className="divide-y divide-line">
              {recent.map((e) => (
                <li key={e.id} className="flex justify-between gap-3 py-1.5">
                  <span>{formatDateShort(e.studyDate)}, {isGameAnswer(e) ? FORMATS[formatOf(e)].label : TASK_LABEL[e.taskType]}{e.exam ? ' (exam)' : isGameAnswer(e) ? ' (game)' : ''}</span>
                  <span className="text-ink-soft">{outcomeText(e)}</span>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </Panel>

      <Panel className="mt-3" aria-labelledby="word-notes">
        <h2 id="word-notes" className="font-semibold">Your notes</h2>
        <p className="text-sm text-ink-soft">Personal, stored on this device, and never treated as course content.</p>
        <div className="mt-3 space-y-3">
          <div>
            <label htmlFor="w-note" className="block text-sm font-medium">Note</label>
            <textarea id="w-note" rows={3} maxLength={2000} className={`${inputClass} mt-1 py-2`} value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} />
          </div>
          <div>
            <label htmlFor="w-mnemonic" className="block text-sm font-medium">Reminder shown with the answer</label>
            <input id="w-mnemonic" maxLength={500} className={`${inputClass} mt-1`} value={draft.mnemonic} onChange={(e) => setDraft({ ...draft, mnemonic: e.target.value })} />
          </div>
          <div>
            <label htmlFor="w-translit" className="block text-sm font-medium">Your transliteration</label>
            <input id="w-translit" maxLength={120} className={`${inputClass} mt-1`} value={draft.transliteration} onChange={(e) => setDraft({ ...draft, transliteration: e.target.value })} aria-describedby="w-translit-hint" />
            <p id="w-translit-hint" className="mt-1 text-sm text-ink-soft">{v.transliteration ? 'Yours is shown in place of the list’s after the answer, when transliteration is on in Settings.' : 'The workbook has no transliteration and the app does not generate one. Yours is shown after the answer when transliteration is on in Settings.'}</p>
          </div>
          <Button variant="primary" disabled={!dirty} onClick={() => void save({ note: draft.note, mnemonic: draft.mnemonic, transliteration: draft.transliteration }, 'Notes saved')}>
            Save notes
          </Button>
        </div>
        <div className="mt-4 border-t border-line pt-3">
          <h3 className="text-sm font-semibold">Extra answers accepted in typed practice</h3>
          {(note?.acceptedAnswers ?? []).length === 0 ? <p className="text-sm text-ink-soft">None yet. Add wording you consider equivalent to the pack&rsquo;s gloss.</p> : null}
          <ul className="mt-1 flex flex-wrap gap-2">
            {(note?.acceptedAnswers ?? []).map((a) => (
              <li key={a} className="flex items-center gap-1 rounded-full border border-line pl-3 text-sm">
                {a}
                <button type="button" aria-label={`Remove ${a}`} className="flex h-11 w-9 items-center justify-center text-ink-soft" onClick={() => void save({ acceptedAnswers: (note?.acceptedAnswers ?? []).filter((x) => x !== a) }, 'Removed')}>
                  ×
                </button>
              </li>
            ))}
          </ul>
          <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (newAnswer.trim()) { void save({ acceptedAnswers: [...(note?.acceptedAnswers ?? []), newAnswer.trim()] }, 'Answer added'); setNewAnswer(''); } }}>
            <label htmlFor="w-accept" className="sr-only">Add an accepted answer</label>
            <input id="w-accept" className={inputClass} value={newAnswer} onChange={(e) => setNewAnswer(e.target.value)} placeholder="Add an accepted answer" />
            <Button type="submit" disabled={!newAnswer.trim()}>Add</Button>
          </form>
        </div>
        <p className="mt-2 min-h-5 text-sm text-emerald-strong" role="status" aria-live="polite">{saved}</p>
        {error ? <Notice tone="error" title="Not saved">{error}</Notice> : null}
      </Panel>

      <Panel className="mt-3" aria-labelledby="word-context">
        <h2 id="word-context" className="font-semibold">In ayahs</h2>
        {examples.length === 0 ? (
          <p className="mt-1 text-sm text-ink-soft">The pack has no ayah example for this word.</p>
        ) : (
          <>
            <p className="text-sm text-ink-soft">
              {usable.length} of {examples.length} {examples.length === 1 ? 'example is' : 'examples are'} used in practice. Each ayah&rsquo;s wording was checked against a published Uthmani text. No translation is stored.
            </p>
            <ul className="mt-2 space-y-3">
              {usable.map(({ e, i }) => (
                <li key={e.id} className="rounded-[var(--radius-control)] border border-line px-3 py-3">
                  <AyahText example={e} segmentIndex={i} />
                  <p className="mt-1 text-center text-sm text-ink-soft">{ayahRef(e)}</p>
                </li>
              ))}
            </ul>
            {usable.length < examples.length ? <p className="mt-2 text-sm text-ink-soft">{examples.length - usable.length} held back because the highlighted word could not be tied to this entry with confidence. Review them in Owner tools.</p> : null}
          </>
        )}
      </Panel>

      {data.quran ? (
        <Panel className="mt-3" aria-labelledby="word-quran">
          <h2 id="word-quran" className="font-semibold">Across the Qur&rsquo;an</h2>
          <QuranWordAyahs quran={data.quran} vocabId={v.id} />
        </Panel>
      ) : null}
    </div>
  );
}

export function WordScreen() {
  return (
    <Suspense fallback={<Loading />}>
      <Word />
    </Suspense>
  );
}

/**
 * What the Top 500 lists say about an entry: which list, the count it prints and the count found in the files here,
 * and a verb's forms. Each form was found as written in the Qur'an; its place is a link to tanzil.net.
 */
function FromTheLists({ v }: { v: VocabRow }) {
  const lists = (v.lists ?? []).filter((l) => LIST_TITLE[l]);
  const forms = verbFormsOf(v);
  if (lists.length === 0 && forms.length === 0) return null;
  const f = v.frequency;
  const by = f?.countedBy === 'dictionary-form' ? 'with this dictionary form, in the grammar file' : f?.countedBy === 'whole-words' ? 'with these words, in the Qur’an text' : 'with this written form, in the grammar file';
  return (
    <div className="mt-3 rounded-[var(--radius-control)] border border-line px-3 py-2 text-sm">
      <p>
        On the {lists.map((l) => LIST_TITLE[l]).join(' and ')} {lists.length === 1 ? 'list' : 'lists'} (Yaqeen Books, Quran Memorization Guide)
        {v.sourceRef.label && v.id.startsWith('yq-') ? `, ${v.sourceRef.label}` : ''}.
        {f?.book != null ? ` The list counts ${f.book.toLocaleString()} ${f.book === 1 ? 'verse' : 'verses'}` : ''}
        {f?.book != null && f.counted != null ? `; ${f.counted.toLocaleString()} ${f.counted === 1 ? 'ayah has' : 'ayahs have'} it ${by}.` : f?.book != null ? '.' : ''}
      </p>
      {forms.length > 0 ? (
        <>
          <p className="mt-2 font-semibold">Forms of this verb</p>
          <dl className="mt-1 grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] items-center gap-x-4 gap-y-1">
            {forms.map((x) => (
              <div key={x.name} className="contents">
                <dt className="min-w-0 text-ink-soft">{VERB_FORM_LABEL[x.name]}</dt>
                <dd className="flex min-w-0 flex-wrap items-center justify-end gap-x-2">
                  <WordArabic text={x.arabic} size="row" />
                  {x.place ? (
                    <a className="inline-flex min-h-11 min-w-11 items-center justify-center text-xs text-emerald-strong underline underline-offset-2" href={`https://tanzil.net/#${x.place}`} target="_blank" rel="noreferrer">
                      {x.place}
                    </a>
                  ) : null}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-1 text-xs text-ink-soft">The forms the list gives that stand as written in the Qur’an. Practise them in Practice → Verb forms.</p>
        </>
      ) : null}
    </div>
  );
}

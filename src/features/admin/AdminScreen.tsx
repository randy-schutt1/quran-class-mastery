'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { ayahRef, AyahText, WordArabic } from '@/components/arabic';
import { Button, Dialog, EmptyState, Field, inputClass, Loading, Notice, PageTitle, Panel, Segmented, STATUS_LABEL, StatusBadge } from '@/components/ui';
import { isVocabEligible, summarizePack } from '@/domain/content';
import { ALGORITHM } from '@/domain/scheduler';
import type { ContentStatus, Evidence, ExampleRow, VocabRow } from '@/domain/types';
import { foldForSearch } from '@/lib/arabic';
import { RUNNING_BUILD } from '@/lib/keep-current';
import { useLive } from '@/lib/use-live';
import { formatDateShort, studyDateOf } from '@/lib/time';
import { APP_VERSION, downloadText } from '@/services/backup';
import { editVocab, setContentStatus, setSegmentLink } from '@/services/content-admin';
import { probeStorage, type StorageHealth } from '@/services/library';
import { audit, logError } from '@/services/logs';
import { describeStorageError, getDb, SCHEMA_VERSION } from '@/storage/db';
import { useStudyData, type StudyData } from '../data';
import { ImportPanel } from '../shared/ImportPanel';

import { TranslationReview } from './TranslationReview';

type Tab = 'course' | 'review' | 'translation' | 'history' | 'diagnostics' | 'logs';
type Queue = 'held' | 'spelling' | 'links' | 'all';

const CHECKER: Record<string, string> = { 'agent-automated': 'Automated check', 'agent-visual': 'Agent, by eye', owner: 'You' };

function EvidenceList({ evidence, inherited }: { evidence: Evidence[]; inherited: boolean }) {
  return (
    <div className="text-sm">
      <p className="font-semibold">Evidence on record</p>
      <ul className="mt-1 space-y-1.5">
        <li className="rounded-md bg-surface-2 px-3 py-1.5">
          <span className="font-medium">Inherited claim:</span> the pack marks this record {inherited ? '“verified”' : 'not verified'}. That flag came with the pack and is not a check made here.
        </li>
        {evidence.length === 0 ? <li className="px-3 text-ink-soft">No checks have been recorded for this record.</li> : null}
        {evidence.map((e, i) => (
          <li key={i} className="rounded-md border border-line px-3 py-1.5">
            <span className="font-medium">{CHECKER[e.checkedBy] ?? e.checkedBy}</span>, {e.checkedAt.slice(0, 10)}: {e.outcome}
            <span className="block text-ink-soft">{e.method}</span>
            {e.note ? <span className="block">{e.note}</span> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function VocabReview({ v, data, onClose }: { v: VocabRow; data: StudyData; onClose: () => void }) {
  const [note, setNote] = useState('');
  const [arabic, setArabic] = useState(v.arabic);
  const [meanings, setMeanings] = useState(v.meanings.join('\n'));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const src = data.pack?.sources.find((s) => s.id === v.sourceRef.sourceId);
  const textChanged = arabic.trim() !== v.arabic || meanings.split('\n').map((m) => m.trim()).filter(Boolean).join('|') !== v.meanings.join('|');

  const run = async (fn: () => Promise<unknown>, message: string) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setDone(message);
      setNote('');
      setReason('');
    } catch (err) {
      void logError('admin.review', err);
      setError((err as Error).message || describeStorageError(err));
    } finally {
      setBusy(false);
    }
  };
  const decide = (status: ContentStatus) => run(() => setContentStatus('vocab', v.id, status, note), `Saved: ${STATUS_LABEL[status]}.`);

  return (
    <Dialog open onClose={onClose} title="Review entry" wide footer={<Button onClick={onClose}>Close</Button>}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-lg font-semibold">{v.meanings.join(' / ')}</p>
          <p className="text-sm text-ink-soft">
            {data.lessonById.get(v.lessonId)?.title}, {v.category}. Revision {v.rev}.
          </p>
        </div>
        <StatusBadge status={v.status} />
      </div>
      <div className="my-3 border-y border-line py-2 text-center">
        <WordArabic text={v.arabic} size="prompt" className="block" />
      </div>
      {v.sourceRef.pdfPage ? (
        <p className="text-sm">
          Compare with{' '}
          <a className="font-semibold underline underline-offset-2" href={`/library/?source=${encodeURIComponent(v.sourceRef.sourceId)}&page=${v.sourceRef.pdfPage}`} target="_blank" rel="noopener">
            {src?.title ?? 'the source'}, PDF page {v.sourceRef.pdfPage}
            {v.sourceRef.printedPage ? ` (printed page ${v.sourceRef.printedPage})` : ''}
          </a>{' '}
          (opens the Library in a new tab).
        </p>
      ) : null}
      {v.spellingNotes.map((n) => (
        <Notice key={n.code} tone="info" className="mt-3" title={`Spelling note (${n.basis === 'observed' ? 'seen on the page' : 'same pattern, not individually compared'})`}>
          {n.note}
        </Notice>
      ))}
      <div className="mt-3">
        <EvidenceList evidence={v.evidence} inherited={v.inheritedVerified} />
      </div>

      <section className="mt-5 border-t border-line pt-4" aria-labelledby="decide">
        <h3 id="decide" className="font-semibold">Your decision</h3>
        <p className="text-sm text-ink-soft">Held-back and rejected entries are not practised or counted. Your note is stored as the evidence for the decision.</p>
        <Field label="What did you compare, and what did you find?">
          {({ id }) => <textarea id={id} rows={2} className={`${inputClass} py-2`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="For example: compared with workbook page 85; matches" />}
        </Field>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button variant="primary" busy={busy} disabled={!note.trim()} onClick={() => void decide('source-checked')}>Checked against source</Button>
          <Button busy={busy} disabled={!note.trim()} onClick={() => void decide('needs-review')}>Hold back</Button>
          <Button variant="danger" busy={busy} disabled={!note.trim()} onClick={() => void decide('rejected')}>Reject</Button>
        </div>
      </section>

      <section className="mt-5 border-t border-line pt-4" aria-labelledby="edit">
        <h3 id="edit" className="font-semibold">Correct the text</h3>
        <p className="text-sm text-ink-soft">Saves a new revision. The previous wording stays in the content history, and your past answers keep pointing at the revision they were given on.</p>
        <div className="mt-2 grid gap-3">
          <Field label="Arabic">
            {({ id }) => <input id={id} lang="ar" dir="rtl" className={`${inputClass} arabic text-2xl`} value={arabic} onChange={(e) => setArabic(e.target.value)} autoComplete="off" spellCheck={false} />}
          </Field>
          <Field label="Meanings, one per line">
            {({ id }) => <textarea id={id} rows={2} className={`${inputClass} py-2`} value={meanings} onChange={(e) => setMeanings(e.target.value)} />}
          </Field>
          <Field label="Why is it changing?" hint="Required. Kept with the history.">
            {({ id, describedBy }) => <input id={id} aria-describedby={describedBy} className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} />}
          </Field>
        </div>
        <Button className="mt-2" busy={busy} disabled={!textChanged || !reason.trim()} onClick={() => void run(() => editVocab(v.id, { arabic, meanings: meanings.split('\n') }, reason), 'Correction saved as a new revision.')}>
          Save correction
        </Button>
        {!textChanged ? <p className="mt-1 text-sm text-ink-soft">Change the Arabic or a meaning to enable saving.</p> : null}
      </section>

      <div className="mt-3 min-h-6" aria-live="polite">
        {done ? <Notice tone="good">{done}</Notice> : null}
        {error ? <Notice tone="error" title="Not saved">{error}</Notice> : null}
      </div>
    </Dialog>
  );
}

function LinkReview({ example, index, data, onClose }: { example: ExampleRow; index: number; data: StudyData; onClose: () => void }) {
  const seg = example.segments[index];
  const v = data.vocabById.get(seg.vocabularyId);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'good' | 'error'; text: string } | null>(null);
  const decide = async (status: ContentStatus) => {
    setBusy(true);
    try {
      await setSegmentLink(example.id, index, status, note);
      setMsg({ tone: 'good', text: status === 'source-checked' ? 'Saved. This example can now be used for this word.' : 'Saved. This highlight will not be used.' });
      setNote('');
    } catch (err) {
      void logError('admin.link', err);
      setMsg({ tone: 'error', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onClose={onClose} title="Review highlighted word" wide footer={<Button onClick={onClose}>Close</Button>}>
      <AyahText example={{ ...example, status: 'source-checked', segments: example.segments.map((s) => ({ ...s, occurrences: 1 })) }} segmentIndex={index} />
      <p className="mt-1 text-center text-sm text-ink-soft">{ayahRef(example)}. Ayah wording: {STATUS_LABEL[example.status].toLowerCase()}.</p>
      <div className="mt-3 rounded-[var(--radius-control)] border border-line p-3">
        <p className="text-sm text-ink-soft">The pack links the highlighted word to this course entry:</p>
        {v ? (
          <div className="mt-1 flex items-center justify-between gap-3">
            <span className="font-semibold">{v.meanings.join(' / ')}</span>
            <WordArabic text={v.arabic} size="word" />
          </div>
        ) : (
          <p className="font-semibold">An entry that is not in the course.</p>
        )}
      </div>
      <p className="mt-3 text-sm font-semibold">Why it is held back</p>
      <ul className="list-disc pl-5 text-sm">
        {seg.linkNotes.length ? seg.linkNotes.map((n) => <li key={n}>{n}</li>) : <li>No reason recorded.</li>}
        {seg.occurrences > 1 ? <li>The highlighted text occurs {seg.occurrences} times in this ayah, so the highlight is ambiguous and stays unused whatever you decide here.</li> : null}
      </ul>
      <p className="mt-2 text-sm text-ink-soft">The link was generated by matching text, which cannot tell which sense a word has in an ayah. Decide from the ayah&rsquo;s meaning with your teacher or a translation you trust; this app stores no translation.</p>
      <Field label="What did you check?">
        {({ id }) => <textarea id={id} rows={2} className={`${inputClass} mt-2 py-2`} value={note} onChange={(e) => setNote(e.target.value)} />}
      </Field>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button variant="primary" busy={busy} disabled={!note.trim()} onClick={() => void decide('source-checked')}>The link is right</Button>
        <Button variant="danger" busy={busy} disabled={!note.trim()} onClick={() => void decide('rejected')}>Not this entry</Button>
      </div>
      <div className="mt-3 min-h-6" aria-live="polite">{msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}</div>
    </Dialog>
  );
}

function CourseTab({ data }: { data: StudyData }) {
  const summary = useMemo(() => (data.pack ? summarizePack({ pack: data.pack, lessons: data.lessons, vocabulary: data.vocab, examples: data.examples }) : null), [data]);
  // The workbook's checks are counted over the workbook's entries; the entries added from the Top 500 lists have their own line.
  const workbook = data.vocab.filter((v) => !v.linkAs);
  const added = data.vocab.filter((v) => v.linkAs);
  const agent = workbook.filter((v) => v.evidence.some((e) => e.checkedBy === 'agent-visual')).length;
  const automated = workbook.filter((v) => v.evidence.filter((e) => e.checkedBy === 'agent-automated').length >= 2 && v.evidence.filter((e) => e.checkedBy === 'agent-automated').every((e) => e.outcome === 'match')).length;
  const transliterated = data.vocab.filter((v) => v.transliteration).length;
  const counted = data.vocab.filter((v) => v.frequency?.book != null).length;
  const withForms = data.vocab.filter((v) => v.forms).length;
  return (
    <div className="space-y-4">
      {data.pack && summary ? (
        <Panel aria-labelledby="c-installed">
          <h2 id="c-installed" className="text-lg font-semibold">Installed course</h2>
          <p className="text-sm">
            {data.pack.title}. Version {data.pack.version}, installed {formatDateShort(studyDateOf(data.pack.activatedAt, data.profile.timezone))}.
            {data.pack.legacy ? ' Inherited format: no check evidence came with it.' : ''}
          </p>
          <div className="mt-3 overflow-x-auto" tabIndex={0} role="region" aria-label="Lessons and words by part, scrollable">
            <table className="w-full min-w-[26rem] text-left text-sm">
              <caption className="sr-only">Lessons and words by part</caption>
              <thead>
                <tr className="border-b border-line text-ink-soft">
                  <th scope="col" className="py-1.5 font-medium">Part</th>
                  <th scope="col" className="py-1.5 font-medium">Lessons</th>
                  <th scope="col" className="py-1.5 font-medium">Words</th>
                  <th scope="col" className="py-1.5 font-medium">Usable</th>
                  <th scope="col" className="py-1.5 font-medium">Held back</th>
                </tr>
              </thead>
              <tbody>
                {summary.byPart.map((p) => (
                  <tr key={p.partId} className="border-b border-line">
                    <th scope="row" className="py-1.5 font-normal">{p.title}</th>
                    <td>{p.lessons}</td>
                    <td>{p.vocabulary}</td>
                    <td>{p.eligible}</td>
                    <td>{p.quarantined}</td>
                  </tr>
                ))}
                <tr className="font-semibold">
                  <th scope="row" className="py-1.5">All</th>
                  <td>{summary.lessons}</td>
                  <td>{summary.vocabulary.total}</td>
                  <td>{summary.vocabulary.eligible}</td>
                  <td>{summary.vocabulary.quarantined}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
            <li>
              Course outline: {summary.outlineSlots} slots, {summary.lessons} with a lesson in the pack.
              {summary.slotsNotInPack.length > 0 ? ` Not in the pack: ${data.pack.outline.flatMap((p) => p.slots).filter((s) => s.status === 'not-in-pack').map((s) => s.title ?? s.slotId).join(', ')}. Shown on the Path as reference reading and never counted.` : ''}
            </li>
            <li>Word checks: {automated} passed both automated checks (gloss on the cited page, and the right letters on its row); {agent} were compared by eye by the build agent; {summary.vocabulary.ownerVerified} reviewed by you. Automated checks do not confirm vowel marks.</li>
            <li>{summary.vocabulary.withSpellingNotes} words carry a spelling note and remain usable.</li>
            <li>
              Ayah examples: {summary.examples.eligible} of {summary.examples.total} have wording checked against a published text. {summary.segments.usable} of {summary.segments.total} highlighted-word links are usable, giving context practice for {summary.wordsWithContext} words.
            </li>
            {added.length > 0 ? (
              <li>
                Common words and phrases: {added.length} entries from the Top 500 Words and Top 500 Phrases lists, each found in the Qur&rsquo;an text or its grammar file by the build agent&rsquo;s script, none reviewed by you. {transliterated} entries carry a list&rsquo;s transliteration, {counted} its count, and {withForms} verbs their forms.
              </li>
            ) : null}
            <li>{added.length > 0 ? 'The workbook has no transliteration, audio, frequency counts or ayah translations. The Top 500 lists give a transliteration and a count for the entries they list, and nothing else of these.' : 'The pack has no transliteration, audio, frequency counts or ayah translations, so the app shows none.'}</li>
          </ul>
        </Panel>
      ) : (
        <EmptyState title="No course is installed">Import a course pack below. Nothing is practised until you do.</EmptyState>
      )}
      <Panel aria-labelledby="c-import">
        <h2 id="c-import" className="mb-2 text-lg font-semibold">{data.pack ? 'Replace or update the course' : 'Import a course'}</h2>
        <ImportPanel installed={!!data.pack} />
      </Panel>
      {data.pack ? (
        <Panel aria-labelledby="c-sources">
          <h2 id="c-sources" className="text-lg font-semibold">Sources named by the pack</h2>
          <ul className="mt-2 divide-y divide-line text-sm">
            {data.pack.sources.map((s) => (
              <li key={s.id} className="py-2">
                <p className="font-medium">{s.title}</p>
                <p className="text-ink-soft">
                  {s.role}.{s.pages ? ` ${s.pages} pages.` : ''}
                  {s.printedPageOffset ? ` Printed page = PDF page minus ${s.printedPageOffset}.` : ''}
                  {s.rightsNote ? ` ${s.rightsNote}` : ''}
                </p>
                {s.sha256 ? <p className="break-all text-xs text-ink-soft">SHA-256 {s.sha256}</p> : null}
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
    </div>
  );
}

function ReviewTab({ data, initial }: { data: StudyData; initial: string | null }) {
  const [queue, setQueue] = useState<Queue>('held');
  const [query, setQuery] = useState('');
  const [openVocab, setOpenVocab] = useState<string | null>(initial);
  const [openLink, setOpenLink] = useState<{ id: string; index: number } | null>(null);
  const [shown, setShown] = useState(40);

  const held = data.vocab.filter((v) => !isVocabEligible(v));
  const spelling = data.vocab.filter((v) => v.spellingNotes.length > 0);
  const links = data.examples.flatMap((e) => e.segments.map((s, index) => ({ e, s, index })).filter((x) => x.s.linkStatus === 'needs-review'));
  const tokens = foldForSearch(query).split(' ').filter(Boolean);
  const matches = (v: VocabRow) => tokens.length === 0 || tokens.every((t) => foldForSearch(`${v.arabic} ${v.meanings.join(' ')} ${v.id} ${data.lessonById.get(v.lessonId)?.title ?? ''}`).includes(t));
  const words = (queue === 'held' ? held : queue === 'spelling' ? spelling : data.vocab).filter(matches);
  const linkRows = links.filter(({ s }) => {
    const v = data.vocabById.get(s.vocabularyId);
    return !!v && matches(v);
  });
  const current = openVocab ? data.vocabById.get(openVocab) : undefined;
  const currentLink = openLink ? data.exampleById.get(openLink.id) : undefined;

  return (
    <div>
      <Segmented
        legend="Queue"
        hideLegend
        value={queue}
        onChange={(q) => { setQueue(q); setShown(40); }}
        columns={2}
        options={[
          { value: 'held', label: `Words held back (${held.length})` },
          { value: 'spelling', label: `Spelling notes (${spelling.length})` },
          { value: 'links', label: `Ayah links held back (${links.length})` },
          { value: 'all', label: `All words (${data.vocab.length})` },
        ]}
      />
      <div className="mt-3">
        <label htmlFor="admin-search" className="sr-only">Filter this queue</label>
        <input id="admin-search" type="search" dir="auto" className={inputClass} placeholder="Filter by Arabic, meaning, lesson or id" value={query} onChange={(e) => { setQuery(e.target.value); setShown(40); }} />
      </div>
      <p className="mt-2 text-sm text-ink-soft" role="status">
        {queue === 'links' ? `${linkRows.length} highlighted-word links` : `${words.length} words`}
        {queue === 'held' ? '. These are not practised until you decide.' : queue === 'spelling' ? '. These are practised as stored; the note is shown on the word page.' : queue === 'links' ? '. Their ayah text is fine; only the link to a course entry is in doubt.' : ''}
      </p>

      {queue !== 'links' ? (
        words.length === 0 ? (
          <div className="mt-3"><EmptyState title={query ? 'Nothing matches the filter' : 'Nothing waiting here'}>{query ? 'Clear the filter to see the whole queue.' : 'No record in this queue needs a decision.'}</EmptyState></div>
        ) : (
          <ul className="mt-3 divide-y divide-line rounded-[var(--radius-card)] border border-line bg-surface">
            {words.slice(0, shown).map((v) => (
              <li key={v.id}>
                <button type="button" onClick={() => setOpenVocab(v.id)} className="flex min-h-14 w-full items-center justify-between gap-3 px-4 py-2 text-left hover:bg-surface-2">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{v.meanings.join(' / ')}</span>
                    <span className="block truncate text-sm text-ink-soft">{data.lessonById.get(v.lessonId)?.title}{v.sourceRef.pdfPage ? `, PDF page ${v.sourceRef.pdfPage}` : ''}</span>
                    <span className="mt-0.5 flex flex-wrap gap-1.5"><StatusBadge status={v.status} />{v.evidence.some((e) => e.checkedBy === 'owner') ? <span className="rounded-full border border-emerald px-2 py-0.5 text-xs font-semibold text-emerald-strong">Reviewed by you</span> : null}</span>
                  </span>
                  <WordArabic text={v.arabic} size="row" className="shrink-0" />
                </button>
              </li>
            ))}
          </ul>
        )
      ) : linkRows.length === 0 ? (
        <div className="mt-3"><EmptyState title="Nothing waiting here">No highlighted-word link needs a decision.</EmptyState></div>
      ) : (
        <ul className="mt-3 divide-y divide-line rounded-[var(--radius-card)] border border-line bg-surface">
          {linkRows.slice(0, shown).map(({ e, s, index }) => {
            const v = data.vocabById.get(s.vocabularyId);
            return (
              <li key={`${e.id}:${index}`}>
                <button type="button" onClick={() => setOpenLink({ id: e.id, index })} className="flex min-h-14 w-full items-center justify-between gap-3 px-4 py-2 text-left hover:bg-surface-2">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{v?.meanings.join(' / ')}</span>
                    <span className="block truncate text-sm text-ink-soft">{ayahRef(e)}: {s.linkNotes[0] ?? 'held back'}</span>
                  </span>
                  <span lang="ar" dir="rtl" className="arabic arabic-row shrink-0">{s.text}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {(queue === 'links' ? linkRows.length : words.length) > shown ? (
        <Button className="mt-3 w-full" onClick={() => setShown((n) => n + 40)}>Show 40 more</Button>
      ) : null}

      {current ? <VocabReview key={current.id} v={current} data={data} onClose={() => setOpenVocab(null)} /> : null}
      {currentLink && openLink ? <LinkReview key={`${openLink.id}:${openLink.index}`} example={currentLink} index={openLink.index} data={data} onClose={() => setOpenLink(null)} /> : null}
    </div>
  );
}

function HistoryTab({ data }: { data: StudyData }) {
  const rows = useLive(() => getDb().contentHistory.orderBy('id').reverse().limit(100).toArray(), []).data;
  if (!rows) return <Loading />;
  if (rows.length === 0) return <EmptyState title="No content changes yet">Edits, review decisions and course re-imports are listed here with their reason and the previous text.</EmptyState>;
  return (
    <ul className="divide-y divide-line rounded-[var(--radius-card)] border border-line bg-surface text-sm">
      {rows.map((r) => {
        const v = r.entityType === 'vocab' ? data.vocabById.get(r.entityId) : undefined;
        const snap = r.snapshot as { arabic?: string; meanings?: string[] };
        return (
          <li key={r.id} className="px-4 py-2.5">
            <p className="font-medium">
              {r.entityType === 'vocab' ? (v?.meanings.join(' / ') ?? r.entityId) : `${r.entityType} ${r.entityId}`}
              <span className="font-normal text-ink-soft">, {r.changedAt.slice(0, 10)}, by {r.changedBy === 'owner' ? 'you' : r.changedBy}</span>
            </p>
            <p className="text-ink-soft">{r.reason}</p>
            {snap.arabic && snap.meanings ? (
              <p className="mt-0.5">
                Before (revision {r.rev}): {snap.meanings.join(' / ')} <span lang="ar" dir="rtl" className="arabic arabic-row mx-1">{snap.arabic}</span>
              </p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function DiagnosticsTab({ data }: { data: StudyData }) {
  const [health, setHealth] = useState<StorageHealth | null>(null);
  const [kept, setKept] = useState('Checking…');
  const [build, setBuild] = useState<{ build: string; files: number; bytes: number } | null>(null);
  const [persistMsg, setPersistMsg] = useState<string | null>(null);
  const counts = useLive(async () => {
    const db = getDb();
    const names = ['events', 'schedules', 'sessions', 'days', 'plans', 'annotations', 'milestones', 'vocab', 'examples', 'lessons', 'libraryFiles', 'contentHistory', 'snapshots', 'audit', 'errors'] as const;
    const out: Record<string, number> = {};
    for (const n of names) out[n] = await db[n].count();
    return { counts: out, lastBackupAt: (await db.meta.get('lastBackupAt'))?.value as string | undefined, verno: db.verno };
  }, []).data;

  const check = () => {
    setHealth(null);
    void probeStorage().then(setHealth);
  };
  useEffect(() => {
    void probeStorage().then(setHealth);
    // Nothing of the app should be kept in this browser any more. An old copy
    // of the offline shell is removed when the app starts; this says whether it is gone.
    Promise.all([navigator.serviceWorker?.getRegistrations() ?? [], typeof caches === 'undefined' ? [] : caches.keys()])
      .then(([workers, stores]) => {
        const shells = stores.filter((k) => k.startsWith('qcm-shell-')).length;
        setKept(workers.length === 0 && shells === 0 ? 'None. The app is loaded from the server each time it is opened.' : 'An offline copy from an earlier version is still being removed. Close the app fully and open it again.');
      })
      .catch(() => setKept('Could not be read.'));
    fetch('/build-info.json', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then(setBuild)
      .catch(() => setBuild(null));
  }, []);

  const mbs = (n: number | null) => (n === null ? 'unknown' : `${(n / 1024 / 1024).toFixed(1)} MB`);
  const exportDiagnostics = async () => {
    const db = getDb();
    const payload = {
      generatedAt: new Date().toISOString(),
      app: APP_VERSION,
      schema: { expected: SCHEMA_VERSION, actual: counts?.verno },
      scheduler: ALGORITHM,
      storage: health,
      offlineCopy: kept,
      build: build ? { running: RUNNING_BUILD ?? null, published: build.build, files: build.files, bytes: build.bytes } : null,
      counts: counts?.counts,
      pack: data.pack ? { id: data.pack.id, version: data.pack.version, counts: data.pack.counts } : null,
      lastBackupAt: counts?.lastBackupAt ?? null,
      errors: await db.errors.orderBy('id').reverse().limit(50).toArray(),
      audit: await db.audit.orderBy('id').reverse().limit(100).toArray(),
      note: 'Redacted by design: no course text, no answers, no notes.',
    };
    downloadText(`quran-class-mastery-diagnostics-${payload.generatedAt.slice(0, 10)}.json`, JSON.stringify(payload, null, 2));
    void audit('diagnostics.export', 'diagnostics', 'ok');
  };

  return (
    <div className="space-y-4">
      <Panel aria-labelledby="d-storage">
        <h2 id="d-storage" className="text-lg font-semibold">Storage in this browser</h2>
        <p className="mt-1 text-sm" role="status">
          {health === null ? 'Checking…' : health.ok ? `Working: ${health.detail} (${health.probeMs} ms)` : `Problem: ${health.detail}`}
        </p>
        {health ? (
          <ul className="mt-2 list-disc pl-5 text-sm">
            <li>Used: {mbs(health.usageBytes)} of about {mbs(health.quotaBytes)} this browser allows.</li>
            <li>{health.persisted === null ? 'This browser does not report whether it may clear the data under storage pressure.' : health.persisted ? 'Marked persistent: the browser should not clear it on its own.' : 'Not marked persistent: under storage pressure the browser may clear it. Backups matter.'}</li>
          </ul>
        ) : null}
        <div className="mt-3 flex flex-wrap gap-2">
          <Button onClick={check}>Check again</Button>
          {health && health.persisted === false ? (
            <Button onClick={() => void navigator.storage?.persist?.().then((ok) => { setPersistMsg(ok ? 'The browser agreed to keep this data.' : 'The browser declined. It usually agrees only for installed or frequently used sites.'); check(); })}>
              Ask the browser to keep this data
            </Button>
          ) : null}
        </div>
        {persistMsg ? <p className="mt-2 text-sm" role="status">{persistMsg}</p> : null}
      </Panel>

      <Panel aria-labelledby="d-app">
        <h2 id="d-app" className="text-lg font-semibold">App</h2>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          <dt className="text-ink-soft">Version</dt>
          <dd>{APP_VERSION}</dd>
          <dt className="text-ink-soft">Data schema</dt>
          <dd>{counts ? `${counts.verno} (this build expects ${SCHEMA_VERSION})${counts.verno === SCHEMA_VERSION ? '' : '. Mismatch.'}` : 'Reading…'}</dd>
          <dt className="text-ink-soft">Scheduler</dt>
          <dd>{ALGORITHM}, target recall {Math.round(data.settings.retentionTarget * 100)}%</dd>
          <dt className="text-ink-soft">Build</dt>
          <dd>{RUNNING_BUILD ?? 'development'}{build ? (build.build === RUNNING_BUILD ? `. This is the published build: ${build.files} files, ${mbs(build.bytes)}.` : `. The server now publishes ${build.build}; this copy moves to it when it next comes to the front.`) : ''}</dd>
          <dt className="text-ink-soft">Offline copy</dt>
          <dd>{kept}</dd>
          <dt className="text-ink-soft">Last backup</dt>
          <dd>{counts?.lastBackupAt ? formatDateShort(studyDateOf(counts.lastBackupAt, data.profile.timezone)) : 'None made from this browser'}</dd>
          <dt className="text-ink-soft">Cloud</dt>
          <dd>Not connected. Nothing is synced or uploaded.</dd>
        </dl>
      </Panel>

      <Panel aria-labelledby="d-counts">
        <h2 id="d-counts" className="text-lg font-semibold">Records</h2>
        {counts ? (
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
            {Object.entries(counts.counts).map(([k, n]) => (
              <div key={k} className="flex justify-between gap-2 border-b border-line py-1">
                <dt className="text-ink-soft">{k}</dt>
                <dd className="tabular-nums">{n}</dd>
              </div>
            ))}
          </dl>
        ) : <Loading label="Counting" />}
        <Button className="mt-3" onClick={() => void exportDiagnostics()}>Download diagnostics (no course text)</Button>
      </Panel>
    </div>
  );
}

function LogsTab() {
  const logs = useLive(async () => ({ errors: await getDb().errors.orderBy('id').reverse().limit(60).toArray(), audit: await getDb().audit.orderBy('id').reverse().limit(80).toArray() }), []).data;
  const [confirm, setConfirm] = useState(false);
  if (!logs) return <Loading />;
  return (
    <div className="space-y-4">
      <Panel aria-labelledby="l-errors">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="l-errors" className="text-lg font-semibold">Error log ({logs.errors.length})</h2>
          {logs.errors.length > 0 ? <Button onClick={() => setConfirm(true)}>Clear</Button> : null}
        </div>
        <p className="text-sm text-ink-soft">Kept on this device, at most 300 entries. Arabic text and addresses are stripped before anything is written.</p>
        {logs.errors.length === 0 ? <p className="mt-2 text-sm">No errors recorded.</p> : (
          <ul className="mt-2 divide-y divide-line text-sm">
            {logs.errors.map((e) => (
              <li key={e.id} className="py-2">
                <p className="font-medium">{e.at.replace('T', ' ').slice(0, 19)} UTC, {e.where}</p>
                <p className="break-words text-ink-soft">{e.message}</p>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel aria-labelledby="l-audit">
        <h2 id="l-audit" className="text-lg font-semibold">Activity log</h2>
        <p className="text-sm text-ink-soft">Imports, edits, exports, restores and resets. No course text.</p>
        {logs.audit.length === 0 ? <p className="mt-2 text-sm">Nothing recorded yet.</p> : (
          <ul className="mt-2 divide-y divide-line text-sm">
            {logs.audit.map((a) => (
              <li key={a.id} className="flex flex-wrap justify-between gap-x-3 py-1.5">
                <span><span className="font-medium">{a.action}</span> {a.entity}{a.detail ? `: ${a.detail}` : ''}</span>
                <span className={a.result === 'ok' ? 'text-ink-soft' : 'font-semibold text-danger'}>{a.result}, {a.at.slice(0, 10)}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Dialog open={confirm} onClose={() => setConfirm(false)} title="Clear the error log?" footer={<><Button onClick={() => setConfirm(false)}>Keep it</Button><Button variant="danger" onClick={() => { void getDb().errors.clear(); setConfirm(false); }}>Clear</Button></>}>
        <p>This removes the recorded errors only. Your study data is not affected.</p>
      </Dialog>
    </div>
  );
}

function Admin() {
  const params = useSearchParams();
  const review = params.get('review');
  const { data } = useStudyData();
  const [tab, setTab] = useState<Tab>(review ? 'review' : 'course');
  if (!data) return <Loading />;
  return (
    <div>
      <PageTitle title="Owner tools" lead="Course content, review decisions and diagnostics. These are tools, not a lock: anyone who can open this browser can use them." />
      <Segmented
        legend="Section"
        hideLegend
        value={tab}
        onChange={setTab}
        columns={3}
        options={[
          { value: 'course', label: 'Course' },
          { value: 'review', label: 'Review' },
          { value: 'translation', label: 'Translation' },
          { value: 'history', label: 'History' },
          { value: 'diagnostics', label: 'Diagnostics' },
          { value: 'logs', label: 'Logs' },
        ]}
      />
      <div className="mt-4">
        {tab === 'course' ? <CourseTab data={data} /> : null}
        {tab === 'review' ? (data.vocab.length === 0 ? <EmptyState title="No course is installed">Import a course in the Course section first.</EmptyState> : <ReviewTab data={data} initial={review} />) : null}
        {tab === 'translation' ? <TranslationReview data={data} /> : null}
        {tab === 'history' ? <HistoryTab data={data} /> : null}
        {tab === 'diagnostics' ? <DiagnosticsTab data={data} /> : null}
        {tab === 'logs' ? <LogsTab /> : null}
      </div>
    </div>
  );
}

export function AdminScreen() {
  return (
    <Suspense fallback={<Loading />}>
      <Admin />
    </Suspense>
  );
}

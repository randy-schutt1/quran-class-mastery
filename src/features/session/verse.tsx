'use client';

import { useState } from 'react';
import { footnoteFor, translationCredit, versePieces, type MappingReview, type Span, type TranslationIndex } from '@/domain/alignment';
import { QURAN_EXAMPLE_PREFIX, quranExampleId } from '@/domain/quran';
import type { ExampleRow, SessionItem, VocabRow } from '@/domain/types';
import type { StudyData } from '../data';

// A verse of the translation, always drawn from its stored text, unchanged:
// brackets, footnote marks and all. A hidden span is not drawn until the card
// is answered.

/** The mapping a card was built from, if this copy still has it and it may still be asked about. */
export function mappingOf(data: StudyData, item: SessionItem, vocab: VocabRow): MappingReview | null {
  return item.mappingId ? (data.mappings.get(vocab.id)?.find((m) => m.id === item.mappingId) ?? null) : null;
}

/** The link a "notice the wording" card shows. Kept apart from the links exercises may ask about. */
export function noticeOf(data: StudyData, item: SessionItem, vocab: VocabRow): MappingReview | null {
  return item.mappingId ? (data.notices.get(vocab.id)?.find((m) => m.id === item.mappingId) ?? null) : null;
}

/**
 * One verse of the translation. `span` is the part tied to the Arabic word:
 * shown marked, or left out as a gap. Footnote marks open their note. The
 * credit names the translation, its publisher and its version; `credit={false}`
 * leaves it out inside an ayah's box on a card, where the translation is
 * credited on Words in ayahs and in Settings instead.
 */
export function VerseText({ translation, exampleId, span, hide = false, credit = true }: { translation: TranslationIndex; exampleId: string; span: Span | null; hide?: boolean; credit?: boolean }) {
  const [note, setNote] = useState<string | null>(null);
  const verse = translation.byAyah.get(exampleId.slice(QURAN_EXAMPLE_PREFIX.length));
  if (!verse) return null;
  const parts: React.ReactNode[] = [];
  for (const piece of versePieces(verse.text)) {
    if (piece.kind === 'note') {
      const body = footnoteFor(verse.footnotes, piece.text);
      // A small raised number with a finger-sized tap area: the box is 44px and is pulled in by negative margins, so the line keeps its shape.
      parts.push(
        <button key={piece.start} type="button" disabled={!body} aria-label={`Footnote ${piece.text.slice(1, -1)}`} aria-expanded={note === piece.text} onClick={() => setNote(note === piece.text ? null : piece.text)} className="-mx-2.5 -my-3 inline-flex min-h-11 min-w-11 items-center justify-center rounded align-super text-xs text-emerald-strong underline">
          {piece.text.slice(1, -1)}
        </button>,
      );
      continue;
    }
    if (piece.kind === 'supplied' || !span || span.end <= piece.start || span.start >= piece.start + piece.text.length) {
      parts.push(<span key={piece.start} className={piece.kind === 'supplied' ? 'text-ink-soft' : undefined}>{piece.text}</span>);
      continue;
    }
    const from = Math.max(0, span.start - piece.start);
    const to = Math.min(piece.text.length, span.end - piece.start);
    parts.push(
      <span key={piece.start}>
        {piece.text.slice(0, from)}
        {hide ? <span className="verse-gap" role="img" aria-label="missing words" /> : <mark className="rounded bg-gold-wash px-0.5 text-ink underline decoration-gold decoration-2 underline-offset-4">{piece.text.slice(from, to)}</mark>}
        {piece.text.slice(to)}
      </span>,
    );
  }
  const noteBody = note ? footnoteFor(verse.footnotes, note) : null;
  return (
    <div>
      <p lang={translation.source.key.startsWith('english') ? 'en' : undefined} className="text-[1.05rem] leading-relaxed">
        {parts}
      </p>
      {noteBody ? (
        <p className="mt-2 rounded-[var(--radius-control)] bg-surface-2 px-3 py-2 text-sm" role="note">
          {note} {noteBody}
        </p>
      ) : null}
      {credit ? (
        <p className="mt-2 text-xs text-ink-soft">
          {translationCredit(translation.source)}.{' '}
          <a className="underline" href={translation.source.page} target="_blank" rel="noreferrer">
            Source
          </a>
          . Shown unchanged; words in square brackets were added by the translators.
        </p>
      ) : null}
    </div>
  );
}

/**
 * The verse of the translation inside an ayah's box, between the ayah and its
 * place, when this copy of the app has the translation. Shown whole and
 * unchanged. `span` marks (or, with `hide`, leaves out) the words a person has
 * confirmed stand for the Arabic word; without one nothing is marked.
 *
 * Where it may stand before the answer: on a card that does not ask what the
 * word means. A card that does ask draws it only once the answer has been
 * given, or with the confirmed words left out.
 */
export function VerseUnder({ data, example, span = null, hide = false }: { data: StudyData; example: ExampleRow; span?: Span | null; hide?: boolean }) {
  const translation = data.translation;
  const id = quranExampleId(example);
  if (!translation || !translation.byAyah.has(id.slice(QURAN_EXAMPLE_PREFIX.length))) return null;
  return (
    <div className="mt-3 border-t border-line pt-3">
      <VerseText translation={translation} exampleId={id} span={span} hide={hide} credit={false} />
    </div>
  );
}

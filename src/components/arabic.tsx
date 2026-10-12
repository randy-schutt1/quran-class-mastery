'use client';

import type { ReactNode } from 'react';
import { withoutVowelMarks } from '@/lib/arabic';
import { highlightRanges } from '@/domain/ayahs';
import type { ExampleRow } from '@/domain/types';

type Size = 'row' | 'word' | 'prompt' | 'ayah';

/** Arabic text: always lang="ar", right-to-left, in the local Arabic face. */
export function Arabic({ children, size = 'row', className = '', as: Tag = 'span', label }: { children: ReactNode; size?: Size; className?: string; as?: 'span' | 'p' | 'div'; label?: string }) {
  return (
    <Tag lang="ar" dir="rtl" aria-label={label} className={`arabic arabic-${size} ${className}`}>
      {children}
    </Tag>
  );
}

/** A course word. `hideMarks` is the learner's prompt-only display option; stored text is unchanged. */
export function WordArabic({ text, size = 'word', hideMarks = false, className = '' }: { text: string; size?: Size; hideMarks?: boolean; className?: string }) {
  return (
    <Arabic size={size} className={className}>
      {hideMarks ? withoutVowelMarks(text) : text}
    </Arabic>
  );
}

/**
 * Ayah text exactly as stored. Only the one highlighted segment is wrapped;
 * no character is added, removed or re-marked, whatever the display settings.
 */
export function AyahText({ example, segmentIndex, className = '' }: { example: ExampleRow; segmentIndex: number | null; className?: string }) {
  const seg = segmentIndex !== null ? example.segments[segmentIndex] : undefined;
  const at = seg ? (seg.at ?? example.arabicText.indexOf(seg.text)) : -1;
  if (!seg || at < 0) {
    return (
      <Arabic as="p" size="ayah" className={`text-center ${className}`}>
        {example.arabicText}
      </Arabic>
    );
  }
  return (
    <Arabic as="p" size="ayah" className={`text-center ${className}`}>
      {example.arabicText.slice(0, at)}
      <mark className="rounded-md bg-gold-wash px-1 text-ink underline decoration-gold decoration-2 underline-offset-[0.45em]">{seg.text}</mark>
      {example.arabicText.slice(at + seg.text.length)}
    </Arabic>
  );
}

/**
 * Ayah text with several known words highlighted and tappable. The text is
 * rebuilt from untouched slices of the stored string, so every character,
 * mark and space is exactly as stored.
 */
export function AyahWords({ example, indexes, active, onPick, className = '' }: { example: ExampleRow; indexes: number[]; active: number | null; onPick: (index: number) => void; className?: string }) {
  const ranges = highlightRanges(example, indexes);
  const parts: ReactNode[] = [];
  let at = 0;
  for (const r of ranges) {
    if (r.start > at) parts.push(example.arabicText.slice(at, r.start));
    parts.push(
      <button key={r.index} type="button" className="ayah-word" aria-pressed={active === r.index} onClick={() => onPick(r.index)}>
        {example.arabicText.slice(r.start, r.end)}
      </button>,
    );
    at = r.end;
  }
  if (at < example.arabicText.length) parts.push(example.arabicText.slice(at));
  return (
    <Arabic as="p" size="ayah" className={`text-center ${className}`}>
      {parts}
    </Arabic>
  );
}

export function ayahRef(example: Pick<ExampleRow, 'surah' | 'ayah'>): string {
  return `Qur’an ${example.surah}:${example.ayah}`;
}

/**
 * The last line of an ayah's box: its place in the Qur'an. For an ayah taken
 * from Tanzil's text the place is a link to tanzil.net, which its licence asks
 * for; the text is credited by name on Words in ayahs and in Settings.
 */
export function AyahSource({ example }: { example: ExampleRow }) {
  const wide = example.sourceRef.sourceId === 'tanzil-uthmani';
  return (
    <p className="mt-2 text-center text-xs text-ink-soft">
      {wide ? (
        <a className="underline" href={`https://tanzil.net/#${example.surah}:${example.ayah}`} target="_blank" rel="noreferrer" aria-label={`${ayahRef(example)}, text from Tanzil Project`} title="Text: Tanzil Project, unchanged">
          {ayahRef(example)}
        </a>
      ) : (
        ayahRef(example)
      )}
    </p>
  );
}

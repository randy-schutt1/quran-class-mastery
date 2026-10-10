'use client';

import type { ReactNode } from 'react';
import { withoutVowelMarks } from '@/lib/arabic';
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
  const at = seg ? example.arabicText.indexOf(seg.text) : -1;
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

export function ayahRef(example: Pick<ExampleRow, 'surah' | 'ayah'>): string {
  return `Qur’an ${example.surah}:${example.ayah}`;
}

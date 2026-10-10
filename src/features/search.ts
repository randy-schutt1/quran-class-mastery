import { isVocabEligible } from '@/domain/content';
import { foldForSearch } from '@/lib/arabic';
import type { StudyData } from './data';

export interface SearchRow {
  key: string;
  kind: 'word' | 'lesson' | 'source' | 'note';
  title: string;
  arabic?: string;
  sub: string;
  href: string;
  text: string;
}

/**
 * In-memory search index over words, meanings, lessons, source labels and
 * personal notes. Matching uses folded text; what is displayed is the stored
 * text, untouched. Ayah text is deliberately not indexed.
 */
export function buildSearchIndex(data: StudyData): SearchRow[] {
  const rows: SearchRow[] = [];
  for (const v of data.vocab) {
    const lesson = data.lessonById.get(v.lessonId);
    const note = data.annotations.get(v.id);
    rows.push({
      key: `w:${v.id}`,
      kind: 'word',
      title: v.meanings.join('; '),
      arabic: v.arabic,
      sub: `${lesson?.title ?? ''}${isVocabEligible(v) ? '' : ' (held back for review)'}`,
      href: `/word/?id=${encodeURIComponent(v.id)}`,
      text: foldForSearch(`${v.arabic} ${v.meanings.join(' ')} ${v.category} ${lesson?.title ?? ''} ${v.sourceRef.label ?? ''} ${note?.transliteration ?? ''}`),
    });
    if (note && (note.note || note.mnemonic)) {
      rows.push({ key: `n:${v.id}`, kind: 'note', title: (note.note || note.mnemonic).slice(0, 90), arabic: v.arabic, sub: `Your note on “${v.meanings[0]}”`, href: `/word/?id=${encodeURIComponent(v.id)}`, text: foldForSearch(`${note.note} ${note.mnemonic}`) });
    }
  }
  for (const l of data.lessons) {
    rows.push({ key: `l:${l.id}`, kind: 'lesson', title: l.title, sub: `${l.vocabularyIds.length} words`, href: `/lesson/?id=${encodeURIComponent(l.id)}`, text: foldForSearch(`${l.title} lesson`) });
  }
  for (const s of data.pack?.sources ?? []) {
    if (s.fileName) rows.push({ key: `s:${s.id}`, kind: 'source', title: s.title, sub: s.role, href: `/library/?source=${encodeURIComponent(s.id)}`, text: foldForSearch(`${s.title} ${s.fileName} source reference`) });
  }
  return rows;
}

export function searchRows(index: SearchRow[], query: string): SearchRow[] {
  const tokens = foldForSearch(query).split(' ').filter(Boolean);
  if (tokens.length === 0) return [];
  return index.filter((r) => tokens.every((t) => r.text.includes(t)));
}

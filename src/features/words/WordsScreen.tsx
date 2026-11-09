'use client';

import { Star } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useRef, useState } from 'react';
import { WordArabic } from '@/components/arabic';
import { Button, EmptyState, Field, inputClass, LinkButton, Loading, PageTitle, StageBadge, StatusBadge, Toggle } from '@/components/ui';
import { isVocabEligible } from '@/domain/content';
import { STAGE_LABEL, overdueDays, stageOf, type Stage } from '@/domain/mastery';
import { isDue } from '@/domain/scheduler';
import { cardIdOf, type Skill, type VocabRow, type WordsListState } from '@/domain/types';
import { compareArabic, foldForSearch } from '@/lib/arabic';
import { useNow } from '@/lib/use-live';
import { formatRelativeDue } from '@/lib/time';
import { saveSettings } from '@/services/plans';
import { policyOf } from '@/services/study';
import { useStudyData, type StudyData } from '../data';

export const DEFAULT_LIST: WordsListState = { query: '', part: '', lesson: '', category: '', stage: '', due: '', status: '', skill: 'recall', favorites: false, sort: 'course', list: '' };

/** The published lists an entry can be on, by the source id the course gives them (scripts/course-merge-yaqeen.mjs). */
export const LIST_TITLE: Record<string, string> = { 'yaqeen-top-500-words': 'Top 500 Words', 'yaqeen-top-500-phrases': 'Top 500 Phrases' };
const PAGE = 60;

const SKILL_LABEL: Record<Skill, string> = { recall: 'Arabic to meaning', produce: 'Meaning to Arabic', context: 'In an ayah' };

export function WordsScreen() {
  const { data } = useStudyData();
  if (!data) return <Loading />;
  return <WordsList data={data} />;
}

function WordsList({ data }: { data: StudyData }) {
  const now = useNow();
  // Restored from the saved list state once; afterwards this screen owns it.
  const [state, setState] = useState<WordsListState>(() => ({ ...DEFAULT_LIST, ...(data.settings.wordsList ?? {}) }));
  const [shown, setShown] = useState(PAGE);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const saveTimer = useRef<number | null>(null);

  const update = (patch: Partial<WordsListState>) => {
    setState((cur) => {
      const next = { ...cur, ...patch };
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => void saveSettings({ wordsList: next }), 500);
      return next;
    });
    setShown(PAGE);
  };

  const index = useMemo(() => {
    return data.vocab.map((v) => {
      const lesson = data.lessonById.get(v.lessonId);
      const note = data.annotations.get(v.id);
      return { v, partId: lesson?.partId ?? '', text: foldForSearch(`${v.arabic} ${v.meanings.join(' ')} ${v.category} ${lesson?.title ?? ''} ${v.sourceRef.label ?? ''} ${v.transliteration ?? ''} ${note?.note ?? ''} ${note?.mnemonic ?? ''} ${note?.transliteration ?? ''}`) };
    });
  }, [data]);

  const view = useMemo(() => {
    const tz = data.profile.timezone;
    const policy = policyOf(data.settings);
    const skill = (state.skill || 'recall') as Skill;
    const tokens = foldForSearch(state.query).split(' ').filter(Boolean);
    const rows = index
      .filter(({ v, partId, text }) => {
        if (tokens.length && !tokens.every((t) => text.includes(t))) return false;
        if (state.part && partId !== state.part) return false;
        if (state.lesson && v.lessonId !== state.lesson) return false;
        if (state.category && v.category !== state.category) return false;
        if (state.list && !v.lists?.includes(state.list)) return false;
        if (state.favorites && !data.annotations.get(v.id)?.favorite) return false;
        if (state.status === 'usable' && !isVocabEligible(v)) return false;
        if (state.status === 'held' && isVocabEligible(v)) return false;
        if (state.status === 'spelling' && v.spellingNotes.length === 0) return false;
        if (state.status === 'checked' && !v.evidence.some((e) => e.checkedBy === 'owner')) return false;
        const row = data.scheduleByCard.get(cardIdOf(v.id, skill));
        if (state.stage && stageOf(row, now, tz, policy, skill === 'recall' && data.met.has(v.id)) !== state.stage) return false;
        if (state.due === 'due' && !(row && isDue(row, now))) return false;
        if (state.due === 'overdue' && !(row && overdueDays(row, now, tz) >= 1)) return false;
        if (state.due === 'scheduled' && !row) return false;
        return true;
      })
      .map(({ v }) => ({ v, row: data.scheduleByCard.get(cardIdOf(v.id, skill)) }));

    const missRate = (r: (typeof rows)[number]) => (r.row && r.row.stats.attempts >= 3 ? 1 - r.row.stats.unaidedCorrect / r.row.stats.attempts : -1);
    const sorters: Record<string, (a: (typeof rows)[number], b: (typeof rows)[number]) => number> = {
      course: (a, b) => a.v.courseOrder - b.v.courseOrder,
      arabic: (a, b) => compareArabic(a.v.arabic, b.v.arabic),
      english: (a, b) => a.v.meanings[0].localeCompare(b.v.meanings[0]),
      due: (a, b) => (a.row?.due ?? '9999').localeCompare(b.row?.due ?? '9999') || a.v.courseOrder - b.v.courseOrder,
      weakest: (a, b) => missRate(b) - missRate(a) || a.v.courseOrder - b.v.courseOrder,
      recent: (a, b) => (b.row?.stats.lastAttemptAt ?? '').localeCompare(a.row?.stats.lastAttemptAt ?? '') || a.v.courseOrder - b.v.courseOrder,
      // The count a list gives, in verses; entries no list counts follow in course order.
      frequency: (a, b) => (b.v.frequency?.book ?? -1) - (a.v.frequency?.book ?? -1) || a.v.courseOrder - b.v.courseOrder,
    };
    rows.sort(sorters[state.sort] ?? sorters.course);
    return { rows, tz, policy, skill };
  }, [data, state, index, now]);

  if (data.vocab.length === 0) {
    return (
      <>
        <PageTitle title="Words" />
        <EmptyState title="No course is installed" action={<LinkButton href="/" variant="primary">Import your course</LinkButton>}>
          Every word of your imported course appears here, searchable in Arabic or English.
        </EmptyState>
      </>
    );
  }

  const activeFilters = (['part', 'lesson', 'category', 'stage', 'due', 'status', 'list'] as const).filter((k) => state[k]).length + (state.favorites ? 1 : 0) + (state.skill !== 'recall' ? 1 : 0);
  const lists = Object.keys(LIST_TITLE).filter((id) => data.vocab.some((v) => v.lists?.includes(id)));
  const counted = data.vocab.some((v) => v.frequency?.book != null);
  const anyActive = activeFilters > 0 || state.query.trim() !== '' || state.sort !== 'course';
  const categories = [...new Set(data.vocab.filter((v) => !state.lesson || v.lessonId === state.lesson).map((v) => v.category))];
  const lessons = data.lessons.filter((l) => !state.part || l.partId === state.part);
  const weakestNote = state.sort === 'weakest' ? view.rows.filter((r) => (r.row?.stats.attempts ?? 0) >= 3).length : null;

  return (
    <div>
      <PageTitle title="Words" lead="Search in Arabic or English. Arabic matches with or without vowel marks." />

      <div className="flex gap-2">
        <div className="min-w-0 flex-1">
          <label htmlFor="words-search" className="sr-only">
            Search words, meanings, lessons and your notes
          </label>
          <input id="words-search" type="search" dir="auto" autoComplete="off" spellCheck={false} className={inputClass} placeholder="Search words and meanings" value={state.query} onChange={(e) => update({ query: e.target.value })} />
        </div>
        <Button aria-expanded={filtersOpen} aria-controls="word-filters" onClick={() => setFiltersOpen((o) => !o)}>
          Filters{activeFilters ? ` (${activeFilters})` : ''}
        </Button>
      </div>

      <div id="word-filters" hidden={!filtersOpen} className="mt-3 rounded-[var(--radius-card)] border border-line bg-surface p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Part">
            {({ id }) => (
              <select id={id} className={inputClass} value={state.part} onChange={(e) => update({ part: e.target.value, lesson: '', category: '' })}>
                <option value="">All parts</option>
                {data.pack?.outline.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Lesson">
            {({ id }) => (
              <select id={id} className={inputClass} value={state.lesson} onChange={(e) => update({ lesson: e.target.value, category: '' })}>
                <option value="">All lessons</option>
                {lessons.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.title}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Category">
            {({ id }) => (
              <select id={id} className={inputClass} value={state.category} onChange={(e) => update({ category: e.target.value })}>
                <option value="">All categories</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Skill" hint="Stage and due date below are shown for this skill.">
            {({ id, describedBy }) => (
              <select id={id} aria-describedby={describedBy} className={inputClass} value={state.skill} onChange={(e) => update({ skill: e.target.value })}>
                {(Object.keys(SKILL_LABEL) as Skill[]).map((k) => (
                  <option key={k} value={k}>
                    {SKILL_LABEL[k]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Learning stage">
            {({ id }) => (
              <select id={id} className={inputClass} value={state.stage} onChange={(e) => update({ stage: e.target.value })}>
                <option value="">Any stage</option>
                {(Object.keys(STAGE_LABEL) as Stage[]).map((k) => (
                  <option key={k} value={k}>
                    {STAGE_LABEL[k]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Reviews">
            {({ id }) => (
              <select id={id} className={inputClass} value={state.due} onChange={(e) => update({ due: e.target.value })}>
                <option value="">Any</option>
                <option value="due">Due now</option>
                <option value="overdue">Overdue by a day or more</option>
                <option value="scheduled">Has a schedule</option>
              </select>
            )}
          </Field>
          {lists.length ? (
            <Field label="On a list">
              {({ id }) => (
                <select id={id} className={inputClass} value={state.list ?? ''} onChange={(e) => update({ list: e.target.value })}>
                  <option value="">Any</option>
                  {lists.map((l) => (
                    <option key={l} value={l}>
                      {LIST_TITLE[l]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          ) : null}
          <Field label="Content check">
            {({ id }) => (
              <select id={id} className={inputClass} value={state.status} onChange={(e) => update({ status: e.target.value })}>
                <option value="">Any</option>
                <option value="usable">Usable in practice</option>
                <option value="held">Held back for review</option>
                <option value="spelling">Has a spelling note</option>
                <option value="checked">Checked by you</option>
              </select>
            )}
          </Field>
        </div>
        <Toggle label="Favourites only" checked={state.favorites} onChange={(v) => update({ favorites: v })} />
      </div>

      <div className="mt-3 flex flex-wrap items-end justify-between gap-2">
        <p className="text-sm" role="status" aria-live="polite">
          <strong>{view.rows.length}</strong> of {data.vocab.length} words
          {weakestNote !== null ? `. ${weakestNote} have the three attempts needed to rank; the rest follow in course order.` : ''}
        </p>
        <div className="flex items-center gap-2">
          <label htmlFor="words-sort" className="text-sm">
            Sort
          </label>
          <select id="words-sort" className={`${inputClass} w-auto`} value={state.sort} onChange={(e) => update({ sort: e.target.value })}>
            <option value="course">Course order</option>
            <option value="arabic">Arabic</option>
            <option value="english">Meaning A to Z</option>
            <option value="due">Next due</option>
            <option value="weakest">Weakest first</option>
            <option value="recent">Recently studied</option>
            <option value="frequency" disabled={!counted}>
              {counted ? 'Most frequent (list counts)' : 'Frequency (not in this pack)'}
            </option>
          </select>
          {anyActive ? (
            <Button variant="quiet" onClick={() => update({ ...DEFAULT_LIST })}>
              Clear all
            </Button>
          ) : null}
        </div>
      </div>

      {view.rows.length === 0 ? (
        <div className="mt-4">
          <EmptyState title="No words match" action={<Button variant="primary" onClick={() => update({ ...DEFAULT_LIST })}>Clear search and filters</Button>}>
            {state.query.trim() ? `Nothing matches “${state.query}”${activeFilters ? ` with ${activeFilters} ${activeFilters === 1 ? 'filter' : 'filters'} on` : ''}.` : `No word fits the ${activeFilters} ${activeFilters === 1 ? 'filter' : 'filters'} you chose.`} Try fewer letters or remove a filter.
          </EmptyState>
        </div>
      ) : (
        <ul className="mt-3 divide-y divide-line rounded-[var(--radius-card)] border border-line bg-surface">
          {view.rows.slice(0, shown).map(({ v, row }) => (
            <WordRow key={v.id} v={v} favorite={!!data.annotations.get(v.id)?.favorite} lesson={data.lessonById.get(v.lessonId)?.title ?? ''} stage={stageOf(row, now, view.tz, view.policy, view.skill === 'recall' && data.met.has(v.id))} due={row ? formatRelativeDue(row.due, now, view.tz) : null} />
          ))}
        </ul>
      )}
      {view.rows.length > shown ? (
        <Button className="mt-3 w-full" onClick={() => setShown((n) => n + PAGE)}>
          Show {Math.min(PAGE, view.rows.length - shown)} more ({view.rows.length - shown} not shown)
        </Button>
      ) : null}
    </div>
  );
}

function WordRow({ v, favorite, lesson, stage, due }: { v: VocabRow; favorite: boolean; lesson: string; stage: Stage; due: string | null }) {
  return (
    <li>
      <Link href={`/word/?id=${encodeURIComponent(v.id)}`} className="flex min-h-16 items-center justify-between gap-3 px-4 py-2 hover:bg-surface-2">
        <span className="min-w-0">
          <span className="flex items-center gap-1.5 font-medium">
            {favorite ? <Star aria-label="Favourite" className="h-4 w-4 shrink-0 fill-gold text-gold" /> : null}
            <span className="truncate">{v.meanings.join(' / ')}</span>
          </span>
          <span className="block truncate text-sm text-ink-soft">
            {lesson}
            {due ? `, ${due}` : ''}
          </span>
          <span className="mt-0.5 flex flex-wrap gap-1.5">{isVocabEligible(v) ? <StageBadge stage={stage} /> : <StatusBadge status={v.status} />}</span>
        </span>
        {/* A phrase of several words may wrap; a single word keeps its width. */}
        <WordArabic text={v.arabic} size="row" className={/\s/.test(v.arabic.trim()) ? 'inline-block min-w-0 max-w-[60%] text-right' : 'shrink-0'} />
      </Link>
    </li>
  );
}

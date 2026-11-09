'use client';

import { useMemo, useState } from 'react';
import { Button, EmptyState, Field, inputClass, LinkButton, Loading, Notice, PageTitle, Panel, Toggle } from '@/components/ui';
import { ayahOverview } from '@/domain/ayahs';
import { quranOverview } from '@/domain/quran';
import { isWeak } from '@/domain/mastery';
import { PATH } from '@/domain/path-config';
import type { QuizMode } from '@/domain/planner';
import { knowsOf } from '../ayahs/QuranAyahs';
import { usePathEvents, useStudyData } from '../data';
import { quizItems, startQuiz, startRepair, startWeekly, weeklyDue } from '../session-start';
import { StartFeedback } from '../shared/OpenSessionDialog';
import { useStart } from '../shared/useStart';

interface ModeInfo {
  mode: QuizMode;
  label: string;
  what: string;
  counts: string;
  examAllowed: boolean;
}

const MODES: ModeInfo[] = [
  { mode: 'flashcard', label: 'Flashcards', what: 'See the Arabic, recall the meaning, then grade yourself.', counts: 'Counts as recall and updates each word’s schedule.', examAllowed: false },
  { mode: 'typed', label: 'Typed recall', what: 'Type the meaning. Close wording is accepted, and you can correct the check.', counts: 'Counts as recall and updates each word’s schedule.', examAllowed: true },
  { mode: 'recognition', label: 'Multiple choice', what: 'Pick the meaning from four. A gentle start for new words.', counts: 'Reported separately. Never counts as recall or moves a schedule.', examAllowed: true },
  { mode: 'context', label: 'Words in ayahs', what: 'Meet a word you have learned inside an ayah, and recall its course meaning. More ayahs open as you learn more words.', counts: 'Practice, until you confirm a word’s link in Owner tools. On a confirmed link it is tracked as its own skill, apart from single-word recall.', examAllowed: true },
  { mode: 'production', label: 'Meaning to Arabic', what: 'See the meaning, say or write the Arabic, then grade yourself.', counts: 'Tracked as its own skill. Optional.', examAllowed: false },
  { mode: 'mixed', label: 'Mixed quiz', what: 'Typed recall, multiple choice and ayah context in turn.', counts: 'Each kind is recorded under its own heading.', examAllowed: true },
  { mode: 'verb-forms', label: 'Verb forms', what: 'See one form of a verb you have met and say which it is: past tense, imperfect tense, imperative, active participle or verbal noun. The forms are those of the Top 500 Words list that stand as written in the Qur’an.', counts: 'Practice. Never counts as recall or moves a schedule.', examAllowed: false },
];

/** How many cards a practice draws. "all" draws every card the selection holds. */
const COUNTS = ['25', '50', '75', '100', 'all'] as const;
type Count = (typeof COUNTS)[number];

export function PracticeScreen() {
  const { data } = useStudyData();
  const pathEvents = usePathEvents();
  const s = useStart();
  const [mode, setMode] = useState<QuizMode>('flashcard');
  const [scope, setScope] = useState('all');
  const [count, setCount] = useState<Count>('25');
  const [exam, setExam] = useState(false);
  const [includeNew, setIncludeNew] = useState(false);

  const info = MODES.find((m) => m.mode === mode) as ModeInfo;
  const lessonIds = useMemo(() => {
    if (!data || scope === 'all') return null;
    if (scope.startsWith('part:')) return data.lessons.filter((l) => l.partId === scope.slice(5)).map((l) => l.id);
    if (scope === 'assignment') return data.plan.assignmentLessonIds;
    return [scope];
  }, [data, scope]);
  const available = useMemo(() => (data ? quizItems(data, { mode, count: Infinity, lessonIds, includeNew, exam: false, title: '' }).length : 0), [data, mode, lessonIds, includeNew]);

  if (!data) return <Loading />;
  if (data.vocab.length === 0) {
    return (
      <>
        <PageTitle title="Practice" />
        <EmptyState title="No course is installed" action={<LinkButton href="/" variant="primary">Import your course</LinkButton>}>
          Practice draws on the words of your imported course.
        </EmptyState>
      </>
    );
  }

  const ayahs = ayahOverview(data.examples, data.vocabById, data.recallByVocab);
  const wide = data.quran ? quranOverview(data.quran, knowsOf(data)) : null;
  const weak = data.schedules.filter((x) => x.skill === 'recall' && (isWeak(x) || x.stats.lastResult === 'fail')).length;
  const isExam = exam && info.examAllowed;
  const scopeLabel = scope === 'all' ? 'all lessons' : scope === 'assignment' ? 'class assignment' : scope.startsWith('part:') ? (data.pack?.outline.find((p) => p.id === scope.slice(5))?.title ?? 'part') : (data.lessonById.get(scope)?.title ?? 'lesson');
  const title = `${isExam ? 'Exam' : info.label}: ${scopeLabel}`;
  const assignment = data.plan.assignmentLessonIds.length > 0;
  const drawn = count === 'all' ? Infinity : Number(count);

  return (
    <div>
      <PageTitle title="Practice" lead="Extra practice outside today’s session. Choose how, on what, and how much." />
      <StartFeedback s={s} />

      {data.openSession ? (
        <Notice tone="info" className="mb-4" title="A session is in progress" action={<LinkButton href="/session/" variant="primary">Resume it</LinkButton>}>
          {data.openSession.title}: {data.openSession.items.filter((i) => i.state === 'done').length} of {data.openSession.items.length} cards done.
        </Notice>
      ) : null}

      <Panel>
        <fieldset>
          <legend className="mb-2 font-semibold">How</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {MODES.map((m) => (
              <label key={m.mode} className={`flex cursor-pointer flex-col rounded-[var(--radius-control)] border px-3 py-2.5 has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-[var(--focus)] ${mode === m.mode ? 'border-emerald bg-emerald-wash' : 'border-line hover:border-ink-soft'}`}>
                <input type="radio" name="mode" className="sr-only" checked={mode === m.mode} onChange={() => setMode(m.mode)} />
                <span className="font-semibold">{m.label}</span>
                <span className="text-sm text-ink-soft">{m.what}</span>
              </label>
            ))}
          </div>
          <p className="mt-2 text-sm">{info.counts}</p>
        </fieldset>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="On what">
            {({ id }) => (
              <select id={id} className={inputClass} value={scope} onChange={(e) => setScope(e.target.value)}>
                <option value="all">All lessons</option>
                {assignment ? <option value="assignment">Class assignment</option> : null}
                {data.pack?.outline.map((p) => (
                  <option key={p.id} value={`part:${p.id}`}>
                    {p.title}
                  </option>
                ))}
                {data.lessons.map((l) => (
                  <option key={l.id} value={l.id}>
                    {data.pack?.outline.find((p) => p.id === l.partId)?.title}: {l.title}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="How many cards">
            {({ id }) => (
              <select id={id} className={inputClass} value={count} onChange={(e) => setCount(e.target.value as Count)}>
                {COUNTS.map((n) => (
                  <option key={n} value={n}>
                    {n === 'all' ? 'All' : n}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>

        <div className="mt-2 divide-y divide-line">
          <Toggle label="Include words I have not started" hint="Off: only words already introduced. On: also tests words you have never seen in the app, which is useful before class." checked={includeNew} onChange={setIncludeNew} />
          <Toggle
            label="Exam mode"
            hint={info.examAllowed ? 'No hints, no feedback until the end, then a results page where you can correct the automatic check.' : 'Not available for self-graded modes: there would be nothing to check at the end.'}
            checked={isExam}
            disabled={!info.examAllowed}
            onChange={setExam}
          />
        </div>

        <p className="mt-3 text-sm" role="status" aria-live="polite">
          {available === 0
            ? mode === 'context'
              ? 'No words in this selection have a usable ayah example yet, or none have been started. Try “Include words I have not started” or a wider selection.'
              : mode === 'verb-forms'
                ? 'No verb with its forms in this selection has been started yet. Try “Include words I have not started” or a wider selection.'
                : 'No words in this selection have been started yet. Learn some from the Path, or turn on “Include words I have not started”.'
            : count === 'all'
                ? `All ${available} available ${available === 1 ? 'card' : 'cards'} will be drawn.`
                : `${Math.min(drawn, available)} cards will be drawn from ${available} available.`}
        </p>
        <Button className="mt-3 w-full sm:w-auto" variant="primary" busy={s.busy} disabled={available === 0} onClick={() => s.start((replace) => startQuiz(data, { mode, count: drawn, lessonIds, includeNew, exam: isExam, title, kind: isExam && scope === 'assignment' ? 'classprep' : undefined }, replace))}>
          Start {isExam ? 'exam' : 'practice'}
        </Button>
      </Panel>

      <Panel className="mt-3">
        <h2 className="font-semibold">Words in ayahs</h2>
        <p className="mt-1 text-sm text-ink-soft">
          {wide
            ? wide.open.length === 0
              ? `No ayah is open yet. Every ayah of the Qur\u2019an that contains a word you learn will appear; ${wide.total.toLocaleString()} are waiting.`
              : `${wide.open.length.toLocaleString()} of the Qur\u2019an\u2019s ${wide.total.toLocaleString()} ayahs have a form of a word you have started. In ${wide.all.toLocaleString()} every word is such a form, and in ${wide.half.toLocaleString()} at least half. Started is not the same as remembered.`
            : ayahs.open.length === 0
            ? `No ayah is open yet. The first opens as soon as you learn a word that appears in one; ${ayahs.total} are waiting.`
            : `${ayahs.open.length} of ${ayahs.total} ayahs are open, with ${ayahs.knownWords} ${ayahs.knownWords === 1 ? 'word' : 'words'} you can spot in them. The rest open as you learn their words.`}
        </p>
        <LinkButton href="/ayahs/" className="mt-3">
          {(wide ? wide.open.length : ayahs.open.length) === 0 ? 'See how it works' : 'Read your ayahs'}
        </LinkButton>
      </Panel>

      <Panel className="mt-3">
        <h2 className="font-semibold">Games</h2>
        <p className="mt-1 text-sm text-ink-soft">Word Rush and Ayah Hunt: quick rounds with the words you have met, for points. They count as study time and never change when a word comes up for review.</p>
        <LinkButton href="/play/" className="mt-3">
          Play a game
        </LinkButton>
      </Panel>

      {pathEvents ? (
        <Panel className="mt-3" aria-label="Weekly mix">
          <h2 className="font-semibold">Weekly mix</h2>
          {(() => {
            const w = weeklyDue(data, pathEvents);
            return (
              <>
                <p className="mt-1 text-sm text-ink-soft">
                  {PATH.weeklyItems} cards spread across everything you have started, older words above all. Ordinary practice with feedback; what you miss shows up as weak.
                  {data.recallByVocab.size < PATH.weeklyItems ? ` It opens once ${PATH.weeklyItems} words have been started (${data.recallByVocab.size} so far).` : w.due ? ` It is due: ${w.daysSince} study ${w.daysSince === 1 ? 'day' : 'days'} and ${w.wordsSince} new ${w.wordsSince === 1 ? 'word' : 'words'} since the last one.` : w.lastDate ? ` Last done ${w.lastDate}.` : ''}
                </p>
                <Button className="mt-3" variant={w.due ? 'primary' : 'secondary'} busy={s.busy} disabled={data.recallByVocab.size < PATH.weeklyItems} onClick={() => s.start((replace) => startWeekly(data, replace))}>
                  Start the weekly mix
                </Button>
              </>
            );
          })()}
        </Panel>
      ) : null}

      <Panel className="mt-3">
        <h2 className="font-semibold">Weak-word repair</h2>
        <p className="mt-1 text-sm text-ink-soft">
          {weak > 0
            ? `${weak} ${weak === 1 ? 'word has' : 'words have'} been missed repeatedly or on the last try. Repair shows each one again beside the entries it is easily confused with, then asks you to recall it.`
            : 'No word is currently marked weak. A word becomes weak after two or more misses in its recent attempts.'}
        </p>
        <Button className="mt-3" busy={s.busy} disabled={weak === 0} onClick={() => s.start((replace) => startRepair(data, replace))}>
          Repair {Math.min(weak, 8)} weak {weak === 1 ? 'word' : 'words'}
        </Button>
      </Panel>

      {assignment ? (
        <Panel className="mt-3">
          <h2 className="font-semibold">Class preparation</h2>
          <p className="mt-1 text-sm text-ink-soft">An exam over your whole class assignment, including words you have not started. The result is shown on Today and in the weekly report.</p>
          <Button className="mt-3" busy={s.busy} onClick={() => s.start((replace) => startQuiz(data, { mode: 'mixed', count: 20, lessonIds: data.plan.assignmentLessonIds, includeNew: true, exam: true, title: 'Class preparation exam', kind: 'classprep' }, replace))}>
            Take the class preparation exam
          </Button>
        </Panel>
      ) : (
        <p className="mt-3 text-sm text-ink-soft">
          Have a class assignment? Set its lessons and date in <a className="underline underline-offset-2" href="/plan/">Study plan</a> and a preparation exam appears here.
        </p>
      )}
    </div>
  );
}

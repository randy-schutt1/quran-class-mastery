'use client';

import { useMemo, useState } from 'react';
import { Button, EmptyState, LinkButton, Loading, PageTitle, percent, Segmented } from '@/components/ui';
import { isVocabEligible } from '@/domain/content';
import { FRESH_HOURS, tierOf } from '@/domain/evidence';
import { isAyahCard, isGameAnswer, isIntroduction } from '@/domain/formats';
import { STAGE_LABEL, stageOf } from '@/domain/mastery';
import { delayedEvidence, exposureOf, splitTries, translatingFigures, tryCounts } from '@/domain/reports';
import { summarizeWeek } from '@/domain/streaks';
import { gameRounds, XP, xpForEvents } from '@/domain/xp';
import type { EventRow, Skill } from '@/domain/types';
import { toCsv } from '@/lib/csv';
import { useNow } from '@/lib/use-live';
import { addDays, formatDateLong, formatDateShort, formatMinutes, studyDateOf, weekStartOf } from '@/lib/time';
import { downloadText } from '@/services/backup';
import { audit } from '@/services/logs';
import { policyOf } from '@/services/study';
import { useEvents, useStudyData } from '../data';

const SKILLS: { skill: Skill; label: string }[] = [
  { skill: 'recall', label: 'Arabic to meaning' },
  { skill: 'context', label: 'Word inside an ayah' },
  { skill: 'produce', label: 'Meaning to Arabic' },
];

export function ReportScreen() {
  const { data } = useStudyData();
  const events = useEvents();
  const now = useNow();
  const [which, setWhich] = useState<'this' | 'last'>('this');

  const view = useMemo(() => {
    if (!data || !events) return null;
    const tz = data.profile.timezone;
    const today = studyDateOf(now, tz);
    const start = addDays(weekStartOf(today), which === 'this' ? 0 : -7);
    const end = addDays(start, 6);
    const inWeek = (e: EventRow) => e.studyDate >= start && e.studyDate <= end;
    const weekEvents = events.filter(inWeek);
    const week = summarizeWeek(new Map(data.days.map((d) => [d.studyDate, d])), data.plans, start, today);
    const introduced = data.schedules.filter((s) => s.skill === 'recall' && studyDateOf(s.introducedAt, tz) >= start && studyDateOf(s.introducedAt, tz) <= end).length;
    // Words first shown as new this week: their earliest introduction card falls in it.
    const firstShown = new Map<string, string>();
    for (const e of events) if (isIntroduction(e) && (firstShown.get(e.vocabId) ?? '\uffff') > e.studyDate) firstShown.set(e.vocabId, e.studyDate);
    const met = [...firstShown.values()].filter((d) => d >= start && d <= end).length;
    const missedIds = new Map<string, number>();
    for (const e of weekEvents) if (e.scored && e.outcome !== 'correct') missedIds.set(e.vocabId, (missedIds.get(e.vocabId) ?? 0) + 1);
    const weak = [...missedIds.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
    const xp = [...xpForEvents(weekEvents).values()].reduce((a, b) => a + b, 0) + week.goalDays * XP.dailyGoal;
    // When each word was last on record is read from the whole log, not only this week's part of it.
    const exposure = exposureOf(events);
    return { tz, today, start, end, weekEvents, week, introduced, met, weak, xp, exposure };
  }, [data, events, now, which]);

  if (!data || !events || !view) return <Loading />;
  if (data.vocab.length === 0) {
    return (
      <>
        <PageTitle title="Weekly report" />
        <EmptyState title="Nothing to report yet" action={<LinkButton href="/" variant="primary">Import your course</LinkButton>}>
          The report is built from your recorded answers.
        </EmptyState>
      </>
    );
  }

  const { tz, start, end, weekEvents, week } = view;
  // Game answers are counted on their own line: they never move a schedule and say nothing about recall.
  const attempts = weekEvents.filter((e) => e.taskType !== 'teach' && !isGameAnswer(e));
  const games = weekEvents.filter((e) => isGameAnswer(e));
  const rounds = gameRounds(games).rounds.length;
  const inAyahs = attempts.filter((e) => isAyahCard(e));
  const single = attempts.filter((e) => !isAyahCard(e));
  const translating = translatingFigures(attempts);
  const policy = policyOf(data.settings);
  const held = data.vocab.filter((v) => !isVocabEligible(v)).length;
  const missingSlots = data.pack?.outline.flatMap((p) => p.slots).filter((s) => s.status === 'not-in-pack') ?? [];
  const dueNow = data.schedules.filter((s) => new Date(s.due).getTime() <= now.getTime()).length;
  const recognition = single.filter((e) => e.taskType === 'recognition');
  const chosen = tryCounts(recognition);

  // Worked out over the whole log, so that a week's export says the same of an answer as the full one.
  const firstTries = new Set(splitTries(events).first.map((e) => e.id));
  const exportEvents = (all: boolean) => {
    const rows = (all ? events : weekEvents).map((e) => {
      const v = data.vocabById.get(e.vocabId);
      // The columns after typed_response say what kind of evidence the answer is: who marked it, how long the word had been out of
      // sight by the cards on record, and whether the card was interrupted. They are added at the end so that a sheet made from an
      // earlier export still lines up.
      const seen = view.exposure.get(e.id);
      return [e.happenedAt, e.studyDate, e.timezone, e.vocabId, v?.arabic ?? '', v?.meanings.join(' / ') ?? '', e.skill, e.taskType, e.outcome, e.rating ?? '', e.unaided, e.hintCount, e.repeatInSession, e.afterTeach, e.exam, e.gapDays ?? '', Math.round(e.activeMs / 1000), e.response ?? '',
        e.format ?? '', e.taskType === 'teach' ? '' : tierOf(e) === 'checked' ? 'app' : tierOf(e) === 'self' ? 'you' : 'you, correcting the app', e.manualOverride, firstTries.has(e.id), seen?.lastSeenAt ?? '', seen?.hoursSince == null ? '' : seen.hoursSince.toFixed(1), seen?.recent ?? false, seen?.cardsBefore ?? 0, e.revealed, !!e.restored, !!e.closed, e.guard !== undefined, isGameAnswer(e)];
    });
    const csv = toCsv(['happened_at_utc', 'study_date', 'timezone', 'word_id', 'arabic', 'meaning', 'skill', 'task', 'outcome', 'rating', 'unaided', 'hints', 'same_session_repeat', 'after_reading', 'exam', 'gap_days', 'active_seconds', 'typed_response', 'exercise', 'marked_by', 'corrected_by_hand', 'first_try_in_session', 'last_card_about_word_utc', 'hours_since_last_card', 'seen_same_day_or_within_12h', 'cards_about_word_before', 'answer_shown', 'card_restored_after_interruption', 'saved_when_session_ended', 'first_response_protected', 'game'], rows);
    downloadText(`quran-class-mastery-attempts-${all ? 'all' : start}.csv`, csv, 'text/csv');
    void audit('export.csv', 'attempts', 'ok', `${rows.length} rows`);
  };
  const exportWords = () => {
    const rows = data.vocab.map((v) => {
      const s = data.recallByVocab.get(v.id);
      return [v.id, data.lessonById.get(v.lessonId)?.title ?? '', v.arabic, v.meanings.join(' / '), v.status, isVocabEligible(v) ? 'yes' : 'no', STAGE_LABEL[stageOf(s, now, tz, policy, data.met.has(v.id))], s?.stats.attempts ?? 0, s?.stats.delayedAttempts ?? 0, s?.stats.delayedCorrect ?? 0, s?.stats.successDates.length ?? 0, s?.due ?? '', data.annotations.get(v.id)?.note ?? ''];
    });
    const csv = toCsv(['word_id', 'lesson', 'arabic', 'meaning', 'content_status', 'usable', 'stage', 'scored_attempts', 'attempts_after_gap', 'unaided_after_gap', 'days_recalled_unaided', 'next_due_utc', 'my_note'], rows);
    downloadText(`quran-class-mastery-words-${view.today}.csv`, csv, 'text/csv');
    void audit('export.csv', 'words', 'ok', `${rows.length} rows`);
  };

  return (
    <div>
      <div className="no-print">
        <PageTitle title="Weekly report" lead="A printable summary of one week, from your recorded answers." action={<Button variant="primary" onClick={() => window.print()}>Print</Button>} />
        <Segmented legend="Week" hideLegend value={which} onChange={setWhich} options={[{ value: 'this', label: 'This week' }, { value: 'last', label: 'Last week' }]} columns={2} />
      </div>

      <article className="print-plain mt-4 rounded-[var(--radius-card)] border border-line bg-surface p-5">
        <h2 className="text-xl font-bold">Quran Class Mastery: week of {formatDateLong(start)}</h2>
        <p className="text-sm text-ink-soft">
          {formatDateShort(start)} to {formatDateShort(end)}, {tz.replace(/_/g, ' ')}. Generated {formatDateShort(view.today)}.
        </p>

        <h3 className="mt-5 font-semibold">Time and consistency</h3>
        <div className="mt-2 overflow-x-auto" role="region" aria-label="Study time for each day of the week, table" tabIndex={0}>
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Study time for each day of the week</caption>
          <thead>
            <tr className="border-b border-line text-ink-soft">
              <th scope="col" className="py-1.5 font-medium">Day</th>
              <th scope="col" className="py-1.5 font-medium">Planned</th>
              <th scope="col" className="py-1.5 font-medium">Active time</th>
              <th scope="col" className="py-1.5 font-medium">Result</th>
            </tr>
          </thead>
          <tbody>
            {week.days.map((d) => (
              <tr key={d.date} className="border-b border-line">
                <th scope="row" className="py-1.5 font-normal">{formatDateShort(d.date)}</th>
                <td>{d.beforeStart ? 'Before you started' : d.planned ? 'Study day' : 'Rest day'}</td>
                <td className="tabular-nums">{d.future ? '' : formatMinutes(d.activeMs + (data.days.find((x) => x.studyDate === d.date)?.teachMs ?? 0))}</td>
                <td>{d.future ? 'Upcoming' : d.goalMet ? 'Goal met' : d.studied ? 'Studied' : d.planned ? 'Not studied' : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        <p className="mt-2 text-sm">
          {week.studiedDays} study {week.studiedDays === 1 ? 'day' : 'days'}; goal met on {week.goalDays}; {week.plannedDaysStudied} of the planned days so far studied
          {week.adherence !== null ? ` (${Math.round(week.adherence * 100)}%)` : ''}.
        </p>

        <h3 className="mt-5 font-semibold">Work done</h3>
        <ul className="mt-1 list-disc pl-5 text-sm">
          <li>
            {attempts.length} attempts: {single.filter((e) => e.scored).length} moved a review date, {single.filter((e) => !e.scored && e.taskType !== 'recognition').length} were practice that moved none, {recognition.length} multiple choice, and {inAyahs.length} {inAyahs.length === 1 ? 'word' : 'words'} in whole ayahs.
          </li>
          <li>{view.met} new {view.met === 1 ? 'word' : 'words'} met (shown as new); {view.introduced} started recall (first answered from memory).</li>
          <li>{attempts.filter((e) => e.hintCount > 0).length} answers used a hint; {attempts.filter((e) => e.scored && (e.repeatInSession || e.afterTeach)).length} were same-session practice.</li>
          {games.length > 0 ? <li>{games.length} game {games.length === 1 ? 'answer' : 'answers'} in {rounds} {rounds === 1 ? 'round' : 'rounds'}. They count as study time and never move a review date.</li> : null}
          {data.settings.showXp ? <li>{view.xp} points (effort only).</li> : null}
        </ul>

        <h3 className="mt-5 font-semibold">Translating ayahs</h3>
        {inAyahs.length === 0 ? (
          <p className="text-sm">No whole ayah was translated this week.</p>
        ) : (
          <ul className="mt-1 list-disc pl-5 text-sm">
            {(
              [
                ['ar', 'Arabic to English'],
                ['en', 'English to Arabic'],
              ] as const
            ).map(([way, label]) => {
              const t = translating[way];
              return (
                <li key={way}>
                  {label}: {t.ayahs} {t.ayahs === 1 ? 'ayah' : 'ayahs'}, {t.right} of {t.words} words right{t.practice > 0 ? ` (${t.practice} practice)` : ''}.
                </li>
              );
            })}
          </ul>
        )}

        <h3 className="mt-5 font-semibold">Recall after a gap, this week</h3>
        <div className="mt-2 overflow-x-auto" role="region" aria-label="Recall on a later study date, table" tabIndex={0}>
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Unaided recall on a later study date, by skill and by who marked the answer</caption>
          <thead>
            <tr className="border-b border-line text-ink-soft">
              <th scope="col" className="py-1.5 font-medium">Skill</th>
              <th scope="col" className="py-1.5 font-medium">Checked by the app</th>
              <th scope="col" className="py-1.5 font-medium">Marked by you</th>
            </tr>
          </thead>
          <tbody>
            {SKILLS.map(({ skill, label }) => {
              const d = delayedEvidence(weekEvents, skill, null, view.exposure);
              const say = (r: typeof d.checked) => (r.attempts === 0 ? 'No attempts' : `${r.correct} of ${r.attempts} (${percent(r.rate)}${r.smallSample ? ', small sample' : ''})`);
              return (
                <tr key={skill} className="border-b border-line">
                  <th scope="row" className="py-1.5 font-normal">
                    {label}
                    {d.corrected > 0 || d.recent.attempts > 0 ? (
                      <span className="block text-xs text-ink-soft">
                        {[d.corrected > 0 ? `${d.corrected} more counted by your own correction` : '', d.recent.attempts > 0 ? `${d.recent.correct} of ${d.recent.attempts} more with the word seen recently` : ''].filter(Boolean).join('; ')}
                      </span>
                    ) : null}
                  </th>
                  <td className="tabular-nums">{say(d.checked)}</td>
                  <td className="tabular-nums">{say(d.self)}</td>
                </tr>
              );
            })}
            <tr>
              <th scope="row" className="py-1.5 font-normal">Multiple choice (recognition), first tries</th>
              <td className="tabular-nums" colSpan={2}>
                {chosen.first.attempts === 0 ? 'No attempts' : `${chosen.first.correct} of ${chosen.first.attempts} (${percent(chosen.first.rate)})`}
                {chosen.repeat.attempts > 0 ? `; cards that came back: ${chosen.repeat.correct} of ${chosen.repeat.attempts}` : ''}
              </td>
            </tr>
          </tbody>
        </table>
        </div>
        <p className="mt-1 text-xs text-ink-soft">
          Unaided right answers out of answers given on a later study date than the card&rsquo;s previous scored answer. Hinted answers, same-session repeats, answers given right after reading a word, and answers given with the word on screen earlier the same day or within {FRESH_HOURS} hours are excluded. Wrong answers are included. Answers you corrected by hand are counted apart, not in either column.
        </p>

        <h3 className="mt-5 font-semibold">Missed most this week</h3>
        {view.weak.length === 0 ? (
          <p className="text-sm">No recall attempt was missed this week{attempts.filter((e) => e.scored).length === 0 ? ' (none were made)' : ''}.</p>
        ) : (
          <ul className="mt-1 text-sm">
            {view.weak.map(([id, n]) => {
              const v = data.vocabById.get(id);
              return v ? (
                <li key={id} className="flex items-baseline justify-between gap-3 border-b border-line py-1">
                  <span>{v.meanings.join(' / ')}</span>
                  <span className="flex items-baseline gap-3">
                    <span lang="ar" dir="rtl" className="arabic arabic-row">{v.arabic}</span>
                    <span className="tabular-nums text-ink-soft">{n}×</span>
                  </span>
                </li>
              ) : null;
            })}
          </ul>
        )}

        <h3 className="mt-5 font-semibold">Course content</h3>
        <ul className="mt-1 list-disc pl-5 text-sm">
          <li>{data.vocab.filter((v) => isVocabEligible(v) && data.met.has(v.id)).length} of {data.vocab.length - held} usable words met so far; {data.recallByVocab.size} have a recall answer.</li>
          <li>{held} {held === 1 ? 'entry is' : 'entries are'} held back for review and not practised.</li>
          {missingSlots.map((s) => (
            <li key={s.slotId}>Not in the pack: {s.title ?? s.slotId} (reference reading only).</li>
          ))}
          <li>{data.vocab.filter((v) => v.evidence.some((e) => e.checkedBy === 'owner')).length} entries reviewed by you; the rest are as supplied by the pack with automated checks.</li>
        </ul>

        <h3 className="mt-5 font-semibold">Plan for next week</h3>
        <ul className="mt-1 list-disc pl-5 text-sm">
          <li>{data.plan.dailyMinutes} minutes on {data.plan.weekdays.length} {data.plan.weekdays.length === 1 ? 'day' : 'days'} a week, up to {data.plan.newPerDay} new words a day.</li>
          <li>{dueNow} {dueNow === 1 ? 'review is' : 'reviews are'} due right now.</li>
          {view.weak.length >= 3 ? <li>Run a weak-word repair on the words above before adding more new ones.</li> : null}
          {week.adherence !== null && week.adherence < 0.6 ? <li>Fewer than 6 in 10 planned days were studied. A shorter daily goal or fewer planned days may be easier to keep.</li> : null}
          {data.plan.classDate ? <li>Class date: {formatDateLong(data.plan.classDate)}.</li> : null}
        </ul>
      </article>

      <section className="no-print mt-4" aria-labelledby="exports">
        <h2 id="exports" className="font-semibold">Export</h2>
        <p className="text-sm text-ink-soft">CSV files open in a spreadsheet. They contain your course words, so keep them private. Cells a spreadsheet could run as a formula are neutralised.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button onClick={() => exportEvents(false)}>This week&rsquo;s attempts (CSV)</Button>
          <Button onClick={() => exportEvents(true)}>All attempts (CSV)</Button>
          <Button onClick={exportWords}>Word status (CSV)</Button>
          <LinkButton href="/settings/#data">Full backup (JSON)</LinkButton>
        </div>
      </section>
    </div>
  );
}

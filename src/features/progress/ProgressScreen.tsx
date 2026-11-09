'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { WordArabic } from '@/components/arabic';
import { Bar, Button, Disclosure, EmptyState, IconButton, LinkButton, Loading, Notice, PageTitle, Panel, percent, Stat } from '@/components/ui';
import { FRESH_HOURS } from '@/domain/evidence';
import { STAGE_HELP, STAGE_LABEL, type Stage } from '@/domain/mastery';
import { checkMeasures } from '@/domain/path';
import { buildProgressReport, classReadiness, ratio, type Cost, type DelayedEvidence, type Ratio } from '@/domain/reports';
import { isPlannedDay, monthGrid, studyStart } from '@/domain/streaks';
import { XP } from '@/domain/xp';
import { useLive, useNow } from '@/lib/use-live';
import { addDays, formatDateShort, formatMinutes, studyDateOf } from '@/lib/time';
import { policyOf } from '@/services/study';
import { getDb } from '@/storage/db';
import { useEvents, useSessions, useStudyData } from '../data';
import { pathOf, startRepair } from '../session-start';
import { StartFeedback } from '../shared/OpenSessionDialog';
import { LevelBar } from '../play/LevelBar';
import { useStart } from '../shared/useStart';

function RatioLine({ label, r, note }: { label: string; r: Ratio; note?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-2">
      <div className="min-w-0">
        <p className="font-medium">{label}</p>
        {note ? <p className="text-sm text-ink-soft">{note}</p> : null}
      </div>
      <p className="shrink-0 text-right">
        <span className="text-lg font-bold tabular-nums">{percent(r.rate)}</span>
        {r.attempts > 0 ? (
          <span className="block text-sm text-ink-soft">
            {r.correct} of {r.attempts}
            {r.smallSample ? ', small sample' : ''}
          </span>
        ) : null}
      </p>
    </div>
  );
}

/** Minutes per word for the two groups of words, each with the number of words it rests on. */
function CostLine({ label, c }: { label: string; c: { steps: Cost; earlier: Cost } }) {
  const say = (x: Cost) => (x.minutesPerWord === null ? 'none yet' : `${x.minutesPerWord < 10 ? x.minutesPerWord.toFixed(1) : Math.round(x.minutesPerWord)} min a word (${x.words} ${x.words === 1 ? 'word' : 'words'}${x.words < 10 ? ', small sample' : ''})`);
  return (
    <div className="py-2">
      <p className="font-medium">{label}</p>
      <p className="text-sm text-ink-soft">
        Learned in steps: {say(c.steps)}. Introduced earlier: {say(c.earlier)}.
      </p>
    </div>
  );
}

const STAGES: Stage[] = ['new', 'met', 'learning', 'strengthening', 'maintaining', 'refresh'];

/** The two kinds of answer that count, added together, for a line that has room for one figure. */
const together = (d: DelayedEvidence): Ratio => ratio(d.checked.correct + d.self.correct, d.checked.attempts + d.self.attempts);
const split = (d: DelayedEvidence): string | undefined => {
  const parts = [d.checked.attempts > 0 ? `${d.checked.correct} of ${d.checked.attempts} checked by the app` : '', d.self.attempts > 0 ? `${d.self.correct} of ${d.self.attempts} marked by you` : '', d.corrected > 0 ? `${d.corrected} more counted by your own correction` : ''].filter(Boolean);
  return parts.length ? parts.join('; ') : undefined;
};
const hours = (h: number): string => (h < 48 ? `${Math.round(h)} hours` : `${Math.round(h / 24)} days`);

export function ProgressScreen() {
  const { data } = useStudyData();
  const events = useEvents();
  const sessions = useSessions();
  const milestones = useLive(() => getDb().milestones.toArray(), []).data;
  const now = useNow();
  const s = useStart();
  const [monthOffset, setMonthOffset] = useState(0);

  const report = useMemo(() => {
    if (!data || !events || !sessions) return null;
    return buildProgressReport({ now, tz: data.profile.timezone, policy: policyOf(data.settings), vocab: data.vocab, schedules: data.schedules, events, days: data.days, plans: data.plans, sessions, met: data.met });
  }, [data, events, sessions, now]);

  // The Path is read from the same answers, for what its checks say about its own settings.
  const checks = useMemo(() => (data && events ? checkMeasures(pathOf(data, events, now), data.schedules) : null), [data, events, now]);

  if (!data || !report || !events || !sessions || !checks) return <Loading />;
  if (data.vocab.length === 0) {
    return (
      <>
        <PageTitle title="Progress" />
        <EmptyState title="Nothing to report yet" action={<LinkButton href="/" variant="primary">Import your course</LinkButton>}>
          Progress is built only from your own recorded answers. Import your course and study to see it.
        </EmptyState>
      </>
    );
  }

  const tz = data.profile.timezone;
  const today = report.today;
  const [y, m] = today.split('-').map(Number);
  const monthDate = new Date(Date.UTC(y, m - 1 + monthOffset, 1));
  const month = monthDate.toISOString().slice(0, 7);
  const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(monthDate);
  const dayMap = new Map(data.days.map((d) => [d.studyDate, d]));
  // Days before the plan began (or before the first recorded study day, if that is earlier) were never planned.
  const started = studyStart(data.plans, data.days);
  const readiness = classReadiness(data.plan, data.vocab, data.recallByVocab, sessions, events, now, tz, policyOf(data.settings));
  const noHistory = report.totals.attempts === 0 && report.totals.gameAnswers === 0;
  const policy = policyOf(data.settings);

  return (
    <div>
      <PageTitle title="Progress" lead="Counts from your recorded answers only. Recall after a gap is the number that matters; coverage, practice and points are shown apart from it." action={<LinkButton href="/report/">Weekly report</LinkButton>} />
      <StartFeedback s={s} />

      {noHistory ? (
        <Notice tone="info" className="mb-4" title="No attempts recorded yet">
          Every figure below starts empty. Nothing is estimated or filled in for you.
        </Notice>
      ) : null}

      <Panel aria-labelledby="p-now">
        <h2 id="p-now" className="text-lg font-semibold">Where you stand</h2>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat value={report.coverage.met} label="Met" note={`of ${report.coverage.eligible} usable words`} />
          <Stat value={report.coverage.recallStarted} label="Recall started" note="answered from memory at least once" />
          <Stat value={report.delayedTested} label="Recalled after a gap" note="at least once, unaided" />
          <Stat value={report.milestones.currentlyMaintaining} label="Holding" note={`${report.milestones.retention} ever reached the milestone`} />
        </div>
        <p className="mt-3 text-sm text-ink-soft">Met means a word has been shown to you. It says nothing about memory until you are asked to recall it. Each figure after it is a smaller, stronger claim than the one before.</p>
        <p className="mt-2 text-sm">
          {report.due.now > 0 ? `${report.due.now} ${report.due.now === 1 ? 'review is' : 'reviews are'} due now${report.due.overdue > 0 ? `, ${report.due.overdue} of them by a day or more` : ''}: about ${report.due.backlogMinutes} min.` : 'No review is due right now.'}
          {report.due.laterToday > 0 ? ` ${report.due.laterToday} more later today.` : ''}
        </p>
        <LinkButton href="/" variant={report.due.now > 0 ? 'primary' : 'secondary'} className="mt-3">
          {report.due.now > 0 ? 'Go to today’s session' : 'Go to Today'}
        </LinkButton>
      </Panel>

      <Panel className="mt-3" aria-labelledby="p-recall">
        <h2 id="p-recall" className="text-lg font-semibold">Recall after a gap</h2>
        <p className="text-sm text-ink-soft">
          Unaided right answers out of all answers given on a later study date than the card&rsquo;s previous scored answer. Hints, same-session repeats, answers given right after reading a word, and answers given with the word on screen earlier the same day or within {FRESH_HOURS} hours are left out. Wrong answers stay in.
        </p>
        <h3 className="mt-3 text-sm font-semibold">Checked by the app</h3>
        <p className="text-sm text-ink-soft">Typed and written answers, compared with the course.</p>
        <div className="divide-y divide-line">
          <RatioLine label="Last 7 days" r={report.recall.last7.checked} />
          <RatioLine label="Last 30 days" r={report.recall.last30.checked} />
          <RatioLine label="All time" r={report.recall.allTime.checked} />
        </div>
        {report.recall.allTime.self.attempts > 0 || data.settings.recallInput === 'self' ? (
          <>
            <h3 className="mt-3 text-sm font-semibold">Marked by you</h3>
            <p className="text-sm text-ink-soft">Flashcards and other cards where you see the answer and say how it went. Nothing checks these, so they are kept apart.</p>
            <div className="divide-y divide-line">
              <RatioLine label="Last 7 days" r={report.recall.last7.self} />
              <RatioLine label="Last 30 days" r={report.recall.last30.self} />
              <RatioLine label="All time" r={report.recall.allTime.self} />
            </div>
          </>
        ) : null}
        <ul className="mt-3 space-y-1.5 text-sm text-ink-soft">
          {report.recall.allTime.corrected > 0 ? (
            <li>
              {report.recall.allTime.corrected} more {report.recall.allTime.corrected === 1 ? 'answer was' : 'answers were'} counted right by your own correction of the check (&ldquo;my answer meant the same&rdquo;). {report.recall.allTime.corrected === 1 ? 'It is' : 'They are'} saved as right and moved the schedule, and {report.recall.allTime.corrected === 1 ? 'is' : 'are'} in neither figure above.
            </li>
          ) : null}
          {report.recall.allTime.recent.attempts > 0 ? (
            <li>
              {report.recall.allTime.recent.correct} of {report.recall.allTime.recent.attempts} more were right with the word on screen earlier the same day or within {FRESH_HOURS} hours, in another session. That is practice on a word just seen, and is left out above.
            </li>
          ) : null}
          {report.recall.allTime.medianHours !== null ? (
            <li>
              A &ldquo;later study date&rdquo; is a date on your study calendar, not 24 hours. For the answers counted above, the last recorded card about the word was a middle {hours(report.recall.allTime.medianHours)} earlier
              {report.recall.allTime.underADay > 0 ? `; ${report.recall.allTime.underADay} came less than a day after it` : ''}. Only saved cards are known: a card that was shown and never answered is not.
            </li>
          ) : null}
          {report.protection.before > 0 ? (
            <li>
              {report.protection.before} of your {report.protection.before + report.protection.guarded} recall answers were saved before the app began saving what a card had shown before showing it. Until then, leaving a card after its answer was shown and before it was saved left no record, so a few of those may be cleaner than what happened. They are kept exactly as saved; nothing was removed or marked down.
            </li>
          ) : null}
        </ul>
      </Panel>

      <Panel className="mt-3" aria-labelledby="p-weak">
        <h2 id="p-weak" className="text-lg font-semibold">Words that need attention</h2>
        {report.weak.length === 0 ? (
          <p className="mt-1 text-sm text-ink-soft">None right now. A word appears here after two or more misses in its recent attempts, or a miss on its last try.</p>
        ) : (
          <>
            <ul className="mt-2 divide-y divide-line">
              {report.weak.slice(0, 8).map((w) => {
                const v = data.vocabById.get(w.vocabId);
                if (!v) return null;
                return (
                  <li key={`${w.vocabId}${w.skill}`}>
                    <Link href={`/word/?id=${encodeURIComponent(v.id)}`} className="flex min-h-12 items-center justify-between gap-3 py-1.5">
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{v.meanings.join(' / ')}</span>
                        <span className="block text-sm text-ink-soft">{w.misses} of the last {w.recent.length} {w.recent.length === 1 ? 'attempt' : 'attempts'} missed or assisted</span>
                      </span>
                      <WordArabic text={v.arabic} size="row" />
                    </Link>
                  </li>
                );
              })}
            </ul>
            <Button className="mt-3" variant="primary" busy={s.busy} onClick={() => s.start((replace) => startRepair(data, replace))}>
              Repair {Math.min(8, report.weak.length)} of these now
            </Button>
          </>
        )}
      </Panel>

      {readiness ? (
        <Panel className="mt-3" aria-labelledby="p-class">
          <h2 id="p-class" className="text-lg font-semibold">Class assignment</h2>
          <div className="mt-3 grid grid-cols-3 gap-3">
            <Stat value={`${readiness.introduced}/${readiness.eligible}`} label="Recall started" />
            <Stat value={readiness.delayedTested} label="Recalled after a gap" />
            <Stat value={readiness.untested} label="Not yet tested after a gap" />
          </div>
          <p className="mt-3 text-sm">
            {readiness.lastCheck ? `Last preparation exam (${formatDateShort(studyDateOf(readiness.lastCheck.at, tz))}): ${readiness.lastCheck.correct} of ${readiness.lastCheck.answered} correct.` : 'No preparation exam taken yet.'}
            {readiness.daysLeft !== null ? ` ${readiness.daysLeft} planned study ${readiness.daysLeft === 1 ? 'day' : 'days'} before class.` : ''}
          </p>
          <p className="text-sm text-ink-soft">These are counts, not a prediction of how class will go. Words not yet tested after a gap are unknown, not known.</p>
          <LinkButton href="/practice/" className="mt-3">Prepare for class</LinkButton>
        </Panel>
      ) : null}

      <h2 className="mb-2 mt-6 text-sm font-semibold uppercase tracking-wide text-ink-soft">More detail</h2>

      <Disclosure id="p-skills" title="By kind of practice" hint="Each is its own evidence. Doing well at one does not count toward another.">
        <div className="divide-y divide-line">
          <RatioLine label="Arabic to meaning" note={[`${report.bySkill.recall.cards} words started`, split(report.bySkill.recall.delayed)].filter(Boolean).join('. ')} r={together(report.bySkill.recall.delayed)} />
          <RatioLine label="Word inside an ayah" note={[`${report.bySkill.context.cards} words started`, split(report.bySkill.context.delayed)].filter(Boolean).join('. ')} r={together(report.bySkill.context.delayed)} />
          <RatioLine label="Meaning to Arabic" note={[`${report.bySkill.produce.cards} words started${data.profile.enabledSkills.includes('produce') ? '' : '; switched off in Settings'}`, split(report.bySkill.produce.delayed)].filter(Boolean).join('. ')} r={together(report.bySkill.produce.delayed)} />
          <RatioLine label="Multiple choice" note={`Recognition only: chosen from options, first tries. Easier than recall, so kept separate.${report.recognition.repeat.attempts > 0 ? ` Cards that came back in the same session: ${report.recognition.repeat.correct} of ${report.recognition.repeat.attempts}.` : ''}`} r={report.recognition.first} />
          <RatioLine label="Same-session practice" note="Repeats and first tries straight after reading. Useful practice, not evidence of retention." r={report.sameSession} />
        </div>
        {report.hinted > 0 ? <p className="mt-2 text-sm text-ink-soft">{report.hinted} answers used a hint and were saved as assisted.</p> : null}
      </Disclosure>

      <Disclosure id="p-translate" title="Translating ayahs" className="mt-3" hint="Whole ayahs, each way, in the Translate section and the Path.">
        {report.translating.allTime.ar.words + report.translating.allTime.en.words === 0 ? (
          <p className="text-sm text-ink-soft">
            No whole ayah has been translated yet. <Link className="underline underline-offset-2" href="/translate/">Translate ayahs</Link> starts from the words you have met.
          </p>
        ) : (
          <>
            <div className="divide-y divide-line">
              {(
                [
                  ['ar', 'Arabic to English', 'The ayah read, your words found and their meanings given'],
                  ['en', 'English to Arabic', 'The translation read and the Arabic filled in'],
                ] as const
              ).map(([way, label, what]) => {
                const all = report.translating.allTime[way];
                const week = report.translating.week[way];
                return (
                  <RatioLine
                    key={way}
                    label={label}
                    note={`${what}. ${all.ayahs} ${all.ayahs === 1 ? 'ayah' : 'ayahs'} (${all.different} different), ${week.ayahs} this week; words right this week: ${week.right} of ${week.words}.`}
                    r={ratio(all.right, all.words)}
                  />
                );
              })}
            </div>
            <p className="mt-2 text-sm text-ink-soft">
              Words right, of the words asked, over all time. {report.translating.allTime.ar.practice + report.translating.allTime.en.practice} of {report.translating.allTime.ar.words + report.translating.allTime.en.words} were practice and moved no review date: that waits until a person confirms the word&rsquo;s link in an ayah.
            </p>
          </>
        )}
      </Disclosure>

      <Disclosure id="p-first" title="First recall on a later day" className="mt-3" hint="The plainest sign of whether the practice before it worked.">
        <p className="text-sm text-ink-soft">The first time each word was asked on a later study date than it was introduced: was it recalled, with no hint? One learner and small numbers, so read it as a trend, not a proof.</p>
        <div className="mt-2 divide-y divide-line">
          <RatioLine label="Words learned in Path steps" note="Met, recalled, asked for from the meaning and found in ayahs before the step check" r={report.firstLater.steps} />
          <RatioLine label="Words introduced earlier" note="Read once and recalled once, before lessons were worked in steps" r={report.firstLater.earlier} />
        </div>
      </Disclosure>

      <Disclosure id="p-exercise" title="By exercise" className="mt-3" hint="First tries, with repeats in the same session counted apart.">
        {report.byExercise.length === 0 ? (
          <p className="text-sm text-ink-soft">No exercise has been answered yet.</p>
        ) : (
          <>
            <p className="text-sm text-ink-soft">
              A first try is the first time a word is asked in an exercise in a session. A card that comes back after a miss, its confirmation, and a planned second ask are repeats. A card with several words on it (a matching board, a spelling with several entries) is counted once for each word. An exercise that is always right may be too easy; one that is often corrected by hand may be checking the wrong thing.
            </p>
            <div className="mt-2 divide-y divide-line">
              {report.byExercise.map((x) => (
                <RatioLine key={x.format} label={x.label} note={[x.repeat.attempts > 0 ? `Repeats: ${x.repeat.correct} of ${x.repeat.attempts}` : '', x.overridden > 0 ? `${x.overridden} corrected by hand` : ''].filter(Boolean).join('. ') || undefined} r={x.first} />
              ))}
            </div>
          </>
        )}
      </Disclosure>

      <Disclosure id="p-working" title="Is the practice working?" className="mt-3" hint="Trends to watch, and the reason to change a setting. Not proof of anything.">
        <p className="text-sm text-ink-soft">Read from your answers. Words learned in Path steps are set beside words introduced earlier, where there are both. One learner and small numbers.</p>
        <div className="mt-2 divide-y divide-line">
          <RatioLine label="Recalled a week on: words learned in steps" note="The first time each was asked seven or more study days after it was introduced" r={report.learning.weekLater.steps} />
          <RatioLine label="Recalled a week on: words introduced earlier" r={report.learning.weekLater.earlier} />
          {report.learning.weekLaterBasis.words > 0 ? (
            <div className="py-2">
              <p className="font-medium">What &ldquo;a week on&rdquo; rests on</p>
              <p className="text-sm text-ink-soft">
                {report.learning.weekLaterBasis.practisedBetween} of these {report.learning.weekLaterBasis.words} {report.learning.weekLaterBasis.words === 1 ? 'word' : 'words'} had been practised between being introduced and that answer.
                {report.learning.weekLaterBasis.medianDaysSinceSeen !== null ? ` The last recorded card about each was a middle ${report.learning.weekLaterBasis.medianDaysSinceSeen.toFixed(1)} days earlier (the shortest ${report.learning.weekLaterBasis.shortestDaysSinceSeen?.toFixed(1)}).` : ''} This is recall under ordinary scheduled practice. It is not a test of words left alone for a week.
              </p>
            </div>
          ) : null}
          <RatioLine label="Missed at a later-day review: words learned in steps" note="Of reviews taken a day or more after the one before. Lower is better." r={report.learning.lapses.steps} />
          <RatioLine label="Missed at a later-day review: words introduced earlier" r={report.learning.lapses.earlier} />
          <CostLine label="Time spent on a word before its first later-day recall" c={report.learning.toFirstLaterRecall} />
          <CostLine label="Time spent on a word before its retention milestone" c={report.learning.toMilestone} />
          <RatioLine label="Step checks passed at the first sitting" note="With nothing carried forward" r={ratio(checks.passedFirst, checks.stepsSat)} />
          <div className="py-2">
            <p className="font-medium">Carried forward and flagged</p>
            <p className="text-sm text-ink-soft">
              {checks.stepsReady === 0
                ? 'No step is ready yet.'
                : `${checks.stepsReady} ${checks.stepsReady === 1 ? 'step is' : 'steps are'} ready. ${checks.carried} ${checks.carried === 1 ? 'word was' : 'words were'} carried forward and ${checks.flagged} ${checks.flagged === 1 ? 'is' : 'are'} flagged as needing another approach. Many of either suggests smaller steps (Settings → Words in a batch).`}
            </p>
          </div>
          <div className="py-2">
            <p className="font-medium">Step checks beside lesson checks</p>
            <p className="text-sm text-ink-soft">
              {checks.lessons.length === 0
                ? 'No lesson check has been taken yet.'
                : `In ${checks.lessons.length} ${checks.lessons.length === 1 ? 'lesson' : 'lessons'} with a lesson check, step checks first scored ${percent(checks.lessons.reduce((n, l) => n + l.stepChecks, 0) / checks.lessons.length)} on average and the lesson checks ${percent(checks.lessons.reduce((n, l) => n + l.lessonCheck, 0) / checks.lessons.length)}. Step checks well above lesson checks would mean the step check is too easy to pass (Settings → Pass mark for checks).`}
            </p>
          </div>
        </div>
      </Disclosure>

      <Disclosure id="p-coverage" title="Where your words are" className="mt-3" hint="Every usable word, by the evidence there is for it.">
        <ul className="space-y-2.5">
          {STAGES.map((st) => (
            <li key={st}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="font-medium">{STAGE_LABEL[st]}</span>
                <span className="tabular-nums">{report.stages[st]}</span>
              </div>
              <Bar value={report.stages[st]} max={report.coverage.eligible} label={`${STAGE_LABEL[st]}: ${report.stages[st]} of ${report.coverage.eligible} words`} tone={st === 'maintaining' ? 'gold' : st === 'new' ? 'soft' : 'emerald'} />
              <p className="text-xs text-ink-soft">{STAGE_HELP[st]}</p>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm text-ink-soft">
          Retention milestone (your setting): unaided recall on at least {policy.minDays} separate days, the latest at least {policy.minGapDays} days after the attempt before it.
          {report.coverage.quarantined > 0 ? ` ${report.coverage.quarantined} ${report.coverage.quarantined === 1 ? 'entry is' : 'entries are'} held back for review and not counted above.` : ''}
        </p>
      </Disclosure>

      <Disclosure id="p-due" title="Reviews" className="mt-3" hint="What is due, and how long it would take.">
        <div className="grid grid-cols-3 gap-3">
          <Stat value={report.due.now} label="Due now" />
          <Stat value={report.due.overdue} label="Overdue" note="by a day or more" />
          <Stat value={report.due.laterToday} label="Due later today" />
        </div>
        <p className="mt-3 text-sm text-ink-soft">
          Clearing what is due now would take about {report.due.backlogMinutes} min {report.due.paceBasis === 'observed' ? `at your pace of ${report.observedSecondsPerAttempt}s a card` : 'at the default 12s a card (your own pace is used after 20 attempts)'}.
        </p>
      </Disclosure>

      <Disclosure id="p-consistency" title="Consistency" className="mt-3" hint="Study days, the streak and the calendar.">
        <div className="grid grid-cols-3 gap-3">
          <Stat value={report.streak.current} label="Current streak" note="planned days in a row" />
          <Stat value={report.streak.best} label="Best streak" />
          <Stat value={report.totals.studyDays} label="Study days" note="all time" />
        </div>
        <p className="mt-3 text-sm">
          {report.goalDays30.sinceStart ? `Since you started (${formatDateShort(report.goalDays30.from)}, ${report.goalDays30.days} ${report.goalDays30.days === 1 ? 'day' : 'days'} ago counting today)` : 'Last 30 days'}: studied on {report.goalDays30.studied} {report.goalDays30.studied === 1 ? 'day' : 'days'}, met the minute goal on {report.goalDays30.met}, out of {report.goalDays30.planned} planned.
          {report.week.adherence !== null ? ` This week: ${report.week.plannedDaysStudied} of the planned days so far.` : ''}
        </p>
        <p className="text-sm text-ink-soft">A study day has at least one answered card that is not just reading a new word. Meeting the minute goal is a separate mark. Rest days in your plan do not break the streak, and days before you started are not counted as planned.</p>

        <div className="mt-4 flex items-center justify-between">
          <IconButton label="Previous month" onClick={() => setMonthOffset((o) => o - 1)}>
            <ChevronLeft aria-hidden className="h-5 w-5" />
          </IconButton>
          <h3 className="font-semibold" aria-live="polite">{monthLabel}</h3>
          <IconButton label="Next month" disabled={monthOffset >= 0} onClick={() => setMonthOffset((o) => Math.min(0, o + 1))}>
            <ChevronRight aria-hidden className="h-5 w-5" />
          </IconButton>
        </div>
        <ol className="mt-1 grid grid-cols-7 gap-1 text-center text-sm" aria-label={`Study calendar for ${monthLabel}`}>
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
            <li key={`h${i}`} aria-hidden className="text-xs text-ink-soft">{d}</li>
          ))}
          {monthGrid(month).map((cell, i) => {
            if (!cell.date) return <li key={`b${i}`} aria-hidden />;
            const row = dayMap.get(cell.date);
            const studied = (row?.attempts ?? 0) > 0;
            const goal = !!row?.goalMetAt;
            const future = cell.date > today;
            const planned = row ? row.plannedDay : isPlannedDay(data.plans, cell.date);
            const beforeStart = !started || cell.date < started;
            const label = future ? 'upcoming' : goal ? `goal met, ${formatMinutes((row?.activeMs ?? 0) + (row?.teachMs ?? 0))}` : studied ? `studied, ${formatMinutes((row?.activeMs ?? 0) + (row?.teachMs ?? 0))}` : beforeStart ? 'before you started' : !planned ? 'rest day' : cell.date === today ? 'not yet today' : 'planned, not studied';
            return (
              <li key={cell.date} aria-label={`${formatDateShort(cell.date)}: ${label}`} className={`flex aspect-square items-center justify-center rounded-md border text-xs tabular-nums ${goal ? 'border-gold bg-gold-wash font-bold' : studied ? 'border-emerald bg-emerald-wash font-semibold' : cell.date === today ? 'border-ink-soft' : !planned || future || beforeStart ? 'border-transparent text-ink-soft' : 'border-dashed border-line text-ink-soft'}`}>
                <span aria-hidden>{Number(cell.date.slice(8))}</span>
              </li>
            );
          })}
        </ol>
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-soft">
          <li><span aria-hidden className="mr-1 inline-block h-3 w-3 rounded-sm border border-gold bg-gold-wash align-middle" />Goal met</li>
          <li><span aria-hidden className="mr-1 inline-block h-3 w-3 rounded-sm border border-emerald bg-emerald-wash align-middle" />Studied</li>
          <li><span aria-hidden className="mr-1 inline-block h-3 w-3 rounded-sm border border-dashed border-line align-middle" />Planned, not studied</li>
        </ul>
      </Disclosure>

      <Disclosure id="p-milestones" title="Milestones" className="mt-3" hint="What your record has reached so far.">
        {(milestones ?? []).length === 0 ? (
          <p className="text-sm text-ink-soft">None yet. The first comes with your first day of practice; retention milestones need recalls on separate days.</p>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {[...(milestones ?? [])].sort((a, b) => b.achievedAt.localeCompare(a.achievedAt)).map((ms) => (
              <li key={ms.id} className="flex items-baseline justify-between gap-3 py-2">
                <span>
                  <span className={`font-medium ${ms.kind === 'retention' ? 'text-gold' : ''}`}>{ms.title}</span>
                  <span className="block text-ink-soft">{ms.detail}</span>
                </span>
                <span className="shrink-0 text-ink-soft">{formatDateShort(ms.studyDate)}</span>
              </li>
            ))}
          </ul>
        )}
      </Disclosure>

      {data.settings.showXp ? (
        <Disclosure id="p-points" title="Points and levels" className="mt-3" hint="Effort, from study and the games. Never turned into mastery.">
          <LevelBar total={report.xp.total} />
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat value={report.xp.week.toLocaleString()} label="This week" />
            <Stat value={report.xp.fromAttempts.toLocaleString()} label="From study" />
            <Stat value={report.xp.fromGames.toLocaleString()} label="From games" note={`${report.totals.rounds} ${report.totals.rounds === 1 ? 'round' : 'rounds'}`} />
            <Stat value={report.xp.fromGoals.toLocaleString()} label="From daily goals" />
          </div>
          <p className="mt-3 text-sm text-ink-soft">
            {XP.unaidedRecall} for an unaided recall, {XP.assistedOrMissed} for an assisted or missed try, {XP.dailyGoal} for a day&rsquo;s goal; immediate repeats of a card earn at most {XP.repeat * XP.repeatCapPerCardPerDay} a day. In the games, {XP.game.rushRight} a word in Word Rush (twice that after {XP.game.comboX2After} right in a row, three times after {XP.game.comboX3After}) and {XP.game.huntFound} a word found in Ayah Hunt, up to {XP.game.dailyCap} a day. <Link className="underline underline-offset-2" href="/play/">Games</Link>
          </p>
        </Disclosure>
      ) : null}

      <p className="mt-4 text-sm text-ink-soft">
        Totals: {report.totals.attempts} attempts in {report.totals.sessions} finished sessions{report.totals.gameAnswers > 0 ? `, and ${report.totals.gameAnswers} game answers in ${report.totals.rounds} ${report.totals.rounds === 1 ? 'round' : 'rounds'}` : ''}; {formatMinutes(report.totals.activeMs)} of practice plus {formatMinutes(report.totals.teachMs)} reading new words. Month shown from {formatDateShort(`${month}-01`)} to {formatDateShort(addDays(`${new Date(Date.UTC(monthDate.getUTCFullYear(), monthDate.getUTCMonth() + 1, 1)).toISOString().slice(0, 10)}`, -1))}.
      </p>
    </div>
  );
}

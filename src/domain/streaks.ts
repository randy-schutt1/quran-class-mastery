import { addDays, diffDays, weekStartOf, weekdayOf } from '@/lib/time';
import type { DayRow, PlanRow } from './types';

// Consistency measures. A qualifying study day has at least one completed
// retrieval attempt. Meeting the minute goal is tracked separately.

/**
 * Whether a should win over b when both start on the same date. Two devices
 * can each have made a plan before they first synced, so the tie is settled
 * the same way everywhere: higher version, then newer, then by id.
 */
function laterPlan(a: PlanRow, b: PlanRow): boolean {
  if (a.version !== b.version) return a.version > b.version;
  if (a.createdAt !== b.createdAt) return a.createdAt > b.createdAt;
  return a.id > b.id;
}

export function planForDate(plans: PlanRow[], date: string): PlanRow | undefined {
  let best: PlanRow | undefined;
  for (const p of plans) {
    if (p.effectiveDate <= date && (!best || p.effectiveDate > best.effectiveDate || (p.effectiveDate === best.effectiveDate && laterPlan(p, best)))) best = p;
  }
  return best ?? [...plans].sort((a, b) => a.version - b.version)[0];
}

export function isPlannedDay(plans: PlanRow[], date: string): boolean {
  const plan = planForDate(plans, date);
  return plan ? plan.weekdays.includes(weekdayOf(date)) : true;
}

/**
 * The first date the learner can be held to a plan: the day their first plan
 * began, or their first recorded study day if that is earlier (history brought
 * in from a backup or another device). Days before it were never planned and
 * never missed. null when there is neither a plan nor a study day.
 */
export function studyStart(plans: Pick<PlanRow, 'effectiveDate'>[], days: Iterable<Pick<DayRow, 'studyDate'>>): string | null {
  let start: string | null = null;
  for (const p of plans) if (start === null || p.effectiveDate < start) start = p.effectiveDate;
  for (const d of days) if (start === null || d.studyDate < start) start = d.studyDate;
  return start;
}

export interface StreakSummary {
  current: number;
  best: number;
  todayDone: boolean;
  lastStudyDate: string | null;
  /** Planned days missed between the last study day and today. */
  missedSinceLast: number;
}

/**
 * Planned-day streak. A planned day without study ends the run. A scheduled
 * rest day neither ends nor extends it (studying on one still counts).
 * Today never breaks a streak while it is still in progress.
 */
export function computeStreaks(studyDates: Iterable<string>, plans: PlanRow[], today: string): StreakSummary {
  const active = new Set(studyDates);
  const sorted = [...active].sort();
  const first = sorted[0];
  const last = sorted[sorted.length - 1] ?? null;
  if (!first) return { current: 0, best: 0, todayDone: false, lastStudyDate: null, missedSinceLast: 0 };

  let best = 0;
  let run = 0;
  for (let d = first; d <= today; d = addDays(d, 1)) {
    if (active.has(d)) run += 1;
    else if (d !== today && isPlannedDay(plans, d)) run = 0;
    best = Math.max(best, run);
  }

  let current = 0;
  for (let d = today; d >= first; d = addDays(d, -1)) {
    if (active.has(d)) current += 1;
    else if (d === today || !isPlannedDay(plans, d)) continue;
    else break;
  }

  let missed = 0;
  if (last && last < today) {
    for (let d = addDays(last, 1); d < today; d = addDays(d, 1)) if (isPlannedDay(plans, d)) missed += 1;
  }
  return { current, best, todayDone: active.has(today), lastStudyDate: last, missedSinceLast: missed };
}

export interface WeekSummary {
  weekStart: string;
  /** `beforeStart`: the day is earlier than the learner's start, so it is neither planned nor missed. */
  days: { date: string; planned: boolean; studied: boolean; goalMet: boolean; activeMs: number; future: boolean; beforeStart: boolean }[];
  studiedDays: number;
  plannedDays: number;
  plannedDaysStudied: number;
  /** Planned days so far this week that were studied, as a fraction; null before any planned day. */
  adherence: number | null;
  goalDays: number;
  activeMs: number;
}

export function summarizeWeek(days: Map<string, DayRow>, plans: PlanRow[], anyDateInWeek: string, today: string): WeekSummary {
  const weekStart = weekStartOf(anyDateInWeek);
  const start = studyStart(plans, days.values());
  const out: WeekSummary['days'] = [];
  for (let i = 0; i < 7; i += 1) {
    const date = addDays(weekStart, i);
    const row = days.get(date);
    const beforeStart = start === null || date < start;
    out.push({
      date,
      beforeStart,
      // A day before the learner started was not a planned day, whatever the plan says about that weekday.
      planned: beforeStart ? false : row ? row.plannedDay : isPlannedDay(plans, date),
      studied: (row?.attempts ?? 0) > 0,
      goalMet: !!row?.goalMetAt,
      activeMs: row?.activeMs ?? 0,
      future: date > today,
    });
  }
  const elapsed = out.filter((d) => !d.future);
  const plannedElapsed = elapsed.filter((d) => d.planned);
  const plannedStudied = plannedElapsed.filter((d) => d.studied).length;
  return {
    weekStart,
    days: out,
    studiedDays: out.filter((d) => d.studied).length,
    plannedDays: out.filter((d) => d.planned).length,
    plannedDaysStudied: plannedStudied,
    adherence: plannedElapsed.length ? plannedStudied / plannedElapsed.length : null,
    goalDays: out.filter((d) => d.goalMet).length,
    activeMs: out.reduce((n, d) => n + d.activeMs, 0),
  };
}

export function monthGrid(month: string): { date: string | null }[] {
  // month = YYYY-MM. Monday-first grid with leading blanks.
  const first = `${month}-01`;
  const lead = (weekdayOf(first) + 6) % 7;
  const cells: { date: string | null }[] = Array.from({ length: lead }, () => ({ date: null }));
  for (let d = first; d.slice(0, 7) === month; d = addDays(d, 1)) cells.push({ date: d });
  return cells;
}

export const daysBetween = diffDays;

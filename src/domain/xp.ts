import type { DayRow, EventRow } from './types';

// Modest points for real effort. Derived from the event log on demand and never
// stored, so a reload, retry or backup import cannot grant them twice. Points
// say nothing about mastery and are never converted into it.

export const XP = {
  unaidedRecall: 10,
  assistedOrMissed: 3,
  recognitionCorrect: 2,
  recognitionMissed: 1,
  repeat: 2,
  /** Immediate repeats of one card earn points at most this many times a day. */
  repeatCapPerCardPerDay: 2,
  dailyGoal: 20,
} as const;

export function xpForEvents(events: EventRow[]): Map<string, number> {
  const out = new Map<string, number>();
  const repeatCount = new Map<string, number>();
  const ordered = [...events].sort((a, b) => a.happenedAt.localeCompare(b.happenedAt) || a.id.localeCompare(b.id));
  for (const e of ordered) {
    let xp = 0;
    if (e.taskType === 'teach') xp = 0;
    else if (e.taskType === 'recognition') xp = e.outcome === 'correct' ? XP.recognitionCorrect : XP.recognitionMissed;
    else if (e.repeatInSession || e.afterTeach || e.practice) {
      // A repeat, an answer given straight after reading the word, or a second
      // go at a card the same day: effort, at the repeat rate and with its cap.
      const key = `${e.cardId}|${e.studyDate}`;
      const n = repeatCount.get(key) ?? 0;
      repeatCount.set(key, n + 1);
      xp = n < XP.repeatCapPerCardPerDay ? XP.repeat : 0;
    } else xp = e.unaided ? XP.unaidedRecall : XP.assistedOrMissed;
    out.set(e.id, xp);
  }
  return out;
}

export function totalXp(events: EventRow[], days: DayRow[]): { total: number; fromAttempts: number; fromGoals: number } {
  let fromAttempts = 0;
  for (const v of xpForEvents(events).values()) fromAttempts += v;
  const fromGoals = days.filter((d) => d.goalMetAt).length * XP.dailyGoal;
  return { total: fromAttempts + fromGoals, fromAttempts, fromGoals };
}

export function xpByDate(events: EventRow[], days: DayRow[]): Map<string, number> {
  const per = xpForEvents(events);
  const out = new Map<string, number>();
  for (const e of events) out.set(e.studyDate, (out.get(e.studyDate) ?? 0) + (per.get(e.id) ?? 0));
  for (const d of days) if (d.goalMetAt) out.set(d.studyDate, (out.get(d.studyDate) ?? 0) + XP.dailyGoal);
  return out;
}

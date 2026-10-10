// Calendar and timezone helpers. Study dates are plain YYYY-MM-DD strings in
// the learner's plan timezone; they are stored on each event at the time it
// happens, so later timezone changes never rewrite history.

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
    formatters.set(tz, f);
  }
  return f;
}

export const FALLBACK_TIME_ZONE = 'America/New_York';

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function deviceTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz && isValidTimeZone(tz) ? tz : FALLBACK_TIME_ZONE;
  } catch {
    return FALLBACK_TIME_ZONE;
  }
}

export function studyDateOf(at: Date | number | string, tz: string): string {
  const d = at instanceof Date ? at : new Date(at);
  const parts = formatter(tz).formatToParts(d);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function toUtcNoon(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d, 12);
}

export function addDays(date: string, n: number): string {
  return new Date(toUtcNoon(date) + n * 86_400_000).toISOString().slice(0, 10);
}

/** Whole calendar days from a to b (b - a). */
export function diffDays(a: string, b: string): number {
  return Math.round((toUtcNoon(b) - toUtcNoon(a)) / 86_400_000);
}

/** 0 = Sunday … 6 = Saturday. */
export function weekdayOf(date: string): number {
  return new Date(toUtcNoon(date)).getUTCDay();
}

/** First instant whose local date in tz is `date` (handles DST shifts). */
export function startOfStudyDate(date: string, tz: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  let lo = Date.UTC(y, m - 1, d) - 16 * 3_600_000;
  let hi = Date.UTC(y, m - 1, d) + 16 * 3_600_000;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (studyDateOf(mid, tz) >= date) hi = mid;
    else lo = mid;
  }
  return new Date(hi);
}

/**
 * Allocate an active duration to study dates. A task that starts before local
 * midnight and ends after it is split in proportion to the wall-clock time on
 * each side; the attempt itself is still counted once, on the day it ended.
 */
export function splitActiveByDate(startMs: number, endMs: number, activeMs: number, tz: string): Record<string, number> {
  const endDate = studyDateOf(endMs, tz);
  const active = Math.max(0, Math.round(activeMs));
  if (active === 0) return { [endDate]: 0 };
  const startDate = studyDateOf(Math.min(startMs, endMs), tz);
  if (startDate === endDate || endMs <= startMs) return { [endDate]: active };
  const boundary = startOfStudyDate(endDate, tz).getTime();
  const before = Math.round(active * Math.min(1, Math.max(0, (boundary - startMs) / (endMs - startMs))));
  const out: Record<string, number> = { [endDate]: active - before };
  if (before > 0) out[addDays(endDate, -1)] = before;
  return out;
}

/** Monday-based week start for a study date. */
export function weekStartOf(date: string): string {
  const wd = weekdayOf(date);
  return addDays(date, -((wd + 6) % 7));
}

export function formatDateLong(date: string, locale = 'en-US'): string {
  return new Intl.DateTimeFormat(locale, { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(toUtcNoon(date)));
}

export function formatDateShort(date: string, locale = 'en-US'): string {
  return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(toUtcNoon(date)));
}

export function formatRelativeDue(dueIso: string, now: Date, tz: string): string {
  const dueDate = studyDateOf(dueIso, tz);
  const today = studyDateOf(now, tz);
  const days = diffDays(today, dueDate);
  if (days < -1) return `${-days} days overdue`;
  if (days === -1) return 'due since yesterday';
  if (days === 0) return new Date(dueIso).getTime() <= now.getTime() ? 'due now' : 'due later today';
  if (days === 1) return 'due tomorrow';
  if (days < 30) return `due in ${days} days`;
  if (days < 365) return `due in ${Math.round(days / 30)} months`;
  return `due in ${(days / 365).toFixed(1)} years`;
}

export function formatMinutes(ms: number): string {
  const minutes = ms / 60_000;
  if (minutes < 1) return ms <= 0 ? '0 min' : '<1 min';
  return `${Math.round(minutes)} min`;
}

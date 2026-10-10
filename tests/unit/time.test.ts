import { describe, expect, it } from 'vitest';
import { addDays, diffDays, splitActiveByDate, startOfStudyDate, studyDateOf, weekStartOf, weekdayOf } from '@/lib/time';

const NY = 'America/New_York';

describe('study dates', () => {
  it('assigns an instant to the local calendar date of the plan timezone', () => {
    // 03:30 UTC on Oct 10 is 23:30 on Oct 9 in New York and 12:30 on Oct 10 in Tokyo.
    const t = new Date('2026-10-10T03:30:00Z');
    expect(studyDateOf(t, NY)).toBe('2026-10-09');
    expect(studyDateOf(t, 'Asia/Tokyo')).toBe('2026-10-10');
    expect(studyDateOf(t, 'UTC')).toBe('2026-10-10');
  });

  it('rolls over exactly at local midnight', () => {
    expect(studyDateOf(new Date('2026-10-10T03:59:59Z'), NY)).toBe('2026-10-09');
    expect(studyDateOf(new Date('2026-10-10T04:00:00Z'), NY)).toBe('2026-10-10');
  });

  it('finds local midnight across DST changes', () => {
    // Fall back: 2026-11-01 in New York has 25 hours. Midnight is still 04:00Z (EDT).
    expect(startOfStudyDate('2026-11-01', NY).toISOString()).toBe('2026-11-01T04:00:00.000Z');
    // The next midnight is 05:00Z (EST): the day was 25 hours long.
    expect(startOfStudyDate('2026-11-02', NY).toISOString()).toBe('2026-11-02T05:00:00.000Z');
    // Spring forward: 2027-03-14 has 23 hours.
    expect(startOfStudyDate('2027-03-14', NY).toISOString()).toBe('2027-03-14T05:00:00.000Z');
    expect(startOfStudyDate('2027-03-15', NY).toISOString()).toBe('2027-03-15T04:00:00.000Z');
  });

  it('keeps one study date for every instant of a 25-hour day', () => {
    const start = startOfStudyDate('2026-11-01', NY).getTime();
    for (let h = 0; h < 25; h += 1) expect(studyDateOf(start + h * 3_600_000, NY)).toBe('2026-11-01');
    expect(studyDateOf(start + 25 * 3_600_000, NY)).toBe('2026-11-02');
  });

  it('does calendar arithmetic without timezone drift', () => {
    expect(addDays('2026-10-31', 1)).toBe('2026-11-01');
    expect(addDays('2026-11-01', 1)).toBe('2026-11-02');
    expect(addDays('2027-03-14', 1)).toBe('2027-03-15');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(diffDays('2026-10-30', '2026-11-03')).toBe(4);
    expect(weekdayOf('2026-10-09')).toBe(5);
    expect(weekStartOf('2026-10-09')).toBe('2026-10-05');
    expect(weekStartOf('2026-10-11')).toBe('2026-10-05');
  });
});

describe('active time across midnight', () => {
  it('keeps a same-day task on one date', () => {
    const start = new Date('2026-10-09T20:00:00-04:00').getTime();
    expect(splitActiveByDate(start, start + 30_000, 30_000, NY)).toEqual({ '2026-10-09': 30_000 });
  });

  it('splits a task that straddles local midnight and allocates every millisecond once', () => {
    const start = new Date('2026-10-09T23:59:40-04:00').getTime();
    const end = start + 60_000;
    const split = splitActiveByDate(start, end, 60_000, NY);
    expect(split).toEqual({ '2026-10-09': 20_000, '2026-10-10': 40_000 });
    expect(Object.values(split).reduce((a, b) => a + b, 0)).toBe(60_000);
  });

  it('splits capped active time in proportion to wall-clock time', () => {
    const start = new Date('2026-10-09T23:50:00-04:00').getTime();
    const end = start + 20 * 60_000;
    const split = splitActiveByDate(start, end, 120_000, NY);
    expect(split['2026-10-09']).toBe(60_000);
    expect(split['2026-10-10']).toBe(60_000);
  });
});

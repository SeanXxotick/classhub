import { describe, expect, it } from 'vitest';
import { classWeekInfo, classWeekNumber, earliestAttendanceDate, isSkippedWeekDate, mondayKey, normalizeSkippedWeeks, schoolWeekEntries } from './classWeek';

describe('mondayKey', () => {
  it('returns the Monday of any day in a Mon-Sun week', () => {
    expect(mondayKey('2026-11-16')).toBe('2026-11-16'); // Monday
    expect(mondayKey('2026-11-18')).toBe('2026-11-16'); // Wednesday
    expect(mondayKey('2026-11-22')).toBe('2026-11-16'); // Sunday
    expect(mondayKey('2026-11-23')).toBe('2026-11-23'); // Next Monday
  });

  it('rejects invalid date keys', () => {
    expect(mondayKey('')).toBeNull();
    expect(mondayKey('2026-02-31')).toBeNull();
    expect(mondayKey('not-a-date')).toBeNull();
  });
});

describe('classWeekNumber and skipped weeks', () => {
  it('counts Week 1 for the entire calendar week of the first attendance', () => {
    expect(classWeekNumber('2026-11-16', '2026-11-16')).toBe(1);
    expect(classWeekNumber('2026-11-16', '2026-11-22')).toBe(1);
    // Even if first attendance was on Wednesday, the same Monday-Sunday week is Week 1.
    expect(classWeekNumber('2026-11-18', '2026-11-16')).toBe(1);
    expect(classWeekNumber('2026-11-18', '2026-11-22')).toBe(1);
  });

  it('advances to Week 2 on the following Monday', () => {
    expect(classWeekNumber('2026-11-16', '2026-11-23')).toBe(2);
    expect(classWeekNumber('2026-11-18', '2026-11-23')).toBe(2);
    expect(classWeekNumber('2026-11-18', '2026-11-26')).toBe(2);
    expect(classWeekNumber('2026-11-16', '2026-12-07')).toBe(4);
  });

  it('skips Christmas break weeks so Jan 4 resumes at Week 6', () => {
    const breakWeeks = ['2026-12-21', '2026-12-28'];
    expect(classWeekNumber('2026-11-16', '2026-12-14', breakWeeks)).toBe(5);
    expect(classWeekInfo('2026-11-16', '2026-12-24', breakWeeks)).toMatchObject({ onBreak: true, week: null });
    expect(classWeekInfo('2026-11-16', '2027-01-01', breakWeeks)).toMatchObject({ onBreak: true, week: null });
    expect(classWeekNumber('2026-11-16', '2027-01-04', breakWeeks)).toBe(6);
    expect(classWeekNumber('2026-11-16', '2027-01-11', breakWeeks)).toBe(7);
  });

  it('normalizes mid-week dates, deduplicates, and ignores weeks before Week 1', () => {
    expect(normalizeSkippedWeeks(['2026-12-23', '2026-12-21', 'bad', '2026-12-30'])).toEqual(['2026-12-21', '2026-12-28']);
    expect(classWeekNumber('2026-11-16', '2026-11-23', ['2026-11-09'])).toBe(2);
    expect(isSkippedWeekDate('2026-12-24', ['2026-12-21', '2026-12-28'])).toBe(true);
    expect(isSkippedWeekDate('2027-01-03', ['2026-12-21', '2026-12-28'])).toBe(true);
    expect(isSkippedWeekDate('2027-01-04', ['2026-12-21', '2026-12-28'])).toBe(false);
  });

  it('builds sequential school week entries with live numbering around skipped weeks', () => {
    const rows = schoolWeekEntries('2026-11-16', '2026-12-12', ['2026-12-21', '2026-12-28'], 10);
    expect(rows.slice(0, 8).map((r) => ({ mon: r.mondayKey, week: r.week, skipped: r.skipped, cur: r.isCurrent }))).toEqual([
      { mon: '2026-11-16', week: 1, skipped: false, cur: false },
      { mon: '2026-11-23', week: 2, skipped: false, cur: false },
      { mon: '2026-11-30', week: 3, skipped: false, cur: false },
      { mon: '2026-12-07', week: 4, skipped: false, cur: true },
      { mon: '2026-12-14', week: 5, skipped: false, cur: false },
      { mon: '2026-12-21', week: null, skipped: true, cur: false },
      { mon: '2026-12-28', week: null, skipped: true, cur: false },
      { mon: '2027-01-04', week: 6, skipped: false, cur: false },
    ]);
  });

  it('stops counting once past totalWeeks and marks the final week in schoolWeekEntries', () => {
    const breakWeeks = ['2026-12-21', '2026-12-28'];
    // With 6 total weeks and 2 skipped break weeks, Week 6 is Jan 4–10 and Jan 11 is ended.
    expect(classWeekInfo('2026-11-16', '2027-01-04', breakWeeks, 6)).toMatchObject({ week: 6, ended: false, totalWeeks: 6 });
    expect(classWeekInfo('2026-11-16', '2027-01-11', breakWeeks, 6)).toMatchObject({ week: null, onBreak: false, ended: true, totalWeeks: 6 });
    expect(classWeekNumber('2026-11-16', '2027-01-11', breakWeeks, 6)).toBeNull();
    const rows = schoolWeekEntries('2026-11-16', '2026-12-12', breakWeeks, 20, 6);
    expect(rows).toHaveLength(8); // 6 school weeks + 2 break weeks
    expect(rows[rows.length - 1]).toMatchObject({ mondayKey: '2027-01-04', week: 6, isFinal: true });
  });

  it('returns null before Week 1 or when no first attendance exists', () => {
    expect(classWeekNumber(null, '2026-11-26')).toBeNull();
    expect(classWeekNumber('', '2026-11-26')).toBeNull();
    expect(classWeekNumber('2026-11-23', '2026-11-22')).toBeNull();
  });
});

describe('earliestAttendanceDate', () => {
  it('ignores courses with zero taken count and picks the earliest valid date', () => {
    expect(
      earliestAttendanceDate([
        { taken: 0, firstDateKey: '2026-08-01' },
        { taken: 3, firstDateKey: '2026-11-18' },
        { taken: 2, firstDateKey: '2026-11-16' },
      ]),
    ).toBe('2026-11-16');
  });

  it('falls back to full sheets when totals do not yet have firstDateKey', () => {
    expect(
      earliestAttendanceDate(
        [{ taken: 2, firstDateKey: '' }],
        [{ dateKey: '2026-11-20' }, { dateKey: '2026-11-16' }],
      ),
    ).toBe('2026-11-16');
  });

  it('returns null when no attendance has been taken', () => {
    expect(earliestAttendanceDate([], [])).toBeNull();
    expect(earliestAttendanceDate([{ taken: 0, firstDateKey: '' }])).toBeNull();
  });
});

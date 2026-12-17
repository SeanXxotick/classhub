import { describe, expect, it } from 'vitest';
import { meetingPhase, overlappingMeetings, phMinutes } from './meetingPhase';

// Monday Nov 16, 2026 in the Philippines (UTC+8), at a given PH clock time.
const ph = (h: number, m = 0) => Date.UTC(2026, 10, 16, h - 8, m);

describe('meetingPhase', () => {
  it('reads the Philippine clock', () => {
    expect(phMinutes(ph(8, 30))).toBe(510);
    expect(phMinutes(ph(0, 5))).toBe(5);
  });

  it('a 7:00 to 8:30 AM class is to come, going on, then over', () => {
    expect(meetingPhase(420, 510, ph(6), ph(6, 59))).toBe('LATER');
    expect(meetingPhase(420, 510, ph(6), ph(7))).toBe('NOW');
    expect(meetingPhase(420, 510, ph(6), ph(8, 29))).toBe('NOW');
    expect(meetingPhase(420, 510, ph(6), ph(8, 30))).toBe('ENDED');
    expect(meetingPhase(420, 510, ph(6), ph(23, 59))).toBe('ENDED');
  });

  it('tomorrow is always to come, even late at night', () => {
    expect(meetingPhase(420, 510, ph(6) + 86_400_000, ph(23))).toBe('LATER');
  });

  it('uses the Philippine day, not the UTC day', () => {
    // 1:00 AM Tuesday in the Philippines is still Monday in UTC.
    const tue1am = Date.UTC(2026, 10, 16, 17);
    expect(meetingPhase(420, 510, ph(6), tue1am)).toBe('LATER');
    expect(meetingPhase(0, 90, tue1am, tue1am)).toBe('NOW');
  });
});

describe('overlappingMeetings', () => {
  const meetings = [
    { id: 'm1', courseId: 'math', dayOfWeek: 1, startMinutes: 690, endMinutes: 780 }, // Mon 11:30-1:00
    { id: 'm2', courseId: 'graph', dayOfWeek: 1, startMinutes: 510, endMinutes: 600 }, // Mon 8:30-10:00
    { id: 'm3', courseId: 'graph', dayOfWeek: 2, startMinutes: 840, endMinutes: 930 }, // Tue 2:00-3:30
    { id: 'o1', courseId: 'graph', dayOfWeek: 1, dateKey: '2026-12-14', startMinutes: 690, endMinutes: 780 },
  ];

  it('detects weekly collisions and ignores back-to-back or self', () => {
    expect(overlappingMeetings({ id: 'm3', oneTime: false, dayOfWeek: 1, startMinutes: 690, endMinutes: 780 }, meetings).map((x) => x.id)).toEqual(['m1']);
    expect(overlappingMeetings({ id: 'm1', oneTime: false, dayOfWeek: 1, startMinutes: 690, endMinutes: 780 }, meetings)).toEqual([]);
    expect(overlappingMeetings({ oneTime: false, dayOfWeek: 1, startMinutes: 600, endMinutes: 690 }, meetings)).toEqual([]);
  });

  it('ignores meetings already marked No classes on a one-time date', () => {
    const noClass = [{ dateKey: '2026-12-14', courseId: 'math' }];
    // Dec 14, 2026 is a Monday: math is cancelled, so a new one-time meeting in 11:30-1:00 does not warn about m1.
    expect(
      overlappingMeetings({ id: 'o1', oneTime: true, dayOfWeek: 1, dateKey: '2026-12-14', startMinutes: 690, endMinutes: 780 }, meetings, noClass),
    ).toEqual([]);
    // Without the No classes mark, m1 collides.
    expect(
      overlappingMeetings({ id: 'o1', oneTime: true, dayOfWeek: 1, dateKey: '2026-12-14', startMinutes: 690, endMinutes: 780 }, meetings, []).map((x) => x.id),
    ).toEqual(['m1']);
    // During a skipped break week, recurring classes are off so they do not collide.
    expect(
      overlappingMeetings({ oneTime: true, dayOfWeek: 1, dateKey: '2026-12-21', startMinutes: 690, endMinutes: 780 }, meetings, [], ['2026-12-21']),
    ).toEqual([]);
    // Another one-time meeting of the same course on that date is NOT cancelled by a No classes mark, so it still collides.
    const withOneTime = [meetings[0], { id: 'oPre', courseId: 'math', dayOfWeek: 1, dateKey: '2026-12-14', startMinutes: 690, endMinutes: 780 }];
    expect(
      overlappingMeetings({ id: 'oNew', oneTime: true, dayOfWeek: 1, dateKey: '2026-12-14', startMinutes: 700, endMinutes: 760 }, withOneTime, noClass).map((x) => x.id),
    ).toEqual(['oPre']);
  });
});

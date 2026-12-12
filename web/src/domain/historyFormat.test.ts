import { describe, expect, it } from 'vitest';
import { compactTimeRange, formatAttendanceCounts, formatHistoryDisplay, formatMeetingLog, type MeetingLogLike } from './historyFormat';

const courses: Record<string, string> = {
  gt: 'Graph Theory and Applications, MAT 306',
  mm: 'Mathematical Modeling, MAT 305',
};
const courseName = (id: string) => courses[id] ?? 'Course';

const baseMeeting = (overrides: Partial<MeetingLogLike> = {}): MeetingLogLike => ({
  courseId: 'gt',
  dayOfWeek: 1,
  startMinutes: 11 * 60 + 30,
  endMinutes: 13 * 60,
  room: 'N 202',
  instructor: 'Flores, Flint Zaki',
  note: '',
  dateKey: '2026-12-14',
  title: 'Make-up lecture',
  takeAttendance: true,
  ...overrides,
});

describe('compactTimeRange', () => {
  it('omits repeated meridiem and keeps both across noon', () => {
    expect(compactTimeRange(14 * 60, 15 * 60 + 30)).toBe('2:00–3:30 PM');
    expect(compactTimeRange(7 * 60, 8 * 60 + 30)).toBe('7:00–8:30 AM');
    expect(compactTimeRange(11 * 60 + 30, 13 * 60)).toBe('11:30 AM–1:00 PM');
  });
});

describe('formatMeetingLog', () => {
  it('formats added and deleted meetings concisely', () => {
    expect(formatMeetingLog('added', null, baseMeeting(), courseName)).toBe(
      'Added one-time meeting: Graph Theory and Applications, MAT 306 (Make-up lecture) · Mon, Dec 14, 11:30 AM–1:00 PM · N 202',
    );
    expect(formatMeetingLog('deleted', null, baseMeeting({ dateKey: '', title: '', dayOfWeek: 2, startMinutes: 14 * 60, endMinutes: 15 * 60 + 30 }), courseName)).toBe(
      'Deleted weekly meeting: Graph Theory and Applications, MAT 306 · Tue, 2:00–3:30 PM · N 202',
    );
  });

  it('logs only the changed fields when editing a meeting', () => {
    const before = baseMeeting({ room: 'FH 206' });
    const after = baseMeeting({ room: 'N 202' });
    expect(formatMeetingLog('edited', before, after, courseName)).toBe(
      'Edited Graph Theory and Applications, MAT 306 (Make-up lecture): room FH 206 → N 202',
    );

    const instAfter = baseMeeting({ instructor: 'Dela Cruz, Aarhus', takeAttendance: false });
    expect(formatMeetingLog('edited', baseMeeting(), instAfter, courseName)).toBe(
      'Edited Graph Theory and Applications, MAT 306 (Make-up lecture): instructor Flores, Flint Zaki → Dela Cruz, Aarhus · attendance off',
    );

    const noDiff = formatMeetingLog('edited', baseMeeting(), baseMeeting(), courseName);
    expect(noDiff).toBe('Edited Graph Theory and Applications, MAT 306 (Make-up lecture): no changes');
  });
});

describe('formatAttendanceCounts', () => {
  it('omits zero late, absent, and excused counts', () => {
    expect(formatAttendanceCounts(18, 0, 0, 0)).toBe('18 present');
    expect(formatAttendanceCounts(15, 2, 1, 0)).toBe('15 present, 2 late, 1 absent');
  });
});

describe('formatHistoryDisplay', () => {
  it('collapses legacy verbose meeting edits to only what changed', () => {
    expect(
      formatHistoryDisplay(
        'Edited the timetable meeting Graph Theory and Applications, MAT 306 (Make-up lecture), Mon, Dec 14 11:30 AM to 1:00 PM, FH 206 (now Graph Theory and Applications, MAT 306 (Make-up lecture), Mon, Dec 14 11:30 AM to 1:00 PM, N 202)',
      ),
    ).toEqual({
      headline: 'Edited Graph Theory and Applications, MAT 306 (Make-up lecture)',
      detail: 'Room FH 206 → N 202',
    });

    expect(
      formatHistoryDisplay(
        'Edited the timetable meeting Graph Theory and Applications, MAT 306 (Make-up lecture), Mon, Dec 14 11:30 AM to 1:00 PM, N 202 (now Graph Theory and Applications, MAT 306 (Make-up lecture), Mon, Dec 14 11:30 AM to 1:00 PM, N 202)',
      ),
    ).toEqual({
      headline: 'Edited Graph Theory and Applications, MAT 306 (Make-up lecture)',
      detail: 'Updated details · Mon, Dec 14, 11:30 AM–1:00 PM · N 202',
    });

    expect(
      formatHistoryDisplay(
        'Edited the timetable meeting Graph Theory and Applications, MAT 306, Tue 2:00 PM to 3:30 PM, FH 206 (now Graph Theory and Applications, MAT 306 (Make-up lecture), Mon, Dec 14 11:30 AM to 1:00 PM, FH 206)',
      ),
    ).toEqual({
      headline: 'Edited Graph Theory and Applications, MAT 306 (Make-up lecture)',
      detail: 'Added label "Make-up lecture" · Tue, 2:00–3:30 PM → Mon, Dec 14, 11:30 AM–1:00 PM',
    });
  });

  it('cleans up legacy meeting add/delete, schedule edits, no classes, and attendance', () => {
    expect(
      formatHistoryDisplay('Deleted the timetable meeting Graph Theory and Applications, MAT 306 (Make-up lecture), Fri, Dec 11 11:30 AM to 1:00 PM, N 202'),
    ).toEqual({
      headline: 'Deleted one-time meeting · Graph Theory and Applications, MAT 306 (Make-up lecture)',
      detail: 'Fri, Dec 11, 11:30 AM–1:00 PM · N 202',
    });

    expect(formatHistoryDisplay('Edited "Activity 1", with updated attachments')).toEqual({
      headline: 'Edited "Activity 1"',
      detail: 'Updated attachments',
    });

    expect(formatHistoryDisplay('Edited "Chapter 1: Limits": due Mon, Dec 7 → Tue, Dec 8 · updated attachments')).toEqual({
      headline: 'Edited "Chapter 1: Limits"',
      detail: 'Due Mon, Dec 7 → Tue, Dec 8 · updated attachments',
    });

    expect(formatHistoryDisplay('Marked No classes: Tue, Dec 15 (Graph Theory and Applications, MAT 306). Reason: Instructor not available')).toEqual({
      headline: 'Marked no classes · Tue, Dec 15',
      detail: 'Graph Theory and Applications, MAT 306 · Instructor not available',
    });

    expect(
      formatHistoryDisplay('Took attendance for Graph Theory and Applications, MAT 306, Mon, Dec 14 11:30 AM: 18 present, 0 late, 0 absent, 0 excused'),
    ).toEqual({
      headline: 'Took attendance · Graph Theory and Applications, MAT 306, Mon, Dec 14 11:30 AM',
      detail: '18 present',
    });

    expect(
      formatHistoryDisplay('Took attendance: Graph Theory and Applications, MAT 306 (Make-up lecture) · Mon, Dec 14, 11:30 AM (18 present)'),
    ).toEqual({
      headline: 'Took attendance · Graph Theory and Applications, MAT 306 (Make-up lecture) · Mon, Dec 14, 11:30 AM',
      detail: '18 present',
    });

    expect(
      formatHistoryDisplay('Changed the attendance for MAT 306, Mon, Dec 14 11:30 AM: Dela Cruz, Sean Present to Late'),
    ).toEqual({
      headline: 'Edited attendance · MAT 306, Mon, Dec 14 11:30 AM',
      detail: 'Dela Cruz, Sean: Present → Late',
    });
  });
});

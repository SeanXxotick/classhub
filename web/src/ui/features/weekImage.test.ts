import { describe, expect, it } from 'vitest';
import { newMeeting, type NoClassMark } from '../../data/features';
import { buildThisWeekSchedule, defaultPngWeekMonday, resolveMeetingColor, wrapLines } from './weekImage';

// Every character is 1 wide, so widths are lengths.
const measure = (s: string) => s.length;

describe('wrapLines', () => {
  it('keeps short text on one line', () => {
    expect(wrapLines('Real Analysis', 20, measure, 3)).toEqual(['Real Analysis']);
  });

  it('wraps at spaces', () => {
    expect(wrapLines('Graph Theory and Applications', 14, measure, 4)).toEqual(['Graph Theory', 'and', 'Applications']);
  });

  it('ends the last line in an ellipsis when lines run out', () => {
    expect(wrapLines('Automata Theory and Formal Languages', 16, measure, 2)).toEqual(['Automata Theory', 'and Formal…']);
  });

  it('breaks a word longer than a line', () => {
    expect(wrapLines('Specialization', 6, measure, 5)).toEqual(['Specia', 'lizati', 'on']);
  });
});

describe('resolveMeetingColor', () => {
  it('keeps a custom or preset course color when set', () => {
    expect(resolveMeetingColor('#C76FA7', '#CC4A0A')).toBe('#C76FA7');
    expect(resolveMeetingColor(' #4F46E5 ', '#CC4A0A')).toBe('#4F46E5');
  });

  it('falls back to the class or device accent when the course has no color', () => {
    expect(resolveMeetingColor('', '#CC4A0A')).toBe('#CC4A0A');
    expect(resolveMeetingColor(undefined, '#585BE8')).toBe('#585BE8');
  });
});

describe('buildThisWeekSchedule', () => {
  const monMath = newMeeting({ id: 'm1', courseId: 'math', dayOfWeek: 1, startMinutes: 480, endMinutes: 570 });
  const tueGraph = newMeeting({ id: 'm2', courseId: 'graph', dayOfWeek: 2, startMinutes: 600, endMinutes: 690 });
  const onceThisWeek = newMeeting({
    id: 'o1',
    courseId: 'graph',
    dayOfWeek: 1,
    dateKey: '2026-12-14',
    startMinutes: 570,
    endMinutes: 660,
    title: 'Extended session',
  });
  const onceNextWeek = newMeeting({
    id: 'o2',
    courseId: 'graph',
    dayOfWeek: 1,
    dateKey: '2026-12-21',
    startMinutes: 570,
    endMinutes: 660,
  });

  it('includes this week one-time meetings and annotates no-classes marks', () => {
    const marks: NoClassMark[] = [
      { id: 'nc1', dateKey: '2026-12-14', courseId: 'math', reason: 'Instructor unavailable', createdByUid: 'u1' },
      { id: 'nc2', dateKey: '2026-12-15', courseId: '', reason: 'Holiday', createdByUid: 'u1' },
    ];
    const res = buildThisWeekSchedule('2026-12-16', [monMath, tueGraph, onceThisWeek, onceNextWeek], marks, []);
    expect(res.monday).toBe('2026-12-14');
    expect(res.sunday).toBe('2026-12-20');
    expect(res.rangeLabel).toBe('Dec 14 - 20');
    expect(res.dayDates[1]).toBe('Dec 14');
    expect(res.dayDates[2]).toBe('Dec 15');
    expect(res.oneTimeCount).toBe(1);
    expect(res.cancelledCount).toBe(2);
    expect(res.meetings.map((m) => m.id)).toEqual(['m1', 'm2', 'o1']);
    expect(res.meetings[0]).toMatchObject({ id: 'm1', cancelledLabel: 'No classes', cancelledReason: 'Instructor unavailable' });
    expect(res.meetings[1]).toMatchObject({ id: 'm2', cancelledLabel: 'No classes', cancelledReason: 'Holiday' });
    expect(res.meetings[2]).toMatchObject({ id: 'o1', oneTime: true, dateTag: 'Dec 14', cancelledLabel: undefined });
  });

  it('marks recurring classes as Break week while keeping intentional one-time meetings active', () => {
    const res = buildThisWeekSchedule('2026-12-23', [monMath, onceNextWeek], [], ['2026-12-21']);
    expect(res.monday).toBe('2026-12-21');
    expect(res.sunday).toBe('2026-12-27');
    expect(res.meetings[0]).toMatchObject({ id: 'm1', cancelledLabel: 'Break week' });
    expect(res.meetings[1]).toMatchObject({ id: 'o2', oneTime: true, cancelledLabel: undefined });
  });

  it('formats month-crossing week ranges cleanly', () => {
    const res = buildThisWeekSchedule('2026-12-30', [monMath], [], []);
    expect(res.monday).toBe('2026-12-28');
    expect(res.sunday).toBe('2027-01-03');
    expect(res.rangeLabel).toBe('Dec 28 - Jan 3');
  });
});

describe('defaultPngWeekMonday', () => {
  it('defaults to the upcoming week on Sunday', () => {
    expect(defaultPngWeekMonday('2026-12-13')).toBe('2026-12-14');
  });

  it('defaults to the current week from Monday through Saturday', () => {
    expect(defaultPngWeekMonday('2026-12-14')).toBe('2026-12-14');
    expect(defaultPngWeekMonday('2026-12-16')).toBe('2026-12-14');
    expect(defaultPngWeekMonday('2026-12-19')).toBe('2026-12-14');
  });
});

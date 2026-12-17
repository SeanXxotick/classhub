import { isSkippedWeekDate } from './classWeek';

/**
 * Where a class meeting stands right now, in Philippine time: over for today, going on, or still to come.
 * Only today's meetings can be over or going on; another day's are always still to come.
 */
export type MeetingPhase = 'ENDED' | 'NOW' | 'LATER';

const PH_OFFSET_MS = 8 * 3600_000;
const DAY_MS = 86_400_000;

/** The Philippine calendar day of a moment, as a day number (for comparing two moments). */
const phDay = (millis: number) => Math.floor((millis + PH_OFFSET_MS) / DAY_MS);

/** Minutes since Philippine midnight. */
export const phMinutes = (millis: number) => Math.floor(((millis + PH_OFFSET_MS) % DAY_MS) / 60_000);

/** `dayMillis` is any moment on the day the meeting is listed under; `now` is the current time. */
export function meetingPhase(startMinutes: number, endMinutes: number, dayMillis: number, now: number): MeetingPhase {
  if (phDay(dayMillis) !== phDay(now)) return 'LATER';
  const minutes = phMinutes(now);
  if (minutes >= endMinutes) return 'ENDED';
  if (minutes >= startMinutes) return 'NOW';
  return 'LATER';
}

export interface MeetingSlot {
  id: string;
  courseId: string;
  dayOfWeek: number;
  startMinutes: number;
  endMinutes: number;
  dateKey?: string;
}

export interface NoClassSlot {
  dateKey: string;
  courseId: string;
}

/**
 * Other timetable meetings whose time overlaps the candidate slot.
 * - For a weekly meeting: compares against other weekly meetings on the same weekday.
 * - For a one-time meeting: compares against weekly and one-time meetings occurring on that date,
 *   ignoring any meeting already marked "No classes" on that date.
 */
export function overlappingMeetings<T extends MeetingSlot>(
  candidate: { id?: string; oneTime: boolean; dayOfWeek: number; dateKey?: string; startMinutes: number; endMinutes: number },
  meetings: readonly T[],
  noClass: readonly NoClassSlot[] = [],
  skippedWeeks?: readonly string[] | null,
): T[] {
  if (candidate.endMinutes <= candidate.startMinutes) return [];
  const dateKey = candidate.oneTime ? (candidate.dateKey ?? '').trim() : '';
  if (candidate.oneTime && !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return [];
  const dow = candidate.oneTime
    ? new Date(Date.UTC(+dateKey.slice(0, 4), +dateKey.slice(5, 7) - 1, +dateKey.slice(8, 10))).getUTCDay()
    : candidate.dayOfWeek;
  const onBreak = candidate.oneTime && isSkippedWeekDate(dateKey, skippedWeeks);

  return meetings.filter((x) => {
    if (candidate.id && x.id === candidate.id) return false;
    if (!(candidate.startMinutes < x.endMinutes && x.startMinutes < candidate.endMinutes)) return false;
    const xDate = (x.dateKey ?? '').trim();
    if (candidate.oneTime) {
      const occurs = xDate ? xDate === dateKey : x.dayOfWeek === dow;
      if (!occurs) return false;
      if (onBreak && !xDate) return false;
      const cancelled = !xDate && noClass.some((k) => k.dateKey === dateKey && (!k.courseId || (!!x.courseId && k.courseId === x.courseId)));
      return !cancelled;
    }
    return !xDate && x.dayOfWeek === dow;
  });
}

import type { ScheduleItem, ScheduleKind } from '../data/models';
import { dayOf, daysBetween } from './dates';

/**
 * Deadlines are shared by the class, but finishing them is personal: each student marks items done
 * for themselves. doneIds is the signed-in student's own set of finished item ids.
 * At class level an item is only active or cancelled (an older "submitted" status counts as active).
 */
export const ScheduleLogic = {
  /** Whole calendar days from now to the due date. Negative when the date has passed. */
  daysUntil(dueMillis: number, nowMillis: number): number {
    return daysBetween(dayOf(nowMillis), dayOf(dueMillis));
  },

  /** Valid minutes from midnight (0..1439), or null when no due time is set. */
  normalizeDueTime(minutes: unknown): number | null {
    if (typeof minutes !== 'number' || !Number.isFinite(minutes)) return null;
    const rounded = Math.trunc(minutes);
    return rounded >= 0 && rounded <= 1439 ? rounded : null;
  },

  /** "8:00 AM", "11:59 PM", or "" when no time is set. */
  formatDueTime(minutes: number | null | undefined): string {
    const m = ScheduleLogic.normalizeDueTime(minutes);
    if (m === null) return '';
    const h24 = Math.floor(m / 60);
    const min = m % 60;
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    const suffix = h24 < 12 ? 'AM' : 'PM';
    return `${h12}:${String(min).padStart(2, '0')} ${suffix}`;
  },

  /** Chronological comparator: earliest due date first, then earliest due time on the same day (date-only items last). */
  compareDue(a: ScheduleItem, b: ScheduleItem): number {
    const da = dayOf(a.dueMillis);
    const db = dayOf(b.dueMillis);
    if (da !== db) return da < db ? -1 : 1;
    const ta = ScheduleLogic.normalizeDueTime(a.dueTimeMinutes) ?? 1440;
    const tb = ScheduleLogic.normalizeDueTime(b.dueTimeMinutes) ?? 1440;
    if (ta !== tb) return ta - tb;
    return (a.createdAtMillis - b.createdAtMillis) || a.title.localeCompare(b.title);
  },

  /** True when the due date has passed, or when it is due today and its exact due time has already passed. */
  isPastDue(item: ScheduleItem, nowMillis: number): boolean {
    const days = ScheduleLogic.daysUntil(item.dueMillis, nowMillis);
    if (days < 0) return true;
    if (days > 0) return false;
    const dueMin = ScheduleLogic.normalizeDueTime(item.dueTimeMinutes);
    if (dueMin === null) return false;
    const nowDate = new Date(nowMillis);
    const nowMin = nowDate.getHours() * 60 + nowDate.getMinutes();
    return nowMin > dueMin;
  },

  isCancelled(item: ScheduleItem): boolean {
    return item.status === 'CANCELLED';
  },

  /** Still to do for this student: not cancelled for the class and not marked done by them. */
  isOpen(item: ScheduleItem, doneIds: Set<string>): boolean {
    return !ScheduleLogic.isCancelled(item) && !doneIds.has(item.id);
  },

  /** Open items due today (not yet past time) or later, soonest first. */
  upcoming(items: ScheduleItem[], nowMillis: number, doneIds: Set<string> = new Set()): ScheduleItem[] {
    return items
      .filter((it) => ScheduleLogic.isOpen(it, doneIds) && !ScheduleLogic.isPastDue(it, nowMillis))
      .sort(ScheduleLogic.compareDue);
  },

  /** Open items whose due date (or due time today) has already passed. */
  overdue(items: ScheduleItem[], nowMillis: number, doneIds: Set<string> = new Set()): ScheduleItem[] {
    return items
      .filter((it) => ScheduleLogic.isOpen(it, doneIds) && ScheduleLogic.isPastDue(it, nowMillis))
      .sort(ScheduleLogic.compareDue);
  },

  /** True for assessments (Quiz, Exam, Recitation) that support study material shortcuts and countdowns. */
  isAssessmentKind(kind: ScheduleKind): boolean {
    return kind === 'QUIZ' || kind === 'EXAM' || kind === 'RECITATION';
  },

  /** Open, non-overdue quizzes, exams, and recitations due today or later, soonest first. */
  upcomingAssessments(items: ScheduleItem[], nowMillis: number, doneIds: Set<string> = new Set()): ScheduleItem[] {
    return ScheduleLogic.upcoming(items, nowMillis, doneIds).filter((it) => ScheduleLogic.isAssessmentKind(it.kind));
  },

  /** Short countdown readout for the Home assessment countdown card. */
  countdownReadout(item: ScheduleItem, nowMillis: number): { value: string; unit: string } {
    const days = ScheduleLogic.daysUntil(item.dueMillis, nowMillis);
    if (days > 1) return { value: String(days), unit: 'days left' };
    if (days === 1) return { value: '1', unit: 'day left' };
    const dueMin = ScheduleLogic.normalizeDueTime(item.dueTimeMinutes);
    if (dueMin !== null) {
      const nowDate = new Date(nowMillis);
      const nowMin = nowDate.getHours() * 60 + nowDate.getMinutes();
      const diff = Math.max(0, dueMin - nowMin);
      if (diff >= 60) {
        const h = Math.floor(diff / 60);
        const m = diff % 60;
        return { value: m > 0 ? `${h}h ${m}m` : `${h}h`, unit: 'left today' };
      }
      if (diff > 0) return { value: `${diff}m`, unit: 'left today' };
      return { value: 'Now', unit: 'due now' };
    }
    return { value: 'Today', unit: 'due today' };
  },

  /** "Today", "Tomorrow", "In 5 days", "3 days ago" */
  relativeLabel(days: number): string {
    if (days === 0) return 'Today';
    if (days === 1) return 'Tomorrow';
    if (days > 1) return `In ${days} days`;
    if (days === -1) return 'Yesterday';
    return `${-days} days ago`;
  },
};

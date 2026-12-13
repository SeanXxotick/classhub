import type { ScheduleItem, ScheduleKind } from '../data/models';
import { dayOf, daysBetween, parseDay } from './dates';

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

  /** Exact local due timestamp in ms when a due time is set, or null for date-only items. */
  dueInstantMillis(item: ScheduleItem): number | null {
    const dueMin = ScheduleLogic.normalizeDueTime(item.dueTimeMinutes);
    if (dueMin === null) return null;
    const { year, month, day } = parseDay(dayOf(item.dueMillis));
    return new Date(year, month - 1, day, Math.floor(dueMin / 60), dueMin % 60, 0, 0).getTime();
  },

  /** True when the item has a due time within the next 24 hours (eligible for a live HH:MM:SS timer). */
  isLiveCountdown(item: ScheduleItem, nowMillis: number): boolean {
    const target = ScheduleLogic.dueInstantMillis(item);
    if (target === null) return false;
    const remaining = target - nowMillis;
    return remaining > 0 && remaining < 86_400_000;
  },

  /** Short countdown readout for the Home assessment countdown card (live HH:MM:SS when < 24h away). */
  countdownReadout(item: ScheduleItem, nowMillis: number): { value: string; unit: string; live: boolean } {
    const target = ScheduleLogic.dueInstantMillis(item);
    if (target !== null) {
      const remaining = target - nowMillis;
      if (remaining > 0 && remaining < 86_400_000) {
        const totalSec = Math.ceil(remaining / 1000);
        const h = Math.floor(totalSec / 3600);
        const m = Math.floor((totalSec % 3600) / 60);
        const s = totalSec % 60;
        const pad = (n: number) => String(n).padStart(2, '0');
        return { value: `${pad(h)}:${pad(m)}:${pad(s)}`, unit: 'remaining', live: true };
      }
      if (remaining <= 0) {
        return { value: 'Now', unit: 'due now', live: false };
      }
    }
    const days = ScheduleLogic.daysUntil(item.dueMillis, nowMillis);
    if (days > 1) return { value: String(days), unit: 'days left', live: false };
    if (days === 1) return { value: '1', unit: 'day left', live: false };
    return { value: 'Today', unit: 'due today', live: false };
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

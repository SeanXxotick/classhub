const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

/** Parses a YYYY-MM-DD key to UTC midnight milliseconds, or NaN if invalid. */
function utcDayMillis(dateKey: string): number {
  if (!DATE_KEY.test(dateKey)) return Number.NaN;
  const ms = Date.parse(`${dateKey}T00:00:00Z`);
  if (!Number.isFinite(ms)) return Number.NaN;
  // Reject overflowed calendar dates such as 2026-02-31.
  return new Date(ms).toISOString().slice(0, 10) === dateKey ? ms : Number.NaN;
}

/** The Monday (YYYY-MM-DD) of the Mon-Sun calendar week containing dateKey. */
export function mondayKey(dateKey: string): string | null {
  const ms = utcDayMillis(dateKey);
  if (!Number.isFinite(ms)) return null;
  const dow = new Date(ms).getUTCDay(); // 0 = Sun, 1 = Mon, ..., 6 = Sat
  const offset = (dow + 6) % 7;
  return new Date(ms - offset * DAY_MS).toISOString().slice(0, 10);
}

/** Shifts a valid YYYY-MM-DD key by `days` calendar days. */
export function addDaysKey(dateKey: string, days: number): string | null {
  const ms = utcDayMillis(dateKey);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms + days * DAY_MS).toISOString().slice(0, 10);
}

/** Deduplicates and sorts skipped week keys, normalizing each valid date to its Monday YYYY-MM-DD. */
export function normalizeSkippedWeeks(skipped?: readonly string[] | null): string[] {
  if (!skipped || skipped.length === 0) return [];
  const set = new Set<string>();
  for (const raw of skipped) {
    const mon = mondayKey(raw);
    if (mon) set.add(mon);
  }
  return [...set].sort();
}

/** True when dateKey falls inside any calendar week listed in skippedWeeks. */
export function isSkippedWeekDate(dateKey: string, skippedWeeks?: readonly string[] | null): boolean {
  if (!skippedWeeks || skippedWeeks.length === 0) return false;
  const mon = mondayKey(dateKey);
  if (!mon) return false;
  return normalizeSkippedWeeks(skippedWeeks).includes(mon);
}

export interface ClassWeekInfo {
  /** 1-based school week number, or null when on break or past totalWeeks. */
  week: number | null;
  /** True when targetDateKey falls inside a skipped break week before the semester ends. */
  onBreak: boolean;
  /** True when totalWeeks is set (> 0) and targetDateKey is past the final school week. */
  ended: boolean;
  /** Configured semester length (0 means no limit). */
  totalWeeks: number;
  firstDateKey: string;
  firstMonday: string;
  targetMonday: string;
  /** How many skipped weeks occurred before targetMonday (on or after firstMonday). */
  skippedBefore: number;
}

/** Normalizes totalWeeks to an integer in 0..52 (0 = no limit). */
export function normalizeTotalWeeks(totalWeeks?: number | null): number {
  if (!Number.isFinite(totalWeeks as number)) return 0;
  const n = Math.floor(Number(totalWeeks));
  return n >= 1 && n <= 52 ? n : 0;
}

/**
 * Computes the school week state on targetDateKey, anchored to the Monday of firstDateKey's week,
 * excluding any calendar weeks listed in skippedWeeks (such as Christmas break or semestral break).
 * When totalWeeks > 0, weeks past totalWeeks report ended: true with week: null.
 */
export function classWeekInfo(
  firstDateKey: string | null | undefined,
  targetDateKey: string,
  skippedWeeks?: readonly string[] | null,
  totalWeeks?: number | null,
): ClassWeekInfo | null {
  if (!firstDateKey) return null;
  const firstMon = mondayKey(firstDateKey);
  const targetMon = mondayKey(targetDateKey);
  if (!firstMon || !targetMon) return null;
  const diffDays = Math.round((utcDayMillis(targetMon) - utcDayMillis(firstMon)) / DAY_MS);
  if (diffDays < 0) return null;
  const cap = normalizeTotalWeeks(totalWeeks);
  const normalized = normalizeSkippedWeeks(skippedWeeks).filter((m) => m >= firstMon);
  const skippedSet = new Set(normalized);
  const skippedBefore = normalized.filter((m) => m < targetMon).length;
  const rawWeeks = Math.floor(diffDays / 7);
  if (skippedSet.has(targetMon)) {
    const completedBefore = rawWeeks - skippedBefore;
    if (cap > 0 && completedBefore >= cap) {
      return { week: null, onBreak: false, ended: true, totalWeeks: cap, firstDateKey, firstMonday: firstMon, targetMonday: targetMon, skippedBefore };
    }
    return { week: null, onBreak: true, ended: false, totalWeeks: cap, firstDateKey, firstMonday: firstMon, targetMonday: targetMon, skippedBefore };
  }
  const week = rawWeeks + 1 - skippedBefore;
  if (cap > 0 && week > cap) {
    return { week: null, onBreak: false, ended: true, totalWeeks: cap, firstDateKey, firstMonday: firstMon, targetMonday: targetMon, skippedBefore };
  }
  return {
    week,
    onBreak: false,
    ended: false,
    totalWeeks: cap,
    firstDateKey,
    firstMonday: firstMon,
    targetMonday: targetMon,
    skippedBefore,
  };
}

/**
 * The class's 1-based school week number on targetDateKey, anchored to the Monday of the week
 * in which the first attendance was taken. Returns null when no valid first date exists,
 * targetDateKey falls in an earlier week, falls in a skipped break week, or is past totalWeeks.
 */
export function classWeekNumber(
  firstDateKey: string | null | undefined,
  targetDateKey: string,
  skippedWeeks?: readonly string[] | null,
  totalWeeks?: number | null,
): number | null {
  return classWeekInfo(firstDateKey, targetDateKey, skippedWeeks, totalWeeks)?.week ?? null;
}

export interface SchoolWeekRow {
  mondayKey: string;
  sundayKey: string;
  /** 1-based school week number, or null when skipped. */
  week: number | null;
  skipped: boolean;
  isCurrent: boolean;
  /** True on the final counted week when totalWeeks > 0. */
  isFinal: boolean;
}

/** Builds a sequential list of Mon-Sun weeks starting from Week 1 for the officer skip-weeks picker. */
export function schoolWeekEntries(
  firstDateKey: string,
  todayKey: string,
  skippedWeeks?: readonly string[] | null,
  minWeeks = 20,
  totalWeeks?: number | null,
): SchoolWeekRow[] {
  const firstMon = mondayKey(firstDateKey);
  const todayMon = mondayKey(todayKey);
  if (!firstMon || !todayMon) return [];
  const cap = normalizeTotalWeeks(totalWeeks);
  const normalized = normalizeSkippedWeeks(skippedWeeks).filter((m) => m >= firstMon);
  const skippedSet = new Set(normalized);
  const rows: SchoolWeekRow[] = [];

  if (cap > 0) {
    let active = 0;
    for (let i = 0; i < 60 && active < cap; i++) {
      const mon = addDaysKey(firstMon, i * 7)!;
      const sun = addDaysKey(mon, 6)!;
      const skipped = skippedSet.has(mon);
      if (!skipped) active++;
      rows.push({
        mondayKey: mon,
        sundayKey: sun,
        week: skipped ? null : active,
        skipped,
        isCurrent: mon === todayMon,
        isFinal: !skipped && active === cap,
      });
    }
    return rows;
  }

  const firstMs = utcDayMillis(firstMon);
  const todayWeeks = Math.max(0, Math.floor(Math.round((utcDayMillis(todayMon) - firstMs) / DAY_MS) / 7));
  const lastSkipped = normalized.length > 0 ? normalized[normalized.length - 1] : firstMon;
  const lastSkippedWeeks = Math.max(0, Math.floor(Math.round((utcDayMillis(lastSkipped) - firstMs) / DAY_MS) / 7));
  const count = Math.min(40, Math.max(minWeeks, todayWeeks + 10, lastSkippedWeeks + 4));
  let active = 0;
  for (let i = 0; i < count; i++) {
    const mon = addDaysKey(firstMon, i * 7)!;
    const sun = addDaysKey(mon, 6)!;
    const skipped = skippedSet.has(mon);
    if (!skipped) active++;
    rows.push({
      mondayKey: mon,
      sundayKey: sun,
      week: skipped ? null : active,
      skipped,
      isCurrent: mon === todayMon,
      isFinal: false,
    });
  }
  return rows;
}

/**
 * Earliest valid YYYY-MM-DD date on which attendance was taken, combining public per-course totals
 * (readable by every member) with full sheets when loaded for an attendance officer.
 */
export function earliestAttendanceDate(
  totals: { taken: number; firstDateKey?: string }[],
  sheets?: { dateKey: string }[] | null,
): string | null {
  let earliest: string | null = null;
  const consider = (key: string | undefined) => {
    if (!key || !Number.isFinite(utcDayMillis(key))) return;
    if (!earliest || key < earliest) earliest = key;
  };
  for (const t of totals) {
    if (t.taken > 0) consider(t.firstDateKey);
  }
  if (sheets) {
    for (const s of sheets) consider(s.dateKey);
  }
  return earliest;
}

/**
 * "No classes" marks grouped per day: marks on different dates always stay separate so every day
 * shows its own affected courses and can be removed on its own. Marks on the same date with the
 * same officer and reason are grouped together into one entry for that day.
 */

export interface GroupableMark {
  id: string;
  /** YYYY-MM-DD */
  dateKey: string;
  courseId: string;
  reason: string;
  createdByUid: string;
}

/**
 * Groups marks in date order. Different dates never merge; multiple marks on the same date
 * with the same officer and reason stay together as one entry.
 */
export function groupNoClass<T extends GroupableMark>(marks: T[], _hasClasses?: (dateKey: string) => boolean): T[][] {
  const sorted = [...marks].sort((a, b) => (a.dateKey < b.dateKey ? -1 : a.dateKey > b.dateKey ? 1 : 0));
  const groups: T[][] = [];
  for (const mark of sorted) {
    const existing = groups.find(
      (g) => g[0].dateKey === mark.dateKey && g[0].createdByUid === mark.createdByUid && g[0].reason === mark.reason,
    );
    if (existing) existing.push(mark);
    else groups.push([mark]);
  }
  return groups;
}

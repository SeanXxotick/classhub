/**
 * Pure helpers for parsing Realtime Database class presence snapshots.
 * Snapshot shape at `presence/{classId}`:
 *   { [uid]: { [sessionId]: true } }
 */

/** Returns the set of UIDs that have at least one active session (`true`). */
export function extractOnlineUids(raw: unknown, allowedMemberIds?: ReadonlySet<string>): Set<string> {
  const online = new Set<string>();
  if (!raw || typeof raw !== 'object') return online;
  for (const [uid, sessions] of Object.entries(raw as Record<string, unknown>)) {
    if (!uid) continue;
    if (allowedMemberIds && !allowedMemberIds.has(uid)) continue;
    if (!sessions || typeof sessions !== 'object') continue;
    const active = Object.values(sessions as Record<string, unknown>).some((v) => v === true);
    if (active) online.add(uid);
  }
  return online;
}

/** True when two UID sets contain the exact same members. */
export function sameUidSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const id of a) {
    if (!b.has(id)) return false;
  }
  return true;
}

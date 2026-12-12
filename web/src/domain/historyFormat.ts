const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export interface MeetingLogLike {
  courseId: string;
  dayOfWeek: number;
  startMinutes: number;
  endMinutes: number;
  room: string;
  instructor: string;
  note?: string;
  dateKey?: string;
  title?: string;
  takeAttendance?: boolean;
}

const isOnce = (m: Pick<MeetingLogLike, 'dateKey'>) => !!m.dateKey;

/** Formats minutes after midnight as "11:30 AM". */
function clockPart(minutes: number): { time: string; meridiem: 'AM' | 'PM' } {
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  const meridiem: 'AM' | 'PM' = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return { time: `${h12}:${String(m).padStart(2, '0')}`, meridiem };
}

/** Compact time range: "2:00–3:30 PM" when same meridiem, or "11:30 AM–1:00 PM" across noon. */
export function compactTimeRange(startMinutes: number, endMinutes: number): string {
  const a = clockPart(startMinutes);
  const b = clockPart(endMinutes);
  return a.meridiem === b.meridiem ? `${a.time}–${b.time} ${b.meridiem}` : `${a.time} ${a.meridiem}–${b.time} ${b.meridiem}`;
}

/** Formats "YYYY-MM-DD" as "Mon, Dec 14". */
function shortDateKey(dateKey: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return dateKey;
  return new Date(`${dateKey}T00:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function meetingLabel(m: MeetingLogLike, courseName: (id: string) => string): string {
  const base = m.courseId ? courseName(m.courseId) : m.title?.trim() || 'One-time meeting';
  return isOnce(m) && m.courseId && m.title?.trim() ? `${base} (${m.title.trim()})` : base;
}

function meetingWhen(m: MeetingLogLike): string {
  const range = compactTimeRange(m.startMinutes, m.endMinutes);
  return isOnce(m) && m.dateKey ? `${shortDateKey(m.dateKey)}, ${range}` : `${DAY_SHORT[m.dayOfWeek] ?? ''}, ${range}`;
}

/** Concise, diff-only history text for adding, editing, or deleting a timetable meeting. */
export function formatMeetingLog(
  action: 'added' | 'edited' | 'deleted',
  before: MeetingLogLike | null,
  after: MeetingLogLike,
  courseName: (id: string) => string,
): string {
  const kind = isOnce(after) ? 'one-time' : 'weekly';
  const label = meetingLabel(after, courseName);
  const room = after.room.trim();

  if (action === 'added' || action === 'deleted' || !before) {
    const verb = action === 'deleted' ? 'Deleted' : 'Added';
    return `${verb} ${kind} meeting: ${label} · ${meetingWhen(after)}${room ? ` · ${room}` : ''}`;
  }

  const diffs: string[] = [];
  if (before.courseId !== after.courseId) {
    if (before.courseId && after.courseId) diffs.push(`course ${courseName(before.courseId)} → ${courseName(after.courseId)}`);
    else if (after.courseId) diffs.push(`course set to ${courseName(after.courseId)}`);
    else diffs.push('removed course');
  }
  const oldTitle = (before.title ?? '').trim();
  const newTitle = (after.title ?? '').trim();
  if (oldTitle !== newTitle) {
    if (oldTitle && newTitle) diffs.push(`label "${oldTitle}" → "${newTitle}"`);
    else if (newTitle) diffs.push(`added label "${newTitle}"`);
    else diffs.push(`removed label "${oldTitle}"`);
  }
  const scheduleChanged =
    isOnce(before) !== isOnce(after) ||
    (isOnce(after) ? before.dateKey !== after.dateKey : before.dayOfWeek !== after.dayOfWeek) ||
    before.startMinutes !== after.startMinutes ||
    before.endMinutes !== after.endMinutes;
  if (scheduleChanged) {
    diffs.push(`${meetingWhen(before)} → ${meetingWhen(after)}`);
  }
  const oldRoom = before.room.trim();
  if (oldRoom !== room) {
    if (oldRoom && room) diffs.push(`room ${oldRoom} → ${room}`);
    else if (room) diffs.push(`room set to ${room}`);
    else diffs.push(`removed room (${oldRoom})`);
  }
  const oldInst = before.instructor.trim();
  const newInst = after.instructor.trim();
  if (oldInst !== newInst) {
    if (oldInst && newInst) diffs.push(`instructor ${oldInst} → ${newInst}`);
    else if (newInst) diffs.push(`instructor set to ${newInst}`);
    else diffs.push('cleared instructor');
  }
  if ((isOnce(before) || isOnce(after)) && (before.takeAttendance !== false) !== (after.takeAttendance !== false)) {
    diffs.push(`attendance ${after.takeAttendance !== false ? 'on' : 'off'}`);
  }
  if ((before.note ?? '').trim() !== (after.note ?? '').trim()) {
    diffs.push('updated note');
  }

  if (diffs.length === 0) return `Edited ${label}: no changes`;
  return `Edited ${label}: ${diffs.join(' · ')}`;
}

/** Compact attendance breakdown that omits zero late/absent/excused counts. */
export function formatAttendanceCounts(present: number, late: number, absent: number, excused: number): string {
  const parts = [`${present} present`];
  if (late > 0) parts.push(`${late} late`);
  if (absent > 0) parts.push(`${absent} absent`);
  if (excused > 0) parts.push(`${excused} excused`);
  return parts.join(', ');
}

// ---------------------------------------------------------------- Display formatting (handles both new and legacy entries)

export interface FormattedHistory {
  headline: string;
  detail?: string;
}

const capFirst = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/** Compacts "11:30 AM to 1:00 PM" -> "11:30 AM–1:00 PM" and "2:00 PM to 3:30 PM" -> "2:00–3:30 PM". */
function compactLegacyTimeRange(text: string): string {
  return text.replace(
    /(\d{1,2}:\d{2})\s+([AP]M)\s+to\s+(\d{1,2}:\d{2})\s+([AP]M)/g,
    (_, t1: string, m1: string, t2: string, m2: string) => (m1 === m2 ? `${t1}–${t2} ${m2}` : `${t1} ${m1}–${t2} ${m2}`),
  );
}

interface ParsedLegacyMeeting {
  fullName: string;
  baseName: string;
  label: string;
  when: string;
  isOneTime: boolean;
  room: string;
}

const LEGACY_WHEN_RE =
  /,\s+((?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)(?:,\s+[A-Z][a-z]{2}\s+\d{1,2})?)\s+(\d{1,2}:\d{2}\s+[AP]M\s+to\s+\d{1,2}:\d{2}\s+[AP]M)(?:,\s+(.+))?$/;

function parseLegacyMeeting(raw: string): ParsedLegacyMeeting | null {
  const m = raw.match(LEGACY_WHEN_RE);
  if (!m || m.index === undefined) return null;
  const fullName = raw.slice(0, m.index).trim();
  const dayPart = m[1].trim();
  const timePart = compactLegacyTimeRange(m[2].trim());
  const room = (m[3] ?? '').trim();
  const isOneTime = /,\s+[A-Z][a-z]{2}\s+\d{1,2}$/.test(dayPart);
  const labelMatch = fullName.match(/^(.+?)\s+\(([^()]+)\)$/);
  return {
    fullName,
    baseName: labelMatch ? labelMatch[1].trim() : fullName,
    label: labelMatch ? labelMatch[2].trim() : '',
    when: `${dayPart}, ${timePart}`,
    isOneTime,
    room,
  };
}

function cleanZeroAttendanceCounts(raw: string): string {
  return raw
    .replace(/,\s*0\s+(?:late|absent|excused)\b/gi, '')
    .replace(/\s*\(the day was marked No classes\)/i, ' · on No classes day')
    .trim();
}

/**
 * Turns a raw HistoryEntry.text (new or legacy) into a scannable headline + optional secondary detail line
 * so the History log avoids long bold walls of repeated text.
 */
export function formatHistoryDisplay(rawText: string): FormattedHistory {
  const text = rawText.trim();
  if (!text) return { headline: '' };

  // 1. Legacy meeting edit: "Edited the timetable meeting <A> (now <B>)"
  const legacyMtgEdit = text.match(/^Edited the timetable meeting (.+) \(now (.+)\)$/);
  if (legacyMtgEdit) {
    const a = parseLegacyMeeting(legacyMtgEdit[1]);
    const b = parseLegacyMeeting(legacyMtgEdit[2]);
    if (a && b) {
      const diffs: string[] = [];
      if (a.baseName !== b.baseName) diffs.push(`course ${a.baseName} → ${b.baseName}`);
      if (a.label !== b.label) {
        if (a.label && b.label) diffs.push(`label "${a.label}" → "${b.label}"`);
        else if (b.label) diffs.push(`added label "${b.label}"`);
        else diffs.push(`removed label "${a.label}"`);
      }
      if (a.when !== b.when) diffs.push(`${a.when} → ${b.when}`);
      if (a.room !== b.room) {
        if (a.room && b.room) diffs.push(`room ${a.room} → ${b.room}`);
        else if (b.room) diffs.push(`room set to ${b.room}`);
        else diffs.push(`removed room (${a.room})`);
      }
      const detail =
        diffs.length > 0
          ? diffs.map(capFirst).join(' · ')
          : `Updated details · ${b.when}${b.room ? ` · ${b.room}` : ''}`;
      return { headline: `Edited ${b.fullName}`, detail };
    }
  }

  // 2. Legacy meeting add/delete: "Added the one-time meeting ..." / "Deleted the timetable meeting ..."
  const legacyMtgAddDel = text.match(/^(Added|Deleted) the (one-time|timetable) meeting (.+)$/);
  if (legacyMtgAddDel) {
    const [, verb, rawKind, rest] = legacyMtgAddDel;
    const parsed = parseLegacyMeeting(rest);
    if (parsed) {
      const kind = rawKind === 'one-time' || parsed.isOneTime ? 'one-time' : 'weekly';
      return {
        headline: `${verb} ${kind} meeting · ${parsed.fullName}`,
        detail: `${parsed.when}${parsed.room ? ` · ${parsed.room}` : ''}`,
      };
    }
  }

  // 3. New meeting add/delete: "Added one-time meeting: Name · When · Room"
  const newMtgAddDel = text.match(/^(Added|Deleted) (one-time|weekly) meeting:\s*([^·]+?)\s*·\s*(.+)$/);
  if (newMtgAddDel) {
    const [, verb, kind, name, rest] = newMtgAddDel;
    return { headline: `${verb} ${kind} meeting · ${name.trim()}`, detail: rest.trim() };
  }

  // 4. No classes marked / restored (legacy & new)
  const noClassMarked = text.match(/^Marked [Nn]o classes:\s*(.+)$/);
  if (noClassMarked) {
    let body = noClassMarked[1].trim();
    let reason = '';
    const legacyReason = body.match(/^(.*?)\.\s*Reason:\s*(.+)$/);
    if (legacyReason) {
      body = legacyReason[1].trim();
      reason = legacyReason[2].trim();
    } else {
      const dotReason = body.match(/^(.*?)\s+·\s+(.+)$/);
      if (dotReason) {
        body = dotReason[1].trim();
        reason = dotReason[2].trim();
      }
    }
    const singleDay = !body.includes(';') ? body.match(/^([A-Z][a-z]{2},\s+[A-Z][a-z]{2}\s+\d{1,2})\s+\((.+)\)$/) : null;
    if (singleDay) {
      const detailParts = [capFirst(singleDay[2].trim())];
      if (reason) detailParts.push(reason);
      return { headline: `Marked no classes · ${singleDay[1]}`, detail: detailParts.join(' · ') };
    }
    return { headline: 'Marked no classes', detail: reason ? `${body} · ${reason}` : body };
  }

  const noClassRestored = text.match(/^(?:Classes are back on|Restored classes):\s*(.+)$/);
  if (noClassRestored) {
    const body = noClassRestored[1].trim();
    const singleDay = !body.includes(';') ? body.match(/^([A-Z][a-z]{2},\s+[A-Z][a-z]{2}\s+\d{1,2})\s+\((.+)\)$/) : null;
    if (singleDay) {
      return { headline: `Restored classes · ${singleDay[1]}`, detail: capFirst(singleDay[2].trim()) };
    }
    return { headline: 'Restored classes', detail: body };
  }

  // 5. Legacy schedule / contents edit: Edited "Title" (now "X") (due moved from A to B), with updated attachments [in Contents]
  const legacyItemEdit = text.match(/^Edited "([^"]+)"(.+?)(?: in Contents)?$/);
  if (legacyItemEdit && !legacyItemEdit[2].startsWith(':')) {
    const [, title, tail] = legacyItemEdit;
    const diffs: string[] = [];
    const renamed = tail.match(/\(now "([^"]+)"\)/);
    if (renamed) diffs.push(`Renamed to "${renamed[1]}"`);
    const moved = tail.match(/\(due moved from (.+?) to (.+?)\)/);
    if (moved) diffs.push(`Due ${moved[1]} → ${moved[2]}`);
    if (/with updated attachments/.test(tail)) diffs.push('Updated attachments');
    if (/with a new file/.test(tail)) diffs.push('Replaced file');
    if (/with a new link/.test(tail)) diffs.push('Updated link');
    if (diffs.length > 0) {
      return { headline: `Edited "${title}"`, detail: diffs.join(' · ') };
    }
  }

  // 6. Attendance taken / edited / removed (legacy & new)
  const attTakenNew = text.match(/^Took attendance:\s*(.+)\s+\(([^()]+)\)(?:\s*·\s*(.+))?$/);
  if (attTakenNew) {
    const extra = attTakenNew[3] ? ` · ${attTakenNew[3].trim()}` : '';
    return {
      headline: `Took attendance · ${attTakenNew[1].trim()}`,
      detail: `${cleanZeroAttendanceCounts(attTakenNew[2])}${extra}`,
    };
  }
  const attTakenLegacy = text.match(/^Took attendance for\s+(.+?):\s+(.+)$/);
  if (attTakenLegacy) {
    return {
      headline: `Took attendance · ${attTakenLegacy[1].trim()}`,
      detail: cleanZeroAttendanceCounts(attTakenLegacy[2]),
    };
  }

  const attEditedNew = text.match(/^Edited attendance:\s*(.+)\s+\(([^()]+)\)$/);
  if (attEditedNew) {
    return {
      headline: `Edited attendance · ${attEditedNew[1].trim()}`,
      detail: attEditedNew[2].trim(),
    };
  }
  const attEditedLegacy = text.match(/^Changed the attendance for\s+(.+?):\s+(.+)$/);
  if (attEditedLegacy) {
    const changes = attEditedLegacy[2]
      .replace(/\s+(Present|Late|Absent|Excused)\s+to\s+(Present|Late|Absent|Excused)\b/g, ': $1 → $2')
      .trim();
    return { headline: `Edited attendance · ${attEditedLegacy[1].trim()}`, detail: changes };
  }

  const attRemoved = text.match(/^(?:Removed the attendance for|Removed attendance:)\s*(.+)$/);
  if (attRemoved) {
    const rest = attRemoved[1].trim();
    const legacyMeta = rest.match(/^(.+?)\s+\((taken by .+)\)$/);
    if (legacyMeta) {
      return { headline: `Removed attendance · ${legacyMeta[1].trim()}`, detail: capFirst(legacyMeta[2].trim()) };
    }
    const dotMeta = rest.match(/^(.+?)\s+·\s+(originally by .+)$/);
    if (dotMeta) {
      return { headline: `Removed attendance · ${dotMeta[1].trim()}`, detail: capFirst(dotMeta[2].trim()) };
    }
    return { headline: `Removed attendance · ${rest}` };
  }

  // 7. School weeks update: "Updated school weeks (...)"
  const schoolWeeks = text.match(/^Updated (?:skipped )?school weeks\s*\((.+)\)$/);
  if (schoolWeeks) {
    return { headline: 'Updated school weeks', detail: capFirst(schoolWeeks[1].trim()) };
  }

  // 8. Legacy invite code
  if (text === 'Made a new invite code (the old one stopped working)') {
    return { headline: 'Regenerated invite code', detail: 'Previous code stopped working' };
  }

  // 9. Clean up filler words in legacy entries + split ". Reason: " into detail
  let normalized = text
    .replace(/^(Posted|Edited|Pinned|Unpinned|Deleted) the (shared )?announcement /, (_, v: string, sh: string) => `${v} ${sh ?? ''}announcement: `)
    .replace(/^(Created|Edited|Closed|Reopened|Deleted) the (shared )?poll /, (_, v: string, sh: string) => `${v} ${sh ?? ''}poll: `)
    .replace(/^(Created|Updated|Deleted|Locked|Unlocked) the (shared )?grouping /, (_, v: string, sh: string) => `${v} ${sh ?? ''}grouping `)
    .replace(/^Changed the (class|ledger) settings:/, (_, w: string) => `Updated ${w} settings:`)
    .replace(/^Added the course /, 'Added course: ')
    .replace(/^Deleted the course /, 'Deleted course: ')
    .replace(/^Voided the charge /, 'Voided charge ')
    .replace(/^Confirmed the payment claim of /, 'Confirmed payment claim: ')
    .replace(/^Rejected the payment claim of /, 'Rejected payment claim: ');

  const reasonSplit = normalized.match(/^(.+?)\.\s*Reason:\s*(.+)$/);
  if (reasonSplit) {
    return { headline: reasonSplit[1].trim(), detail: `Reason: ${reasonSplit[2].trim()}` };
  }

  // 10. Split "<Subject>: <Changes>" when the colon separates an action from change details
  const quotedDetailMatch = normalized.match(/^((?:Edited|Updated) "[^"]+"):\s+(.+)$/);
  if (quotedDetailMatch) {
    return {
      headline: quotedDetailMatch[1].trim(),
      detail: capFirst(quotedDetailMatch[2].trim()),
    };
  }
  const detailPrefixMatch = normalized.match(
    /^((?:Edited|Updated|Changed|Sent payment reminders|Removed a comment|Removed an answer|Removed a reply)[^:]*?):\s+(.+)$/,
  );
  if (detailPrefixMatch && !/^Edited (?:shared )?(?:announcement|poll)$/.test(detailPrefixMatch[1])) {
    return {
      headline: detailPrefixMatch[1].trim(),
      detail: capFirst(detailPrefixMatch[2].trim()),
    };
  }

  // 11. Split trailing " · detail" on announcements/deletes when headline is already complete
  const trailingDot = normalized.match(/^((?:Deleted|Posted|Edited|Confirmed|Rejected|Voided)[^·]+?)\s+·\s+(.+)$/);
  if (trailingDot) {
    return { headline: trailingDot[1].trim(), detail: capFirst(trailingDot[2].trim()) };
  }

  return { headline: normalized };
}

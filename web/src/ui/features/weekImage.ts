import { clockText, isOneTimeMeeting, type Meeting, type NoClassMark } from '../../data/features';
import { addDaysKey, isSkippedWeekDate, mondayKey } from '../../domain/classWeek';
import { courseShortName, layoutWeek } from '../../domain/weekGrid';

/*
 * The full week timetable drawn as a PNG, for "Save PNG". It is drawn on a canvas at a fixed size
 * (not a screenshot of the screen), so the picture is the same on a phone and a computer: a column per
 * day, the hours down the side, and a block per meeting in its course color with the full name.
 * Supports both the evergreen weekly schedule and "this week's schedule" (with one-time meetings
 * and distinguishable no-classes / break-week blocks).
 */

export interface ImageMeeting {
  id: string;
  courseId: string;
  dayOfWeek: number;
  startMinutes: number;
  endMinutes: number;
  room?: string;
  instructor?: string;
  /** Optional custom title (used by one-time meetings with or without a course). */
  title?: string;
  /** True for one-time meetings (renders dashed inner border and One-time pill). */
  oneTime?: boolean;
  /** Short date tag like "Dec 14" shown on one-time blocks. */
  dateTag?: string;
  /** Non-empty when this session is cancelled ("No classes" or "Break week"). */
  cancelledLabel?: string;
  /** Optional reason text for a no-classes mark (e.g. "Holiday"). */
  cancelledReason?: string;
}

export interface WeekImageInput {
  title: string;
  subtitle: string;
  meetings: ImageMeeting[];
  course: (id: string) => { name: string; color?: string } | undefined;
  /** Fallback color for courses without their own color (the class accent or this device's accent). */
  accentColor?: string;
  /** Optional short date label per dayOfWeek (0..6), e.g. { 1: "Dec 14" }, shown under each day header. */
  dayDates?: Partial<Record<number, string>>;
}

export interface ThisWeekSchedule {
  monday: string;
  sunday: string;
  rangeLabel: string;
  fileTag: string;
  dayDates: Partial<Record<number, string>>;
  meetings: ImageMeeting[];
  oneTimeCount: number;
  cancelledCount: number;
}

/** Picks the meeting block's color: the course's own color when set, otherwise the class or device accent. */
export function resolveMeetingColor(courseColor: string | undefined, fallbackColor: string): string {
  const own = courseColor?.trim();
  return own || fallbackColor;
}

function shortMonthDay(dateKey: string): string {
  return new Date(`${dateKey}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function formatWeekRange(monday: string, sunday: string): { label: string; fileTag: string } {
  const start = new Date(`${monday}T00:00:00Z`);
  const end = new Date(`${sunday}T00:00:00Z`);
  const m1 = start.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
  const d1 = start.getUTCDate();
  const m2 = end.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
  const d2 = end.getUTCDate();
  if (m1 === m2) {
    return { label: `${m1} ${d1} - ${d2}`, fileTag: `${m1} ${d1}-${d2}` };
  }
  return { label: `${m1} ${d1} - ${m2} ${d2}`, fileTag: `${m1} ${d1}-${m2} ${d2}` };
}

/**
 * Default Monday key when opening the "Save timetable as PNG" week picker:
 * Monday through Saturday defaults to the current week; Sunday defaults to the upcoming week.
 */
export function defaultPngWeekMonday(todayKey: string): string {
  const mon = mondayKey(todayKey) ?? todayKey;
  const dow = new Date(`${todayKey}T00:00:00Z`).getUTCDay();
  if (dow === 0) return addDaysKey(mon, 7) ?? mon;
  return mon;
}

/**
 * Builds the Monday-to-Sunday schedule for the week containing `todayKey`:
 * includes recurring meetings (annotated with Break week / No classes marks for their exact date this week)
 * plus any one-time meetings whose date falls inside this Monday-Sunday window.
 */
export function buildThisWeekSchedule(
  todayKey: string,
  meetings: readonly Meeting[],
  marks: readonly NoClassMark[],
  skippedWeeks?: readonly string[] | null,
): ThisWeekSchedule {
  const monday = mondayKey(todayKey) ?? todayKey;
  const sunday = addDaysKey(monday, 6) ?? monday;
  const dateForDow: Record<number, string> = {};
  const dayDates: Partial<Record<number, string>> = {};
  for (let i = 0; i < 7; i++) {
    const dk = addDaysKey(monday, i);
    if (!dk) continue;
    const dow = (i + 1) % 7; // i=0 -> Mon(1) .. i=5 -> Sat(6), i=6 -> Sun(0)
    dateForDow[dow] = dk;
    dayDates[dow] = shortMonthDay(dk);
  }

  const findNoClass = (dateKey: string, courseId: string) =>
    marks.find((k) => k.dateKey === dateKey && (!k.courseId || (!!courseId && k.courseId === courseId))) ?? null;

  const out: ImageMeeting[] = [];
  let oneTimeCount = 0;
  let cancelledCount = 0;

  for (const m of meetings) {
    if (isOneTimeMeeting(m)) {
      const dk = m.dateKey ?? '';
      if (dk < monday || dk > sunday) continue;
      const nc = findNoClass(dk, m.courseId);
      oneTimeCount++;
      if (nc) cancelledCount++;
      out.push({
        id: m.id,
        courseId: m.courseId,
        dayOfWeek: m.dayOfWeek,
        startMinutes: m.startMinutes,
        endMinutes: m.endMinutes,
        room: m.room,
        instructor: m.instructor,
        title: m.title,
        oneTime: true,
        dateTag: shortMonthDay(dk),
        cancelledLabel: nc ? 'No classes' : undefined,
        cancelledReason: nc?.reason?.trim() || undefined,
      });
      continue;
    }

    const dk = dateForDow[m.dayOfWeek];
    let cancelledLabel: string | undefined;
    let cancelledReason: string | undefined;
    if (dk) {
      if (isSkippedWeekDate(dk, skippedWeeks)) {
        cancelledLabel = 'Break week';
      } else {
        const nc = findNoClass(dk, m.courseId);
        if (nc) {
          cancelledLabel = 'No classes';
          cancelledReason = nc.reason?.trim() || undefined;
        }
      }
    }
    if (cancelledLabel) cancelledCount++;
    out.push({
      id: m.id,
      courseId: m.courseId,
      dayOfWeek: m.dayOfWeek,
      startMinutes: m.startMinutes,
      endMinutes: m.endMinutes,
      room: m.room,
      instructor: m.instructor,
      title: m.title,
      cancelledLabel,
      cancelledReason,
    });
  }

  const { label, fileTag } = formatWeekRange(monday, sunday);
  return {
    monday,
    sunday,
    rangeLabel: label,
    fileTag,
    dayDates,
    meetings: out,
    oneTimeCount,
    cancelledCount,
  };
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SCALE = 2;
const PAD = 28;
const TOP = 76;
const TIME_W = 58;
const COL_W = 184;
const HEAD_H = 34;
const HEAD_H_WITH_DATES = 46;
const HOUR = 84;
const FOOT = 40;
const INK = '#1b1d21';
const MUTED = '#5f6368';
const LINE = '#e3e5e8';
const COLUMN = '#f7f8fa';
const CANCEL_BG = '#f3f4f6';
const CANCEL_STRIPE = '#e5e7eb';
const CANCEL_RED = '#dc2626';
const CANCEL_AMBER = '#d97706';
const CANCEL_INK = '#4b5563';
const CANCEL_SUB = '#6b7280';

/**
 * Splits text into lines no wider than maxWidth, at most maxLines (the last one ends in "…" when text
 * is left over). A word too long for a line is broken inside.
 */
export function wrapLines(text: string, maxWidth: number, measure: (s: string) => number, maxLines: number): string[] {
  const lines: string[] = [];
  let line = '';
  const words = text.trim().split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const tryLine = line ? `${line} ${word}` : word;
    if (measure(tryLine) <= maxWidth) {
      line = tryLine;
      continue;
    }
    if (line) lines.push(line);
    line = '';
    // Break a long word over lines.
    let rest = word;
    while (measure(rest) > maxWidth && rest.length > 1) {
      let n = rest.length - 1;
      while (n > 1 && measure(rest.slice(0, n)) > maxWidth) n--;
      lines.push(rest.slice(0, n));
      rest = rest.slice(n);
    }
    line = rest;
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, Math.max(1, maxLines));
  let last = kept[kept.length - 1];
  while (last.length > 1 && measure(`${last}…`) > maxWidth) last = last.slice(0, -1);
  kept[kept.length - 1] = `${last.replace(/\s+$/, '')}…`;
  return kept;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawHatch(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.save();
  ctx.strokeStyle = CANCEL_STRIPE;
  ctx.lineWidth = 4;
  const step = 14;
  for (let dx = -h; dx < w + h; dx += step) {
    ctx.beginPath();
    ctx.moveTo(x + dx, y);
    ctx.lineTo(x + dx + h, y + h);
    ctx.stroke();
  }
  ctx.restore();
}

function drawBadge(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  topY: number,
  maxWidth: number,
  bg: string,
  fg: string,
  fontStr: string,
): number {
  ctx.save();
  ctx.font = fontStr;
  const label = wrapLines(text, maxWidth - 12, (s) => ctx.measureText(s).width, 1)[0] ?? text;
  const tw = ctx.measureText(label).width;
  const pw = Math.min(maxWidth, tw + 12);
  const ph = 16;
  ctx.fillStyle = bg;
  roundRect(ctx, cx - pw / 2, topY, pw, ph, 8);
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, cx, topY + ph / 2 + 0.5);
  ctx.restore();
  return ph + 4;
}

/** The timetable picture as a PNG. */
export async function weekImage({ title, subtitle, meetings, course, accentColor, dayDates }: WeekImageInput): Promise<Blob> {
  const week = layoutWeek(meetings);
  const root = getComputedStyle(document.documentElement);
  const frame = document.querySelector('.class-frame, .ch-accented');
  const family = root.getPropertyValue('--ch-font').trim() || 'system-ui, sans-serif';
  const fallbackColor =
    accentColor?.trim() ||
    (frame ? getComputedStyle(frame).getPropertyValue('--ch-accent').trim() : '') ||
    root.getPropertyValue('--ch-accent').trim() ||
    '#0F766E';
  await document.fonts?.ready;

  const hasDayDates = !!dayDates && week.days.some((d) => !!dayDates[d]);
  const headH = hasDayDates ? HEAD_H_WITH_DATES : HEAD_H;
  const gridH = ((week.toMinutes - week.fromMinutes) / 60) * HOUR;
  const width = PAD * 2 + TIME_W + week.days.length * COL_W;
  const height = PAD + TOP + headH + gridH + FOOT + PAD - 12;
  const canvas = document.createElement('canvas');
  canvas.width = width * SCALE;
  canvas.height = height * SCALE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot draw the image.');
  ctx.scale(SCALE, SCALE);
  const font = (weight: number, size: number) => `${weight} ${size}px ${family}`;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  // Title and subtitle.
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = INK;
  ctx.font = font(700, 24);
  ctx.fillText(wrapLines(title, width - PAD * 2, (s) => ctx.measureText(s).width, 1)[0] ?? '', PAD, PAD + 26);
  ctx.fillStyle = MUTED;
  ctx.font = font(400, 14);
  ctx.fillText(subtitle, PAD, PAD + 50);

  const gx = PAD + TIME_W;
  const gy = PAD + TOP + headH;

  // Day names (and optional dates) over the columns, and the column backgrounds.
  week.days.forEach((d, i) => {
    const x = gx + i * COL_W;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = INK;
    ctx.font = font(600, 14);
    ctx.fillText(DAYS[d], x + COL_W / 2, hasDayDates ? gy - 24 : gy - 12);
    if (hasDayDates && dayDates?.[d]) {
      ctx.fillStyle = MUTED;
      ctx.font = font(500, 11.5);
      ctx.fillText(dayDates[d]!, x + COL_W / 2, gy - 9);
    }
    ctx.fillStyle = COLUMN;
    roundRect(ctx, x + 2, gy, COL_W - 4, gridH, 8);
    ctx.fill();
  });

  // Hour lines and labels.
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 1;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.font = font(500, 12);
  for (let t = week.fromMinutes; t <= week.toMinutes; t += 60) {
    const y = Math.round(gy + ((t - week.fromMinutes) / 60) * HOUR) + 0.5;
    ctx.beginPath();
    ctx.moveTo(gx, y);
    ctx.lineTo(gx + week.days.length * COL_W, y);
    ctx.stroke();
    ctx.fillStyle = MUTED;
    ctx.fillText(clockText(t).replace(':00', ''), gx - 8, y);
  }

  let hasOneTime = false;
  let hasCancelled = false;

  // The meetings.
  week.days.forEach((d, i) => {
    for (const b of week.byDay[d]) {
      const m = b.item;
      const info = course(m.courseId);
      const laneW = COL_W / b.lanes;
      const x = gx + i * COL_W + b.lane * laneW + 4;
      const y = gy + ((b.startMinutes - week.fromMinutes) / 60) * HOUR + 2;
      const w = laneW - 8;
      const h = ((b.endMinutes - b.startMinutes) / 60) * HOUR - 4;
      const isCancelled = !!m.cancelledLabel;
      const isBreak = m.cancelledLabel === 'Break week';
      const isOneTime = !!m.oneTime;
      if (isOneTime) hasOneTime = true;
      if (isCancelled) hasCancelled = true;

      ctx.save();
      roundRect(ctx, x, y, w, h, 8);
      if (isCancelled) {
        ctx.fillStyle = CANCEL_BG;
        ctx.fill();
        ctx.clip();
        drawHatch(ctx, x, y, w, h);
        // Dashed status border inside the clipped rounded rect.
        ctx.save();
        ctx.strokeStyle = isBreak ? CANCEL_AMBER : CANCEL_RED;
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        roundRect(ctx, x + 1, y + 1, w - 2, h - 2, 7);
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.fillStyle = resolveMeetingColor(info?.color, fallbackColor);
        ctx.fill();
        ctx.clip();
        if (isOneTime) {
          ctx.save();
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 4]);
          roundRect(ctx, x + 2, y + 2, w - 4, h - 4, 6);
          ctx.stroke();
          ctx.restore();
        }
      }

      const inner = w - 14;
      const narrow = inner < 90;
      const courseName = info?.name;
      const name = m.courseId
        ? m.title?.trim()
          ? `${courseName ?? 'Course'} · ${m.title.trim()}`
          : courseName ?? 'Course'
        : m.title?.trim() || 'One-time meeting';
      const time = narrow
        ? `${clockText(m.startMinutes).split(' ')[0]}–${clockText(m.endMinutes).split(' ')[0]}`
        : `${clockText(m.startMinutes)} to ${clockText(m.endMinutes)}`;

      const badgeText = isCancelled
        ? m.cancelledLabel!.toUpperCase()
        : isOneTime
          ? narrow
            ? 'ONE-TIME'
            : m.dateTag
              ? `ONE-TIME · ${m.dateTag}`
              : 'ONE-TIME'
          : '';
      const badgeReserve = badgeText && h >= 44 ? 20 : 0;

      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.font = font(700, 13);
      const measure = (s: string) => ctx.measureText(s).width;
      const label = narrow && measure(name) > inner * 2 ? courseShortName(name) : name;
      // The name gets up to two lines first: drop lower-priority details when the block is short.
      const wanted = Math.min(2, wrapLines(label, inner, measure, 99).length);
      const room = (n: number) => Math.floor((h - 10 - badgeReserve - n * 14) / 16);
      let details = isCancelled
        ? [m.cancelledReason, time].filter((s): s is string => !!s)
        : [time, m.room, m.instructor].filter((s): s is string => !!s);
      while (details.length > 1 && room(details.length) < wanted) details = details.slice(0, -1);
      const nameLines = Math.max(1, room(details.length));
      const lines = wrapLines(label, inner, measure, nameLines);
      const used = badgeReserve + lines.length * 16 + details.length * 14;
      // Center the block content vertically, or start near the top when tight.
      let ty = y + Math.max(6, (h - used) / 2);

      if (badgeReserve > 0) {
        const badgeBg = isCancelled ? (isBreak ? CANCEL_AMBER : CANCEL_RED) : 'rgba(255, 255, 255, 0.24)';
        ty += drawBadge(ctx, badgeText, x + w / 2, ty, inner, badgeBg, '#ffffff', font(700, 9.5));
      }

      ctx.fillStyle = isCancelled ? CANCEL_INK : '#ffffff';
      ctx.font = font(700, 13);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (const line of lines) {
        ctx.fillText(line, x + w / 2, ty);
        if (isCancelled) {
          const lw = ctx.measureText(line).width;
          ctx.save();
          ctx.strokeStyle = CANCEL_INK;
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.moveTo(x + w / 2 - lw / 2, ty + 7);
          ctx.lineTo(x + w / 2 + lw / 2, ty + 7);
          ctx.stroke();
          ctx.restore();
        }
        ty += 16;
      }
      ctx.font = font(isCancelled && m.cancelledReason ? 500 : 400, 11.5);
      ctx.fillStyle = isCancelled ? CANCEL_SUB : '#ffffff';
      ctx.globalAlpha = isCancelled ? 1 : 0.92;
      for (const detail of details) {
        ctx.fillText(wrapLines(detail, inner, (s) => ctx.measureText(s).width, 1)[0] ?? '', x + w / 2, ty + 1);
        ty += 14;
      }
      ctx.restore();
    }
  });

  // Footer (plus compact legend on the right when one-time or cancelled blocks are shown).
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = MUTED;
  ctx.font = font(400, 12);
  ctx.textAlign = 'left';
  const made = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila' });
  ctx.fillText(`ClassHub · Saved ${made}`, PAD, height - PAD + 4);

  const legendParts: string[] = [];
  if (hasOneTime) legendParts.push('Dashed outline = One-time');
  if (hasCancelled) legendParts.push('Hatched = No classes / Break');
  if (legendParts.length > 0) {
    ctx.textAlign = 'right';
    ctx.fillText(legendParts.join('  ·  '), width - PAD, height - PAD + 4);
  }

  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The image could not be made.'))), 'image/png'));
}

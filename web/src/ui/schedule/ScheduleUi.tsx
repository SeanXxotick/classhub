import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { checkFile, classUsage, deleteFile, FILE_ACCEPT, filesEnabled, sizeText, uploadFile, viewOf, type Usage } from '../../data/files';
import { db } from '../../data/firebase';
import { isOneTimeMeeting, meetingCancelledBy, meetingOccursOn, useMeetings, useNoClass } from '../../data/features';
import { newScheduleItem, SCHEDULE_KINDS, type ContentFile, type ContentItem, type ScheduleItem, type ScheduleKind, type StudentProgress } from '../../data/models';
import { Icon as DesignIcon, type IconName } from '../../design/Icon';
import { ContentRules } from '../../domain/contentRules';
import { isSkippedWeekDate } from '../../domain/classWeek';
import { ScheduleLogic } from '../../domain/scheduleLogic';
import { SCHEDULE_FILTERS, ScheduleForms, ScheduleView, type ScheduleFilter } from '../../domain/scheduleView';
import { dayOf, monthLong, monthShort, noonMillis, parseDay, plusDays, today, weekday, weekdayLong, weekdayShort, type DayKey } from '../../domain/dates';
import { ConfirmDialog, DateField, DetailLine, Dialog, Field, LinkifiedText, PickerField, Spinner, courseColorOf, hexColor, useBack, CourseDot, NEUTRAL_ICON } from '../common';
import { useClass, type ClassState } from '../classroom/ClassContext';
import { NoAccess, SubPage } from '../classroom/SubPage';
import { RenameFileDialog, openLink } from '../contents/ContentsUi';
import { Tag } from '../ledger/LedgerUi';

export function kindLabel(kind: ScheduleKind): string {
  switch (kind) {
    case 'DEADLINE':
      return 'Deliverable';
    case 'QUIZ':
      return 'Quiz';
    case 'EXAM':
      return 'Exam';
    case 'RECITATION':
      return 'Recitation';
    case 'FCO':
      return 'Project';
  }
}

const GREEN = '#15803D';
const AMBER = '#B45309';
const RED = '#B91C1C';
const GREY = '#6B768A';

/** Most dots shown under a day in the week strip; more items show a "+". */
const MAX_DOTS = 3;
/** Most file attachments allowed on one schedule item (enforced in firestore.rules too). */
const MAX_SCHEDULE_FILES = 5;

function fileIconName(file: ContentFile): IconName {
  const view = viewOf(file);
  if (view === 'PDF') return 'pdf';
  if (view === 'IMAGE') return 'camera';
  if (view === 'OFFICE') return /\.pptx?$/i.test(file.name) ? 'slides' : 'doc';
  return 'file';
}

function statusColor(item: ScheduleItem, done: boolean, now: number): string {
  if (ScheduleLogic.isCancelled(item)) return GREY;
  if (done) return GREEN;
  if (ScheduleView.isOverdue(item, now)) return RED;
  // Only what needs attention now is colored; "In 6 days" stays quiet.
  return ScheduleView.dueLabel(item, now, done) === 'Today' ? AMBER : GREY;
}

/** The color of each open item's course (grey without one) per day, one dot per course. */
function courseDotsByDay(items: ScheduleItem[], doneIds: Set<string>, courses: { id: string; color?: string }[]): Map<DayKey, string[]> {
  const byDay = new Map<DayKey, string[]>();
  for (const it of items) {
    if (!ScheduleLogic.isOpen(it, doneIds)) continue;
    const matched = courses.find((c) => c.id === it.courseId);
    const color = matched ? courseColorOf(matched)! : NEUTRAL_ICON;
    const list = byDay.get(dayOf(it.dueMillis)) ?? [];
    if (!list.includes(color)) list.push(color);
    byDay.set(dayOf(it.dueMillis), list);
  }
  return byDay;
}

/** "Mon, Oct 19" */
export function longDay(day: DayKey): string {
  const { month, day: d } = parseDay(day);
  return `${weekdayShort(weekday(day))}, ${monthShort(month)} ${d}`;
}

/** "Oct 19" */
export function monthDay(day: DayKey): string {
  const { month, day: d } = parseDay(day);
  return `${monthShort(month)} ${d}`;
}

/**
 * One schedule line. Matches Home's "Coming up" row anatomy: checkbox on the left,
 * calm title + course + optional attachment pill in the middle, relative urgency + date on the right.
 */
export function ScheduleRow({
  item,
  state,
  now,
  onClick,
  onToggleDone,
}: {
  item: ScheduleItem;
  state: ClassState;
  now: number;
  showDate?: boolean;
  onClick?: () => void;
  onToggleDone?: (item: ScheduleItem, done: boolean) => void;
}) {
  const navigate = useNavigate();
  const done = state.myDone.has(item.id);
  const cancelled = ScheduleLogic.isCancelled(item);
  const overdue = ScheduleView.isOverdue(item, now, done);
  const label = ScheduleView.dueLabel(item, now, done);
  const dueDay = dayOf(item.dueMillis);
  const courseDoc = state.courses.find((c) => c.id === item.courseId);
  const course = courseDoc?.name;
  const files = item.files ?? [];
  const subParts = [
    course,
    state.takes(item.courseId) ? null : 'Not your course',
    item.kind !== 'DEADLINE' ? kindLabel(item.kind) : null,
  ].filter(Boolean);
  const openOnlyFile = () => navigate(`/class/${state.classId}/schedule-file/${item.id}/${files[0].key}`);

  return (
    <div
      className={'home-work-row sched-work-row' + (done || cancelled ? ' is-done' : '')}
      style={courseDoc ? ({ '--row-course': courseColorOf(courseDoc) } as CSSProperties) : undefined}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
    >
      {onToggleDone && !cancelled ? (
        <button
          type="button"
          className={'done-check home-work-check' + (done ? ' on' : '')}
          aria-pressed={done}
          aria-label={done ? `Mark "${item.title}" as not done` : `Mark "${item.title}" as done`}
          onClick={(e) => {
            e.stopPropagation();
            onToggleDone(item, !done);
          }}
        >
          {done && '✓'}
        </button>
      ) : (
        <span className="home-work-check-spacer" aria-hidden />
      )}

      <div className="home-work-main">
        <div className="home-work-title-line">
          <span className={'home-work-title' + (cancelled || done ? ' struck muted' : '')}>
            {item.title}
          </span>
        </div>
        {subParts.length > 0 && (
          <div className="home-work-sub">
            {courseDoc && (
              <span className="home-course-sq" style={{ background: courseColorOf(courseDoc) }} aria-hidden />
            )}
            <span>{subParts.join(' · ')}</span>
          </div>
        )}
        {files.length > 0 && (
          <span className="sched-attach-row">
            {files.length === 1 ? (
              <button
                type="button"
                className="sched-attach-pill clickable"
                title={`Open ${files[0].name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  openOnlyFile();
                }}
              >
                <DesignIcon name="paperclip" size={12} />
                <span className="sched-attach-name">{files[0].name}</span>
              </button>
            ) : (
              <span className="sched-attach-pill">
                <DesignIcon name="paperclip" size={12} />
                <span className="sched-attach-name">{`${files.length} files · ${files[0].name}`}</span>
              </span>
            )}
          </span>
        )}
      </div>

      <div className="home-work-due">
        {cancelled ? (
          <span className="home-due-pill neutral">Cancelled</span>
        ) : done ? (
          <>
            <span className="home-due-pill done">Done</span>
            <span className="home-due-sub">{monthDay(dueDay)}</span>
          </>
        ) : overdue ? (
          <>
            <span className="home-due-pill overdue">Overdue</span>
            <span className="home-due-sub">{monthDay(dueDay)}</span>
          </>
        ) : label === 'Today' ? (
          <>
            <span className="home-due-today">Today</span>
            <span className="home-due-sub">{monthDay(dueDay)}</span>
          </>
        ) : label === 'Tomorrow' ? (
          <>
            <span className="home-due-normal">Tomorrow</span>
            <span className="home-due-sub">{monthDay(dueDay)}</span>
          </>
        ) : (
          <>
            <span className="home-due-normal">{label}</span>
            <span className="home-due-sub">{longDay(dueDay)}</span>
          </>
        )}
      </div>
    </div>
  );
}

/** One dot per course with something open that day, in the course's color (up to three, then a "+"). */
function DayDots({ colors }: { colors: string[] }) {
  return (
    <span className="dots" aria-hidden>
      {colors.slice(0, MAX_DOTS).map((color, i) => (
        <i key={i} style={{ background: color.startsWith('var(') ? color : hexColor(color) }} />
      ))}
      {colors.length > MAX_DOTS && <b>+</b>}
    </span>
  );
}

// ---------------------------------------------------------------- Schedule tab

export function ScheduleTab({
  state,
  selectedDay,
  initialFilter,
  onSelectDay,
  onAdd,
  onEdit,
  onToggleDone,
  onSetCancelled,
}: {
  state: ClassState;
  selectedDay: DayKey | null;
  initialFilter?: ScheduleFilter;
  onSelectDay: (day: DayKey | null) => void;
  onAdd?: () => void;
  onEdit: (itemId: string) => void;
  onToggleDone: (item: ScheduleItem, done: boolean) => void;
  onSetCancelled: (item: ScheduleItem, cancelled: boolean) => void;
}) {
  const now = Date.now();
  const todayKey = today();
  const [anchor, setAnchor] = useState<DayKey>(selectedDay ?? todayKey);
  const [filter, setFilter] = useState<ScheduleFilter>(() => initialFilter ?? 'UPCOMING');
  useEffect(() => {
    if (initialFilter) setFilter(initialFilter);
  }, [initialFilter]);
  const [courseFilter, setCourseFilter] = useState('*');
  const [openedId, setOpenedId] = useState<string | null>(null);
  const [showMonth, setShowMonth] = useState(false);

  const visibleCourses = useMemo(
    () => state.courses.filter((c) => state.can('SCHEDULE_MANAGE') || state.takes(c.id)),
    [state],
  );
  const byCourse = useMemo(
    () => (courseFilter === '*' ? state.schedule : state.schedule.filter((i) => (courseFilter === '' ? !i.courseId : i.courseId === courseFilter))),
    [state.schedule, courseFilter],
  );
  const skippedWeeks = state.room?.skippedWeeks;
  const noClassMarks = useNoClass(db, state.classId, true).data ?? [];
  const rawMeetings = useMeetings(db, state.classId, true).data ?? [];
  const liveMeetings = useMemo(
    () =>
      rawMeetings.filter(
        (m) =>
          ((isOneTimeMeeting(m) && !m.courseId) || state.courses.some((c) => c.id === m.courseId)) &&
          state.takes(m.courseId),
      ),
    [rawMeetings, state],
  );
  // Days where the entire day has no classes (explicit whole-day mark, or every scheduled class for this student on that day is cancelled).
  const noClassDays = useMemo(() => {
    const map = new Map<DayKey, string>();
    const byDate = new Map<DayKey, typeof noClassMarks>();
    for (const mark of noClassMarks) {
      const k = mark.dateKey as DayKey;
      if (isSkippedWeekDate(k, skippedWeeks)) continue;
      const list = byDate.get(k);
      if (list) list.push(mark);
      else byDate.set(k, [mark]);
    }
    for (const [k, marks] of byDate) {
      const dow = weekday(k);
      const scheduled = liveMeetings.filter((m) => meetingOccursOn(m, k, dow));
      const hasActiveOneTime = scheduled.some((m) => isOneTimeMeeting(m));
      const whole = marks.find((m) => !m.courseId);
      if (whole && !hasActiveOneTime) {
        map.set(k, whole.reason.trim() || 'Whole day');
        continue;
      }
      if (scheduled.length > 0) {
        const allCancelled = scheduled.every((m) => !!meetingCancelledBy(m, k, marks));
        if (allCancelled) {
          const reasons = [...new Set(marks.map((m) => m.reason.trim()).filter(Boolean))];
          map.set(k, reasons.join(', ') || 'All classes cancelled');
        }
      }
    }
    return map;
  }, [noClassMarks, liveMeetings, skippedWeeks]);

  const week = ScheduleView.weekOf(anchor);
  const selectedIsBreak = !!selectedDay && isSkippedWeekDate(selectedDay, skippedWeeks);
  const selectedNoClassReason = selectedDay ? noClassDays.get(selectedDay) ?? null : null;
  const dotsByDay = useMemo(() => courseDotsByDay(byCourse, state.myDone, state.courses), [byCourse, state.myDone, state.courses]);
  const shown = selectedDay ? ScheduleView.onDay(byCourse, selectedDay) : ScheduleView.filter(byCourse, filter, now, state.myDone);
  const overduePool = courseFilter === '*' ? byCourse.filter((i) => state.takes(i.courseId)) : byCourse;
  const overdueCount = ScheduleView.filter(overduePool, 'OVERDUE', now, state.myDone).length;
  const first = parseDay(week[0]);
  const last = parseDay(week[6]);

  const emptyText =
    state.schedule.length === 0 && state.can('SCHEDULE_MANAGE')
      ? 'Nothing scheduled yet. Tap "+ Add" to add a deliverable, quiz or exam.'
      : state.schedule.length === 0
        ? 'Nothing scheduled yet. Officers who manage the schedule can add items here.'
        : selectedDay
          ? 'Nothing due on this day.'
          : filter === 'UPCOMING'
            ? 'You are all caught up.'
            : 'Nothing here for this filter.';

  // Show the live copy so a change is reflected while the dialog is open.
  const opened = openedId ? state.schedule.find((i) => i.id === openedId) : undefined;

  return (
    <div className="sched-split">
      <div className="stack sched-main-col">
        {selectedDay ? (
          <div className="row">
            <span className="sched-day-heading grow row wrap" style={{ gap: 8 }}>
              <span>Due {longDay(selectedDay)}</span>
              {selectedIsBreak && <span className="cal-break-chip">Break</span>}
              {selectedNoClassReason && <span className="cal-noclass-chip">{`No classes · ${selectedNoClassReason}`}</span>}
            </span>
            <button type="button" className="btn text small" onClick={() => onSelectDay(null)}>
              Show all
            </button>
          </div>
        ) : (
          <div className="chips" role="tablist" aria-label="Filter the schedule">
            {SCHEDULE_FILTERS.map((f) => (
              <button key={f.id} type="button" role="tab" aria-selected={f.id === filter} className={'chip' + (f.id === filter ? ' selected' : '')} onClick={() => setFilter(f.id)}>
                {f.id === 'OVERDUE' && overdueCount > 0 ? `${f.label} (${overdueCount})` : f.label}
              </button>
            ))}
          </div>
        )}
        {((visibleCourses.length > 0 && state.schedule.length > 0) || (state.can('SCHEDULE_MANAGE') && onAdd)) && (
          <div className="sched-controls-row">
            {visibleCourses.length > 0 && state.schedule.length > 0 ? (
              <select className="input forum-tag-select grow" aria-label="Filter by course" value={courseFilter} onChange={(e) => setCourseFilter(e.target.value)}>
                <option value="*">All courses</option>
                <option value="">Whole class</option>
                {visibleCourses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            ) : (
              <span className="grow" />
            )}
            {state.can('SCHEDULE_MANAGE') && onAdd && (
              <button type="button" className="btn solid small sched-add-btn" onClick={onAdd}>
                {selectedDay ? `+ Add on ${monthDay(selectedDay)}` : '+ Add'}
              </button>
            )}
          </div>
        )}
        <div className="card flush sched-list-card">
          {shown.length === 0 ? (
            <p className="empty">{emptyText}</p>
          ) : (
            shown.map((item) => (
              <ScheduleRow
                key={item.id}
                item={item}
                state={state}
                now={now}
                onClick={() => setOpenedId(item.id)}
                onToggleDone={onToggleDone}
              />
            ))
          )}
        </div>
      </div>

      <div className="card week-card sched-cal-col">
        {/* Wide screens have room beside the list, so they show the whole month; phones keep the week strip. */}
        <InlineMonth todayKey={todayKey} selectedDay={selectedDay} dotsByDay={dotsByDay} skippedWeeks={skippedWeeks} noClassDays={noClassDays} onSelectDay={onSelectDay} />
        <div className="row cal-narrow">
          <button type="button" className="btn text" aria-label="Previous week" onClick={() => setAnchor(plusDays(anchor, -7))}>
            ‹
          </button>
          <button type="button" className="btn text grow sched-cal-month" onClick={() => setShowMonth(true)}>
            {monthShort(first.month)} {first.day} – {monthShort(last.month)} {last.day}, {last.year}&nbsp;&nbsp;▾
          </button>
          <button type="button" className="btn text" aria-label="Next week" onClick={() => setAnchor(plusDays(anchor, 7))}>
            ›
          </button>
        </div>
        <div className="week cal-narrow">
          {week.map((day) => {
            const selected = day === selectedDay;
            const onBreak = isSkippedWeekDate(day, skippedWeeks);
            const ncReason = noClassDays.get(day);
            return (
              <button
                key={day}
                type="button"
                className={'day' + (onBreak ? ' break-day' : '') + (ncReason ? ' no-class-day' : '') + (selected ? ' selected' : '') + (day === todayKey ? ' today' : '')}
                aria-pressed={selected}
                aria-label={onBreak ? `${longDay(day)}, break week` : ncReason ? `${longDay(day)}, no classes: ${ncReason}` : longDay(day)}
                title={onBreak ? 'Break week' : ncReason ? `No classes: ${ncReason}` : undefined}
                onClick={() => onSelectDay(selected ? null : day)}
              >
                <span className="tiny muted">{weekdayShort(weekday(day))}</span>
                <span className="num">{parseDay(day).day}</span>
                <DayDots colors={dotsByDay.get(day) ?? []} />
              </button>
            );
          })}
        </div>
      </div>

      {showMonth && (
        <MonthCalendarDialog
          start={selectedDay ?? anchor}
          todayKey={todayKey}
          selectedDay={selectedDay}
          dotsByDay={dotsByDay}
          skippedWeeks={skippedWeeks}
          noClassDays={noClassDays}
          onPickDay={(day) => (setShowMonth(false), setAnchor(day), onSelectDay(day))}
          onToday={() => (setShowMonth(false), setAnchor(todayKey), onSelectDay(null))}
          onDismiss={() => setShowMonth(false)}
        />
      )}

      {opened && (
        <ScheduleDetailsDialog
          item={opened}
          state={state}
          progress={state.progress}
          now={now}
          onDismiss={() => setOpenedId(null)}
          onEdit={() => (setOpenedId(null), onEdit(opened.id))}
          onToggleDone={(done) => onToggleDone(opened, done)}
          onSetCancelled={(cancelled) => (setOpenedId(null), onSetCancelled(opened, cancelled))}
        />
      )}
    </div>
  );
}

/** The month shown in place on wide screens. Tapping a day filters the list to it; tapping it again shows all. */
function InlineMonth({
  todayKey,
  selectedDay,
  dotsByDay,
  skippedWeeks,
  noClassDays,
  onSelectDay,
}: {
  todayKey: DayKey;
  selectedDay: DayKey | null;
  dotsByDay: Map<DayKey, string[]>;
  skippedWeeks?: readonly string[] | null;
  noClassDays: ReadonlyMap<DayKey, string>;
  onSelectDay: (day: DayKey | null) => void;
}) {
  const startParts = parseDay(selectedDay ?? todayKey);
  const [ym, setYm] = useState({ year: startParts.year, month: startParts.month });
  const shift = (by: number) => {
    const index = ym.year * 12 + (ym.month - 1) + by;
    setYm({ year: Math.floor(index / 12), month: (index % 12) + 1 });
  };
  const today = parseDay(todayKey);
  const onThisMonth = ym.year === today.year && ym.month === today.month;
  const grid = ScheduleView.monthGrid(ym.year, ym.month);
  const monthHasBreak = grid.some((d) => d !== null && isSkippedWeekDate(d, skippedWeeks));
  const monthHasNoClass = grid.some((d) => d !== null && noClassDays.has(d));
  return (
    <div className="cal-wide">
      <div className="row">
        <button type="button" className="btn text" aria-label="Previous month" onClick={() => shift(-1)}>
          ‹
        </button>
        <span className="grow center sched-cal-month">
          {monthLong(ym.month)} {ym.year}
        </span>
        <button type="button" className="btn text" aria-label="Next month" onClick={() => shift(1)}>
          ›
        </button>
      </div>
      <div className="week">
        {ScheduleView.weekOf(todayKey).map((d) => (
          <span key={d} className="tiny muted center">
            {weekdayShort(weekday(d))}
          </span>
        ))}
        {grid.map((day, i) =>
          day === null ? (
            <span key={`b${i}`} className="day blank" />
          ) : (() => {
            const onBreak = isSkippedWeekDate(day, skippedWeeks);
            const ncReason = noClassDays.get(day);
            return (
              <button
                key={day}
                type="button"
                className={'day small-day' + (onBreak ? ' break-day' : '') + (ncReason ? ' no-class-day' : '') + (day === selectedDay ? ' selected' : '') + (day === todayKey ? ' today' : '')}
                aria-pressed={day === selectedDay}
                aria-label={onBreak ? `${longDay(day)}, break week` : ncReason ? `${longDay(day)}, no classes: ${ncReason}` : longDay(day)}
                title={onBreak ? 'Break week' : ncReason ? `No classes: ${ncReason}` : undefined}
                onClick={() => onSelectDay(day === selectedDay ? null : day)}
              >
                <span className="num">{parseDay(day).day}</span>
                <DayDots colors={dotsByDay.get(day) ?? []} />
              </button>
            );
          })(),
        )}
      </div>
      {(monthHasBreak || monthHasNoClass) && (
        <div className="cal-legend-row">
          {monthHasBreak && (
            <span className="cal-break-legend">
              <span className="cal-break-swatch" aria-hidden />
              <span>Break week</span>
            </span>
          )}
          {monthHasNoClass && (
            <span className="cal-noclass-legend">
              <span className="cal-noclass-swatch" aria-hidden />
              <span>No classes</span>
            </span>
          )}
        </div>
      )}
      {(!onThisMonth || selectedDay) && (
        <div className="row" style={{ justifyContent: 'center' }}>
          <button type="button" className="btn text" onClick={() => (setYm({ year: today.year, month: today.month }), onSelectDay(null))}>
            Back to today
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * The whole month with the same dots as the week strip. Picking a day shows that day's week
 * with the day chosen; Today goes back to this week.
 */
function MonthCalendarDialog({
  start,
  todayKey,
  selectedDay,
  dotsByDay,
  skippedWeeks,
  noClassDays,
  onPickDay,
  onToday,
  onDismiss,
}: {
  start: DayKey;
  todayKey: DayKey;
  selectedDay: DayKey | null;
  dotsByDay: Map<DayKey, string[]>;
  skippedWeeks?: readonly string[] | null;
  noClassDays: ReadonlyMap<DayKey, string>;
  onPickDay: (day: DayKey) => void;
  onToday: () => void;
  onDismiss: () => void;
}) {
  const startParts = parseDay(start);
  const [ym, setYm] = useState({ year: startParts.year, month: startParts.month });
  const shift = (by: number) => {
    const index = ym.year * 12 + (ym.month - 1) + by;
    setYm({ year: Math.floor(index / 12), month: (index % 12) + 1 });
  };
  const grid = ScheduleView.monthGrid(ym.year, ym.month);
  const monthHasBreak = grid.some((d) => d !== null && isSkippedWeekDate(d, skippedWeeks));
  const monthHasNoClass = grid.some((d) => d !== null && noClassDays.has(d));
  return (
    <Dialog
      title={
        <span className="row">
          <button type="button" className="btn text" aria-label="Previous month" onClick={() => shift(-1)}>
            ‹
          </button>
          <span className="grow center" style={{ fontSize: 17 }}>
            {monthLong(ym.month)} {ym.year}
          </span>
          <button type="button" className="btn text" aria-label="Next month" onClick={() => shift(1)}>
            ›
          </button>
        </span>
      }
      onClose={onDismiss}
      actions={
        <>
          <button className="btn text" onClick={onToday}>
            Today
          </button>
          <button className="btn text" onClick={onDismiss}>
            Close
          </button>
        </>
      }
    >
      <div className="week">
        {ScheduleView.weekOf(todayKey).map((d) => (
          <span key={d} className="tiny muted center">
            {weekdayShort(weekday(d))}
          </span>
        ))}
        {grid.map((day, i) =>
          day === null ? (
            <span key={`b${i}`} className="day blank" />
          ) : (() => {
            const onBreak = isSkippedWeekDate(day, skippedWeeks);
            const ncReason = noClassDays.get(day);
            return (
              <button
                key={day}
                type="button"
                className={'day small-day' + (onBreak ? ' break-day' : '') + (ncReason ? ' no-class-day' : '') + (day === selectedDay ? ' selected' : '') + (day === todayKey ? ' today' : '')}
                aria-label={onBreak ? `${longDay(day)}, break week` : ncReason ? `${longDay(day)}, no classes: ${ncReason}` : longDay(day)}
                title={onBreak ? 'Break week' : ncReason ? `No classes: ${ncReason}` : undefined}
                onClick={() => onPickDay(day)}
              >
                <span className="num">{parseDay(day).day}</span>
                <DayDots colors={dotsByDay.get(day) ?? []} />
              </button>
            );
          })(),
        )}
      </div>
      {(monthHasBreak || monthHasNoClass) && (
        <div className="cal-legend-row">
          {monthHasBreak && (
            <span className="cal-break-legend">
              <span className="cal-break-swatch" aria-hidden />
              <span>Break week</span>
            </span>
          )}
          {monthHasNoClass && (
            <span className="cal-noclass-legend">
              <span className="cal-noclass-swatch" aria-hidden />
              <span>No classes</span>
            </span>
          )}
        </div>
      )}
    </Dialog>
  );
}

export function ScheduleDetailsDialog({
  item,
  state,
  progress,
  now,
  onDismiss,
  onEdit,
  onToggleDone,
  onSetCancelled,
}: {
  item: ScheduleItem;
  state: ClassState;
  progress: StudentProgress[];
  now: number;
  onDismiss: () => void;
  onEdit: () => void;
  onToggleDone: (done: boolean) => void;
  onSetCancelled: (cancelled: boolean) => void;
}) {
  const navigate = useNavigate();
  const { actions } = useClass();
  const canManage = state.can('SCHEDULE_MANAGE');
  const done = state.myDone.has(item.id);
  const cancelled = ScheduleLogic.isCancelled(item);
  const course = state.courses.find((c) => c.id === item.courseId)?.name;
  const files = item.files ?? [];
  const [showWho, setShowWho] = useState(false);
  const [renamingFile, setRenamingFile] = useState<ContentFile | null>(null);
  const due = dayOf(item.dueMillis);
  const dueParts = parseDay(due);
  const dueTimeText = ScheduleLogic.formatDueTime(item.dueTimeMinutes);
  const coverageItems = useMemo(
    () =>
      (item.contentIds ?? [])
        .map((id) => state.contents.find((c) => c.id === id))
        .filter((c): c is ContentItem => !!c),
    [item.contentIds, state.contents],
  );
  // Only the students who take the course are expected to finish it (untagged block items skip irregular students).
  const takers = item.courseId
    ? state.members.filter((m) => !m.excludedCourseIds.includes(item.courseId))
    : state.members.filter((m) => !m.irregular);
  const summary = ScheduleView.completion(item.id, takers, progress);

  return (
    <Dialog
      title={item.title}
      onClose={onDismiss}
      actions={
        <>
          {canManage && (
            <button className="btn text" style={{ marginRight: 'auto' }} onClick={onEdit}>
              Edit
            </button>
          )}
          <button className="btn text" onClick={onDismiss}>
            Close
          </button>
        </>
      }
    >
      <div className="stack" style={{ gap: 6 }}>
        <div className="row">
          <Tag text={ScheduleView.dueLabel(item, now, done)} color={statusColor(item, done, now)} />
        </div>
        <DetailLine label="Type" value={kindLabel(item.kind)} width={76} />
        <DetailLine label="Course" value={course ?? 'Whole class'} width={76} />
        <DetailLine
          label="Due"
          value={`${weekdayLong(weekday(due))}, ${monthLong(dueParts.month)} ${dueParts.day}, ${dueParts.year}${dueTimeText ? ` (${dueTimeText})` : ''}`}
          width={76}
        />
        {item.note.trim() && (
          <div className="sched-note-box">
            <div className="small bold sched-note-head">
              <DesignIcon name="list" size={14} />
              <span>NOTE</span>
            </div>
            <div className="sched-note-body">
              <LinkifiedText text={item.note.trim()} />
            </div>
          </div>
        )}
        {coverageItems.length > 0 && (
          <div className="sched-files">
            <div className="small bold muted sched-files-head">
              <DesignIcon name="book" size={13} />
              <span>{coverageItems.length === 1 ? 'COVERAGE MATERIAL' : `COVERAGE MATERIALS (${coverageItems.length})`}</span>
            </div>
            <div className="stack" style={{ gap: 6 }}>
              {coverageItems.map((c) => {
                const format = ContentRules.formatOf(c);
                const meta = c.file ? `${format.label} · ${sizeText(c.file.sizeBytes)}` : [format.label, ContentRules.sourceOf(c.url)].filter(Boolean).join(' · ');
                return (
                  <button
                    key={c.id}
                    type="button"
                    className="sched-file-card"
                    onClick={() => {
                      if (c.file) {
                        onDismiss();
                        navigate(`/class/${state.classId}/file/${c.id}`);
                      } else {
                        openLink(c.url, actions.showNotice);
                      }
                    }}
                  >
                    <span className="sched-file-ico">
                      <DesignIcon name={c.file ? fileIconName(c.file) : 'link'} size={18} />
                    </span>
                    <span className="grow sched-file-meta">
                      <span className="semibold sched-file-name">{c.title}</span>
                      <span className="small muted">{meta}</span>
                    </span>
                    <span className="small semibold sched-file-open">Open</span>
                    <DesignIcon name="chev" size={16} className="muted" />
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {files.length > 0 && (
          <div className="sched-files">
            <div className="small bold muted sched-files-head">
              <DesignIcon name="paperclip" size={13} />
              <span>{files.length === 1 ? 'ATTACHED FILE' : `ATTACHED FILES (${files.length})`}</span>
            </div>
            <div className="stack" style={{ gap: 6 }}>
              {files.map((f) => (
                <div key={f.key} className="sched-file-row">
                  <button
                    type="button"
                    className="sched-file-card grow"
                    onClick={() => {
                      onDismiss();
                      navigate(`/class/${state.classId}/schedule-file/${item.id}/${f.key}`);
                    }}
                  >
                    <span className="sched-file-ico">
                      <DesignIcon name={fileIconName(f)} size={18} />
                    </span>
                    <span className="grow sched-file-meta">
                      <span className="semibold sched-file-name">{f.name}</span>
                      <span className="small muted">{sizeText(f.sizeBytes)}</span>
                    </span>
                    <span className="small semibold sched-file-open">Open</span>
                    <DesignIcon name="chev" size={16} className="muted" />
                  </button>
                  {canManage && (
                    <button
                      type="button"
                      className="sched-file-rename-btn"
                      aria-label={`Rename ${f.name}`}
                      title="Rename file"
                      onClick={() => setRenamingFile(f)}
                    >
                      <DesignIcon name="edit" size={15} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {cancelled ? (
          <p className="semibold" style={{ color: GREY, margin: 0 }}>This was cancelled for the whole class.</p>
        ) : (
          <>
            {done ? (
              <button className="btn outline block" onClick={() => onToggleDone(false)}>
                Mark as not done
              </button>
            ) : (
              <button className="btn solid block" onClick={() => onToggleDone(true)}>
                Mark as done
              </button>
            )}
            <p className="small muted" style={{ margin: 0 }}>
              Everyone sees who marked it done.
            </p>
            <hr className="divider" />
            <div className="row">
              <span className="semibold grow">
                Marked done by {summary.done.length} of {summary.total}
              </span>
              <button className="btn text small" onClick={() => setShowWho(!showWho)}>
                {showWho ? 'Hide' : 'See who'}
              </button>
            </div>
            {showWho && (
              <>
                {summary.done.length > 0 && (
                  <>
                    <div className="small bold" style={{ color: GREEN }}>Done</div>
                    {summary.done.map((m) => (
                      <div key={m.id} className="small">• {m.name}</div>
                    ))}
                  </>
                )}
                {summary.notDone.length > 0 && (
                  <>
                    <div className="small bold" style={{ color: AMBER }}>Not yet</div>
                    {summary.notDone.map((m) => (
                      <div key={m.id} className="small">• {m.name}</div>
                    ))}
                  </>
                )}
              </>
            )}
          </>
        )}

        {canManage && (
          <>
            <hr className="divider" />
            <div className="small bold muted">FOR OFFICERS</div>
            <button className="btn outline block" onClick={() => onSetCancelled(!cancelled)}>
              {cancelled ? 'Restore for the class' : 'Cancel for the whole class'}
            </button>
          </>
        )}
      </div>
      {renamingFile && (
        <RenameFileDialog
          fileName={renamingFile.name}
          busy={actions.busy}
          onClose={() => setRenamingFile(null)}
          onSave={(nextFileName) => {
            const nextFiles = files.map((f) => (f.key === renamingFile.key ? { ...f, name: nextFileName } : f));
            actions.saveScheduleItem({ ...item, files: nextFiles }, () => setRenamingFile(null));
          }}
        />
      )}
    </Dialog>
  );
}

// ---------------------------------------------------------------- Add / edit form

/** /class/:classId/schedule/:itemId ("new" when adding, with an optional ?day=YYYY-MM-DD). */
export function ScheduleFormScreen() {
  const { itemId = 'new' } = useParams();
  const [params] = useSearchParams();
  const { state, actions } = useClass();
  const isNew = itemId === 'new';
  const existing = isNew ? undefined : state.schedule.find((i) => i.id === itemId);
  const title = existing ? 'Edit schedule item' : 'Add to schedule';

  if (!state.loading && !state.can('SCHEDULE_MANAGE')) {
    return (
      <SubPage title={title}>
        <NoAccess what="manage the schedule" />
      </SubPage>
    );
  }
  if (!state.loading && !isNew && !existing) {
    return (
      <SubPage title={title}>
        <p className="empty">This item was deleted.</p>
      </SubPage>
    );
  }
  const day = params.get('day');
  return (
    <SubPage title={title}>
      <ScheduleForm key={existing?.id ?? 'new'} existing={existing} defaultDay={day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null} busy={actions.busy} />
    </SubPage>
  );
}

function minutesToTimeInput(minutes: number | null): string {
  if (minutes === null) return '';
  const h = String(Math.floor(minutes / 60)).padStart(2, '0');
  const m = String(minutes % 60).padStart(2, '0');
  return `${h}:${m}`;
}

function timeInputToMinutes(value: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

const QUICK_DUE_TIMES: readonly [number, string][] = [
  [480, '8:00 AM'],
  [720, '12:00 PM'],
  [1020, '5:00 PM'],
  [1439, '11:59 PM'],
];

function ScheduleForm({ existing, defaultDay, busy }: { existing: ScheduleItem | undefined; defaultDay: DayKey | null; busy: boolean }) {
  const { state, actions } = useClass();
  const back = useBack(`/class/${state.classId}?tab=SCHEDULE`);
  const [kind, setKind] = useState<ScheduleKind>(existing?.kind ?? 'DEADLINE');
  const [title, setTitle] = useState(existing?.title ?? '');
  const [courseId, setCourseId] = useState(existing?.courseId ?? '');
  const [dueMillis, setDueMillis] = useState(() => existing?.dueMillis ?? noonMillis(defaultDay ?? today()));
  const [dueTimeMinutes, setDueTimeMinutes] = useState<number | null>(() => ScheduleLogic.normalizeDueTime(existing?.dueTimeMinutes));
  const [cancelled, setCancelled] = useState(existing ? ScheduleLogic.isCancelled(existing) : false);
  const [note, setNote] = useState(existing?.note ?? '');
  const [contentIds, setContentIds] = useState<string[]>(() => [...(existing?.contentIds ?? [])]);
  const [pickingCoverage, setPickingCoverage] = useState(false);
  const [coverageSearch, setCoverageSearch] = useState('');
  const [files, setFiles] = useState<ContentFile[]>(existing?.files ?? []);
  const [progress, setProgress] = useState<number | null>(null);
  const [sending, setSending] = useState('');
  const [usage, setUsage] = useState<Usage | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const canUpload = filesEnabled || files.length > 0;
  // Files uploaded in this form session but not saved yet; deleted on remove or if the form is left without saving.
  const unsavedKeys = useRef<Set<string>>(new Set());
  const left = useRef(false);
  const discard = (key: string | null | undefined) => {
    if (key) void deleteFile(state.classId, key).catch(() => undefined);
  };
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
      for (const key of unsavedKeys.current) discard(key);
      unsavedKeys.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (filesEnabled && !usage) classUsage(state.classId).then(setUsage, () => undefined);
  }, [state.classId, usage]);

  async function pickFiles(list: FileList | null) {
    if (!list || list.length === 0) return;
    const room = MAX_SCHEDULE_FILES - files.length;
    if (room <= 0) {
      setError(`You can attach at most ${MAX_SCHEDULE_FILES} files.`);
      if (picker.current) picker.current.value = '';
      return;
    }
    const chosen = Array.from(list).slice(0, room);
    if (list.length > room) setError(`Only ${room} more file${room === 1 ? '' : 's'} can be attached (limit ${MAX_SCHEDULE_FILES}).`);
    else setError(null);
    for (const file of chosen) {
      const problem = checkFile(file);
      if (problem) {
        setError(problem);
        break;
      }
      setProgress(0);
      setSending(file.name);
      try {
        const done = await uploadFile(state.classId, file, setProgress);
        if (left.current) {
          discard(done.key);
          return;
        }
        unsavedKeys.current.add(done.key);
        setFiles((prev) => [...prev, { key: done.key, name: done.name, sizeBytes: done.sizeBytes, mimeType: done.mimeType }]);
        setUsage({ usedBytes: done.usedBytes, limitBytes: done.limitBytes });
      } catch (e) {
        setError((e as Error).message);
        break;
      } finally {
        setProgress(null);
        setSending('');
      }
    }
    if (picker.current) picker.current.value = '';
  }

  function removeFile(target: ContentFile) {
    setFiles((prev) => prev.filter((f) => f.key !== target.key));
    if (unsavedKeys.current.has(target.key)) {
      unsavedKeys.current.delete(target.key);
      discard(target.key);
      setUsage((u) => (u ? { ...u, usedBytes: Math.max(0, u.usedBytes - target.sizeBytes) } : u));
    }
  }

  const [pickingCourse, setPickingCourse] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [renamingFile, setRenamingFile] = useState<ContentFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const courseName = state.courses.find((c) => c.id === courseId)?.name ?? 'Whole class (no course)';
  const isAssessment = ScheduleLogic.isAssessmentKind(kind);
  const availableCoverage = useMemo(() => {
    const pool = courseId ? state.contents.filter((c) => c.courseId === courseId) : state.contents;
    return [...pool].sort(ContentRules.comparator('NEWEST'));
  }, [state.contents, courseId]);
  const selectedCoverage = useMemo(
    () =>
      contentIds
        .map((id) => availableCoverage.find((c) => c.id === id))
        .filter((c): c is ContentItem => !!c),
    [contentIds, availableCoverage],
  );
  const filteredCoverage = useMemo(() => {
    const q = coverageSearch.trim();
    return q ? availableCoverage.filter((c) => ContentRules.matches(c, q)) : availableCoverage;
  }, [availableCoverage, coverageSearch]);
  const pickCourse = (nextCourseId: string) => {
    setCourseId(nextCourseId);
    if (nextCourseId) {
      const valid = new Set(state.contents.filter((c) => c.courseId === nextCourseId).map((c) => c.id));
      setContentIds((prev) => prev.filter((id) => valid.has(id)));
    }
    setPickingCourse(false);
  };
  const toggleCoverage = (id: string) => {
    setContentIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 15 ? [...prev, id] : prev));
  };

  function submit(e: FormEvent) {
    e.preventDefault();
    if (progress !== null) return;
    const problem = ScheduleForms.check(title);
    setError(problem);
    if (problem) return;
    const keptKeys = new Set(files.map((f) => f.key));
    actions.saveScheduleItem(
      newScheduleItem({
        id: existing?.id ?? '',
        courseId,
        title,
        kind,
        dueMillis,
        dueTimeMinutes,
        status: cancelled ? 'CANCELLED' : 'PENDING',
        note,
        contentIds: isAssessment ? selectedCoverage.map((c) => c.id) : [],
        files,
        createdByUid: existing?.createdByUid ?? '',
        createdAtMillis: existing?.createdAtMillis ?? 0,
      }),
      () => {
        // Saved: keep uploaded files that are in the saved list and delete any old attachments that were removed.
        for (const k of keptKeys) unsavedKeys.current.delete(k);
        for (const k of unsavedKeys.current) discard(k);
        unsavedKeys.current.clear();
        for (const old of existing?.files ?? []) {
          if (!keptKeys.has(old.key)) discard(old.key);
        }
        back();
      },
    );
  }

  return (
    <form className="card stack" onSubmit={submit} noValidate>
      <span className="small semibold muted">Type</span>
      <div className="chips" role="radiogroup" aria-label="Type">
        {SCHEDULE_KINDS.map((k) => (
          <button key={k} type="button" role="radio" aria-checked={k === kind} className={'chip' + (k === kind ? ' selected' : '')} onClick={() => setKind(k)}>
            {kindLabel(k)}
          </button>
        ))}
      </div>
      <Field label="Title">
        <input value={title} placeholder="e.g. Midterm Exam, Assignment #3" onChange={(e) => (setTitle(e.target.value.slice(0, ScheduleForms.MAX_TITLE)), setError(null))} />
      </Field>
      <PickerField label="Course" value={courseName} onClick={() => setPickingCourse(true)} />
      <DateField label="Due date" dayOnly millis={dueMillis} onChange={setDueMillis} />
      <div className="stack" style={{ gap: 6 }}>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <span className="small semibold muted">Due time (optional)</span>
          {dueTimeMinutes !== null && (
            <button type="button" className="btn text small" onClick={() => setDueTimeMinutes(null)}>
              Clear time
            </button>
          )}
        </div>
        <input
          type="time"
          className="input"
          aria-label="Due time (optional)"
          value={minutesToTimeInput(dueTimeMinutes)}
          onChange={(e) => setDueTimeMinutes(timeInputToMinutes(e.target.value))}
        />
        <div className="chips" aria-label="Quick due times">
          {QUICK_DUE_TIMES.map(([mins, label]) => (
            <button
              key={mins}
              type="button"
              className={'chip' + (dueTimeMinutes === mins ? ' selected' : '')}
              onClick={() => setDueTimeMinutes(dueTimeMinutes === mins ? null : mins)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {existing && (
        <>
          <span className="small semibold muted">For the whole class</span>
          <div className="chips" role="radiogroup" aria-label="For the whole class">
            <button type="button" role="radio" aria-checked={!cancelled} className={'chip' + (!cancelled ? ' selected' : '')} onClick={() => setCancelled(false)}>
              Active
            </button>
            <button type="button" role="radio" aria-checked={cancelled} className={'chip' + (cancelled ? ' selected' : '')} onClick={() => setCancelled(true)}>
              Cancelled
            </button>
          </div>
        </>
      )}
      <Field label="Note (optional)">
        <textarea value={note} placeholder="e.g. Covers Units 1 to 3, bring a calculator" onChange={(e) => setNote(e.target.value.slice(0, 160))} />
      </Field>
      {isAssessment && state.room?.contentsEnabled !== false && (
        <div className="stack upload-box">
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="small semibold muted">Coverage materials from Contents (optional)</span>
            {selectedCoverage.length > 0 && (
              <button type="button" className="btn text small" onClick={() => setContentIds([])}>
                Clear
              </button>
            )}
          </div>
          {selectedCoverage.length > 0 && (
            <div className="sched-cov-chips">
              {selectedCoverage.map((c) => (
                <span key={c.id} className="sched-cov-chip">
                  <DesignIcon name={c.file ? fileIconName(c.file) : 'link'} size={13} />
                  <span className="ellipsis">{c.title}</span>
                  <button
                    type="button"
                    className="sched-cov-remove"
                    aria-label={`Remove ${c.title}`}
                    onClick={() => toggleCoverage(c.id)}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
          {availableCoverage.length === 0 ? (
            <p className="small muted" style={{ margin: 0 }}>
              {courseId
                ? 'No files or links in Contents for this course yet.'
                : 'No files or links in Contents yet.'}
            </p>
          ) : (
            <button
              type="button"
              className="btn outline block"
              disabled={busy}
              onClick={() => {
                setCoverageSearch('');
                setPickingCoverage(true);
              }}
            >
              <DesignIcon name="book" size={16} />
              <span>
                {selectedCoverage.length === 0
                  ? `Choose files from Contents (${availableCoverage.length})`
                  : `Edit coverage materials (${selectedCoverage.length} selected)`}
              </span>
            </button>
          )}
          <div className="small muted">
            Shown as quick study shortcuts on the Home countdown and in this item's details.
          </div>
        </div>
      )}
      {canUpload && (
        <div className="stack upload-box">
          <span className="small semibold muted">Attachments (optional)</span>
          <input ref={picker} type="file" accept={FILE_ACCEPT} multiple hidden onChange={(e) => void pickFiles(e.target.files)} />
          {files.length > 0 && (
            <div className="stack" style={{ gap: 6 }}>
              {files.map((f) => (
                <div key={f.key} className="sched-form-file">
                  <span className="sched-file-ico">
                    <DesignIcon name={fileIconName(f)} size={18} />
                  </span>
                  <div className="grow sched-file-meta">
                    <div className="semibold upload-name">{f.name}</div>
                    <div className="small muted">{sizeText(f.sizeBytes)}</div>
                  </div>
                  <div className="row" style={{ gap: 2, flex: 'none' }}>
                    <button type="button" className="btn text small" disabled={busy || progress !== null} onClick={() => setRenamingFile(f)}>
                      Rename
                    </button>
                    <button type="button" className="btn text small danger" disabled={busy || progress !== null} onClick={() => removeFile(f)}>
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
          {progress !== null ? (
            <div className="card inset stack" style={{ gap: 8 }}>
              <div className="small semibold upload-name">{`Uploading ${sending}… ${progress}%`}</div>
              <div className="upload-progress">
                <span style={{ width: `${progress}%` }} />
              </div>
            </div>
          ) : (
            filesEnabled && files.length < MAX_SCHEDULE_FILES && (
              <button type="button" className="btn outline block" disabled={busy} onClick={() => picker.current?.click()}>
                <DesignIcon name="paperclip" size={16} />
                <span>{files.length === 0 ? 'Attach a file' : 'Attach another file'}</span>
              </button>
            )
          )}
          <div className="small muted">
            {`PDF, Office files, pictures or ZIP, up to 10 MB each (max ${MAX_SCHEDULE_FILES}).`}
            {usage && ` ${sizeText(usage.usedBytes)} of ${sizeText(usage.limitBytes)} used by this class.`}
          </div>
        </div>
      )}
      {error && <p className="error-text" role="alert" style={{ margin: 0 }}>{error}</p>}
      <button className="btn solid big block" type="submit" disabled={busy || progress !== null}>
        {busy ? <Spinner small /> : existing ? 'Save changes' : 'Add to schedule'}
      </button>
      {existing && (
        <button className="btn outline danger block" type="button" disabled={busy} onClick={() => setConfirmDelete(true)}>
          Delete
        </button>
      )}

      {pickingCourse && (
        <Dialog
          title="Course"
          onClose={() => setPickingCourse(false)}
          actions={
            <button type="button" className="btn text" onClick={() => setPickingCourse(false)}>
              Cancel
            </button>
          }
        >
          <div className="scroll-list">
            <button type="button" className="list-row" onClick={() => pickCourse('')}>
              Whole class (no course)
            </button>
            {state.courses.map((c) => (
              <button key={c.id} type="button" className="list-row" onClick={() => pickCourse(c.id)}>
                {c.name}
              </button>
            ))}
          </div>
        </Dialog>
      )}

      {pickingCoverage && (
        <Dialog
          title="Coverage materials"
          onClose={() => setPickingCoverage(false)}
          actions={
            <button type="button" className="btn solid" onClick={() => setPickingCoverage(false)}>
              Done ({selectedCoverage.length})
            </button>
          }
        >
          <div className="stack" style={{ gap: 10 }}>
            {availableCoverage.length > 6 && (
              <input
                className="input"
                type="search"
                aria-label="Search materials"
                placeholder="Search course files or links"
                value={coverageSearch}
                onChange={(e) => setCoverageSearch(e.target.value)}
              />
            )}
            <div className="scroll-list">
              {filteredCoverage.length === 0 ? (
                <p className="empty" style={{ padding: 16, margin: 0 }}>No matching files or links.</p>
              ) : (
                filteredCoverage.map((c) => {
                  const picked = contentIds.includes(c.id);
                  const format = ContentRules.formatOf(c);
                  const cCourse = !courseId ? state.courses.find((x) => x.id === c.courseId) : undefined;
                  const meta = [
                    cCourse?.name,
                    format.label,
                    c.file ? sizeText(c.file.sizeBytes) : ContentRules.sourceOf(c.url),
                  ]
                    .filter(Boolean)
                    .join(' · ');
                  return (
                    <button
                      key={c.id}
                      type="button"
                      role="checkbox"
                      aria-checked={picked}
                      className={'list-row sched-cov-pick-row' + (picked ? ' picked' : '')}
                      onClick={() => toggleCoverage(c.id)}
                    >
                      <span className={'done-check' + (picked ? ' on' : '')} aria-hidden>
                        {picked && '✓'}
                      </span>
                      <span className="grow ellipsis-box">
                        <span className="title ellipsis">{c.title}</span>
                        <span className="sub ellipsis">
                          {cCourse && <CourseDot color={courseColorOf(cCourse)} />}
                          {meta}
                        </span>
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </Dialog>
      )}

      {confirmDelete && existing && (
        <ConfirmDialog
          title={`Delete "${existing.title}"?`}
          text="It will be removed from the schedule for everyone in the class."
          confirm="Delete"
          danger
          onClose={() => setConfirmDelete(false)}
          onConfirm={() => actions.deleteScheduleItem(existing, back)}
        />
      )}

      {renamingFile && (
        <RenameFileDialog
          fileName={renamingFile.name}
          onClose={() => setRenamingFile(null)}
          onSave={(nextFileName) => {
            setFiles((prev) => prev.map((x) => (x.key === renamingFile.key ? { ...x, name: nextFileName } : x)));
            setRenamingFile(null);
          }}
        />
      )}
    </form>
  );
}

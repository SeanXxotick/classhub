import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { db } from '../../data/firebase';
import { friendlyMessage } from '../../data/errors';
import {
  CLAIM_METHODS,
  CLAIM_METHOD_LABELS,
  addComment,
  addNoClasses,
  attendanceCourseId,
  removeComment,
  setVote,
  useComments,
  useVotes,
  type Comment,
  type VoteMarks,
  cancelClaim,
  REMINDER_NOTE_MAX,
  reminderText,
  sendPaymentReminders,
  clockText,
  confirmClaim,
  deleteAnnouncement,
  deleteMeeting,
  isOneTimeMeeting,
  manilaDay,
  markSeen,
  meetingCancelledBy,
  meetingOccursOn,
  meetingTracksAttendance,
  meetingsOn,
  newAnnouncement,
  newMeeting,
  rejectClaim,
  removeNoClasses,
  removeAttendance,
  saveAttendance,
  sheetId,
  syncAttendanceFirstDates,
  useAttendance,
  useAttendanceTotalsDocs,
  useMyAttendance,
  type AttendanceMark,
  type AttendanceSheet,
  saveAnnouncement,
  saveMeeting,
  saveSkippedWeeks,
  sendClaim,
  useAnnouncements,
  useClaims,
  useMeetings,
  useNoClass,
  useSeen,
  type Announcement,
  type Claim,
  type ClaimMethod,
  type Meeting,
  type NoClassMark,
} from '../../data/features';
import { meetingPhase, overlappingMeetings, type MeetingPhase } from '../../domain/meetingPhase';
import { formatAttendanceCounts, formatMeetingLog } from '../../domain/historyFormat';
import {
  addDaysKey,
  classWeekInfo,
  earliestAttendanceDate,
  isSkippedWeekDate,
  mondayKey,
  normalizeSkippedWeeks,
  normalizeTotalWeeks,
  schoolWeekEntries,
  type ClassWeekInfo,
} from '../../domain/classWeek';
import { Ledger } from '../../domain/ledger';
import { ROLE_MEMBER, byLastName, listName } from '../../data/models';
import { formatMoney, parsePesos } from '../../domain/money';
import { courseShortName, layoutWeek } from '../../domain/weekGrid';
import { buildThisWeekSchedule, defaultPngWeekMonday, weekImage } from './weekImage';
import { attendanceExportSheets, untakenMeetings } from '../../domain/attendanceExport';
import { groupNoClass } from '../../domain/noClassGroups';
import { REACTIONS, normalizeReaction, sortedActiveReactions, tallyReactions, type ReactionId } from '../../domain/reactions';
import { xlsxFile } from '../../domain/xlsx';
import { Avatar, ConfirmDialog, CourseDot, Dialog, Field, LinkifiedText, RoleChip, courseColorOf, hexColor, inAndroidApp, saveFile, shortDate, shortDateTime } from '../common';
import { celebrateCreate } from '../motionFx';
import { myAccent } from '../settings';
import { Badge, Button, Card, DayHeader, Icon, ListRow, Money, Notice, SearchInput, Section, StatusBadge, Switch, TypeIcon } from '../../design';
import { useClass, type ClassState } from '../classroom/ClassContext';
import { useSearchParams } from 'react-router-dom';
import { useForum, useForumAnswersSince, useForumAuthors } from '../../data/forum';
import { useMyBallots, usePolls, usePollVotes, useSharedPolls } from '../../data/polls';
import { fetchPartnerEligibleCount, usePartnerClasses } from '../../data/partners';
import { useAvatars } from '../../data/photoRepo';
import {
  addSharedComment,
  createSharedAnnouncement,
  deleteSharedAnnouncement,
  markSharedSeen,
  removeSharedComment,
  setSharedVote,
  updateSharedAnnouncement,
  updateSharedAnnouncementLocalLink,
  useSharedAnnouncements,
  useSharedComments,
} from '../../data/sharedAnnouncements';
import { isPollOpen } from '../../domain/pollLogic';
import { forumUnseen } from '../../domain/forumUnseen';
import { ForumView, SharedClassesHint, TagBadge, TagSelect } from './ForumUi';
import { PollsView } from './PollsUi';
import { MoreMenu } from '../MoreMenu';

/**
 * Runs a write and shows the result in the snackbar. A second tap while a write is still saving is ignored,
 * so a slow connection cannot send a claim, comment or mark twice; `run.busy` greys out the button meanwhile.
 */
function useRun() {
  const { actions } = useClass();
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const run = (success: string, work: () => Promise<unknown>, onDone?: () => void) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    work()
      .then(() => (actions.showNotice(success), onDone?.()))
      .catch((e) => actions.showNotice(friendlyMessage(e)))
      .finally(() => {
        inFlight.current = false;
        setBusy(false);
      });
  };
  return Object.assign(run, { busy });
}

/** "2026-11-16" -> "Mon, Nov 16". */
const niceDate = (dateKey: string) =>
  new Date(`${dateKey}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// ---------------------------------------------------------------- Payment claims

const CLAIM_STATUS: Record<Claim['status'], string> = { PENDING: 'Waiting', CONFIRMED: 'Confirmed', REJECTED: 'Rejected' };

/** In the Ledger tab: "I paid" for students, and the list of claims to decide for records managers. */
export function ClaimsCard({ state }: { state: ClassState }) {
  const manage = state.can('RECORDS_MANAGE');
  const claims = useClaims(db, state.classId, state.myUid, true, manage).data ?? [];
  const run = useRun();
  const [adding, setAdding] = useState(false);
  const [rejecting, setRejecting] = useState<Claim | null>(null);
  const [reason, setReason] = useState('');
  const waiting = claims.filter((c) => c.status === 'PENDING');
  const mine = claims.filter((c) => c.memberId === state.myUid).slice(0, 5);
  const references = waiting.map((c) => c.reference.trim().toLowerCase()).filter(Boolean);
  const repeated = (c: Claim) => !!c.reference.trim() && references.filter((r) => r === c.reference.trim().toLowerCase()).length > 1;

  return (
    <Section
      title={`Payment claims${manage && waiting.length > 0 ? ` (${waiting.length} waiting)` : ''}`}
      action={
        <Button data-tour="i-paid" variant="outline" size="small" icon="coins" onClick={() => setAdding(true)}>
          I paid
        </Button>
      }
    >
      {manage && waiting.length > 0 && (
        <Card flush>
          <DayHeader>To decide</DayHeader>
          {waiting.map((c) => (
            <ListRow
              key={c.id}
              title={c.memberName}
              subtitle={[CLAIM_METHOD_LABELS[c.method], c.reference && `Ref ${c.reference}`, shortDate(c.createdAtMillis), c.note].filter(Boolean).join(' · ')}
              trailing={<Money centavos={c.amountCentavos} sign tone="income" />}
            >
              {repeated(c) && <span className="ch-small ch-text-danger ch-block">Another waiting claim has the same reference number.</span>}
              <span className="ch-row ch-gap-2" style={{ marginTop: 8 }}>
                <Button
                  size="small"
                  icon="check"
                  onClick={() => run(`Payment of ${formatMoney(c.amountCentavos)} from ${c.memberName} confirmed.`, () => confirmClaim(db, state.myUid, state.classId, c))}
                >
                  Confirm
                </Button>
                <Button size="small" variant="outline" danger onClick={() => (setReason(''), setRejecting(c))}>
                  Reject
                </Button>
              </span>
            </ListRow>
          ))}
        </Card>
      )}
      {mine.length > 0 ? (
        <Card flush>
          <DayHeader>Your claims</DayHeader>
          {mine.map((c) => (
            <ListRow
              key={c.id}
              title={`${CLAIM_METHOD_LABELS[c.method]} · ${shortDate(c.createdAtMillis)}`}
              subtitle={c.status === 'REJECTED' ? `Reason: ${c.rejectReason}` : c.reference ? `Ref ${c.reference}` : undefined}
              trailing={
                <>
                  <Money centavos={c.amountCentavos} />
                  <StatusBadge status={c.status === 'CONFIRMED' ? 'success' : c.status === 'REJECTED' ? 'danger' : 'warning'}>{CLAIM_STATUS[c.status]}</StatusBadge>
                </>
              }
            >
              {c.status === 'PENDING' && (
                <span className="ch-row" style={{ marginTop: 8 }}>
                  <Button size="small" variant="outline" onClick={() => run('Claim cancelled.', () => cancelClaim(db, state.classId, c.id))}>
                    Cancel claim
                  </Button>
                </span>
              )}
            </ListRow>
          ))}
        </Card>
      ) : (!manage || waiting.length === 0) ? (
        <Notice tone="info">No payment claims yet. Tap "I paid" after sending money to the treasurer.</Notice>
      ) : null}
      {adding && <ClaimDialog state={state} onClose={() => setAdding(false)} />}
      {rejecting && (
        <Dialog
          title="Reject this claim?"
          onClose={() => setRejecting(null)}
          actions={
            <>
              <button className="btn text" onClick={() => setRejecting(null)}>
                Cancel
              </button>
              <button
                className="btn text danger"
                disabled={!reason.trim()}
                onClick={() => run('Claim rejected.', () => rejectClaim(db, state.myUid, state.classId, rejecting.id, reason, rejecting.memberId), () => setRejecting(null))}
              >
                Reject claim
              </button>
            </>
          }
        >
          <Field label="Reason (the student sees it)">
            <input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
          </Field>
        </Dialog>
      )}
    </Section>
  );
}

function ClaimDialog({ state, onClose }: { state: ClassState; onClose: () => void }) {
  const run = useRun();
  const [amountText, setAmountText] = useState('');
  const [method, setMethod] = useState<ClaimMethod>('GCASH');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const amount = parsePesos(amountText);
  return (
    <Dialog
      title="I paid"
      onClose={onClose}
      actions={
        <>
          <button className="btn text" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn solid"
            disabled={amount === null || run.busy}
            onClick={() =>
              amount !== null &&
              run('Claim sent. It is waiting for the treasurer.', () =>
                sendClaim(db, { uid: state.myUid, name: state.me?.name ?? '' }, state.classId, { amountCentavos: amount, method, reference, note }), onClose)
            }
          >
            Send claim
          </button>
        </>
      }
    >
      <div className="stack">
        {state.room?.paymentInfo.trim() && <p className="small muted" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{state.room.paymentInfo}</p>}
        <Field label="Amount">
          <input value={amountText} inputMode="decimal" placeholder="0.00" onChange={(e) => setAmountText(e.target.value)} />
        </Field>
        <Field label="Paid by">
          <select value={method} onChange={(e) => setMethod(e.target.value as ClaimMethod)}>
            {CLAIM_METHODS.map((m) => (
              <option key={m} value={m}>
                {CLAIM_METHOD_LABELS[m]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Reference number (optional)">
          <input value={reference} maxLength={60} onChange={(e) => setReference(e.target.value)} />
        </Field>
        <Field label="Note (optional)">
          <input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Payment reminders

/** For officers with the ledger: who owes the class fund, and a push reminder to each with their own amount. */
export function RemindersCard({ state }: { state: ClassState }) {
  const [open, setOpen] = useState(false);
  if (!state.can('RECORDS_MANAGE')) return null;
  const owing = byLastName(state.members).filter((m) => m.id !== state.myUid && state.balanceOf(m.id) < 0);
  const total = owing.reduce((sum, m) => sum - state.balanceOf(m.id), 0);
  return (
    <Section title="Payment reminders">
      <Card>
        {owing.length === 0 ? (
          <div className="empty-quiet">
            <span className="empty-check" aria-hidden>✓</span>
            <span>Nobody owes the class fund right now.</span>
          </div>
        ) : (
          <div className="ledger-remind-bar">
            <div className="stack" style={{ gap: 2 }}>
              <span className="ledger-row-title">
                {`${owing.length} ${owing.length === 1 ? 'student owes' : 'students owe'} ${formatMoney(total)} in all`}
              </span>
              <span className="tiny muted">Send a push notification with each student's balance.</span>
            </div>
            <Button size="small" icon="bell" onClick={() => setOpen(true)}>
              Send reminders
            </Button>
          </div>
        )}
      </Card>
      {open && <RemindDialog state={state} owing={owing} onClose={() => setOpen(false)} />}
    </Section>
  );
}

function RemindDialog({ state, owing, onClose }: { state: ClassState; owing: ClassState['members']; onClose: () => void }) {
  const { actions } = useClass();
  const [picked, setPicked] = useState(() => new Set(owing.map((m) => m.id)));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const className = state.room?.name ?? 'Class';
  const chosen = owing.filter((m) => picked.has(m.id));
  const example = chosen[0] ?? owing[0];
  const preview = reminderText(className, -state.balanceOf(example.id), note);
  const allPicked = chosen.length === owing.length;
  const toggle = (id: string, on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const send = async () => {
    setBusy(true);
    try {
      const targets = chosen.map((m) => ({ uid: m.id, name: m.name, owedCentavos: -state.balanceOf(m.id) }));
      await sendPaymentReminders(db, state.myUid, state.classId, className, targets, note);
      actions.showNotice(`Reminders sent to ${chosen.length} ${chosen.length === 1 ? 'student' : 'students'}.`);
      onClose();
    } catch (e) {
      actions.showNotice(friendlyMessage(e));
      setBusy(false);
    }
  };
  return (
    <Dialog
      title="Send payment reminders"
      onClose={busy ? () => undefined : onClose}
      actions={
        <>
          <button className="btn text" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button className="btn solid" disabled={busy || chosen.length === 0} onClick={send}>
            {busy ? 'Sending…' : `Send to ${chosen.length}`}
          </button>
        </>
      }
    >
      <p className="small muted" style={{ marginTop: 0 }}>
        Students with notifications off will not get it.
      </p>
      <label className="list-row" style={{ cursor: 'pointer', paddingLeft: 0 }}>
        <input type="checkbox" className="check" checked={allPicked} onChange={(e) => setPicked(new Set(e.target.checked ? owing.map((m) => m.id) : []))} />
        <span className="grow semibold">{`Everyone who owes (${owing.length})`}</span>
      </label>
      <div style={{ maxHeight: 260, overflowY: 'auto', margin: '0 -4px' }}>
        {owing.map((m) => (
          <label key={m.id} className="list-row" style={{ cursor: 'pointer' }}>
            <input type="checkbox" className="check" checked={picked.has(m.id)} onChange={(e) => toggle(m.id, e.target.checked)} />
            <Avatar photo={state.avatars.get(m.id)} name={m.name} color="var(--accent, #0F766E)" size={30} />
            <span className="grow">
              <span style={{ display: 'block' }}>{m.name}</span>
              <span className="small" style={{ color: 'var(--error)', fontWeight: 600 }}>
                {`Owes ${formatMoney(-state.balanceOf(m.id))}`}
              </span>
            </span>
          </label>
        ))}
      </div>
      <Field label="Note (optional)" help="Added after the amount, for example where and when to pay.">
        <input value={note} maxLength={REMINDER_NOTE_MAX} placeholder="Pay the Treasurer by Friday." onChange={(e) => setNote(e.target.value)} />
      </Field>
      <div className="small muted" style={{ margin: '12px 0 4px' }}>
        {`What ${example.name.split(' ')[0]} will see`}
      </div>
      <div style={{ border: '1px solid var(--outline)', borderRadius: 12, padding: '10px 12px', background: 'var(--surface)' }}>
        <div className="semibold">{preview.title}</div>
        <div className="small">{preview.body}</div>
      </div>
    </Dialog>
  );
}

/** Under a cancelled meeting's time and room, so a long reason wraps instead of squeezing the course name. */
function CancelledNote({ reason }: { reason: string }) {
  return (
    <span className="cancel-note">
      <StatusBadge status="danger">{`No classes${reason ? `: ${reason}` : ''}`}</StatusBadge>
    </span>
  );
}

// ---------------------------------------------------------------- Statement and export

/** A CSV with a byte order mark, so Excel reads the peso sign and accents right. */
const csvBlob = (text: string) => new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' });

const cell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
const pesos = (centavos: number) => (centavos / 100).toFixed(2);

const STATEMENT_ICON = {
  PAYMENT: { icon: 'income', tone: 'income', label: 'Payment' },
  CHARGE: { icon: 'charge', tone: 'charge', label: 'Charge' },
  WITHDRAWAL: { icon: 'withdrawal', tone: 'withdrawal', label: 'Withdrawal' },
  EXPENSE: { icon: 'payout', tone: 'payout', label: 'Pay out from fund' },
  OPENING: { icon: 'flag', tone: 'opening', label: 'Opening balance' },
} as const;

/** In the Ledger > Statement sub-tab: the student's running statement inline, plus Print and CSV export. */
export function StatementCard({ state }: { state: ClassState }) {
  const { actions } = useClass();
  const lines = useMemo(() => {
    const mine = state.records.filter((r) => r.memberId === state.myUid && !r.voidedAtMillis).sort((a, b) => a.dateMillis - b.dateMillis);
    let balance = 0;
    return mine.map((r) => {
      const change = Ledger.memberBalances([{ id: state.myUid } as never], [r]).get(state.myUid) ?? 0;
      balance += change;
      return { r, change, balance };
    });
  }, [state.records, state.myUid]);

  function exportCsv() {
    const head = ['Date', 'Type', 'Student', 'Amount', 'Note', 'Paid to', 'Voided', 'Void reason'].map(cell).join(',');
    const rows = [...state.records]
      .sort((a, b) => a.dateMillis - b.dateMillis)
      .map((r) => [manilaDay(r.dateMillis).dateKey, r.type, r.memberName, pesos(r.amountCentavos), r.note, r.paidTo, r.voidedAtMillis ? 'yes' : '', r.voidReason].map(cell).join(','));
    const balances = byLastName(state.members).map((m) => [listName(m), pesos(state.balanceOf(m.id))].map(cell).join(','));
    const csv = csvBlob([head, ...rows, '', [cell('Student'), cell('Balance')].join(','), ...balances].join('\r\n'));
    saveFile(`${state.room?.name ?? 'class'} ledger.csv`, csv, actions.showNotice).catch((e) => actions.showNotice(friendlyMessage(e)));
  }

  const balance = lines.length > 0 ? lines[lines.length - 1].balance : 0;
  const totalPaid = lines.filter((l) => l.r.type === 'PAYMENT').reduce((s, l) => s + l.r.amountCentavos, 0);
  const totalCharged = lines.filter((l) => l.r.type === 'CHARGE').reduce((s, l) => s + l.r.amountCentavos, 0);
  return (
    <Section
      title="My statement"
      action={
        <div className="ch-row ch-wrap ch-gap-2">
          {!inAndroidApp() && lines.length > 0 && (
            <Button size="small" variant="outline" icon="file" onClick={() => window.print()}>
              Print
            </Button>
          )}
          {state.seeAll && (
            <Button size="small" variant="outline" icon="download" onClick={exportCsv}>
              Export CSV
            </Button>
          )}
        </div>
      }
    >
      {lines.length === 0 ? (
        <Notice tone="info">No records for you yet.</Notice>
      ) : (
        <div className="stack" style={{ gap: 12 }}>
          <div className="card att-kpi-strip">
            <div className="att-kpi-cell">
              <span className="tiny muted">Balance now</span>
              <span className="ch-row ch-wrap" style={{ gap: 8, alignItems: 'center' }}>
                <span className="att-kpi-val">{formatMoney(balance < 0 ? -balance : balance)}</span>
                <span className={'home-bal-pill ' + (balance < 0 ? 'owes' : balance > 0 ? 'credit' : 'settled')}>
                  {balance < 0 ? 'Owes' : balance > 0 ? 'Credit' : 'Settled'}
                </span>
              </span>
              <span className="tiny muted">{`${lines.length} record${lines.length === 1 ? '' : 's'}`}</span>
            </div>
            <div className="att-kpi-cell">
              <span className="tiny muted">Total paid in</span>
              <span className="att-kpi-val">{formatMoney(totalPaid)}</span>
              <span className="tiny muted">Confirmed payments</span>
            </div>
            <div className="att-kpi-cell">
              <span className="tiny muted">Total charged</span>
              <span className="att-kpi-val">{formatMoney(totalCharged)}</span>
              <span className="tiny muted">Class charges</span>
            </div>
          </div>
          <Card flush>
            {lines.map(({ r, change, balance: rowBal }) => (
              <ListRow
                key={r.id}
                title={r.note || STATEMENT_ICON[r.type].label}
                subtitle={`${shortDate(r.dateMillis)} · Balance after: ${formatMoney(rowBal)}`}
                trailing={<Money centavos={change} sign tone={change >= 0 ? 'income' : 'charge'} />}
              />
            ))}
            <ListRow title="Balance now" trailing={<Money centavos={balance} size="mid" />} />
          </Card>
        </div>
      )}
    </Section>
  );
}

// ---------------------------------------------------------------- Announcements

function guessSectionTag(className: string): string {
  const m = className.match(/\b(G\d+|[A-Z]\d+)\b/i);
  if (m) return m[1].toUpperCase();
  return className.trim().slice(0, 12) || 'Sec';
}

function classTintStyle(state: ClassState, classId: string, storedAccent?: string): CSSProperties | undefined {
  const personal = myAccent(classId);
  const localDefault = classId === state.classId ? state.room?.accentColor : undefined;
  const raw = personal ?? storedAccent ?? localDefault;
  if (!raw) return undefined;
  return { '--tag-color': hexColor(raw) } as CSSProperties;
}

function eligibleMembersForCourse(members: ClassState['members'], courseId: string) {
  return courseId
    ? members.filter((m) => !m.excludedCourseIds.includes(courseId))
    : members.filter((m) => !m.irregular);
}

export function NewsTab({ state }: { state: ClassState }) {
  const manage = state.can('ANNOUNCEMENTS_MANAGE');
  const localPosts = useAnnouncements(db, state.classId, true).data;
  const sharedAnnouncements = useSharedAnnouncements(db, state.classId, true, true, state.courses);
  const rawPosts = useMemo(() => {
    if (!localPosts) return sharedAnnouncements.posts.length > 0 ? sharedAnnouncements.posts : undefined;
    return [...localPosts, ...sharedAnnouncements.posts].sort(
      (a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAtMillis - a.createdAtMillis,
    );
  }, [localPosts, sharedAnnouncements.posts]);
  const allPosts = useMemo(
    () => (rawPosts ? (manage ? rawPosts : rawPosts.filter((p) => state.takes(p.courseId))) : undefined),
    [rawPosts, manage, state],
  );
  // ?forum=all opens the Forum, ?forum=<id> one question, ?polls=1 opens Polls.
  const [params, setParams] = useSearchParams();
  const forumParam = params.get('forum');
  const inForum = forumParam !== null;
  const inPolls = !inForum && params.get('polls') !== null;
  const openForum = (id: string) => setParams({ tab: 'NEWS', forum: id || 'all' }, { replace: !id });
  const openPolls = () => setParams({ tab: 'NEWS', polls: '1' }, { replace: true });
  const showAnnouncements = () => setParams({ tab: 'NEWS' }, { replace: true });
  const rawQuestions = useForum(db, state.classId, manage, true).data;
  const questions = useMemo(
    () => (rawQuestions ? (manage ? rawQuestions : rawQuestions.filter((q) => state.takes(q.courseId))) : undefined),
    [rawQuestions, manage, state],
  );
  const loadedAuthors = useForumAuthors(db, state.classId, state.myUid, manage, true).data;
  const authors = loadedAuthors ?? [];
  const localPolls = usePolls(db, state.classId, true).data;
  const sharedPolls = useSharedPolls(db, state.classId, state.myUid, true, true, state.courses);
  const polls = useMemo(() => {
    if (!localPolls) return sharedPolls.polls.length > 0 ? sharedPolls.polls : undefined;
    return [...localPolls, ...sharedPolls.polls].sort((a, b) => b.createdAtMillis - a.createdAtMillis);
  }, [localPolls, sharedPolls.polls]);
  const openVotes = usePollVotes(db, state.classId, true).data;
  const myBallots = useMyBallots(db, state.classId, state.myUid, true).data;
  const pollVotes = useMemo(
    () => [...(openVotes ?? []), ...(myBallots ?? []), ...sharedPolls.votes],
    [openVotes, myBallots, sharedPolls.votes],
  );
  const myVotedPollIds = useMemo(
    () => new Set(pollVotes.filter((v) => v.uid === state.myUid && v.choices.length > 0).map((v) => v.pollId)),
    [pollVotes, state.myUid],
  );
  // The red counts wait for everything they are worked out from: a count made while the votes or the seen
  // marks are still loading would show for a moment and then go away.
  const openPollsCount = useMemo(
    () =>
      (polls ?? []).filter(
        (p) =>
          state.takes(p.courseId) &&
          isPollOpen(p, Date.now()) &&
          (p.shared ? sharedPolls.votesLoaded.has(p.id) : !!(p.anonymous ? myBallots : openVotes)) &&
          !myVotedPollIds.has(p.id),
      ).length,
    [polls, state, myVotedPollIds, sharedPolls.votesLoaded, myBallots, openVotes],
  );
  const [tag, setTag] = useState('*');
  const [search, setSearch] = useState('');
  const searchWords = search.trim().toLowerCase();
  const posts = allPosts?.filter(
    (p) =>
      (tag === '*' || p.courseId === tag) &&
      (!searchWords || `${p.title} ${p.body}`.toLowerCase().includes(searchWords)),
  );
  const loadedSeen = useSeen(db, state.classId, true).data;
  const seen = loadedSeen ?? [];
  const votes = useVotes(db, state.classId, true).data ?? [];
  const memberIds = useMemo(() => new Set(state.members.map((m) => m.id)), [state.members]);
  const sharedAuthorUids = useMemo(
    () => sharedAnnouncements.posts.map((p) => p.createdByUid).filter((uid) => uid && !memberIds.has(uid)),
    [sharedAnnouncements.posts, memberIds],
  );
  const sharedAuthorAvatars = useAvatars(sharedAuthorUids);
  const run = useRun();
  const [openId, setOpenId] = useState('');
  const [editing, setEditing] = useState<Announcement | null>(null);
  const [taggingShared, setTaggingShared] = useState<Announcement | null>(null);
  const [seenOf, setSeenOf] = useState<Announcement | null>(null);
  const [deleting, setDeleting] = useState<Announcement | null>(null);
  const mine = seen.find((s) => s.id === state.myUid);
  const mySeen = mine?.announcements ?? {};
  const unseen = !loadedSeen || inForum || inPolls ? '' : (allPosts ?? []).filter((p) => !mySeen[p.id]).map((p) => p.id).join(',');
  const unseenPosts = loadedSeen ? (allPosts ?? []).filter((p) => !mySeen[p.id] && p.createdByUid !== state.myUid).length : 0;
  // What is new in the Forum since this member last opened it: questions, and answers or replies to them.
  const myPostIds = new Set(authors.filter((a) => a.uid === state.myUid).map((a) => a.id));
  const forumAt = mine?.forumAt ?? 0;
  const answersSince = useForumAnswersSince(db, state.classId, forumAt, !!mine && !inForum).data ?? [];
  const newQuestions = loadedSeen && loadedAuthors ? forumUnseen(questions ?? [], answersSince, state.myUid, myPostIds, forumAt).total : 0;

  // Showing the list counts as opening the posts.
  useEffect(() => {
    if (unseen) markSeen(db, state.classId, state.myUid, unseen.split(',')).catch(() => {});
  }, [unseen, state.classId, state.myUid]);

  // Also record cross-class seen entries for shared announcements this member is eligible to see.
  const markedSharedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (inForum || inPolls || !state.me) return;
    const myName = listName(state.me);
    for (const p of sharedAnnouncements.posts) {
      if (!state.takes(p.courseId)) continue;
      const existing = sharedAnnouncements.seenByPost[p.id];
      if (!existing || existing.some((e) => e.uid === state.myUid)) continue;
      const key = `${state.classId}:${p.id}`;
      if (markedSharedRef.current.has(key)) continue;
      markedSharedRef.current.add(key);
      const myTag = p.linkedClasses?.[state.classId]?.tag ?? guessSectionTag(state.room?.name ?? '');
      void markSharedSeen(db, p.id, { uid: state.myUid, name: myName, classId: state.classId, tag: myTag }).catch(() => {
        markedSharedRef.current.delete(key);
      });
    }
  }, [inForum, inPolls, state, sharedAnnouncements.posts, sharedAnnouncements.seenByPost]);

  // Keep this class's eligible member count synced on shared announcements so all linked classes see accurate totals.
  const syncedEligibleRef = useRef<Map<string, number>>(new Map());
  useEffect(() => {
    if (!manage) return;
    for (const p of sharedAnnouncements.posts) {
      const ownLink = p.linkedClasses?.[state.classId];
      if (!ownLink) continue;
      const expected = eligibleMembersForCourse(state.members, p.courseId).length;
      if (ownLink.eligibleCount === expected) continue;
      if (syncedEligibleRef.current.get(p.id) === expected) continue;
      syncedEligibleRef.current.set(p.id, expected);
      void updateSharedAnnouncementLocalLink(db, state.myUid, state.classId, p, { eligibleCount: expected }).catch(() => undefined);
    }
  }, [manage, state.classId, state.myUid, state.members, sharedAnnouncements.posts]);

  // Resolve missing partner eligibleCounts so shared announcements show "Seen by X of Y" immediately
  // (first reusing known counts from other shared posts for the same partner + course with 0 extra reads,
  // then falling back to a single session-cached partner snapshot lookup if still unknown).
  const hostCourseNameOf = (p: Announcement) => {
    const hostLink = p.hostClassId ? p.linkedClasses?.[p.hostClassId] : undefined;
    return (hostLink?.courseName || state.courses.find((c) => c.id === p.courseId)?.name || '').trim();
  };
  const hostCourseKeyOf = (p: Announcement) =>
    hostCourseNameOf(p).toLowerCase().replace(/\s+/g, ' ');

  const knownPartnerEligible = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of sharedAnnouncements.posts) {
      const courseKey = hostCourseKeyOf(p);
      for (const cid of p.linkedClassIds ?? []) {
        if (cid === state.classId) continue;
        const count = p.linkedClasses?.[cid]?.eligibleCount;
        if (typeof count === 'number') {
          const k = `${cid}|${courseKey}`;
          if (!map.has(k)) map.set(k, count);
        }
      }
    }
    return map;
  }, [sharedAnnouncements.posts, state.classId, state.courses]);

  const [fetchedPartnerEligible, setFetchedPartnerEligible] = useState<Record<string, number>>({});
  const fetchedKeysRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (inForum || inPolls) return;
    for (const p of sharedAnnouncements.posts) {
      const courseName = hostCourseNameOf(p);
      const courseKey = courseName.toLowerCase().replace(/\s+/g, ' ');
      for (const cid of p.linkedClassIds ?? []) {
        if (cid === state.classId) continue;
        if (typeof p.linkedClasses?.[cid]?.eligibleCount === 'number') continue;
        const key = `${cid}|${courseKey}`;
        if (knownPartnerEligible.has(key) || fetchedKeysRef.current.has(key)) continue;
        fetchedKeysRef.current.add(key);
        void fetchPartnerEligibleCount(db, cid, courseName).then((count) => {
          if (typeof count === 'number') {
            setFetchedPartnerEligible((prev) => (prev[key] === count ? prev : { ...prev, [key]: count }));
          }
        });
      }
    }
  }, [inForum, inPolls, sharedAnnouncements.posts, state.classId, knownPartnerEligible]);

  const switcher = (
    <div className="ch-segmented ch-full news-switch" role="group" aria-label="News">
      <button type="button" className={!inForum && !inPolls ? 'ch-selected' : ''} aria-pressed={!inForum && !inPolls} onClick={showAnnouncements}>
        Announcements
        {(inForum || inPolls) && unseenPosts > 0 && <span className="news-count">{unseenPosts}</span>}
      </button>
      <button type="button" className={inForum ? 'ch-selected' : ''} aria-pressed={inForum} onClick={() => openForum('')}>
        Forum
        {!inForum && newQuestions > 0 && <span className="news-count">{newQuestions}</span>}
      </button>
      <button type="button" className={inPolls ? 'ch-selected' : ''} aria-pressed={inPolls} onClick={openPolls}>
        Polls
        {!inPolls && openPollsCount > 0 && <span className="news-count">{openPollsCount}</span>}
      </button>
    </div>
  );

  if (inPolls) {
    return (
      <div className="stack news-feed">
        {switcher}
        <PollsView state={state} polls={polls} votes={pollVotes} />
      </div>
    );
  }

  if (inForum) {
    return (
      <div className="stack">
        {switcher}
        <ForumView
          state={state}
          questions={questions}
          authors={authors}
          seen={seen}
          lastVisit={forumAt}
          openId={forumParam === 'all' ? '' : (forumParam ?? '')}
          onOpen={openForum}
          onPromote={(post) => {
            showAnnouncements();
            setEditing(post);
          }}
        />
      </div>
    );
  }

  const seenStatsOf = (p: Announcement) => {
    const ownEligible = byLastName(eligibleMembersForCourse(state.members, p.courseId));
    const ownEligibleMap = new Map(ownEligible.map((m) => [m.id, m]));
    const ownLocalSeenIds = new Set(seen.filter((s) => s.announcements[p.id] && ownEligibleMap.has(s.id)).map((s) => s.id));
    if (!p.shared) {
      return {
        label: `${ownLocalSeenIds.size} of ${ownEligible.length}`,
        ownEligible,
        ownSeenIds: ownLocalSeenIds,
        allViewers: ownEligible
          .filter((m) => ownLocalSeenIds.has(m.id))
          .map((m) => ({ uid: m.id, name: listName(m), classId: state.classId, tag: '' })),
        perClass: [] as { classId: string; name: string; tag: string; seen: number; eligible?: number; accentColor?: string }[],
      };
    }
    const ownTag = p.linkedClasses?.[state.classId]?.tag ?? guessSectionTag(state.room?.name ?? '');
    const viewerMap = new Map<string, { uid: string; name: string; classId: string; tag: string }>();
    for (const e of sharedAnnouncements.seenByPost[p.id] ?? []) {
      if (e.classId === state.classId && !ownEligibleMap.has(e.uid)) continue;
      const local = ownEligibleMap.get(e.uid);
      viewerMap.set(e.uid, {
        uid: e.uid,
        name: local ? listName(local) : e.name || 'Classmate',
        classId: e.classId || state.classId,
        tag: e.tag || (e.classId ? p.linkedClasses?.[e.classId]?.tag ?? '' : ''),
      });
    }
    for (const uid of ownLocalSeenIds) {
      if (viewerMap.has(uid)) continue;
      const m = ownEligibleMap.get(uid);
      if (m) viewerMap.set(uid, { uid, name: listName(m), classId: state.classId, tag: ownTag });
    }
    const allViewers = Array.from(viewerMap.values()).sort((a, b) => a.name.localeCompare(b.name));
    const ownSeenIds = new Set<string>(ownLocalSeenIds);
    for (const v of allViewers) if (ownEligibleMap.has(v.uid)) ownSeenIds.add(v.uid);
    const linkedIds = p.linkedClassIds ?? [state.classId];
    const courseKey = hostCourseKeyOf(p);
    const perClass = linkedIds.map((cid, idx) => {
      const link = p.linkedClasses?.[cid];
      const count = cid === state.classId ? ownSeenIds.size : allViewers.filter((v) => v.classId === cid).length;
      const partnerKey = `${cid}|${courseKey}`;
      const rawEligible =
        cid === state.classId
          ? ownEligible.length
          : (link?.eligibleCount ?? knownPartnerEligible.get(partnerKey) ?? fetchedPartnerEligible[partnerKey]);
      const eligible = typeof rawEligible === 'number' ? Math.max(rawEligible, count) : undefined;
      return {
        classId: cid,
        name: link?.name ?? cid,
        tag: link?.tag ?? `S${idx + 1}`,
        seen: count,
        eligible,
        accentColor: link?.accentColor,
      };
    });
    const allCountsKnown = perClass.every((c) => typeof c.eligible === 'number');
    const totalEligible = allCountsKnown ? perClass.reduce((sum, c) => sum + (c.eligible ?? 0), 0) : null;
    const label = totalEligible !== null ? `${allViewers.length} of ${totalEligible}` : `${allViewers.length}`;
    return { label, ownEligible, ownSeenIds, allViewers, perClass };
  };

  return (
    <div className="stack news-feed">
      {switcher}
      {(manage || (allPosts ?? []).length > 0) && (
        <div className="news-toolbar">
          <div className="news-toolbar-filters">
            {(allPosts ?? []).length > 2 && (
              <SearchInput
                aria-label="Search announcements"
                placeholder="Search announcements"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            )}
            {(allPosts ?? []).length > 0 && state.courses.length > 0 && (
              <TagSelect state={state} value={tag} onChange={setTag} label="Tag" all />
            )}
          </div>
          {manage && (
            <Button size="small" icon="bell" onClick={() => setEditing(newAnnouncement({}))}>
              New announcement
            </Button>
          )}
        </div>
      )}
      {posts && posts.length === 0 && (
        <Notice tone="info">
          {searchWords
            ? 'No announcements match your search.'
            : tag === '*'
              ? 'No announcements yet.'
              : 'No announcements with this tag.'}
        </Notice>
      )}
      {(posts ?? []).map((p) => {
        const isHost = !p.shared || p.hostClassId === state.classId;
        const linkedList = p.shared
          ? (p.linkedClassIds ?? []).map((cid, idx) => ({
              classId: cid,
              ...(p.linkedClasses?.[cid] ?? { name: cid, tag: `S${idx + 1}` }),
            }))
          : [];
        const hostLink = p.shared && p.hostClassId ? p.linkedClasses?.[p.hostClassId] : undefined;
        const postVotes = p.shared ? sharedAnnouncements.votesByPost[p.id] ?? [] : votes;
        const postMemberIds = p.shared ? null : memberIds;
        const authorFallback =
          p.createdByName || (hostLink ? `${hostLink.name} officer` : 'A former member');
        const showHostTag = !!p.shared && !state.members.some((m) => m.id === p.createdByUid) && !!hostLink?.tag;
        const seenStats = seenStatsOf(p);
        return (
          <Card key={p.id} data-focus-id={`post:${p.id}`} className={'news-post-card' + (p.pinned ? ' pinned' : '')}>
            <div className="stack" style={{ gap: 10 }}>
              <div className="card-head">
                <div className="stack" style={{ gap: 7, minWidth: 0, flex: 1 }}>
                  <Byline
                    state={state}
                    uid={p.createdByUid}
                    fallback={authorFallback}
                    when={p.createdAtMillis}
                    edited={!!p.editedAtMillis}
                    size={32}
                    photoOverride={sharedAuthorAvatars.get(p.createdByUid)}
                    classTag={showHostTag ? hostLink?.tag : undefined}
                    classTint={showHostTag && p.hostClassId ? classTintStyle(state, p.hostClassId, hostLink?.accentColor) : undefined}
                  />
                  {(p.pinned || p.courseId || p.shared) && (
                    <div className="news-meta-line">
                      {p.pinned && (
                        <span className="news-pin-tag">
                          <Icon name="pin" size={12} />
                          <span>Pinned</span>
                        </span>
                      )}
                      {p.pinned && (p.courseId || p.shared) && <span aria-hidden>·</span>}
                      {p.courseId && state.courses.some((c) => c.id === p.courseId) && (
                        <>
                          <TagBadge state={state} courseId={p.courseId} />
                          {p.shared && <span aria-hidden>·</span>}
                        </>
                      )}
                      {p.shared && (
                        <SharedClassesHint linkedList={linkedList} currentClassId={state.classId} />
                      )}
                    </div>
                  )}
                </div>
                <MoreMenu
                  label={`More for "${p.title}"`}
                  title={p.title}
                  items={[
                    manage && isHost && { label: 'Edit', icon: 'edit', onClick: () => setEditing(p) },
                    manage && !isHost && state.courses.length > 0 && { label: 'Change course tag', icon: 'edit', onClick: () => setTaggingShared(p) },
                    manage && {
                      label: p.pinned ? 'Unpin' : 'Pin',
                      icon: 'pin',
                      onClick: () =>
                        run(p.pinned ? 'Unpinned.' : 'Pinned.', () =>
                          p.shared
                            ? updateSharedAnnouncementLocalLink(db, state.myUid, state.classId, p, { pinned: !p.pinned })
                            : saveAnnouncement(db, state.myUid, state.classId, { ...p, pinned: !p.pinned }),
                        ),
                    },
                    manage && isHost && { label: 'Delete', icon: 'trash', danger: true, onClick: () => setDeleting(p) },
                  ]}
                />
              </div>
              <div className="news-post-title">{p.title}</div>
              {p.body && <div className="prose news-post-body"><LinkifiedText text={p.body} /></div>}
              <div className="news-card-footer">
                <div className="ch-row ch-wrap ch-gap-2" style={{ alignItems: 'center' }}>
                  <VoteBar
                    state={state}
                    votes={postVotes}
                    memberIds={postMemberIds}
                    targetId={p.id}
                    sharedPostId={p.shared ? p.id : undefined}
                  />
                  {(!p.commentsOff || p.commentCount > 0) && (
                    <Button size="small" variant={openId === p.id ? 'solid' : 'outline'} icon="comment" aria-expanded={openId === p.id} onClick={() => setOpenId(openId === p.id ? '' : p.id)}>
                      {p.commentCount === 0 ? 'Comment' : `${p.commentCount} comment${p.commentCount === 1 ? '' : 's'}`}
                    </Button>
                  )}
                </div>
                <button type="button" className="seen-link" onClick={() => setSeenOf(p)}>
                  <Icon name="eye" size={15} />
                  <span>
                    <span className="seen-word">Seen by </span>
                    {seenStats.label}
                  </span>
                </button>
              </div>
              {openId === p.id && <Thread state={state} post={p} votes={postVotes} memberIds={postMemberIds} />}
            </div>
          </Card>
        );
      })}
      {editing && <PostDialog state={state} post={editing} onClose={() => setEditing(null)} />}
      {taggingShared && <SharedAnnouncementTagDialog state={state} post={taggingShared} onClose={() => setTaggingShared(null)} />}
      {seenOf && (
        <SeenByDialog
          state={state}
          post={seenOf}
          stats={seenStatsOf(seenOf)}
          votes={seenOf.shared ? sharedAnnouncements.votesByPost[seenOf.id] ?? [] : votes}
          onClose={() => setSeenOf(null)}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title={`Delete "${deleting.title}"?`}
          text={
            deleting.shared
              ? 'The announcement and its comments will be removed for everyone in all linked classes.'
              : 'The announcement and its comments will be removed for everyone in the class.'
          }
          confirm="Delete"
          danger
          onClose={() => setDeleting(null)}
          onConfirm={() =>
            run(
              'Announcement deleted.',
              () =>
                deleting.shared
                  ? deleteSharedAnnouncement(db, state.myUid, state.classId, deleting)
                  : deleteAnnouncement(db, state.myUid, state.classId, deleting.id),
              () => setDeleting(null),
            )
          }
        />
      )}
    </div>
  );
}

function SeenByDialog({
  state,
  post,
  stats,
  votes,
  onClose,
}: {
  state: ClassState;
  post: Announcement;
  stats: {
    ownEligible: ClassState['members'];
    ownSeenIds: Set<string>;
    allViewers: { uid: string; name: string; classId: string; tag: string }[];
    perClass: { classId: string; name: string; tag: string; seen: number; eligible?: number; accentColor?: string }[];
  };
  votes: VoteMarks[];
  onClose: () => void;
}) {
  const [reactionFilter, setReactionFilter] = useState<'all' | ReactionId>('all');
  const partnerUids = useMemo(
    () => stats.allViewers.map((v) => v.uid).filter((uid) => !state.members.some((m) => m.id === uid)),
    [stats.allViewers, state.members],
  );
  const partnerAvatars = useAvatars(partnerUids);
  const notYet = useMemo(
    () => stats.ownEligible.filter((m) => !stats.ownSeenIds.has(m.id)),
    [stats.ownEligible, stats.ownSeenIds],
  );

  const reactionByUid = useMemo(() => {
    const byId = new Map<ReactionId, (typeof REACTIONS)[number]>(REACTIONS.map((r) => [r.id, r]));
    const out = new Map<string, (typeof REACTIONS)[number]>();
    for (const v of votes) {
      const id = normalizeReaction(v.marks?.[post.id]);
      if (id) {
        const meta = byId.get(id);
        if (meta) out.set(v.id, meta);
      }
    }
    return out;
  }, [votes, post.id]);

  const ownTag = post.linkedClasses?.[state.classId]?.tag ?? '';
  const allPeople = useMemo(() => {
    const seenUids = new Set(stats.allViewers.map((v) => v.uid));
    const extras = notYet
      .filter((m) => !seenUids.has(m.id))
      .map((m) => ({ uid: m.id, name: listName(m), classId: state.classId, tag: ownTag }));
    return [...stats.allViewers, ...extras];
  }, [stats.allViewers, notYet, state.classId, ownTag]);

  const { reactionCounts, activeChips } = useMemo(() => {
    const counts: Record<ReactionId, number> = {
      like: 0,
      dislike: 0,
      heart: 0,
      laugh: 0,
      wow: 0,
      sad: 0,
      angry: 0,
    };
    for (const p of allPeople) {
      const r = reactionByUid.get(p.uid);
      if (r) counts[r.id]++;
    }
    const chips = REACTIONS.filter((r) => counts[r.id] > 0).sort((a, b) => counts[b.id] - counts[a.id]);
    return { reactionCounts: counts, activeChips: chips };
  }, [allPeople, reactionByUid]);

  const activeFilter: 'all' | ReactionId =
    reactionFilter !== 'all' && reactionCounts[reactionFilter] > 0 ? reactionFilter : 'all';
  const activeFilterMeta = activeFilter === 'all' ? null : REACTIONS.find((r) => r.id === activeFilter) ?? null;
  const filteredReactors = useMemo(
    () => (activeFilter === 'all' ? [] : allPeople.filter((p) => reactionByUid.get(p.uid)?.id === activeFilter)),
    [activeFilter, allPeople, reactionByUid],
  );

  const avatarFor = (uid: string, name: string, classId: string) => {
    const member = state.members.find((m) => m.id === uid);
    const roleColor = member ? state.roleOf(member)?.colorHex : undefined;
    const partnerColor = post.linkedClasses?.[classId]?.accentColor;
    const photo = state.avatars.get(uid) ?? partnerAvatars.get(uid);
    return <Avatar photo={photo} name={member?.name ?? name} color={hexColor(roleColor ?? partnerColor, '#6B768A')} size={32} />;
  };

  const reactionBadge = (uid: string) => {
    const r = reactionByUid.get(uid);
    if (!r) return undefined;
    return (
      <span className="seen-react-badge" title={r.label} aria-label={`Reacted ${r.label}`}>
        {r.emoji}
      </span>
    );
  };

  return (
    <Dialog
      title="Seen by"
      onClose={onClose}
      actions={
        <button className="btn text" onClick={onClose}>
          Close
        </button>
      }
    >
      <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>{post.title}</p>
        {post.shared && stats.perClass.length > 0 && (
          <div className="ch-row ch-wrap ch-gap-2" style={{ alignItems: 'center' }}>
            {stats.perClass.map((c) => (
              <span
                key={c.classId}
                className="grp-sec-tag"
                style={classTintStyle(state, c.classId, c.accentColor)}
              >
                {typeof c.eligible === 'number' ? `${c.tag}: ${c.seen} of ${c.eligible}` : `${c.tag}: ${c.seen} seen`}
              </span>
            ))}
          </div>
        )}
        {activeChips.length > 0 && (
          <div className="seen-react-filters" role="group" aria-label="Filter by reaction">
            <button
              type="button"
              className={'seen-react-chip' + (activeFilter === 'all' ? ' on' : '')}
              aria-pressed={activeFilter === 'all'}
              onClick={() => setReactionFilter('all')}
            >
              All
            </button>
            {activeChips.map((r) => {
              const on = activeFilter === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  className={'seen-react-chip' + (on ? ' on' : '')}
                  aria-pressed={on}
                  aria-label={`${r.label}: ${reactionCounts[r.id]}`}
                  title={r.label}
                  onClick={() => setReactionFilter(on ? 'all' : r.id)}
                >
                  <span>{r.emoji}</span>
                  <span>{reactionCounts[r.id]}</span>
                </button>
              );
            })}
          </div>
        )}
        {activeFilterMeta ? (
          <Card flush>
            <DayHeader>{`${activeFilterMeta.emoji} ${activeFilterMeta.label} (${filteredReactors.length})`}</DayHeader>
            {filteredReactors.map((v) => (
              <ListRow
                key={v.uid}
                leading={avatarFor(v.uid, v.name, v.classId)}
                title={
                  <span className="ch-row ch-wrap ch-gap-2" style={{ alignItems: 'center' }}>
                    <span>{v.name}</span>
                    {post.shared && v.tag && (
                      <span
                        className="grp-sec-tag"
                        style={classTintStyle(state, v.classId, post.linkedClasses?.[v.classId]?.accentColor)}
                      >
                        {v.tag}
                      </span>
                    )}
                  </span>
                }
                trailing={reactionBadge(v.uid)}
              />
            ))}
          </Card>
        ) : (
          <>
            {stats.allViewers.length > 0 && (
              <Card flush>
                <DayHeader>{`Seen (${stats.allViewers.length})`}</DayHeader>
                {stats.allViewers.map((v) => (
                  <ListRow
                    key={v.uid}
                    leading={avatarFor(v.uid, v.name, v.classId)}
                    title={
                      <span className="ch-row ch-wrap ch-gap-2" style={{ alignItems: 'center' }}>
                        <span>{v.name}</span>
                        {post.shared && v.tag && (
                          <span
                            className="grp-sec-tag"
                            style={classTintStyle(state, v.classId, post.linkedClasses?.[v.classId]?.accentColor)}
                          >
                            {v.tag}
                          </span>
                        )}
                      </span>
                    }
                    trailing={reactionBadge(v.uid)}
                  />
                ))}
              </Card>
            )}
            {notYet.length > 0 && (
              <Card flush>
                <DayHeader>
                  {post.shared ? `Not yet in ${state.room?.name || 'this class'} (${notYet.length})` : `Not yet (${notYet.length})`}
                </DayHeader>
                {notYet.map((m) => (
                  <ListRow
                    key={m.id}
                    leading={avatarFor(m.id, m.name, state.classId)}
                    title={listName(m)}
                    trailing={reactionBadge(m.id)}
                  />
                ))}
              </Card>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}

/**
 * Who wrote something: their photo (or initials in their role colour), name, role when it is not the
 * plain member role, optional class tag on cross-class posts/comments, and the date.
 */
function Byline({
  state,
  uid,
  fallback,
  when,
  edited,
  size,
  photoOverride,
  classTag,
  classTint,
}: {
  state: ClassState;
  uid: string;
  fallback: string;
  when: number;
  edited?: boolean;
  size: number;
  photoOverride?: string;
  classTag?: string;
  classTint?: CSSProperties;
}) {
  const member = state.members.find((m) => m.id === uid);
  const role = member ? state.roles.find((r) => r.id === member.roleId) : undefined;
  const name = member?.name ?? fallback;
  // Everyone but the plain members: a role with its own name shows even when it has no permissions.
  const titled = !!role && role.id !== (state.room?.defaultRoleId || ROLE_MEMBER);
  return (
    <div className="byline">
      <Avatar photo={state.avatars.get(uid) ?? photoOverride} name={name} color={hexColor(role?.colorHex, '#6B768A')} size={size} />
      <div className="byline-text">
        <span className="bold comment-name">{name}</span>
        {titled && role && <RoleChip name={role.name} color={role.colorHex} />}
        {classTag && (
          <span className="grp-sec-tag" style={classTint}>
            {classTag}
          </span>
        )}
        <span className="ch-small ch-muted">
          {shortDateTime(when)}
          {edited ? ' · edited' : ''}
        </span>
      </div>
    </div>
  );
}

/** Emoji reaction bar: shows only "React +" when empty; once reactions exist, lists active emojis by highest count (left to right) with "+" on the right. */
function VoteBar({
  state,
  votes,
  memberIds,
  targetId,
  sharedPostId,
}: {
  state: ClassState;
  votes: VoteMarks[];
  memberIds: Set<string> | null;
  targetId: string;
  sharedPostId?: string;
}) {
  const { actions } = useClass();
  const [trayPos, setTrayPos] = useState<{ top: number; left: number; below: boolean } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const trayRef = useRef<HTMLDivElement>(null);
  const t = tallyReactions(votes, targetId, memberIds, state.myUid);
  const open = trayPos !== null;

  useEffect(() => {
    if (!open) return;
    const close = () => setTrayPos(null);
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (trayRef.current?.contains(target) || btnRef.current?.contains(target)) return;
      close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  const togglePicker = () => {
    if (open) {
      setTrayPos(null);
      return;
    }
    const rect = btnRef.current?.getBoundingClientRect();
    if (!rect) return;
    const trayWidth = 264;
    const left = Math.min(Math.max(12, rect.left), Math.max(12, window.innerWidth - trayWidth - 12));
    const below = rect.top < 64;
    setTrayPos({ top: below ? rect.bottom + 8 : rect.top - 8, left, below });
  };

  const cast = (value: ReactionId) => {
    setTrayPos(null);
    const next: ReactionId | null = t.mine === value ? null : value;
    const work = sharedPostId
      ? setSharedVote(db, sharedPostId, state.myUid, targetId, next)
      : setVote(db, state.classId, state.myUid, targetId, next);
    work.catch((e) => actions.showNotice(friendlyMessage(e)));
  };

  const active = sortedActiveReactions(t);
  const hasAny = active.length > 0;

  return (
    <div className="react-bar" role="group" aria-label="Reactions">
      {active.map((r) => {
        const count = t.counts[r.id];
        const mine = t.mine === r.id;
        return (
          <button
            key={r.id}
            type="button"
            className={'react-pill' + (mine ? ' on' : '')}
            aria-pressed={mine}
            aria-label={`${r.label}, ${count} so far`}
            title={`${r.label} · ${count}`}
            onClick={() => cast(r.id)}
          >
            <span className="react-emoji" aria-hidden>{r.emoji}</span>
            <span className="react-count">{count}</span>
          </button>
        );
      })}
      <button
        ref={btnRef}
        type="button"
        className={'react-pill react-add-btn' + (hasAny ? ' compact' : '') + (open ? ' open' : '')}
        aria-label={hasAny ? 'Add reaction' : 'React'}
        aria-haspopup="menu"
        aria-expanded={open}
        title="React"
        onClick={togglePicker}
      >
        {hasAny ? (
          <span aria-hidden>+</span>
        ) : (
          <>
            <span>React</span>
            <span aria-hidden>+</span>
          </>
        )}
      </button>
      {trayPos &&
        createPortal(
          <div
            ref={trayRef}
            className={'react-tray' + (trayPos.below ? ' below' : '')}
            role="menu"
            aria-label="Choose a reaction"
            style={{ top: trayPos.top, left: trayPos.left }}
          >
            {REACTIONS.map((r) => {
              const mine = t.mine === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={mine}
                  aria-label={r.label}
                  title={r.label}
                  className={'react-tray-btn' + (mine ? ' on' : '')}
                  onClick={() => cast(r.id)}
                >
                  {r.emoji}
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </div>
  );
}

/** The comments under one announcement: comments by score, replies under each in the order they came. */
function Thread({
  state,
  post,
  votes,
  memberIds,
}: {
  state: ClassState;
  post: Announcement;
  votes: VoteMarks[];
  memberIds: Set<string> | null;
}) {
  const run = useRun();
  const localComments = useComments(db, state.classId, post.shared ? '' : post.id).data;
  const sharedComments = useSharedComments(db, post.id, !!post.shared).data;
  const comments = post.shared ? sharedComments : localComments;
  const partnerCommenterUids = useMemo(
    () => (post.shared ? (comments ?? []).map((c) => c.uid).filter((uid) => !state.members.some((m) => m.id === uid)) : []),
    [post.shared, comments, state.members],
  );
  const partnerCommenterAvatars = useAvatars(partnerCommenterUids);
  const manage = state.can('ANNOUNCEMENTS_MANAGE');
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<{ top: Comment; to: Comment } | null>(null);
  const [replyText, setReplyText] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [removing, setRemoving] = useState<Comment | null>(null);
  const me = { uid: state.myUid, name: state.members.find((m) => m.id === state.myUid)?.name ?? '' };
  const myTag = post.linkedClasses?.[state.classId]?.tag ?? guessSectionTag(state.room?.name ?? '');
  const nameOf = (c: Comment) => state.members.find((m) => m.id === c.uid)?.name ?? c.name;
  const score = (c: Comment) => {
    const t = tallyReactions(votes, c.id, memberIds, state.myUid);
    return t.counts.like + t.counts.heart + t.counts.laugh - t.counts.dislike;
  };
  const tops = (comments ?? []).filter((c) => !c.parentId).sort((a, b) => score(b) - score(a) || a.createdAtMillis - b.createdAtMillis);

  const sendComment = (parentId: string, body: string, notifyUid: string) =>
    post.shared
      ? addSharedComment(
          db,
          me,
          state.classId,
          myTag,
          post,
          parentId,
          body,
          notifyUid,
          state.members.some((m) => m.id === notifyUid),
        )
      : addComment(db, me, state.classId, post, parentId, body, notifyUid);

  const line = (c: Comment, top: Comment) => {
    const cTag = post.shared ? c.tag || (c.classId ? post.linkedClasses?.[c.classId]?.tag : '') : '';
    const cTint = post.shared && c.classId ? classTintStyle(state, c.classId, post.linkedClasses?.[c.classId]?.accentColor) : undefined;
    return (
      <div className="comment" key={c.id}>
        <div className="card-head">
          <Byline
            state={state}
            uid={c.uid}
            fallback={c.name}
            when={c.createdAtMillis}
            size={28}
            photoOverride={partnerCommenterAvatars.get(c.uid)}
            classTag={cTag || undefined}
            classTint={cTint}
          />
          {!c.removedAtMillis && (
            <MoreMenu
              label={`More for ${nameOf(c)}'s comment`}
              title={c.text}
              items={[(c.uid === state.myUid || manage) && { label: 'Remove', icon: 'trash', danger: true, onClick: () => setRemoving(c) }]}
            />
          )}
        </div>
        {c.removedAtMillis ? (
          <div className="ch-muted" style={{ fontStyle: 'italic' }}>Comment removed</div>
        ) : (
          <>
            <div className="comment-text"><LinkifiedText text={c.text} /></div>
            <div className="ch-row ch-wrap ch-gap-2" style={{ alignItems: 'center' }}>
              <VoteBar
                state={state}
                votes={votes}
                memberIds={memberIds}
                targetId={c.id}
                sharedPostId={post.shared ? post.id : undefined}
              />
              {!post.commentsOff && (
                <button
                  type="button"
                  className="btn text"
                  onClick={() => {
                    setReplyTo({ top, to: c });
                    setReplyText(c.id === top.id ? '' : `@${nameOf(c)} `);
                  }}
                >
                  Reply
                </button>
              )}
            </div>
          </>
        )}
      </div>
    );
  };

  return (
    <div className="thread">
      {post.commentsOff ? (
        <Notice tone="info">Comments are turned off for this announcement.</Notice>
      ) : (
        <div className="stack" style={{ gap: 8 }}>
          <Field label="Write a comment">
            <textarea value={text} rows={2} maxLength={500} onChange={(e) => setText(e.target.value)} />
          </Field>
          <div className="ch-row">
            <Button size="small" disabled={!text.trim() || run.busy} onClick={() => run('Comment posted.', () => sendComment('', text, post.createdByUid), () => setText(''))}>
              Post comment
            </Button>
          </div>
        </div>
      )}
      {comments && comments.length === 0 && !post.commentsOff && <div className="ch-small ch-muted">No comments yet.</div>}
      {tops.map((top) => {
        const replies = (comments ?? []).filter((c) => c.parentId === top.id);
        const shown = expanded[top.id] ? replies : replies.slice(0, 3);
        const hidden = replies.length - shown.length;
        const replying = replyTo?.top.id === top.id ? replyTo : null;
        return (
          <div className="comment-group" key={top.id}>
            {line(top, top)}
            {(replies.length > 0 || replying) && (
              <div className="replies">
                {shown.map((r) => line(r, top))}
                {hidden > 0 && (
                  <button type="button" className="btn text" onClick={() => setExpanded({ ...expanded, [top.id]: true })}>
                    {`Show ${hidden} more ${hidden === 1 ? 'reply' : 'replies'}`}
                  </button>
                )}
                {replying && (
                  <div className="stack" style={{ gap: 8 }}>
                    <Field label={`Reply to ${nameOf(replying.to)}`}>
                      <textarea autoFocus value={replyText} rows={2} maxLength={500} onChange={(e) => setReplyText(e.target.value)} />
                    </Field>
                    <div className="ch-row ch-gap-2">
                      <Button
                        size="small"
                        disabled={!replyText.trim() || run.busy}
                        onClick={() =>
                          run('Reply posted.', () => sendComment(top.id, replyText, replying.to.uid), () => {
                            setReplyTo(null);
                            setExpanded({ ...expanded, [top.id]: true });
                          })
                        }
                      >
                        Post reply
                      </Button>
                      <Button size="small" variant="text" onClick={() => setReplyTo(null)}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
      {removing && (
        <ConfirmDialog
          title="Remove this comment?"
          text={
            post.shared
              ? 'It will be removed for everyone in all linked classes.'
              : 'It will be removed for everyone in the class.'
          }
          confirm="Remove"
          danger
          onClose={() => setRemoving(null)}
          onConfirm={() => {
            // Only an officer removing someone else's comment goes in the History log.
            const log =
              removing.uid !== state.myUid
                ? { actorUid: state.myUid, kind: 'COMMENT_REMOVED' as const, text: `Removed a comment by ${nameOf(removing)} on "${post.title}": "${snippet(removing.text)}"` }
                : undefined;
            run(
              'Comment removed.',
              () =>
                post.shared
                  ? removeSharedComment(db, state.classId, post.id, removing.id, log)
                  : removeComment(db, state.classId, removing.id, log),
              () => setRemoving(null),
            );
          }}
        />
      )}
    </div>
  );
}

function SharedAnnouncementTagDialog({ state, post, onClose }: { state: ClassState; post: Announcement; onClose: () => void }) {
  const run = useRun();
  const [courseId, setCourseId] = useState(post.courseId);
  return (
    <Dialog
      title="Course tag for this class"
      onClose={run.busy ? () => undefined : onClose}
      actions={
        <>
          <button className="btn text" disabled={run.busy} onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn solid"
            disabled={run.busy}
            onClick={() =>
              run(
                'Course tag updated.',
                () =>
                  updateSharedAnnouncementLocalLink(db, state.myUid, state.classId, post, {
                    courseId,
                    eligibleCount: eligibleMembersForCourse(state.members, courseId).length,
                  }),
                onClose,
              )
            }
          >
            Save
          </button>
        </>
      }
    >
      <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>
          {`Pick which course in ${state.room?.name || 'this class'} this shared announcement applies to.`}
        </p>
        <Field label="Tag">
          <TagSelect state={state} value={courseId} onChange={setCourseId} label="Tag" />
        </Field>
      </div>
    </Dialog>
  );
}

function PostDialog({ state, post, onClose }: { state: ClassState; post: Announcement; onClose: () => void }) {
  const run = useRun();
  const isNew = !post.id;
  const partners = usePartnerClasses(db, state.classId, isNew).data ?? [];
  const [comments, setComments] = useState(!post.commentsOff);
  const [title, setTitle] = useState(post.title);
  const [body, setBody] = useState(post.body);
  const [pinned, setPinned] = useState(post.pinned);
  const [courseId, setCourseId] = useState(post.courseId);
  const [selectedPartnerIds, setSelectedPartnerIds] = useState<string[]>([]);
  const [notifyOwnClass, setNotifyOwnClass] = useState(true);
  const [notifyPartners, setNotifyPartners] = useState(true);
  const selectedPartners = partners.filter((p) => selectedPartnerIds.includes(p.partnerClassId));
  const course = state.courses.find((c) => c.id === courseId);

  const togglePartner = (partnerClassId: string, on: boolean) => {
    setSelectedPartnerIds((prev) =>
      on ? (prev.includes(partnerClassId) ? prev : [...prev, partnerClassId].slice(0, 3)) : prev.filter((id) => id !== partnerClassId),
    );
  };

  const submit = () => {
    if (!title.trim() || run.busy) return;
    if (isNew && selectedPartners.length > 0) {
      const hostName = state.room?.name || 'Host class';
      const actorName = state.members.find((m) => m.id === state.myUid)?.name ?? 'An officer';
      run(
        'Shared announcement posted.',
        () =>
          createSharedAnnouncement(db, state.myUid, state.classId, {
            title,
            body,
            pinned,
            commentsOff: !comments,
            courseId,
            courseName: course?.name ?? '',
            eligibleCount: eligibleMembersForCourse(state.members, courseId).length,
            actorName,
            partnerClasses: selectedPartners,
            notifyOwnClass,
            notifyPartners,
            hostClassName: hostName,
            hostTag: guessSectionTag(hostName),
            hostAccentColor: state.room?.accentColor ?? '',
          }),
        () => {
          celebrateCreate('announcement', 'Shared announcement posted');
          onClose();
        },
      );
      return;
    }
    if (post.shared) {
      run(
        'Announcement saved.',
        () =>
          updateSharedAnnouncement(db, state.myUid, state.classId, post, {
            title,
            body,
            pinned,
            commentsOff: !comments,
            courseId,
            courseName: course?.name ?? '',
            eligibleCount: eligibleMembersForCourse(state.members, courseId).length,
          }),
        onClose,
      );
      return;
    }
    run(
      post.id ? 'Announcement saved.' : 'Announcement posted.',
      () => saveAnnouncement(db, state.myUid, state.classId, { ...post, title, body, pinned, commentsOff: !comments, courseId }, notifyOwnClass),
      () => {
        if (!post.id) celebrateCreate('announcement', 'Announcement posted');
        onClose();
      },
    );
  };

  return (
    <Dialog
      title={post.id ? 'Edit announcement' : 'New announcement'}
      onClose={run.busy ? () => undefined : onClose}
      actions={
        <>
          <button className="btn text" disabled={run.busy} onClick={onClose}>
            Cancel
          </button>
          <button className="btn solid" disabled={!title.trim() || run.busy} onClick={submit}>
            {post.id ? 'Save' : 'Post'}
          </button>
        </>
      }
    >
      <div className="stack">
        <Field label="Title">
          <input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="Message">
          <textarea value={body} rows={6} maxLength={4000} onChange={(e) => setBody(e.target.value)} />
        </Field>
        {state.courses.length > 0 && (
          <Field
            label="Tag"
            help={
              isNew
                ? course
                  ? `Only students taking ${course.name} in this class see this tag.`
                  : 'Shown to all regular members of this class.'
                : undefined
            }
          >
            <TagSelect state={state} value={courseId} onChange={setCourseId} label="Tag" />
          </Field>
        )}
        {isNew && partners.length > 0 && (
          <div className="stack" style={{ gap: 6 }}>
            <span className="small semibold muted">Include partner classes</span>
            {partners.map((p) => (
              <Switch
                key={p.partnerClassId}
                checked={selectedPartnerIds.includes(p.partnerClassId)}
                onChange={(on) => togglePartner(p.partnerClassId, on)}
                label={p.name}
                description="Members in this partner class can view, react to, and comment on this announcement."
              />
            ))}
          </div>
        )}
        <Switch checked={pinned} onChange={setPinned} label="Pin to the top" />
        <Switch checked={comments} onChange={setComments} label="Allow comments" />
        {isNew && (
          <div className="stack" style={{ gap: 6 }}>
            <span className="small semibold muted">Notifications</span>
            <Switch
              checked={notifyOwnClass}
              onChange={setNotifyOwnClass}
              label={`Notify ${state.room?.name || 'this class'}`}
              description={course ? `Send a push notification to students taking ${course.name}.` : 'Send a push notification to members of this class.'}
            />
            {selectedPartners.length > 0 && (
              <Switch
                checked={notifyPartners}
                onChange={setNotifyPartners}
                label={selectedPartners.length === 1 ? `Notify ${selectedPartners[0].name}` : 'Notify partner classes'}
                description="Send a push notification to members of the included partner classes."
              />
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Timetable

const toClock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const fromClock = (text: string) => {
  const [h, m] = text.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

/** The time now, refreshed every 30 seconds, so a class turns "Now" and then "Ended" on its own. */
function useClockTick(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

/** The timetable without the meetings of a course that has since been deleted. */
function useLiveMeetings(state: ClassState): Meeting[] {
  const all = useMeetings(db, state.classId, true).data;
  return useMemo(
    () => (all ?? []).filter((m) => (isOneTimeMeeting(m) && !m.courseId) || state.courses.some((c) => c.id === m.courseId)),
    [all, state.courses],
  );
}

/** Today's next class (or the next upcoming class day), for Home. Shows nothing when the class has no timetable. */
export function TodayCard({
  state,
  onSeeTimetable,
}: {
  state: ClassState;
  onSeeTimetable?: (meetingId?: string, dateKey?: string) => void;
}) {
  const meetings = useLiveMeetings(state);
  const marks = useNoClass(db, state.classId, true).data ?? [];
  const now = useClockTick();
  const [expanded, setExpanded] = useState(false);
  if (meetings.length === 0) return null;
  const courseName = (id: string) => state.courses.find((c) => c.id === id)?.name ?? 'Course';
  const meetingTitle = (m: Meeting) =>
    m.courseId ? (m.title?.trim() ? `${courseName(m.courseId)} · ${m.title.trim()}` : courseName(m.courseId)) : m.title?.trim() || 'One-time meeting';
  const courseColor = (id: string) => courseColorOf(state.courses.find((c) => c.id === id));
  const mine = (m: Meeting) => state.takes(m.courseId);
  const skipped = state.room?.skippedWeeks;
  const todayKey = manilaDay(now).dateKey;
  const todayOnBreak = isSkippedWeekDate(todayKey, skipped);
  const todayAll = meetingsOn(meetings, marks, now, skipped).filter((x) => mine(x.meeting));
  const todayList = todayAll.filter(({ meeting: m }) => meetingPhase(m.startMinutes, m.endMinutes, now, now) !== 'ENDED');
  const todayAllDone = todayAll.length > 0 && todayList.length === 0;

  // Pick one spotlight class for today: ongoing (non-cancelled first), else earliest upcoming (non-cancelled first).
  const todaySpotlight = (() => {
    if (todayList.length === 0) return null;
    const isNow = (x: (typeof todayList)[number]) => meetingPhase(x.meeting.startMinutes, x.meeting.endMinutes, now, now) === 'NOW';
    return (
      todayList.find((x) => isNow(x) && !x.cancelled) ??
      todayList.find((x) => isNow(x)) ??
      todayList.find((x) => !x.cancelled) ??
      todayList[0]
    );
  })();
  const spotlightLive =
    !!todaySpotlight &&
    !todaySpotlight.cancelled &&
    meetingPhase(todaySpotlight.meeting.startMinutes, todaySpotlight.meeting.endMinutes, now, now) === 'NOW';
  const restToday = todaySpotlight ? todayList.filter((x) => x.meeting.id !== todaySpotlight.meeting.id) : [];

  // Find the next day with at least one scheduled class for this student (scanning up to 14 days ahead).
  let nextDay: { offset: number; at: number; dateKey: string; list: typeof todayList } | null = null;
  for (let offset = 1; offset <= 14; offset++) {
    const at = now + offset * 86_400_000;
    const list = meetingsOn(meetings, marks, at, skipped).filter((x) => mine(x.meeting));
    if (list.length > 0) {
      nextDay = { offset, at, dateKey: manilaDay(at).dateKey, list };
      break;
    }
  }

  const nextDayLabel = nextDay
    ? nextDay.offset === 1
      ? 'Tomorrow'
      : `${DAYS[manilaDay(nextDay.at).dayOfWeek].slice(0, 3)}, ${niceDate(nextDay.dateKey)}`
    : '';

  return (
    <Section
      title={spotlightLive ? 'In class now' : 'Next class'}
      action={
        onSeeTimetable ? (
          <Button size="small" variant="text" onClick={() => onSeeTimetable()}>
            Full week ›
          </Button>
        ) : undefined
      }
    >
      <Card flush className="home-classes-card">
        {todaySpotlight ? (
          <>
            {(() => {
              const { meeting: m, cancelled } = todaySpotlight;
              const color = courseColor(m.courseId);
              const oneTime = isOneTimeMeeting(m);
              const timeLine = spotlightLive
                ? `Until ${clockText(m.endMinutes)}`
                : `Today · ${clockText(m.startMinutes)} to ${clockText(m.endMinutes)}`;
              return (
                <button
                  type="button"
                  className={'home-next-row' + (cancelled ? ' cancelled' : '')}
                  onClick={() => onSeeTimetable?.(m.id, todayKey)}
                >
                  <span className="home-next-body">
                    <span className="home-next-title-row">
                      {color && <span className="home-course-sq" style={{ background: color }} aria-hidden />}
                      <span className={'home-next-title' + (cancelled ? ' struck muted' : '')}>{meetingTitle(m)}</span>
                    </span>
                    <span className="home-next-meta">
                      {[timeLine, m.room].filter(Boolean).join(' · ')}
                    </span>
                    {(oneTime || cancelled) && (
                      <span className="home-next-badges">
                        {oneTime && <Badge tone="neutral">One-time</Badge>}
                        {cancelled && <CancelledNote reason={cancelled.reason} />}
                      </span>
                    )}
                  </span>
                </button>
              );
            })()}

            {restToday.length > 0 && expanded && (
              <div className="home-more-list">
                {restToday.map(({ meeting: m, cancelled }) => {
                  const color = courseColor(m.courseId);
                  const live = !cancelled && meetingPhase(m.startMinutes, m.endMinutes, now, now) === 'NOW';
                  return (
                    <button
                      key={m.id}
                      type="button"
                      className="home-more-item"
                      onClick={() => onSeeTimetable?.(m.id, todayKey)}
                    >
                      {color && <span className="home-course-sq" style={{ background: color }} aria-hidden />}
                      <span className="home-more-item-body">
                        <span className={'home-more-item-title' + (cancelled ? ' struck muted' : '')}>
                          {meetingTitle(m)}
                        </span>
                        <span className="home-next-meta">
                          {[
                            `${clockText(m.startMinutes)} to ${clockText(m.endMinutes)}`,
                            m.room,
                            live ? 'Now' : cancelled ? 'Cancelled' : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {restToday.length > 0 ? (
              <button
                type="button"
                className="home-more-link home-more-toggle"
                aria-expanded={expanded}
                onClick={() => setExpanded((v) => !v)}
              >
                <span>
                  {expanded
                    ? 'Hide remaining today'
                    : `+${restToday.length} more class${restToday.length === 1 ? '' : 'es'} today`}
                </span>
                <Icon name="chevDown" size={14} className={'home-details-chev' + (expanded ? ' open' : '')} />
              </button>
            ) : (
              nextDay &&
              onSeeTimetable && (
                <button type="button" className="home-more-link" onClick={() => onSeeTimetable(undefined, nextDay.dateKey)}>
                  Next: {nextDay.offset === 1 ? 'Tomorrow' : niceDate(nextDay.dateKey)} ·{' '}
                  {nextDay.list.length === 1
                    ? meetingTitle(nextDay.list[0].meeting)
                    : `${nextDay.list.length} classes`} ›
                </button>
              )
            )}
          </>
        ) : (
          <>
            <div className="home-today-empty">
              <span>
                {todayAllDone
                  ? 'All classes done for today'
                  : todayOnBreak
                    ? 'Break week · No classes today'
                    : 'No classes today'}
              </span>
            </div>

            {nextDay ? (
              <div className="home-next-zone">
                {(() => {
                  const first = nextDay.list.find((x) => !x.cancelled) ?? nextDay.list[0];
                  const { meeting: m, cancelled } = first;
                  const color = courseColor(m.courseId);
                  const oneTime = isOneTimeMeeting(m);
                  const extra = nextDay.list.length - 1;
                  return (
                    <>
                      <button
                        type="button"
                        className={'home-next-row' + (cancelled ? ' cancelled' : '')}
                        onClick={() => onSeeTimetable?.(m.id, nextDay.dateKey)}
                      >
                        <span className="home-next-body">
                          <span className="home-next-title-row">
                            {color && <span className="home-course-sq" style={{ background: color }} aria-hidden />}
                            <span className={'home-next-title' + (cancelled ? ' struck muted' : '')}>{meetingTitle(m)}</span>
                          </span>
                          <span className="home-next-meta">
                            {[
                              `${nextDayLabel} · ${clockText(m.startMinutes)} to ${clockText(m.endMinutes)}`,
                              m.room,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                          {(oneTime || cancelled) && (
                            <span className="home-next-badges">
                              {oneTime && <Badge tone="neutral">One-time</Badge>}
                              {cancelled && <CancelledNote reason={cancelled.reason} />}
                            </span>
                          )}
                        </span>
                      </button>
                      {extra > 0 && onSeeTimetable && (
                        <button type="button" className="home-more-link" onClick={() => onSeeTimetable(undefined, nextDay.dateKey)}>
                          +{extra} more class{extra === 1 ? '' : 'es'} {nextDay.offset === 1 ? 'tomorrow' : `on ${niceDate(nextDay.dateKey)}`} ›
                        </button>
                      )}
                    </>
                  );
                })()}
              </div>
            ) : (
              <div className="home-next-empty">No upcoming classes in the next two weeks.</div>
            )}
          </>
        )}
      </Card>
    </Section>
  );
}

// Tall enough for a one-hour block to show its four lines: course, time, room and instructor.
const HOUR_PX = 64;
const DAY_MS = 86_400_000;

/** The mark that cancels this meeting on a specific calendar date (YYYY-MM-DD), if any. */
function cancelledOnDate(meeting: Meeting, dateKey: string, marks: NoClassMark[], skippedWeeks?: readonly string[] | null): NoClassMark | null {
  return meetingCancelledBy(meeting, dateKey, marks, skippedWeeks);
}

/** The selected week as a grid: a column per day that has meetings, time down the side, a block per meeting in its course colour. */
function WeekGrid({
  state,
  meetings,
  marks,
  weekMonday,
  todayKey,
  onOpen,
}: {
  state: ClassState;
  meetings: Meeting[];
  marks: NoClassMark[];
  weekMonday: string;
  todayKey: string;
  onOpen: (m: Meeting, cancelled: NoClassMark | null) => void;
}) {
  const sunday = addDaysKey(weekMonday, 6) ?? weekMonday;
  const dateForDow = useMemo(() => {
    const map: Record<number, string> = {};
    for (let i = 0; i < 7; i++) {
      const dk = addDaysKey(weekMonday, i);
      if (dk) map[(i + 1) % 7] = dk;
    }
    return map;
  }, [weekMonday]);
  const weekMeetings = useMemo(
    () => meetings.filter((m) => !isOneTimeMeeting(m) || ((m.dateKey ?? '') >= weekMonday && (m.dateKey ?? '') <= sunday)),
    [meetings, weekMonday, sunday],
  );
  const week = useMemo(() => layoutWeek(weekMeetings), [weekMeetings]);
  const course = (id: string) => state.courses.find((c) => c.id === id);
  const hours: number[] = [];
  for (let t = week.fromMinutes; t <= week.toMinutes; t += 60) hours.push(t);
  const height = ((week.toMinutes - week.fromMinutes) / 60) * HOUR_PX;
  const hourLabel = (minutes: number) => clockText(minutes).replace(':00', '');
  const shortMonthDay = (dateKey: string) =>
    new Date(`${dateKey}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  if (week.days.length === 0) {
    return (
      <p className="empty" style={{ padding: '24px 16px', margin: 0 }}>
        No meetings scheduled for this week.
      </p>
    );
  }
  return (
    <div className="ch-week">
      <div className="ch-week-grid" style={{ gridTemplateColumns: `42px repeat(${week.days.length}, minmax(136px, 1fr))` }}>
        <span className="ch-week-corner" aria-hidden />
        {week.days.map((d) => {
          const dk = dateForDow[d];
          const isToday = dk === todayKey;
          return (
            <span key={d} className={'ch-week-head' + (isToday ? ' today' : '')}>
              <span>{DAYS[d].slice(0, 3)}</span>
              {dk && <span className="ch-week-head-date">{shortMonthDay(dk)}</span>}
            </span>
          );
        })}
        <div className="ch-week-times" style={{ height }} aria-hidden>
          {hours.map((t) => (
            <span key={t} className="ch-week-time" style={{ top: ((t - week.fromMinutes) / 60) * HOUR_PX }}>
              {hourLabel(t)}
            </span>
          ))}
        </div>
        {week.days.map((d) => {
          const dk = dateForDow[d];
          const isToday = dk === todayKey;
          return (
          <div key={d} className={'ch-week-col' + (isToday ? ' today' : '')} style={{ height, backgroundSize: `100% ${HOUR_PX}px` }} role="group" aria-label={dk ? `${DAYS[d]}, ${niceDate(dk)}` : DAYS[d]}>
            {week.byDay[d].map((b) => {
              const m = b.item;
              const oneTime = isOneTimeMeeting(m);
              const courseName = course(m.courseId)?.name;
              const name = m.courseId
                ? (m.title?.trim() ? `${courseName ?? 'Course'} · ${m.title.trim()}` : courseName ?? 'Course')
                : m.title?.trim() || 'One-time meeting';
              const shortLabel = courseName ? courseShortName(courseName) : courseShortName(name);
              const meetingDateKey = oneTime ? m.dateKey ?? '' : dk ?? '';
              const cancelled = cancelledOnDate(m, meetingDateKey, marks, state.room?.skippedWeeks);
              const other = !state.takes(m.courseId);
              const dateTag = oneTime && m.dateKey ? shortMonthDay(m.dateKey) : '';
              // A long course name wraps over the lines left after the badge, time, room and instructor, so those are never pushed out.
              const blockHeight = ((b.endMinutes - b.startMinutes) / 60) * HOUR_PX - 2;
              const badgeHeight = cancelled || oneTime ? 17 : 0;
              const nameLines = Math.max(1, Math.floor((blockHeight - 6 - badgeHeight - (1 + (m.room ? 1 : 0) + (m.instructor ? 1 : 0)) * 13.5) / 14.5));
              const label = [
                oneTime && m.dateKey ? `One-time meeting (${niceDate(m.dateKey)})` : '',
                `${name}, ${meetingDateKey ? niceDate(meetingDateKey) : DAYS[d]} ${clockText(m.startMinutes)} to ${clockText(m.endMinutes)}`,
                m.room,
                m.instructor,
                other ? 'Not your course' : '',
                cancelled ? `${cancelled.id === 'break' ? 'Break week' : 'No classes'} on ${niceDate(cancelled.dateKey)}${cancelled.reason && cancelled.id !== 'break' ? `: ${cancelled.reason}` : ''}` : '',
              ]
                .filter(Boolean)
                .join(' · ');
              return (
                <button
                  key={m.id}
                  type="button"
                  data-focus-id={`meeting:${m.id}`}
                  className={'ch-week-block' + (oneTime ? ' onetime' : '') + (cancelled ? ' cancelled' : '') + (other ? ' other' : '')}
                  title={label}
                  aria-label={label}
                  onClick={() => onOpen(m, cancelled)}
                  style={
                    {
                      top: ((b.startMinutes - week.fromMinutes) / 60) * HOUR_PX + 1,
                      height: blockHeight,
                      left: `calc(${(b.lane / b.lanes) * 100}% + 2px)`,
                      width: `calc(${100 / b.lanes}% - 4px)`,
                      '--block-color': courseColorOf(course(m.courseId)) ?? 'var(--ch-primary)',
                    } as CSSProperties
                  }
                >
                  {cancelled ? (
                    <span className="ch-week-once ch-week-cancelled-pill">
                      <span className="full">{cancelled.id === 'break' ? 'Break week' : 'No classes'}</span>
                      <span className="short">{cancelled.id === 'break' ? 'Break' : 'NC'}</span>
                    </span>
                  ) : oneTime ? (
                    <span className="ch-week-once">
                      <span className="full">{dateTag ? `One-time · ${dateTag}` : 'One-time'}</span>
                      <span className="short">{dateTag || 'Once'}</span>
                    </span>
                  ) : null}
                  <span className="ch-week-name" style={{ WebkitLineClamp: nameLines }}>
                    <span className="full">{name}</span>
                    <span className="short">{shortLabel}</span>
                  </span>
                  <span className="ch-week-sub">
                    <span className="full">{`${clockText(m.startMinutes)} to ${clockText(m.endMinutes)}`}</span>
                    <span className="short">
                      {clockText(m.startMinutes).split(' ')[0]}–
                      <br />
                      {clockText(m.endMinutes).split(' ')[0]}
                    </span>
                  </span>
                  {m.room && <span className="ch-week-sub">{m.room}</span>}
                  {m.instructor && <span className="ch-week-sub full">{m.instructor}</span>}
                </button>
              );
            })}
          </div>
          );
        })}
      </div>
    </div>
  );
}

/** The class's current week state based on the first attendance taken (Monday-anchored), accounting for skipped break weeks. */
export function useClassWeek(state: ClassState, enabled = true): ClassWeekInfo | null {
  const on = enabled && state.room?.scheduleEnabled !== false;
  const canManage = on && state.can('ATTENDANCE_MANAGE');
  const totalsLive = useAttendanceTotalsDocs(db, state.classId, on);
  const officerLive = useAttendance(db, state.classId, canManage);
  const totalsDocs = totalsLive.data ?? [];
  const officerSheets = officerLive.data;
  const syncedDates = useRef('');

  // Self-heal legacy attendanceTotals docs (created before firstDateKey existed) when an attendance officer opens the class.
  useEffect(() => {
    if (!canManage || !officerLive.data || !totalsLive.data) return;
    const earliestByCourse = new Map<string, string>();
    for (const s of officerLive.data) {
      if (!s.dateKey) continue;
      const prev = earliestByCourse.get(s.courseId);
      if (!prev || s.dateKey < prev) earliestByCourse.set(s.courseId, s.dateKey);
    }
    const updates = totalsLive.data
      .map((t) => ({ courseId: t.id, current: t.firstDateKey, expected: t.taken > 0 ? earliestByCourse.get(t.id) ?? '' : '' }))
      .filter((u) => u.expected !== u.current)
      .map((u) => ({ courseId: u.courseId, firstDateKey: u.expected }));
    if (updates.length === 0) return;
    const key = `${state.classId}|${updates.map((u) => `${u.courseId}:${u.firstDateKey}`).sort().join('|')}`;
    if (syncedDates.current === key) return;
    syncedDates.current = key;
    void syncAttendanceFirstDates(db, state.classId, updates).catch(() => undefined);
  }, [canManage, state.classId, officerLive.data, totalsLive.data]);

  const todayKey = manilaDay(Date.now()).dateKey;
  const skippedWeeks = state.room?.skippedWeeks;
  const totalWeeks = state.room?.totalWeeks;
  return useMemo(() => {
    const firstDateKey = earliestAttendanceDate(totalsDocs, officerSheets);
    return classWeekInfo(firstDateKey, todayKey, skippedWeeks, totalWeeks);
  }, [totalsDocs, officerSheets, todayKey, skippedWeeks, totalWeeks]);
}

function weekRangeText(mondayKey: string, sundayKey: string): string {
  const fmt = (k: string) => new Date(`${k}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  if (mondayKey.slice(0, 7) === sundayKey.slice(0, 7)) {
    return `${fmt(mondayKey)} – ${Number(sundayKey.slice(8, 10))}`;
  }
  return `${fmt(mondayKey)} – ${fmt(sundayKey)}`;
}

/** Dialog showing the class's school week schedule; schedule officers can also set a semester length and skip break weeks. */
function SchoolWeeksDialog({
  state,
  firstDateKey,
  canManage,
  onClose,
}: {
  state: ClassState;
  firstDateKey: string;
  canManage: boolean;
  onClose: () => void;
}) {
  const run = useRun();
  const todayKey = manilaDay(Date.now()).dateKey;
  const initial = useMemo(() => normalizeSkippedWeeks(state.room?.skippedWeeks), [state.room?.skippedWeeks]);
  const initialTotal = normalizeTotalWeeks(state.room?.totalWeeks);
  const [draft, setDraft] = useState<string[]>(initial);
  const [totalInput, setTotalInput] = useState(initialTotal > 0 ? String(initialTotal) : '');
  const trimmedTotal = totalInput.trim();
  const parsedTotal = trimmedTotal === '' ? 0 : Number(trimmedTotal);
  const totalValid = trimmedTotal === '' || (Number.isInteger(parsedTotal) && parsedTotal >= 1 && parsedTotal <= 52);
  const draftTotal = totalValid ? normalizeTotalWeeks(parsedTotal) : initialTotal;
  const rows = useMemo(
    () => schoolWeekEntries(firstDateKey, todayKey, draft, 20, draftTotal),
    [firstDateKey, todayKey, draft, draftTotal],
  );
  const finalRow = useMemo(() => rows.find((r) => r.isFinal), [rows]);
  const skippedChanged = draft.join(',') !== initial.join(',');
  const totalChanged = totalValid && draftTotal !== initialTotal;
  const changed = skippedChanged || totalChanged;
  const toggle = (mon: string) =>
    setDraft((prev) => (prev.includes(mon) ? prev.filter((k) => k !== mon) : [...prev, mon].sort()));
  const save = () => {
    if (!totalValid) return;
    const parts: string[] = [];
    if (totalChanged) {
      parts.push(draftTotal > 0 ? `total set to ${draftTotal} week${draftTotal === 1 ? '' : 's'}` : 'total week limit removed');
    }
    if (skippedChanged) {
      const labels = draft.map((mon) => new Date(`${mon}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }));
      parts.push(draft.length === 0 ? 'cleared skipped weeks' : `${draft.length} skipped: ${labels.join(', ')}`);
    }
    const logText = `Updated school weeks (${parts.join('; ')})`;
    run(
      'School weeks saved.',
      () => saveSkippedWeeks(db, state.myUid, state.classId, draft, logText, totalChanged ? draftTotal : undefined),
      onClose,
    );
  };
  return (
    <Dialog
      title="School weeks"
      onClose={onClose}
      actions={
        canManage ? (
          <>
            <button type="button" className="btn text" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="btn solid" disabled={!changed || !totalValid || run.busy} onClick={save}>
              Save
            </button>
          </>
        ) : (
          <button type="button" className="btn text" onClick={onClose}>
            Close
          </button>
        )
      }
    >
      <div className="stack" style={{ gap: 10 }}>
        {canManage ? (
          <>
            <p className="small muted" style={{ margin: 0 }}>
              Set an optional semester length and skip break weeks (such as Christmas or semestral break) so they do not advance the week count.
            </p>
            <div className="sw-total-row">
              <div className="sw-total-copy grow">
                <label htmlFor="sw-total-weeks" className="semibold">
                  Total weeks
                </label>
                {!totalValid ? (
                  <span className="small sw-total-err">Enter 1 to 52, or leave blank.</span>
                ) : draftTotal > 0 && finalRow ? (
                  <span className="small muted">{`Ends ${weekRangeText(finalRow.mondayKey, finalRow.sundayKey)}`}</span>
                ) : (
                  <span className="small muted">Optional · Leave blank for no limit</span>
                )}
              </div>
              <div className="sw-total-ctrl">
                <input
                  id="sw-total-weeks"
                  type="number"
                  className="sw-total-input"
                  min={1}
                  max={52}
                  step={1}
                  inputMode="numeric"
                  placeholder="No limit"
                  value={totalInput}
                  onChange={(e) => setTotalInput(e.target.value)}
                />
                {trimmedTotal === '' ? (
                  <button type="button" className="btn small outline" onClick={() => setTotalInput('18')}>
                    18 wks
                  </button>
                ) : (
                  <button type="button" className="btn small text" onClick={() => setTotalInput('')}>
                    Clear
                  </button>
                )}
              </div>
            </div>
          </>
        ) : (
          <p className="small muted" style={{ margin: 0 }}>
            {initialTotal > 0 && finalRow
              ? `${initialTotal} school week${initialTotal === 1 ? '' : 's'} · Ends ${weekRangeText(finalRow.mondayKey, finalRow.sundayKey)}${initial.length > 0 ? ` · ${initial.length} break week${initial.length === 1 ? '' : 's'} skipped` : ''}.`
              : `Counted from the first attendance on ${niceDate(firstDateKey)}${initial.length > 0 ? ` · ${initial.length} break week${initial.length === 1 ? '' : 's'} skipped` : ''}.`}
          </p>
        )}
        <div className="scroll-list sw-list">
          {rows.map((r) => (
            <div
              key={r.mondayKey}
              className={'sw-row' + (r.skipped ? ' skipped' : '') + (r.isCurrent ? ' current' : '') + (r.isFinal ? ' final' : '')}
            >
              <div className="sw-label">
                {r.skipped ? <Badge tone="warning">Break</Badge> : <Badge tone="primary">{`Week ${r.week}`}</Badge>}
              </div>
              <div className="grow sw-dates">
                <span className="semibold">{weekRangeText(r.mondayKey, r.sundayKey)}</span>
                {(r.isCurrent || r.isFinal) && (
                  <span className="sw-meta small">
                    {r.isCurrent && <span className="muted">This week</span>}
                    {r.isCurrent && r.isFinal && <span className="muted"> · </span>}
                    {r.isFinal && <span className="sw-final-tag">Final week</span>}
                  </span>
                )}
              </div>
              {canManage && (
                <button
                  type="button"
                  className={'btn small ' + (r.skipped ? 'outline' : 'text')}
                  onClick={() => toggle(r.mondayKey)}
                >
                  {r.skipped ? 'Include' : 'Skip'}
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </Dialog>
  );
}

/** Compact "Week N" (or "Break") pill based on the class's first attendance taken. Everyone can tap it to view school weeks; schedule officers can edit them. */
export function ClassWeekBadge({ state }: { state: ClassState }) {
  const info = useClassWeek(state);
  const [open, setOpen] = useState(false);
  if (!info) return null;
  const canManage = state.can('SCHEDULE_MANAGE');
  if (info.ended && !canManage) return null;
  const label = info.ended
    ? 'Sem ended'
    : info.onBreak
      ? 'Break'
      : info.totalWeeks > 0
        ? `Week ${info.week} / ${info.totalWeeks}`
        : `Week ${info.week}`;
  const baseTip = info.ended
    ? `Past Week ${info.totalWeeks}`
    : info.onBreak
      ? 'Break week (skipped in school week count)'
      : `${info.totalWeeks > 0 ? `Week ${info.week} of ${info.totalWeeks} · ` : ''}Based on first attendance taken on ${niceDate(info.firstDateKey)}${info.skippedBefore > 0 ? ` (${info.skippedBefore} break week${info.skippedBefore === 1 ? '' : 's'} skipped)` : ''}`;
  const tip = canManage ? `${baseTip} · Tap to manage school weeks` : `${baseTip} · Tap to view school weeks`;
  const badge = (
    <Badge tone={info.ended ? 'neutral' : info.onBreak ? 'warning' : 'primary'} icon="schedule">
      {label}
    </Badge>
  );
  return (
    <>
      <button
        type="button"
        className="week-badge-btn"
        title={tip}
        aria-label={`${label}. ${tip}`}
        onClick={() => setOpen(true)}
      >
        {badge}
      </button>
      {open && <SchoolWeeksDialog state={state} firstDateKey={info.firstDateKey} canManage={canManage} onClose={() => setOpen(false)} />}
    </>
  );
}

/** The weekly timetable, in the Schedule tab. Officers with the schedule permission edit it and mark "no classes". */
export function TimetableCard({ state }: { state: ClassState }) {
  const manage = state.can('SCHEDULE_MANAGE');
  const everyMeeting = useLiveMeetings(state);
  // Students see only the meetings of courses they take. Officers who run the timetable or attendance see all.
  const seesAll = manage || state.can('ATTENDANCE_MANAGE');
  const meetings = seesAll ? everyMeeting : everyMeeting.filter((m) => state.takes(m.courseId));
  const marks = useNoClass(db, state.classId, true).data ?? [];
  const run = useRun();
  const [editing, setEditing] = useState<Meeting | null>(null);
  const [marking, setMarking] = useState(false);
  const [taking, setTaking] = useState(false);
  const [fullWeek, setFullWeek] = useState(() => (typeof window !== 'undefined' ? window.matchMedia('(min-width: 900px)').matches : false));
  const [moreDays, setMoreDays] = useState(false);
  const [showPastOneTime, setShowPastOneTime] = useState(false);
  const [viewing, setViewing] = useState<{ meeting: Meeting; cancelled: NoClassMark | null } | null>(null);
  const courseName = (id: string) => state.courses.find((c) => c.id === id)?.name ?? 'Course';
  const meetingTitle = (m: Meeting) =>
    m.courseId ? (m.title?.trim() ? `${courseName(m.courseId)} · ${m.title.trim()}` : courseName(m.courseId)) : m.title?.trim() || 'One-time meeting';
  const courseColor = (id: string) => courseColorOf(state.courses.find((c) => c.id === id));
  const recurringMeetings = meetings.filter((m) => !isOneTimeMeeting(m));
  const now = useClockTick();
  const todayKey = manilaDay(now).dateKey;
  // Officers who take attendance see on today's meetings whether it was taken.
  const attends = state.can('ATTENDANCE_MANAGE');
  const sheets = useAttendance(db, state.classId, attends).data;
  const attendanceBadge = (m: Meeting, phase: MeetingPhase, isToday: boolean, cancelled: boolean) => {
    if (!attends || !isToday || cancelled || !sheets || !meetingTracksAttendance(m)) return null;
    if (sheets.some((x) => x.id === sheetId(todayKey, m.id))) return <Badge tone="success" icon="check">Attendance taken</Badge>;
    return phase === 'LATER' ? null : <Badge tone="neutral">Attendance not taken</Badge>;
  };
  // Folded, the card shows only today and tomorrow, so the deadlines below stay within reach.
  // "Show more" lists the next seven days, each with its date.
  const soon: [string, number][] = Array.from({ length: moreDays ? 7 : 2 }, (_, i) => {
    const millis = now + i * DAY_MS;
    const label = i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : null;
    return [label ? `${label} · ${DAYS[manilaDay(millis).dayOfWeek]}` : niceDate(manilaDay(millis).dateKey), millis];
  });
  const lastSoonKey = manilaDay(soon[soon.length - 1][1]).dateKey;
  const laterOneTime = meetings
    .filter((m) => isOneTimeMeeting(m) && (m.dateKey ?? '') > lastSoonKey)
    .sort((a, b) => (a.dateKey! < b.dateKey! ? -1 : a.dateKey! > b.dateKey! ? 1 : a.startMinutes - b.startMinutes));
  const pastOneTime = meetings
    .filter((m) => isOneTimeMeeting(m) && (m.dateKey ?? '') < todayKey)
    .sort((a, b) => (b.dateKey! < a.dateKey! ? -1 : b.dateKey! > a.dateKey! ? 1 : b.startMinutes - a.startMinutes));
  const coming = marks
    .filter((k) => k.dateKey >= todayKey && (seesAll || !k.courseId || state.takes(k.courseId)))
    .sort((a, b) => (a.dateKey < b.dateKey ? -1 : 1));
  // Marks on the same day with the same officer and reason show together; different days stay separate.
  // For students (regular or irregular), hide any entry that affects 0 of their taken classes.
  const comingGroups = groupNoClass(coming).filter(
    (group) =>
      seesAll ||
      group.some((k) =>
        meetings.some((m) => meetingOccursOn(m, k.dateKey, weekdayOf(k.dateKey)) && (!k.courseId || (!!m.courseId && k.courseId === m.courseId))),
      ),
  );
  const [removing, setRemoving] = useState<NoClassMark[] | null>(null);
  const { actions } = useClass();
  const [saving, setSaving] = useState(false);
  const [choosingPng, setChoosingPng] = useState(false);
  const [ttParams] = useSearchParams();
  const focusDayParam = ttParams.get('day') ?? '';
  const currentMonday = mondayKey(todayKey) ?? todayKey;
  const [gridWeekMonday, setGridWeekMonday] = useState<string>(() =>
    /^\d{4}-\d{2}-\d{2}$/.test(focusDayParam) ? mondayKey(focusDayParam) ?? currentMonday : currentMonday,
  );
  useEffect(() => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(focusDayParam)) {
      const targetMon = mondayKey(focusDayParam);
      if (targetMon) setGridWeekMonday(targetMon);
    }
  }, [focusDayParam]);
  const [pngWeekMonday, setPngWeekMonday] = useState<string>(() => defaultPngWeekMonday(todayKey));
  const classWeek = useClassWeek(state);
  const gridWeek = useMemo(
    () => buildThisWeekSchedule(gridWeekMonday, meetings, marks, state.room?.skippedWeeks),
    [gridWeekMonday, meetings, marks, state.room?.skippedWeeks],
  );
  const gridClassWeek = useMemo(
    () => (classWeek ? classWeekInfo(classWeek.firstDateKey, gridWeekMonday, state.room?.skippedWeeks, state.room?.totalWeeks) : null),
    [classWeek, gridWeekMonday, state.room?.skippedWeeks, state.room?.totalWeeks],
  );
  const gridWeekHeading = gridClassWeek?.onBreak
    ? `Break week · ${gridWeek.rangeLabel}`
    : gridClassWeek?.week
      ? `Week ${gridClassWeek.week} · ${gridWeek.rangeLabel}`
      : gridWeek.rangeLabel;
  const gridWeekRel =
    gridWeekMonday === currentMonday
      ? 'This week'
      : gridWeekMonday === addDaysKey(currentMonday, 7)
        ? 'Next week'
        : gridWeekMonday === addDaysKey(currentMonday, -7)
          ? 'Last week'
          : '';
  const gridWeekSub = gridWeekRel;
  const pickedWeek = useMemo(
    () => buildThisWeekSchedule(pngWeekMonday, meetings, marks, state.room?.skippedWeeks),
    [pngWeekMonday, meetings, marks, state.room?.skippedWeeks],
  );
  const everyPickedWeekCount = useMemo(
    () => buildThisWeekSchedule(pngWeekMonday, everyMeeting, marks, state.room?.skippedWeeks).meetings.length,
    [pngWeekMonday, everyMeeting, marks, state.room?.skippedWeeks],
  );
  const pickedClassWeek = useMemo(
    () => (classWeek ? classWeekInfo(classWeek.firstDateKey, pngWeekMonday, state.room?.skippedWeeks, state.room?.totalWeeks) : null),
    [classWeek, pngWeekMonday, state.room?.skippedWeeks, state.room?.totalWeeks],
  );
  const pickedWeekHeading = pickedClassWeek?.onBreak
    ? `Break week · ${pickedWeek.rangeLabel}`
    : pickedClassWeek?.week
      ? `Week ${pickedClassWeek.week} · ${pickedWeek.rangeLabel}`
      : pickedWeek.rangeLabel;
  const pickedWeekRel =
    pngWeekMonday === currentMonday
      ? 'This week'
      : pngWeekMonday === addDaysKey(currentMonday, 7)
        ? 'Next week'
        : pngWeekMonday === addDaysKey(currentMonday, -7)
          ? 'Last week'
          : 'Specific week';
  const pickedWeekSummary = (() => {
    if (pickedWeek.meetings.length === 0) return 'No meetings scheduled for this week.';
    const parts: string[] = [];
    if (pickedWeek.oneTimeCount > 0) parts.push(`${pickedWeek.oneTimeCount} one-time meeting${pickedWeek.oneTimeCount === 1 ? '' : 's'}`);
    if (pickedWeek.cancelledCount > 0) parts.push(`${pickedWeek.cancelledCount} no-classes block${pickedWeek.cancelledCount === 1 ? '' : 's'}`);
    return parts.length > 0
      ? `Includes ${parts.join(' and ')}.`
      : 'Includes dates and any one-time or no-classes changes for this week.';
  })();

  // Anyone can save either the evergreen weekly schedule or any specific week (with one-time and no-classes blocks).
  const saveImage = async (mode: 'weekly' | 'week') => {
    setSaving(true);
    try {
      const className = state.room?.name ?? 'Class';
      const accentColor = hexColor(myAccent(state.classId) ?? state.room?.accentColor);
      if (mode === 'weekly') {
        const blob = await weekImage({
          title: className,
          subtitle: recurringMeetings.length === everyMeeting.filter((m) => !isOneTimeMeeting(m)).length ? 'Weekly schedule' : 'Weekly schedule · My courses',
          meetings: recurringMeetings,
          course: (id) => state.courses.find((c) => c.id === id),
          accentColor,
        });
        await saveFile(`${className} weekly schedule.png`, blob, actions.showNotice);
      } else {
        const filteredSuffix = pickedWeek.meetings.length < everyPickedWeekCount ? ' · My courses' : '';
        const blob = await weekImage({
          title: className,
          subtitle: `${pickedWeekHeading}${filteredSuffix}`,
          meetings: pickedWeek.meetings,
          dayDates: pickedWeek.dayDates,
          course: (id) => state.courses.find((c) => c.id === id),
          accentColor,
        });
        await saveFile(`${className} ${pickedWeek.fileTag}.png`, blob, actions.showNotice);
      }
      setChoosingPng(false);
    } catch (e) {
      actions.showNotice(friendlyMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="stack tt-section" style={{ gap: 14 }}>
      {(manage || state.can('ATTENDANCE_MANAGE') || meetings.length > 0) && (
        <div className="tt-toolbar">
          <div className="ch-row ch-wrap ch-gap-2" style={{ alignItems: 'center' }}>
            {meetings.length > 0 && (
              <div className="ch-segmented tt-view-toggle" role="tablist" aria-label="Timetable view">
                <button
                  type="button"
                  role="tab"
                  aria-selected={fullWeek}
                  className={fullWeek ? 'ch-selected' : ''}
                  onClick={() => (setFullWeek(true), setMoreDays(false))}
                >
                  Week grid
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={!fullWeek}
                  className={!fullWeek ? 'ch-selected' : ''}
                  onClick={() => setFullWeek(false)}
                >
                  List
                </button>
              </div>
            )}
            {!fullWeek && <ClassWeekBadge state={state} />}
          </div>
          <div className="ch-row ch-wrap ch-gap-2 tt-toolbar-actions">
            {state.can('ATTENDANCE_MANAGE') && meetings.some(meetingTracksAttendance) && (
              <Button size="small" icon="check" onClick={() => setTaking(true)}>
                Take attendance
              </Button>
            )}
            {manage && (
              <Button
                size="small"
                variant="outline"
                icon="plus"
                onClick={() =>
                  setEditing(
                    state.courses.length > 0
                      ? newMeeting({ courseId: state.courses[0].id })
                      : newMeeting({ courseId: '', dateKey: todayKey, takeAttendance: true }),
                  )
                }
              >
                Add meeting
              </Button>
            )}
            {manage && meetings.length > 0 && (
              <Button size="small" variant="outline" icon="ban" onClick={() => setMarking(true)}>
                No classes
              </Button>
            )}
            {fullWeek && meetings.length > 0 && (
              <Button
                size="small"
                variant="outline"
                icon="download"
                disabled={saving}
                onClick={() => {
                  setPngWeekMonday(gridWeekMonday === currentMonday ? defaultPngWeekMonday(todayKey) : gridWeekMonday);
                  setChoosingPng(true);
                }}
              >
                Save PNG
              </Button>
            )}
          </div>
        </div>
      )}
      {meetings.length === 0 ? (
        <Notice tone="info">
          {manage
            ? state.courses.length === 0
              ? 'Add courses first (Home, Manage, Courses), then add their weekly meetings here.'
              : 'No meetings yet. Add the weekly class meetings of each course.'
            : 'The officers have not added the timetable yet.'}
        </Notice>
      ) : (
        <Card flush>
          {!fullWeek &&
            (() => {
              // Find the single spotlight class across the visible days: ongoing ("Now") first, else first upcoming ("Next").
              const soonDays = soon.map(([label, millis]) => ({
                label,
                millis,
                dateKey: manilaDay(millis).dateKey,
                list: meetingsOn(meetings, marks, millis, state.room?.skippedWeeks),
              }));
              let spotlightKey: string | null = null;
              let spotlightKind: 'now' | 'next' | null = null;
              const findSpotlight = (onlyMine: boolean) => {
                for (const d of soonDays) {
                  for (const { meeting: m, cancelled } of d.list) {
                    if (cancelled) continue;
                    if (onlyMine && !state.takes(m.courseId)) continue;
                    const ph = meetingPhase(m.startMinutes, m.endMinutes, d.millis, now);
                    if (ph === 'NOW') {
                      spotlightKey = `${d.dateKey}:${m.id}`;
                      spotlightKind = 'now';
                      return true;
                    }
                  }
                }
                for (const d of soonDays) {
                  for (const { meeting: m, cancelled } of d.list) {
                    if (cancelled) continue;
                    if (onlyMine && !state.takes(m.courseId)) continue;
                    const ph = meetingPhase(m.startMinutes, m.endMinutes, d.millis, now);
                    if (ph === 'LATER') {
                      spotlightKey = `${d.dateKey}:${m.id}`;
                      spotlightKind = 'next';
                      return true;
                    }
                  }
                }
                return false;
              };
              if (!findSpotlight(true)) findSpotlight(false);

              return soonDays.map(({ label, millis, dateKey, list }) => (
                <div key={label} className="tt-day-group">
                  <div className="tt-day-head">{label}</div>
                  {list.length === 0 && <div className="tt-list-empty">No classes</div>}
                  {list.map(({ meeting: m, cancelled }) => {
                    const phase = meetingPhase(m.startMinutes, m.endMinutes, millis, now);
                    const ended = !cancelled && phase === 'ENDED';
                    const live = !cancelled && phase === 'NOW';
                    const isSpotlight = spotlightKey === `${dateKey}:${m.id}`;
                    const isNext = isSpotlight && spotlightKind === 'next';
                    const color = courseColor(m.courseId);
                    const taken = attendanceBadge(m, phase, dateKey === todayKey, !!cancelled);
                    const meta = [
                      `${clockText(m.startMinutes)} to ${clockText(m.endMinutes)}`,
                      m.room,
                      m.instructor,
                      isOneTimeMeeting(m) ? 'One-time' : '',
                      !state.takes(m.courseId) ? 'Not your course' : '',
                    ]
                      .filter(Boolean)
                      .join(' · ');
                    const rowCls = 'tt-list-row' + (manage ? ' clickable' : '') + (isSpotlight ? ' is-spotlight' : '');
                    const rowBody = (
                      <>
                        <span className="tt-list-main">
                          <span className="tt-list-title-row">
                            {color && <span className="home-course-sq" style={{ background: color }} aria-hidden />}
                            <span className={'tt-list-title' + (cancelled ? ' struck muted' : ended ? ' muted' : '')}>
                              {meetingTitle(m)}
                            </span>
                          </span>
                          <span className="tt-list-meta">{meta}</span>
                          {cancelled && cancelled.reason.trim() && (
                            <span className="tt-list-cancel-note">{cancelled.reason.trim()}</span>
                          )}
                        </span>
                        <span className="tt-list-status">
                          {cancelled ? (
                            <span className="tt-status-danger">No classes</span>
                          ) : live ? (
                            <span className="tt-status-pill">Now</span>
                          ) : isNext ? (
                            <span className="tt-status-pill">Next</span>
                          ) : ended ? (
                            <span className="tt-status-muted">Ended</span>
                          ) : null}
                          {taken && <span className="tt-status-att">✓ Attendance</span>}
                        </span>
                        {manage && <span className="home-news-chev" aria-hidden>›</span>}
                      </>
                    );
                    return (
                      <div key={m.id} data-focus-id={`meeting:${m.id}`}>
                        {manage ? (
                          <button type="button" className={rowCls} onClick={() => setEditing(m)}>
                            {rowBody}
                          </button>
                        ) : (
                          <div className={rowCls}>{rowBody}</div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ));
            })()}
          {!fullWeek && laterOneTime.length > 0 && (
            <div className="tt-day-group">
              <div className="tt-day-head">Upcoming one-time meetings</div>
              {laterOneTime.map((m) => {
                const cancelled = meetingCancelledBy(m, m.dateKey ?? '', marks, state.room?.skippedWeeks);
                const color = courseColor(m.courseId);
                const meta = [
                  niceDate(m.dateKey!),
                  `${clockText(m.startMinutes)} to ${clockText(m.endMinutes)}`,
                  m.room,
                  m.instructor,
                  !state.takes(m.courseId) ? 'Not your course' : '',
                ]
                  .filter(Boolean)
                  .join(' · ');
                const rowBody = (
                  <>
                    <span className="tt-list-main">
                      <span className="tt-list-title-row">
                        {color && <span className="home-course-sq" style={{ background: color }} aria-hidden />}
                        <span className={'tt-list-title' + (cancelled ? ' struck muted' : '')}>
                          {meetingTitle(m)}
                        </span>
                      </span>
                      <span className="tt-list-meta">{meta}</span>
                      {cancelled && cancelled.reason.trim() && (
                        <span className="tt-list-cancel-note">{cancelled.reason.trim()}</span>
                      )}
                    </span>
                    {cancelled && (
                      <span className="tt-list-status">
                        <span className="tt-status-danger">No classes</span>
                      </span>
                    )}
                    {manage && <span className="home-news-chev" aria-hidden>›</span>}
                  </>
                );
                return (
                  <div key={m.id} data-focus-id={`meeting:${m.id}`}>
                    {manage ? (
                      <button type="button" className="tt-list-row clickable" onClick={() => setEditing(m)}>
                        {rowBody}
                      </button>
                    ) : (
                      <div className="tt-list-row">{rowBody}</div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {fullWeek && (
            <>
              <div className="tt-week-bar">
                <button
                  type="button"
                  className="save-png-step-btn"
                  aria-label="Previous week"
                  title="Previous week"
                  onClick={() => setGridWeekMonday((cur) => addDaysKey(cur, -7) ?? cur)}
                >
                  ‹
                </button>
                <div className="tt-week-bar-center">
                  <span className="tt-week-bar-title">{gridWeekHeading}</span>
                  {(gridWeekSub || gridWeekMonday !== currentMonday) && (
                    <div className="tt-week-bar-meta">
                      {gridWeekSub && <span className="tt-week-bar-sub">{gridWeekSub}</span>}
                      {gridWeekMonday !== currentMonday && (
                        <button
                          type="button"
                          className="tt-week-jump"
                          onClick={() => setGridWeekMonday(currentMonday)}
                        >
                          Back to this week
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  className="save-png-step-btn"
                  aria-label="Next week"
                  title="Next week"
                  onClick={() => setGridWeekMonday((cur) => addDaysKey(cur, 7) ?? cur)}
                >
                  ›
                </button>
              </div>
              <WeekGrid
                state={state}
                meetings={meetings}
                marks={marks}
                weekMonday={gridWeekMonday}
                todayKey={todayKey}
                onOpen={(meeting, cancelled) => setViewing({ meeting, cancelled })}
              />
            </>
          )}
          {!fullWeek && (
            <div className="ch-row ch-wrap" style={{ padding: '4px 12px 0' }}>
              <Button size="small" variant="text" icon={moreDays ? 'up' : 'down'} onClick={() => setMoreDays(!moreDays)}>
                {moreDays ? 'Show less' : 'Show more'}
              </Button>
            </div>
          )}
        </Card>
      )}
      {comingGroups.length > 0 && (() => {
        // Group entries that share the same date (or date range) under one date tile so a day never repeats.
        const blocks: {
          key: string;
          firstDate: string;
          lastDate: string;
          entries: {
            group: NoClassMark[];
            wholeDay: boolean;
            affectedCount: number;
            courses: { id: string; title: string; color?: string }[];
            reason: string;
          }[];
        }[] = [];
        for (const group of comingGroups) {
          const dates = [...new Set(group.map((k) => k.dateKey))].sort();
          const firstDate = dates[0];
          const lastDate = dates[dates.length - 1];
          const key = `${firstDate}|${lastDate}`;
          const affected = group.flatMap((k) =>
            meetings.filter(
              (m) =>
                !isOneTimeMeeting(m) &&
                meetingOccursOn(m, k.dateKey, weekdayOf(k.dateKey)) &&
                (!k.courseId || (!!m.courseId && k.courseId === m.courseId)),
            ),
          );
          const wholeDay = group.every((k) => !k.courseId);
          const courseMap = new Map<string, { id: string; title: string; color?: string }>();
          for (const m of affected) {
            const title = meetingTitle(m);
            const cid = m.courseId || title;
            if (!courseMap.has(cid)) {
              courseMap.set(cid, { id: cid, title, color: courseColor(m.courseId) || 'var(--class-accent, var(--accent))' });
            }
          }
          const entry = {
            group,
            wholeDay,
            affectedCount: affected.length,
            courses: Array.from(courseMap.values()),
            reason: group[0].reason.trim(),
          };
          const existing = blocks.find((b) => b.key === key);
          if (existing) existing.entries.push(entry);
          else blocks.push({ key, firstDate, lastDate, entries: [entry] });
        }
        return (
          <Card flush className="tt-nc-card">
            <div className="tt-day-head">No classes</div>
            {blocks.flatMap((block) => {
              const dateText =
                block.firstDate === block.lastDate
                  ? niceDate(block.firstDate)
                  : `${niceDate(block.firstDate)} to ${niceDate(block.lastDate)}`;
              return block.entries.map((entry) => {
                const reasonText = entry.reason || 'Cancelled';
                return (
                  <div key={entry.group[0].id} className="tt-nc-row">
                    <div className="tt-nc-main">
                      {entry.wholeDay ? (
                        <div className="tt-nc-title tt-status-danger">
                          Whole day{entry.affectedCount > 0 ? ` (${entry.affectedCount} class${entry.affectedCount === 1 ? '' : 'es'})` : ''}
                        </div>
                      ) : entry.courses.length === 1 ? (
                        <div className="tt-nc-title-row">
                          <span className="home-course-sq" style={{ background: entry.courses[0].color }} aria-hidden />
                          <span className="tt-nc-title">{entry.courses[0].title}</span>
                        </div>
                      ) : entry.courses.length > 1 ? (
                        <div className="tt-nc-multi">
                          {entry.courses.map((c) => (
                            <span key={c.id} className="tt-nc-title-row">
                              <span className="home-course-sq" style={{ background: c.color }} aria-hidden />
                              <span className="tt-nc-title">{c.title}</span>
                            </span>
                          ))}
                        </div>
                      ) : (
                        <div className="tt-nc-title">{reasonText}</div>
                      )}
                      <div className="tt-list-meta">
                        {[dateText, entry.courses.length > 0 || entry.wholeDay ? reasonText : ''].filter(Boolean).join(' · ')}
                      </div>
                    </div>
                    {manage && (
                      <button type="button" className="tt-nc-remove" onClick={() => setRemoving(entry.group)}>
                        Remove
                      </button>
                    )}
                  </div>
                );
              });
            })}
          </Card>
        );
      })()}
      {pastOneTime.length > 0 && (
        <div className="stack" style={{ gap: 8 }}>
          <div>
            <Button
              size="small"
              variant="text"
              icon={showPastOneTime ? 'up' : 'down'}
              onClick={() => setShowPastOneTime((v) => !v)}
            >
              {`${showPastOneTime ? 'Hide' : 'Show'} past one-time meetings (${pastOneTime.length})`}
            </Button>
          </div>
          {showPastOneTime && (
            <Card flush>
              <div className="tt-day-head">Past one-time meetings</div>
              {pastOneTime.map((m) => {
                const color = courseColor(m.courseId);
                const meta = [
                  niceDate(m.dateKey!),
                  `${clockText(m.startMinutes)} to ${clockText(m.endMinutes)}`,
                  m.room,
                  !meetingTracksAttendance(m) ? 'Attendance off' : '',
                  !state.takes(m.courseId) ? 'Not your course' : '',
                ]
                  .filter(Boolean)
                  .join(' · ');
                const rowBody = (
                  <>
                    <span className="tt-list-main">
                      <span className="tt-list-title-row">
                        {color && <span className="home-course-sq" style={{ background: color }} aria-hidden />}
                        <span className="tt-list-title">{meetingTitle(m)}</span>
                      </span>
                      <span className="tt-list-meta">{meta}</span>
                    </span>
                    {manage && <span className="home-news-chev" aria-hidden>›</span>}
                  </>
                );
                return (
                  <div key={m.id} data-focus-id={`meeting:${m.id}`}>
                    {manage ? (
                      <button type="button" className="tt-list-row clickable" onClick={() => setEditing(m)}>
                        {rowBody}
                      </button>
                    ) : (
                      <div className="tt-list-row">{rowBody}</div>
                    )}
                  </div>
                );
              })}
            </Card>
          )}
        </div>
      )}
      {removing && (
        <ConfirmDialog
          title="Classes are back on?"
          text={`${(() => {
            const dates = [...new Set(removing.map((k) => k.dateKey))];
            return dates.length === 1 ? niceDate(dates[0]) : `${niceDate(dates[0])} to ${niceDate(dates[dates.length - 1])}`;
          })()} will show the classes again in everyone's timetable. No notification is sent.`}
          confirm="Remove"
          danger
          onClose={() => setRemoving(null)}
          onConfirm={() =>
            run(
              'Classes are back on.',
              () =>
                removeNoClasses(db, state.classId, removing.map((k) => k.id), {
                  actorUid: state.myUid, kind: 'NO_CLASS_REMOVED', text: `Restored classes: ${noClassText(removing, courseName)}`,
                }),
              () => setRemoving(null),
            )
          }
        />
      )}
      {taking && <AttendanceDialog state={state} meetings={meetings} onClose={() => setTaking(false)} />}
      {editing && <MeetingDialog state={state} meeting={editing} meetings={everyMeeting} noClass={marks} onClose={() => setEditing(null)} />}
      {viewing && (
        <MeetingDetailsDialog
          state={state}
          meeting={viewing.meeting}
          cancelled={viewing.cancelled}
          canEdit={manage}
          onEdit={() => {
            const target = viewing.meeting;
            setViewing(null);
            setEditing(target);
          }}
          onClose={() => setViewing(null)}
        />
      )}
      {marking && <NoClassDialog state={state} meetings={meetings} onClose={() => setMarking(false)} />}
      {choosingPng && (
        <Dialog
          title="Save timetable as PNG"
          onClose={() => !saving && setChoosingPng(false)}
          actions={
            <button type="button" className="btn text" disabled={saving} onClick={() => setChoosingPng(false)}>
              Cancel
            </button>
          }
        >
          <div className="stack" style={{ gap: 10 }}>
            <button
              type="button"
              className="save-png-option"
              disabled={saving || recurringMeetings.length === 0}
              onClick={() => saveImage('weekly')}
            >
              <TypeIcon icon="schedule" tone="primary" />
              <span className="grow">
                <span className="semibold" style={{ display: 'block' }}>Weekly schedule</span>
                <span className="small muted" style={{ display: 'block', marginTop: 2 }}>
                  {recurringMeetings.length === 0
                    ? 'No recurring weekly meetings yet.'
                    : 'Regular recurring classes for the semester.'}
                </span>
              </span>
              <Icon name="chev" size={16} className="muted" />
            </button>
            <div className="save-png-week-card">
              <div className="save-png-week-top">
                <TypeIcon icon="clock" tone="warning" />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="tiny semibold muted" style={{ textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    {pickedWeekRel}
                  </div>
                  <div className="semibold" style={{ marginTop: 1 }}>{pickedWeekHeading}</div>
                </div>
                <div className="save-png-stepper">
                  <button
                    type="button"
                    className="save-png-step-btn"
                    aria-label="Previous week"
                    title="Previous week"
                    disabled={saving}
                    onClick={() => setPngWeekMonday((cur) => addDaysKey(cur, -7) ?? cur)}
                  >
                    ‹
                  </button>
                  <button
                    type="button"
                    className="save-png-step-btn"
                    aria-label="Next week"
                    title="Next week"
                    disabled={saving}
                    onClick={() => setPngWeekMonday((cur) => addDaysKey(cur, 7) ?? cur)}
                  >
                    ›
                  </button>
                </div>
              </div>
              <p className="small muted" style={{ margin: 0 }}>{pickedWeekSummary}</p>
              <button
                type="button"
                className="btn solid small block"
                disabled={saving || pickedWeek.meetings.length === 0}
                onClick={() => saveImage('week')}
              >
                {saving ? 'Saving...' : `Download ${pickedWeek.rangeLabel} PNG`}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function durationText(startMinutes: number, endMinutes: number): string {
  const total = Math.max(0, endMinutes - startMinutes);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h} hr${h === 1 ? '' : 's'}`;
  return `${h} hr${h === 1 ? '' : 's'} ${m} min`;
}

function MeetingDetailsDialog({
  state,
  meeting,
  cancelled,
  canEdit,
  onEdit,
  onClose,
}: {
  state: ClassState;
  meeting: Meeting;
  cancelled: NoClassMark | null;
  canEdit: boolean;
  onEdit: () => void;
  onClose: () => void;
}) {
  const oneTime = isOneTimeMeeting(meeting);
  const courseDoc = state.courses.find((c) => c.id === meeting.courseId);
  const accent = courseDoc?.color || 'var(--primary)';
  const title = courseDoc ? courseDoc.name : meeting.title?.trim() || 'One-time meeting';
  const customLabel = courseDoc && oneTime ? meeting.title?.trim() || '' : '';
  const onBreakDate = oneTime && !!meeting.dateKey && isSkippedWeekDate(meeting.dateKey, state.room?.skippedWeeks);
  const dur = durationText(meeting.startMinutes, meeting.endMinutes);
  return (
    <Dialog
      title={title}
      onClose={onClose}
      actions={
        <>
          {canEdit && (
            <button type="button" className="btn text" style={{ marginRight: 'auto' }} onClick={onEdit}>
              Edit
            </button>
          )}
          <button type="button" className="btn text" onClick={onClose}>
            Close
          </button>
        </>
      }
    >
      <div className="stack" style={{ gap: 12 }}>
        <div className="mtg-badges">
          <Badge tone={oneTime ? 'warning' : 'primary'} icon="schedule">
            {oneTime ? 'One-time' : 'Weekly'}
          </Badge>
          {customLabel && (
            <span className="mtg-label-pill" style={{ '--mtg-color': accent } as CSSProperties}>
              {customLabel}
            </span>
          )}
          {onBreakDate && <Badge tone="warning">During break</Badge>}
          {!state.takes(meeting.courseId) && <Badge tone="neutral">Not your course</Badge>}
        </div>

        <div className="mtg-detail-card" style={{ '--mtg-color': accent } as CSSProperties}>
          <div className="mtg-detail-row">
            <span className="mtg-detail-ico">
              <Icon name="schedule" size={16} />
            </span>
            <span className="mtg-detail-body">
              <span className="small muted">{oneTime ? 'Date' : 'Schedule'}</span>
              <span className="semibold">
                {oneTime && meeting.dateKey ? niceDate(meeting.dateKey) : `Every ${DAYS[meeting.dayOfWeek]}`}
              </span>
            </span>
          </div>

          <div className="mtg-detail-row">
            <span className="mtg-detail-ico">
              <Icon name="clock" size={16} />
            </span>
            <span className="mtg-detail-body">
              <span className="small muted">Time</span>
              <span className="mtg-time-line">
                <span className="semibold">{`${clockText(meeting.startMinutes)} – ${clockText(meeting.endMinutes)}`}</span>
                {dur && <span className="mtg-detail-dur">{dur}</span>}
              </span>
            </span>
          </div>

          {meeting.room.trim() && (
            <div className="mtg-detail-row">
              <span className="mtg-detail-ico">
                <Icon name="pin" size={16} />
              </span>
              <span className="mtg-detail-body">
                <span className="small muted">Room</span>
                <span className="semibold">{meeting.room.trim()}</span>
              </span>
            </div>
          )}

          {meeting.instructor.trim() && (
            <div className="mtg-detail-row">
              <span className="mtg-detail-ico">
                <Icon name="user" size={16} />
              </span>
              <span className="mtg-detail-body">
                <span className="small muted">Instructor</span>
                <span className="semibold">{meeting.instructor.trim()}</span>
              </span>
            </div>
          )}

          {oneTime && (
            <div className="mtg-detail-row">
              <span className="mtg-detail-ico">
                <Icon name="check" size={16} />
              </span>
              <span className="mtg-detail-body">
                <span className="small muted">Attendance</span>
                <span className="semibold">
                  {meetingTracksAttendance(meeting)
                    ? meeting.courseId
                      ? 'Included in course attendance'
                      : 'Separate event attendance sheet'
                    : 'Not tracked'}
                </span>
              </span>
            </div>
          )}
        </div>

        {meeting.note.trim() && (
          <div className="sched-note-box">
            <div className="small bold sched-note-head">
              <Icon name="list" size={14} />
              <span>NOTE</span>
            </div>
            <div className="sched-note-body">
              <LinkifiedText text={meeting.note.trim()} />
            </div>
          </div>
        )}

        {cancelled && (
          <Notice tone={cancelled.id === 'break' ? 'warning' : 'danger'}>
            {cancelled.id === 'break'
              ? `Break week: regular classes are off on ${niceDate(cancelled.dateKey)}.`
              : `No classes on ${niceDate(cancelled.dateKey)}${cancelled.reason ? `: ${cancelled.reason}` : ''}.`}
          </Notice>
        )}
      </div>
    </Dialog>
  );
}

function MeetingDialog({ state, meeting, meetings, noClass, onClose }: { state: ClassState; meeting: Meeting; meetings: Meeting[]; noClass: NoClassMark[]; onClose: () => void }) {
  const run = useRun();
  const todayKey = manilaDay(Date.now()).dateKey;
  const isEditing = !!meeting.id;
  const canManageAttendance = state.can('ATTENDANCE_MANAGE');
  const existingSheets = useAttendance(db, state.classId, isEditing && isOneTimeMeeting(meeting) && canManageAttendance).data ?? [];
  const existingSheet =
    isEditing && isOneTimeMeeting(meeting) && meeting.dateKey
      ? existingSheets.find((s) => s.id === sheetId(meeting.dateKey!, meeting.id))
      : undefined;
  // A course usually has one professor: the name already saved on another meeting of the course is filled in.
  const knownInstructor = (courseId: string) =>
    courseId ? meetings.find((x) => x.courseId === courseId && x.id !== meeting.id && x.instructor)?.instructor ?? '' : '';
  const [oneTime, setOneTime] = useState(() => (isEditing ? isOneTimeMeeting(meeting) : isOneTimeMeeting(meeting) || state.courses.length === 0));
  const [m, setM] = useState(() => ({
    ...meeting,
    instructor: meeting.id ? meeting.instructor : knownInstructor(meeting.courseId),
    dateKey: meeting.dateKey || todayKey,
    title: meeting.title ?? '',
    takeAttendance: meeting.takeAttendance !== false,
  }));
  const [notifyStudents, setNotifyStudents] = useState(!meeting.id);
  const [confirmWeekly, setConfirmWeekly] = useState(false);
  const [confirmBreak, setConfirmBreak] = useState(false);
  // Once the officer types a name, changing the course leaves it alone.
  const [typedInstructor, setTypedInstructor] = useState(false);
  const pickCourse = (courseId: string) => {
    if (typedInstructor) return setM({ ...m, courseId });
    const saved = meeting.id && courseId === meeting.courseId ? meeting.instructor : '';
    setM({ ...m, courseId, instructor: courseId ? saved || knownInstructor(courseId) : '' });
  };
  const toggleOneTime = (on: boolean) => {
    setOneTime(on);
    if (!on && !m.courseId && state.courses.length > 0) {
      pickCourse(state.courses[0].id);
    }
  };
  const [confirmDelete, setConfirmDelete] = useState(false);
  const courseNameOf = (id: string) => state.courses.find((c) => c.id === id)?.name ?? 'Course';
  const labelOf = (x: Meeting, isOnce: boolean) => {
    const base = x.courseId ? courseNameOf(x.courseId) : x.title?.trim() || 'One-time meeting';
    return isOnce && x.courseId && x.title?.trim() ? `${base} (${x.title.trim()})` : base;
  };
  const valid = oneTime ? !!(m.dateKey && (m.courseId || m.title.trim())) : !!m.courseId;
  const onBreakDate = oneTime && isSkippedWeekDate(m.dateKey, state.room?.skippedWeeks);
  const overlaps = overlappingMeetings(
    { id: meeting.id, oneTime, dayOfWeek: m.dayOfWeek, dateKey: m.dateKey, startMinutes: m.startMinutes, endMinutes: m.endMinutes },
    meetings,
    noClass,
    state.room?.skippedWeeks,
  );
  const doSave = () => {
    const toSave: Meeting = oneTime
      ? { ...m, dateKey: m.dateKey, title: m.title, takeAttendance: m.takeAttendance }
      : { ...m, dateKey: '', title: '', takeAttendance: true };
    const notify =
      oneTime && !meeting.id && notifyStudents
        ? {
            actorUid: state.myUid,
            title: `One-time meeting: ${labelOf(toSave, true)}`,
            body: `${niceDate(toSave.dateKey!)} · ${clockText(toSave.startMinutes)} to ${clockText(toSave.endMinutes)}${toSave.room.trim() ? ` · ${toSave.room.trim()}` : ''}`,
          }
        : undefined;
    const willDropSheet = oneTime && isEditing && !m.takeAttendance && !!existingSheet;
    run(
      willDropSheet ? 'Meeting saved and attendance removed.' : 'Meeting saved.',
      async () => {
        await saveMeeting(
          db,
          state.classId,
          toSave,
          {
            actorUid: state.myUid,
            kind: meeting.id ? 'MEETING_EDITED' : 'MEETING_ADDED',
            text: formatMeetingLog(meeting.id ? 'edited' : 'added', meeting.id ? meeting : null, toSave, courseNameOf),
          },
          notify,
        );
        if (willDropSheet && existingSheet) {
          const remainingDates = existingSheets
            .filter((s) => s.courseId === existingSheet.courseId && s.id !== existingSheet.id)
            .map((s) => s.dateKey)
            .sort();
          const takerName = state.members.find((x) => x.id === existingSheet.takenByUid)?.name ?? 'a former member';
          await removeAttendance(
            db,
            state.classId,
            existingSheet,
            {
              actorUid: state.myUid,
              kind: 'ATTENDANCE_REMOVED',
              text: `Removed attendance: ${labelOf(toSave, true)} · ${niceDate(existingSheet.dateKey)}, ${clockText(toSave.startMinutes)} · originally by ${takerName}`,
            },
            remainingDates[0] ?? '',
            remainingDates.length,
          );
        }
      },
      () => {
        if (!meeting.id) celebrateCreate('meeting', 'Meeting scheduled');
        onClose();
      },
    );
  };
  if (confirmDelete)
    return (
      <ConfirmDialog
        title="Delete this meeting?"
        text="It will be removed from the timetable for everyone in the class. Attendance already taken is kept."
        confirm="Delete"
        danger
        onClose={() => setConfirmDelete(false)}
        onConfirm={() =>
          run(
            'Meeting deleted.',
            () =>
              deleteMeeting(db, state.classId, meeting.id, {
                actorUid: state.myUid,
                kind: 'MEETING_DELETED',
                text: formatMeetingLog('deleted', null, meeting, courseNameOf),
              }),
            onClose,
          )
        }
      />
    );
  if (confirmWeekly)
    return (
      <ConfirmDialog
        title="Update every week?"
        text={
          overlaps.length > 0
            ? `This changes the weekly timetable for every ${DAYS[m.dayOfWeek]} and overlaps with ${overlaps.map((x) => labelOf(x, isOneTimeMeeting(x))).join(', ')}. To move just one date, cancel and add a one-time meeting instead.`
            : `This changes the weekly timetable for every ${DAYS[m.dayOfWeek]}. To move just one date, cancel and add a one-time meeting instead.`
        }
        confirm="Update every week"
        onClose={() => setConfirmWeekly(false)}
        onConfirm={doSave}
      />
    );
  if (confirmBreak)
    return (
      <ConfirmDialog
        title="Schedule during a break week?"
        text={`${niceDate(m.dateKey)} falls inside a break week marked in School weeks. Regular classes are off that week, but this one-time meeting will still appear on the timetable.`}
        confirm="Save anyway"
        onClose={() => setConfirmBreak(false)}
        onConfirm={doSave}
      />
    );
  const dialogTitle = isEditing
    ? oneTime
      ? 'Edit one-time meeting'
      : 'Edit weekly meeting'
    : oneTime
      ? 'Add one-time meeting'
      : 'Add weekly meeting';
  return (
    <Dialog
      title={dialogTitle}
      onClose={onClose}
      actions={
        <>
          {meeting.id && (
            <button className="btn text danger" style={{ marginRight: 'auto' }} onClick={() => setConfirmDelete(true)}>
              Delete
            </button>
          )}
          <button className="btn text" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn solid"
            disabled={!valid || run.busy}
            onClick={() => {
              if (isEditing && !oneTime) setConfirmWeekly(true);
              else if (onBreakDate) setConfirmBreak(true);
              else doSave();
            }}
          >
            Save
          </button>
        </>
      }
    >
      <div className="stack">
        {!isEditing && (
          <Switch
            checked={oneTime}
            onChange={toggleOneTime}
            disabled={state.courses.length === 0}
            label="One-time meeting"
            description="Scheduled on a single date outside the weekly timetable."
          />
        )}
        <Field label={oneTime ? 'Course (optional)' : 'Course'}>
          <select value={m.courseId} onChange={(e) => pickCourse(e.target.value)}>
            {oneTime && <option value="">General (no course)</option>}
            {state.courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        {oneTime && (
          <Field label={m.courseId ? 'Label (optional)' : 'Title'}>
            <input
              value={m.title}
              maxLength={100}
              placeholder={m.courseId ? 'e.g. Make-up lecture' : 'e.g. Block assembly or Guest seminar'}
              onChange={(e) => setM({ ...m, title: e.target.value })}
            />
          </Field>
        )}
        {oneTime ? (
          <Field label="Date">
            <input type="date" min={meeting.id ? undefined : todayKey} value={m.dateKey} onChange={(e) => setM({ ...m, dateKey: e.target.value })} />
          </Field>
        ) : (
          <Field label="Day">
            <select value={m.dayOfWeek} onChange={(e) => setM({ ...m, dayOfWeek: Number(e.target.value) })}>
              {DAYS.map((d, i) => (
                <option key={d} value={i}>
                  {d}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Starts">
          <input type="time" value={toClock(m.startMinutes)} onChange={(e) => setM({ ...m, startMinutes: fromClock(e.target.value) })} />
        </Field>
        <Field label="Ends">
          <input type="time" value={toClock(m.endMinutes)} onChange={(e) => setM({ ...m, endMinutes: fromClock(e.target.value) })} />
        </Field>
        <Field label="Room (optional)">
          <input value={m.room} maxLength={60} onChange={(e) => setM({ ...m, room: e.target.value })} />
        </Field>
        <Field label="Professor or instructor (optional)">
          <input value={m.instructor} maxLength={80} onChange={(e) => (setTypedInstructor(true), setM({ ...m, instructor: e.target.value }))} />
        </Field>
        {oneTime && (
          <Switch
            checked={m.takeAttendance}
            onChange={(on) => setM({ ...m, takeAttendance: on })}
            label="Take attendance"
            description={
              m.courseId
                ? 'Include this meeting in the course attendance sheet.'
                : 'Creates a separate attendance sheet for this event.'
            }
          />
        )}
        {oneTime && isEditing && !m.takeAttendance && existingSheet && (
          <Notice tone="warning">
            Attendance was already taken for this meeting. Saving with Take attendance off will also remove that saved attendance sheet.
          </Notice>
        )}
        {oneTime && !meeting.id && (
          <Switch
            checked={notifyStudents}
            onChange={setNotifyStudents}
            label="Notify students"
            description={m.courseId ? 'Send a push notification to students taking this course.' : 'Send a push notification to regular block members.'}
          />
        )}
        {onBreakDate && (
          <div className="meeting-overlap-warn" role="status">
            <Icon name="alert" size={16} />
            <span>{`${niceDate(m.dateKey)} falls during a skipped break week.`}</span>
          </div>
        )}
        {overlaps.length > 0 && (
          <div className="meeting-overlap-warn" role="status">
            <Icon name="alert" size={16} />
            <span>
              {`Overlaps with ${overlaps.map((x) => `${labelOf(x, isOneTimeMeeting(x))} (${clockText(x.startMinutes)} to ${clockText(x.endMinutes)})`).join(', ')}.`}
            </span>
          </div>
        )}
      </div>
    </Dialog>
  );
}

const NO_CLASS_REASONS = ['Holiday', 'Class suspension', 'Instructor not available', 'University event', 'Exam week'];

/**
 * Marks one or more days as no classes. The officer picks days on a week strip (several at once for a
 * suspension or a break), unticks any class that will still meet, gives a reason, and confirms. A day whose
 * classes are all ticked is saved as a whole-day mark; otherwise one mark per course.
 */
function NoClassDialog({ state, meetings, onClose }: { state: ClassState; meetings: Meeting[]; onClose: () => void }) {
  const run = useRun();
  const marks = useNoClass(db, state.classId, true).data ?? [];
  const classWeek = useClassWeek(state);
  const skippedWeeks = state.room?.skippedWeeks;
  // Only officers who take attendance can read the sheets; for them, a warning when one was already taken.
  const sheets = useAttendance(db, state.classId, state.can('ATTENDANCE_MANAGE')).data ?? [];
  const today = manilaDay(Date.now()).dateKey;
  const [weekStart, setWeekStart] = useState(mondayOf(today));
  const [picked, setPicked] = useState<string[]>([]);
  // Classes start unticked on a picked day; the officer ticks the ones that will not meet.
  const [tickedKeys, setTickedKeys] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState(false);

  const courseName = (id: string) => state.courses.find((c) => c.id === id)?.name ?? 'Course';
  const courseColor = (id: string) => courseColorOf(state.courses.find((c) => c.id === id));
  // One-time meetings are edited or deleted directly; "No classes" only applies to regular weekly classes.
  const meetingsOnDay = (day: string) =>
    meetings
      .filter((m) => !isOneTimeMeeting(m) && !!m.courseId && meetingOccursOn(m, day, weekdayOf(day)))
      .sort((a, b) => a.startMinutes - b.startMinutes);
  const isBreakDay = (day: string) => isSkippedWeekDate(day, skippedWeeks);
  const hasExplicitNoClass = (day: string, courseId: string) => marks.some((k) => k.dateKey === day && (!k.courseId || k.courseId === courseId));
  const offForBreak = (day: string, m: Meeting) => isBreakDay(day) && !isOneTimeMeeting(m);
  const alreadyOff = (day: string, m: Meeting) => hasExplicitNoClass(day, m.courseId) || offForBreak(day, m);
  const open = (day: string) => meetingsOnDay(day).filter((m) => !alreadyOff(day, m));
  const tickKey = (day: string, m: Meeting) => `${day}|${m.id}`;
  const ticked = (day: string, m: Meeting) => tickedKeys.includes(tickKey(day, m));
  const taken = (day: string, m: Meeting) => sheets.some((x) => x.id === sheetId(day, m.id));
  const days = [...picked].sort();
  const chosen = days.flatMap((day) => open(day).filter((m) => ticked(day, m)).map((m) => ({ day, m })));
  const chosenDays = [...new Set(chosen.map((x) => x.day))];
  const takenCount = chosen.filter((x) => taken(x.day, x.m)).length;

  const toggleDay = (day: string) => {
    if (picked.includes(day)) {
      setPicked(picked.filter((d) => d !== day));
      setTickedKeys(tickedKeys.filter((k) => !k.startsWith(`${day}|`)));
    } else {
      setPicked([...picked, day]);
    }
  };
  const toggleMeeting = (key: string) => setTickedKeys(tickedKeys.includes(key) ? tickedKeys.filter((k) => k !== key) : [...tickedKeys, key]);

  /** What gets saved: a whole-day mark when every class of the day is ticked and none was marked before, else one per course. */
  const toSave = () =>
    chosenDays.flatMap((day) => {
      const all = meetingsOnDay(day);
      const ones = chosen.filter((x) => x.day === day).map((x) => x.m);
      if (ones.length === all.length) return [{ dateKey: day, courseId: '' }];
      return [...new Set(ones.map((m) => m.courseId))].map((courseId) => ({ dateKey: day, courseId }));
    });
  const save = () => {
    const count = chosen.length;
    const marked = toSave();
    const text = `Marked no classes: ${noClassText(marked, courseName)}${reason.trim() ? ` · ${reason.trim()}` : ''}`;
    run(`Marked ${count} class${count === 1 ? '' : 'es'} as no classes.`, () => addNoClasses(db, state.myUid, state.classId, marked, reason, text), onClose);
  };

  if (confirming && chosen.length > 0) {
    const more = chosenDays.length - 1;
    return (
      <Dialog
        title={`Mark ${chosen.length} class${chosen.length === 1 ? '' : 'es'} as no classes?`}
        onClose={() => setConfirming(false)}
        actions={
          <>
            <button className="btn text" onClick={() => setConfirming(false)}>
              Back
            </button>
            <button className="btn solid danger" disabled={run.busy} onClick={save}>
              Mark no classes
            </button>
          </>
        }
      >
        <div className="att-summary" style={{ marginTop: 0 }}>
          {chosenDays.map((day) => {
            const ones = chosen.filter((x) => x.day === day).map((x) => x.m);
            return (
              <div key={day} className="nc-confirm-day">
                <b>{niceDate(day)}</b>
                <span className="muted">
                  {`${ones.length === meetingsOnDay(day).length ? 'Whole day · ' : ''}${ones.map((m) => `${clockText(m.startMinutes)} ${courseName(m.courseId)}`).join('; ')}`}
                </span>
              </div>
            );
          })}
          {reason.trim() && (
            <div className="nc-confirm-day">
              <span>
                <span className="muted">Reason:</span> {reason.trim()}
              </span>
            </div>
          )}
        </div>
        {takenCount > 0 && <Notice tone="warning">{`${takenCount} of these already ${takenCount === 1 ? 'has' : 'have'} attendance. It stays saved and still counts.`}</Notice>}
        <p className="small muted" style={{ margin: 0 }}>
          {`Students in these classes get one notification: "No classes on ${niceDate(chosenDays[0])}${more > 0 ? ` and ${more} more day${more === 1 ? '' : 's'}` : ''}"${reason.trim() ? ', with the reason' : ''}.`}
        </p>
      </Dialog>
    );
  }

  const week = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const monthDay = (day: string) => niceDate(day).replace(/^[A-Za-z]+, /, '');
  const onBreakWeek = isBreakDay(weekStart);
  const shownWeek = classWeek ? classWeekInfo(classWeek.firstDateKey, week[0], skippedWeeks, state.room?.totalWeeks) : null;
  const weekPrefix = onBreakWeek ? 'Break · ' : shownWeek && !shownWeek.onBreak && shownWeek.week ? `Week ${shownWeek.week} · ` : '';
  return (
    <Dialog
      title="No classes"
      onClose={onClose}
      actions={
        <>
          <button className="btn text" onClick={onClose}>
            Cancel
          </button>
          <button className="btn solid" disabled={chosen.length === 0} onClick={() => setConfirming(true)}>
            Next
          </button>
        </>
      }
    >
      <div className="stack">
        <div>
          <div className="att-week-nav">
            <button type="button" className="att-arrow" aria-label="Earlier week" onClick={() => setWeekStart(addDays(weekStart, -7))}>
              ‹
            </button>
            <span className="semibold">{`${weekPrefix}${monthDay(week[0])} to ${monthDay(week[6])}`}</span>
            <button type="button" className="att-arrow" aria-label="Later week" onClick={() => setWeekStart(addDays(weekStart, 7))}>
              ›
            </button>
          </div>
          <div className="att-week">
            {week.map((day) => {
              const all = meetingsOnDay(day);
              const left = open(day);
              const off = all.length > 0 && left.length === 0;
              const breakOnly = off && isBreakDay(day) && all.some((m) => !hasExplicitNoClass(day, m.courseId));
              const on = picked.includes(day);
              const sub = off ? (breakOnly ? 'Break' : 'NC') : all.length === 0 ? '' : on ? `${left.filter((m) => ticked(day, m)).length} of ${left.length}` : `${left.length}`;
              const label = `${niceDate(day)}: ${all.length === 0 ? 'no classes in the timetable' : breakOnly ? 'break week' : off ? 'already no classes' : `${left.length} class${left.length === 1 ? '' : 'es'}${on ? ', picked' : ''}`}`;
              return (
                <button
                  key={day}
                  type="button"
                  className={'att-day' + (off ? ' cancelled' : '') + (on ? ' nc-picked' : '')}
                  disabled={all.length === 0 || off}
                  aria-pressed={on}
                  aria-label={label}
                  onClick={() => toggleDay(day)}
                >
                  <span className="att-dow">{DAY_SHORT[weekdayOf(day)]}</span>
                  <span className="att-num">{Number(day.slice(8, 10))}</span>
                  <span className="att-nc">{sub}</span>
                </button>
              );
            })}
          </div>
        </div>
        {onBreakWeek && (
          <Notice tone="warning">
            This week is skipped as a break in School weeks, so regular classes are already off.
          </Notice>
        )}

        {days.map((day) => {
            const left = open(day);
            const allOn = left.every((m) => ticked(day, m));
            return (
              <div key={day} className="att-meetings">
                <div className="nc-day-head">
                  <span className="grow">{niceDate(day)}</span>
                  <button
                    type="button"
                    className="btn text small"
                    onClick={() => setTickedKeys(allOn ? tickedKeys.filter((k) => !k.startsWith(`${day}|`)) : [...tickedKeys.filter((k) => !k.startsWith(`${day}|`)), ...left.map((m) => tickKey(day, m))])}
                  >
                    {allOn ? 'Untick all' : 'Tick all'}
                  </button>
                </div>
                {meetingsOnDay(day).map((m) => {
                  const off = alreadyOff(day, m);
                  const byBreak = !hasExplicitNoClass(day, m.courseId) && offForBreak(day, m);
                  const on = !off && ticked(day, m);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      disabled={off}
                      className={'att-meeting nc-meeting' + (on ? ' on' : '')}
                      onClick={() => toggleMeeting(tickKey(day, m))}
                    >
                      <span className="nc-box" aria-hidden>
                        {on ? '✓' : ''}
                      </span>
                      <span className="grow">
                        <span className="att-meeting-title">
                          <span className="semibold">{clockText(m.startMinutes)}</span> <CourseDot color={m.courseId ? courseColor(m.courseId) || 'var(--accent)' : undefined} />
                          {courseName(m.courseId)}
                        </span>
                        {off ? (
                          <span className="att-status">{byBreak ? 'Off for break week' : 'Already no classes'}</span>
                        ) : taken(day, m) ? (
                          <span className="att-status warn">Attendance was already taken for this class</span>
                        ) : (
                          <span className="att-status">{`${clockText(m.startMinutes)} to ${clockText(m.endMinutes)}${m.room ? ` · ${m.room}` : ''}`}</span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })}

        <div>
          <div className="small semibold muted" style={{ marginBottom: 6 }}>
            Reason (optional)
          </div>
          <div className="nc-reasons">
            {NO_CLASS_REASONS.map((r) => (
              <button key={r} type="button" aria-pressed={reason === r} className={'nc-reason' + (reason === r ? ' on' : '')} onClick={() => setReason(reason === r ? '' : r)}>
                {r}
              </button>
            ))}
          </div>
          <input
            className="input"
            style={{ marginTop: 8 }}
            aria-label="Reason (optional)"
            placeholder="Or type your own"
            value={reason}
            maxLength={200}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>

        {chosen.length > 0 && (
          <div className="nc-summary">
            <b>{`${chosen.length} class${chosen.length === 1 ? '' : 'es'}`}</b>
            {` on ${chosenDays.length} day${chosenDays.length === 1 ? '' : 's'} will be marked no classes.`}
          </div>
        )}
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Attendance

const weekdayOf = (dateKey: string) => (dateKey ? new Date(`${dateKey}T00:00:00Z`).getUTCDay() : -1);

/** Minutes after midnight, Philippine time (UTC+8, no daylight saving). */
const manilaMinutes = (millis: number) => {
  const d = new Date(millis + 8 * 3_600_000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};
/** The YYYY-MM-DD date n days after this one. */
const addDays = (dateKey: string, n: number) => {
  const d = new Date(`${dateKey}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const mondayOf = (dateKey: string) => addDays(dateKey, -((weekdayOf(dateKey) + 6) % 7));
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "Tue, Nov 17 (whole day); Thu, Nov 19 (Software Engineering)", for History entries about No classes marks. */
function noClassText(marks: { dateKey: string; courseId: string }[], courseName: (id: string) => string): string {
  const days = [...new Set(marks.map((k) => k.dateKey))].sort();
  return days
    .map((day) => {
      const here = marks.filter((k) => k.dateKey === day);
      const what = here.some((k) => !k.courseId) ? 'whole day' : here.map((k) => courseName(k.courseId)).join(', ');
      return `${niceDate(day)} (${what})`;
    })
    .join('; ');
}

/** "a quoted snippet", cut short for a History entry. */
const snippet = (text: string, max = 60) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const MARK_LABELS: Record<AttendanceMark, string> = { PRESENT: 'Present', LATE: 'Late', ABSENT: 'Absent', EXCUSED: 'Excused' };
const MARKS: AttendanceMark[] = ['PRESENT', 'LATE', 'ABSENT', 'EXCUSED'];
/** "8:12 AM" in Philippine time. */

/** A saved sheet as one mark per student (everyone not listed was present). */
function marksOf(sheet: { absent: string[]; late: string[]; excused?: string[] } | undefined): Record<string, AttendanceMark> {
  const out: Record<string, AttendanceMark> = {};
  for (const uid of sheet?.late ?? []) out[uid] = 'LATE';
  for (const uid of sheet?.excused ?? []) out[uid] = 'EXCUSED';
  // Absent wins, as in the export.
  for (const uid of sheet?.absent ?? []) out[uid] = 'ABSENT';
  return out;
}

/**
 * The officer marks each student of one meeting on one date. Everyone starts as present. A week strip and
 * the meeting list show what is already taken, and saving asks first: a new sheet shows who is late, absent
 * and excused; replacing a saved one shows only what changed.
 */
function AttendanceDialog({
  state,
  meetings,
  onClose,
  initialDateKey,
  initialMeetingId,
}: {
  state: ClassState;
  meetings: Meeting[];
  onClose: () => void;
  initialDateKey?: string;
  initialMeetingId?: string;
}) {
  const run = useRun();
  const sheets = useAttendance(db, state.classId, true).data;
  const noClass = useNoClass(db, state.classId, true).data ?? [];
  const now = useClockTick();
  const today = manilaDay(now).dateKey;
  const startDay = initialDateKey || today;
  const [dateKey, setDateKey] = useState(startDay);
  const [weekStart, setWeekStart] = useState(mondayOf(startDay));
  const [pickedId, setPickedId] = useState(initialMeetingId || '');
  const [marks, setMarks] = useState<Record<string, AttendanceMark>>({});
  const [confirming, setConfirming] = useState(false);
  // A meeting marked "No classes" opens without the student list until the officer chooses to take it anyway.
  const [anyway, setAnyway] = useState(false);
  const [removingSheet, setRemovingSheet] = useState(false);
  const [studentSearch, setStudentSearch] = useState('');

  const courseName = (id: string) => state.courses.find((c) => c.id === id)?.name ?? 'Course';
  const courseColor = (id: string) => courseColorOf(state.courses.find((c) => c.id === id));
  const sheetFor = (day: string, meetingId: string) => sheets?.find((x) => x.id === sheetId(day, meetingId));
  const cancelledOn = (day: string, m: Meeting): NoClassMark | undefined =>
    meetingCancelledBy(m, day, noClass, state.room?.skippedWeeks) ?? undefined;
  const meetingsOnDay = (day: string) =>
    meetings
      .filter((m) => meetingOccursOn(m, day, weekdayOf(day)) && (meetingTracksAttendance(m) || !!sheetFor(day, m.id)))
      .sort((a, b) => a.startMinutes - b.startMinutes);
  const meetingTitle = (m: Meeting) =>
    m.courseId ? (m.title?.trim() ? `${courseName(m.courseId)} · ${m.title.trim()}` : courseName(m.courseId)) : m.title?.trim() || 'One-time meeting';
  const takerName = (uid: string) => state.members.find((m) => m.id === uid)?.name ?? 'a former member';

  const todays = meetingsOnDay(dateKey);
  // Unless one was picked: the first meeting not taken yet, preferring one that has already started today.
  const started = (m: Meeting) => dateKey < today || m.startMinutes <= manilaMinutes(now);
  const meeting =
    todays.find((m) => m.id === pickedId) ??
    todays.find((m) => !sheetFor(dateKey, m.id) && started(m)) ??
    todays.find((m) => !sheetFor(dateKey, m.id)) ??
    todays[0];
  const students = meeting
    ? byLastName(
        meeting.courseId
          ? state.members.filter((m) => !m.excludedCourseIds.includes(meeting.courseId))
          : state.members.filter((m) => !m.irregular),
      )
    : [];
  const saved = meeting ? sheetFor(dateKey, meeting.id) : undefined;
  const cancelled = meeting ? cancelledOn(dateKey, meeting) : undefined;
  const key = `${dateKey}|${meeting?.id ?? ''}|${saved?.takenAtMillis ?? 0}`;

  // Starts from what was saved for this meeting and date, if anything.
  useEffect(() => {
    setMarks(marksOf(saved));
    setAnyway(false);
    setStudentSearch('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const markOf = (uid: string) => marks[uid] ?? 'PRESENT';
  const withMark = (m: AttendanceMark) => students.filter((s) => markOf(s.id) === m);
  const savedMarks = marksOf(saved);
  const changes = saved ? students.filter((s) => (savedMarks[s.id] ?? 'PRESENT') !== markOf(s.id)) : [];
  const hold = !!meeting && !saved && !!cancelled && !anyway;
  const canSave = !!meeting && sheets !== undefined && !hold && (!saved || changes.length > 0);

  const pickDay = (day: string) => {
    setDateKey(day);
    setWeekStart(mondayOf(day));
    setPickedId('');
  };
  const save = () => {
    if (!meeting) return;
    const cid = attendanceCourseId(meeting);
    const courseDates = (sheets ?? []).filter((s) => s.courseId === cid).map((s) => s.dateKey);
    const firstDateKey = [dateKey, ...courseDates].sort()[0];
    const counts = formatAttendanceCounts(
      withMark('PRESENT').length,
      withMark('LATE').length,
      withMark('ABSENT').length,
      withMark('EXCUSED').length,
    );
    const which = `${meetingTitle(meeting)} · ${niceDate(dateKey)}, ${clockText(meeting.startMinutes)}`;
    const logText = saved
      ? `Edited attendance: ${which} (${changes.map((s) => `${listName(s)}: ${MARK_LABELS[savedMarks[s.id] ?? 'PRESENT']} → ${MARK_LABELS[markOf(s.id)]}`).join('; ')})`
      : `Took attendance: ${which} (${counts})${cancelled ? ' · on No classes day' : ''}`;
    run(
      `${saved ? 'Attendance replaced' : 'Attendance saved'}: ${counts}.`,
      () =>
        saveAttendance(
          db,
          state.myUid,
          state.classId,
          dateKey,
          meeting,
          Object.fromEntries(students.map((m) => [m.id, markOf(m.id)])),
          !saved,
          logText,
          firstDateKey,
        ),
      onClose,
    );
  };

  if (removingSheet && meeting && saved) {
    const remainingDates = (sheets ?? [])
      .filter((s) => s.courseId === saved.courseId && s.id !== saved.id)
      .map((s) => s.dateKey)
      .sort();
    const nextFirstDateKey = remainingDates[0] ?? '';
    return (
      <ConfirmDialog
        title="Remove this attendance?"
        text={`${meetingTitle(meeting)} · ${niceDate(dateKey)} goes back to not taken. The marks saved for it are deleted.`}
        confirm="Remove"
        danger
        onClose={() => setRemovingSheet(false)}
        onConfirm={() =>
          run(
            'Attendance removed.',
            () =>
              removeAttendance(
                db,
                state.classId,
                saved,
                {
                  actorUid: state.myUid,
                  kind: 'ATTENDANCE_REMOVED',
                  text: `Removed attendance: ${meetingTitle(meeting)} · ${niceDate(dateKey)}, ${clockText(meeting.startMinutes)} · originally by ${takerName(saved.takenByUid)}`,
                },
                nextFirstDateKey,
                remainingDates.length,
              ),
            () => setRemovingSheet(false),
          )
        }
      />
    );
  }

  if (confirming && meeting) {
    const where = `${meetingTitle(meeting)} · ${niceDate(dateKey)} · ${clockText(meeting.startMinutes)}`;
    const names = (list: typeof students) => (list.length ? list.map(listName).join('; ') : 'None');
    return (
      <Dialog
        title={saved ? 'Replace saved attendance?' : 'Save attendance?'}
        onClose={() => setConfirming(false)}
        actions={
          <>
            <button className="btn text" onClick={() => setConfirming(false)}>
              Back
            </button>
            <button className="btn solid" onClick={save}>
              {saved ? 'Replace' : 'Save'}
            </button>
          </>
        }
      >
        <p className="small muted" style={{ margin: 0 }}>
          {saved ? `${where} · Saved ${shortDateTime(saved.takenAtMillis)} by ${takerName(saved.takenByUid)}` : where}
        </p>
        {saved ? (
          <div className="att-summary">
            <div className="small semibold">{`${changes.length} change${changes.length === 1 ? '' : 's'}`}</div>
            {changes.map((s) => (
              <div key={s.id} className="att-change">
                <span>{listName(s)}</span>
                <span>
                  {MARK_LABELS[savedMarks[s.id] ?? 'PRESENT']} <span className="muted">→</span> <b>{MARK_LABELS[markOf(s.id)]}</b>
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="att-summary">
            {(['LATE', 'ABSENT', 'EXCUSED'] as AttendanceMark[]).map((m) => (
              <div key={m} className="att-sum-row">
                <span className="muted">{`${MARK_LABELS[m]} (${withMark(m).length})`}</span>
                <span>{names(withMark(m))}</span>
              </div>
            ))}
            <div className="att-sum-row">
              <span className="muted">Present</span>
              <span>{withMark('PRESENT').length === students.length ? `${students.length} (everyone)` : `${withMark('PRESENT').length} others`}</span>
            </div>
          </div>
        )}
      </Dialog>
    );
  }

  const weekLength = 7;
  const week = Array.from({ length: weekLength }, (_, i) => addDays(weekStart, i));
  const monthDay = (day: string) => niceDate(day).replace(/^[A-Za-z]+, /, '');
  const firstSheetDate = earliestAttendanceDate([], sheets);
  const shownWeek = classWeekInfo(firstSheetDate, week[0], state.room?.skippedWeeks, state.room?.totalWeeks);
  const shownWeekPrefix = shownWeek
    ? shownWeek.onBreak
      ? 'Break · '
      : shownWeek.week
        ? `Week ${shownWeek.week} · `
        : ''
    : '';
  return (
    <Dialog
      title="Take attendance"
      onClose={onClose}
      actions={
        <>
          {meeting && saved && (
            <button className="btn text danger" style={{ marginRight: 'auto' }} onClick={() => setRemovingSheet(true)}>
              Remove
            </button>
          )}
          <button className="btn text" onClick={onClose}>
            Cancel
          </button>
          <button className="btn solid" disabled={!canSave} onClick={() => setConfirming(true)}>
            {saved ? (changes.length ? 'Update' : 'No changes') : 'Save'}
          </button>
        </>
      }
    >
      <div className="stack">
        <div>
          <div className="att-week-nav">
            <button type="button" className="att-arrow" aria-label="Earlier week" onClick={() => setWeekStart(addDays(weekStart, -7))}>
              ‹
            </button>
            <span className="semibold">
              {`${shownWeekPrefix}${monthDay(week[0])} to ${monthDay(week[week.length - 1])}`}
            </span>
            <button type="button" className="att-arrow" aria-label="Later week" disabled={addDays(weekStart, 7) > today} onClick={() => setWeekStart(addDays(weekStart, 7))}>
              ›
            </button>
          </div>
          <div className="att-week">
            {week.map((day) => {
              const list = meetingsOnDay(day);
              const nc = list.length > 0 && list.every((m) => cancelledOn(day, m)) && !list.some((m) => sheetFor(day, m.id));
              const isBreak = nc && isSkippedWeekDate(day, state.room?.skippedWeeks);
              const taken = list.filter((m) => sheetFor(day, m.id)).length;
              const done = list.length > 0 && taken === list.length;
              const label = `${niceDate(day)}: ${list.length === 0 ? 'no classes in the timetable' : isBreak ? 'break week' : nc ? 'no classes' : `${taken} of ${list.length} taken`}`;
              return (
                <button
                  key={day}
                  type="button"
                  className={'att-day' + (done ? ' done' : '') + (nc ? ' cancelled' : '') + (day === dateKey ? ' selected' : '')}
                  disabled={day > today}
                  aria-label={label}
                  aria-pressed={day === dateKey}
                  onClick={() => pickDay(day)}
                >
                  <span className="att-dow">{DAY_SHORT[weekdayOf(day)]}</span>
                  <span className="att-num">{Number(day.slice(8, 10))}</span>
                  <span className="att-dots">
                    {nc ? (
                      <span className="att-nc">{isBreak ? 'Break' : 'NC'}</span>
                    ) : (
                      list.map((m) => <i key={m.id} className={'att-dot' + (sheetFor(day, m.id) ? ' on' : cancelledOn(day, m) ? ' nc' : '')} />)
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {todays.length === 0 ? (
          <p className="small muted" style={{ margin: 0 }}>{`The timetable has no classes on ${niceDate(dateKey)}.`}</p>
        ) : (
          <div className="att-meetings" role="radiogroup" aria-label="Class meeting">
            {todays.map((m) => {
              const sheet = sheetFor(dateKey, m.id);
              const off = cancelledOn(dateKey, m);
              return (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={m.id === meeting?.id}
                  className={'att-meeting' + (sheet ? ' taken' : '') + (m.id === meeting?.id ? ' selected' : '')}
                  onClick={() => setPickedId(m.id)}
                >
                  <span className="att-radio" />
                  <span className="grow">
                    <span className="att-meeting-title">
                      <span className="semibold">{clockText(m.startMinutes)}</span> <CourseDot color={courseColor(m.courseId) || 'var(--accent)'} />
                      {meetingTitle(m)}
                    </span>
                    {sheet ? (
                      <span className="att-status ok">
                        ✓ Taken
                        {off && (
                          <span className="att-nc-tag">
                            <StatusBadge status="danger">Marked No classes</StatusBadge>
                          </span>
                        )}
                      </span>
                    ) : off ? (
                      <span className="att-status">
                        <StatusBadge status="danger">{`No classes${off.reason ? `: ${off.reason}` : ''}`}</StatusBadge>
                      </span>
                    ) : (
                      <span className="att-status">Not taken yet</span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {meeting && saved && (
          <div className="att-banner taken">
            <span className="att-banner-check" aria-hidden>✓</span>
            <span className="grow">{`Taken on ${shortDateTime(saved.takenAtMillis)} by ${takerName(saved.takenByUid)}.`}</span>
          </div>
        )}
        {hold && (
          <div className="att-hold">
            <Button variant="outline" onClick={() => setAnyway(true)}>
              Take attendance anyway
            </Button>
          </div>
        )}

        {meeting && !hold && (() => {
          const nPresent = withMark('PRESENT').length;
          const nLate = withMark('LATE').length;
          const nAbsent = withMark('ABSENT').length;
          const nExcused = withMark('EXCUSED').length;
          return (
            <div className="ch-row ch-wrap ch-gap-2">
              <Badge tone={nPresent > 0 ? 'success' : 'neutral'}>{`${nPresent} present`}</Badge>
              <Badge tone={nLate > 0 ? 'warning' : 'neutral'}>{`${nLate} late`}</Badge>
              <Badge tone={nAbsent > 0 ? 'danger' : 'neutral'}>{`${nAbsent} absent`}</Badge>
              <Badge tone={nExcused > 0 ? 'info' : 'neutral'}>{`${nExcused} excused`}</Badge>
            </div>
          );
        })()}

        {!hold && students.length > 5 && (
          <SearchInput aria-label="Find a student" placeholder="Find a student" value={studentSearch} onChange={(e) => setStudentSearch(e.target.value)} />
        )}

        <div className="att-students">
          {!hold && (() => {
            const q = studentSearch.trim().toLowerCase();
            const visible = q ? students.filter((m) => `${m.name} ${listName(m)}`.toLowerCase().includes(q)) : students;
            if (visible.length === 0) return <p className="small muted" style={{ margin: '8px 0' }}>No student matches.</p>;
            return visible.map((m) => (
              <div key={m.id} className="att-student">
                <span className="grow">{listName(m)}</span>
                <span className="att-seg" role="radiogroup" aria-label={`Attendance of ${m.name}`}>
                  {MARKS.map((mark) => (
                    <button
                      key={mark}
                      type="button"
                      role="radio"
                      aria-checked={markOf(m.id) === mark}
                      data-mark={mark}
                      className={markOf(m.id) === mark ? 'on' : ''}
                      onClick={() => setMarks({ ...marks, [m.id]: mark })}
                    >
                      {MARK_LABELS[mark]}
                    </button>
                  ))}
                </span>
              </div>
            ));
          })()}
        </div>
      </div>
    </Dialog>
  );
}

/** In the Schedule tab: personal attendance dashboard for every student, plus class-wide dashboards and tools for officers. */
export function AttendanceCard({ state }: { state: ClassState }) {
  const manage = state.can('ATTENDANCE_MANAGE');
  const mine = useMyAttendance(db, state.classId, state.myUid, true);
  const [openCourse, setOpenCourse] = useState<string | null>(null);
  const [openMine, setOpenMine] = useState<string | null>(null);
  const [openStudentId, setOpenStudentId] = useState<string | null>(null);
  const [expandedStudentCourse, setExpandedStudentCourse] = useState<string | null>(null);
  const [removingSheet, setRemovingSheet] = useState<AttendanceSheet | null>(null);
  const [takingTarget, setTakingTarget] = useState<{ dateKey?: string; meetingId?: string } | null>(null);
  const [officerTab, setOfficerTab] = useState<'courses' | 'students' | 'sessions'>('courses');
  const [studentFilter, setStudentFilter] = useState<'all' | 'absences' | 'perfect'>('all');
  const [studentQuery, setStudentQuery] = useState('');
  const run = useRun();
  const { actions } = useClass();
  const all = useAttendance(db, state.classId, manage).data ?? [];
  const meetings = useMeetings(db, state.classId, manage).data ?? [];
  const noClass = useNoClass(db, state.classId, manage).data ?? [];
  const totalsLive = useAttendanceTotalsDocs(db, state.classId, true);
  const totals = useMemo(
    () => Object.fromEntries((totalsLive.data ?? []).map((t) => [t.id, t.taken])),
    [totalsLive.data],
  );
  const courseName = (id: string) =>
    state.courses.find((c) => c.id === id)?.name ??
    all.find((s) => s.courseId === id && s.eventTitle)?.eventTitle ??
    [...mine.absent, ...mine.late, ...mine.excused].find((s) => s.courseId === id && s.eventTitle)?.eventTitle ??
    meetings.find((m) => `event_${m.id}` === id && m.title)?.title ??
    (id.startsWith('event_') ? 'One-time meeting' : 'Course');
  const courseColor = (id: string) => courseColorOf(state.courses.find((c) => c.id === id)) ?? 'var(--class-accent, var(--accent))';
  const takerName = (uid: string) => state.members.find((m) => m.id === uid)?.name ?? 'a former member';
  const sheetSummary = (s: AttendanceSheet) => {
    const parts = [
      s.absent.length > 0 ? `${s.absent.length} absent` : '',
      s.late.length > 0 ? `${s.late.length} late` : '',
      s.excused.length > 0 ? `${s.excused.length} excused` : '',
    ].filter(Boolean);
    return parts.length > 0 ? parts.join(' · ') : 'Everyone present';
  };
  const rateTone = (pct: number) => (pct >= 90 ? 'good' : pct >= 75 ? 'warn' : 'danger');
  const shortDay = (dateKey: string) =>
    new Date(`${dateKey}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

  // Student personal dashboard: every course this student takes with recorded attendance (even 100% perfect courses).
  const myVisibleCourseIds = useMemo(() => {
    const allowed = (id: string) => (id.startsWith('event_') ? !state.isIrregular : state.takes(id));
    const fromTotals = Object.entries(totals)
      .filter(([, taken]) => taken > 0)
      .map(([id]) => id);
    const fromMarks = [...mine.absent, ...mine.late, ...mine.excused].map((x) => x.courseId);
    return [...new Set([...fromTotals, ...fromMarks])]
      .filter(allowed)
      .sort((a, b) => courseName(a).localeCompare(courseName(b)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [totals, mine.absent, mine.late, mine.excused, state]);

  const myCourseRows = useMemo(
    () =>
      myVisibleCourseIds.map((id) => {
        const a = mine.absent.filter((x) => x.courseId === id);
        const l = mine.late.filter((x) => x.courseId === id);
        const e = mine.excused.filter((x) => x.courseId === id);
        const taken = Math.max(totals[id] ?? 0, a.length + l.length + e.length);
        const attended = Math.max(0, taken - a.length);
        const rate = taken > 0 ? Math.round((attended / taken) * 100) : 100;
        return { id, a, l, e, taken, attended, rate };
      }),
    [myVisibleCourseIds, mine.absent, mine.late, mine.excused, totals],
  );

  const mySummary = useMemo(() => {
    const totalTaken = myCourseRows.reduce((s, r) => s + r.taken, 0);
    const totalAbsent = myCourseRows.reduce((s, r) => s + r.a.length, 0);
    const totalLate = myCourseRows.reduce((s, r) => s + r.l.length, 0);
    const totalExcused = myCourseRows.reduce((s, r) => s + r.e.length, 0);
    const attended = Math.max(0, totalTaken - totalAbsent);
    const rate = totalTaken > 0 ? Math.round((attended / totalTaken) * 100) : 100;
    return { totalTaken, totalAbsent, totalLate, totalExcused, attended, rate };
  }, [myCourseRows]);

  // Officer analytics: per-course stats, per-student roster stats, missing sessions, and chronological session log.
  const perCourse = useMemo(
    () =>
      [...new Set(all.map((x) => x.courseId))]
        .map((courseId) => {
          const sheets = all
            .filter((x) => x.courseId === courseId)
            .sort((a, b) => (b.dateKey < a.dateKey ? -1 : b.dateKey > a.dateKey ? 1 : b.takenAtMillis - a.takenAtMillis));
          const isEvent = courseId.startsWith('event_');
          const enrolledMembers = state.members.filter((m) => (isEvent ? !m.irregular : !m.excludedCourseIds.includes(courseId)));
          const enrolled = enrolledMembers.length;
          const totalSlots = enrolled * sheets.length;
          const totalAbs = sheets.reduce((sum, sh) => sum + sh.absent.filter((uid) => enrolledMembers.some((m) => m.id === uid)).length, 0);
          const avgRate = totalSlots > 0 ? Math.round(((totalSlots - totalAbs) / totalSlots) * 100) : 100;
          const rows = enrolledMembers
            .map((m) => ({
              id: m.id,
              name: listName(m),
              absent: sheets.filter((x) => x.absent.includes(m.id)).length,
              late: sheets.filter((x) => x.late.includes(m.id)).length,
              excused: sheets.filter((x) => x.excused.includes(m.id)).length,
            }))
            .filter((r) => r.absent || r.late || r.excused)
            .sort((a, b) => b.absent - a.absent || b.late - a.late || b.excused - a.excused);
          return { courseId, taken: sheets.length, enrolled, avgRate, sheets, rows };
        })
        .sort((a, b) => courseName(a.courseId).localeCompare(courseName(b.courseId))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all, state.members, state.courses],
  );

  const studentDashboards = useMemo(() => {
    if (!manage) return [];
    return byLastName(state.members).map((m) => {
      const eligibleCourses = perCourse.filter((c) =>
        c.courseId.startsWith('event_') ? !m.irregular : !m.excludedCourseIds.includes(c.courseId),
      );
      let total = 0;
      let absent = 0;
      let late = 0;
      let excused = 0;
      const byCourse = eligibleCourses.map((c) => {
        const aDays = c.sheets.filter((sh) => sh.absent.includes(m.id)).map((sh) => sh.dateKey).sort();
        const lDays = c.sheets.filter((sh) => sh.late.includes(m.id)).map((sh) => sh.dateKey).sort();
        const eDays = c.sheets.filter((sh) => sh.excused.includes(m.id)).map((sh) => sh.dateKey).sort();
        total += c.taken;
        absent += aDays.length;
        late += lDays.length;
        excused += eDays.length;
        const attended = Math.max(0, c.taken - aDays.length);
        const rate = c.taken > 0 ? Math.round((attended / c.taken) * 100) : 100;
        return { courseId: c.courseId, taken: c.taken, attended, rate, aDays, lDays, eDays };
      });
      const attended = Math.max(0, total - absent);
      const rate = total > 0 ? Math.round((attended / total) * 100) : 100;
      const perfect = total > 0 && absent === 0 && late === 0 && excused === 0;
      return { member: m, name: listName(m), total, attended, rate, absent, late, excused, perfect, byCourse };
    });
  }, [manage, state.members, perCourse]);

  const classOverview = useMemo(() => {
    const totalSlots = perCourse.reduce((s, c) => s + c.enrolled * c.taken, 0);
    const attendedSlots = perCourse.reduce(
      (s, c) => s + Math.round((c.avgRate / 100) * c.enrolled * c.taken),
      0,
    );
    const avgRate = totalSlots > 0 ? Math.round((attendedSlots / totalSlots) * 100) : 100;
    return { avgRate };
  }, [perCourse]);

  const knownMeetings = useMemo(
    () => meetings.filter((m) => meetingTracksAttendance(m) && (isOneTimeMeeting(m) || state.courses.some((c) => c.id === m.courseId))),
    [meetings, state.courses],
  );
  const missingSessions = useMemo(() => {
    if (!manage || all.length === 0) return [];
    return untakenMeetings(knownMeetings, all, noClass, manilaDay(Date.now()).dateKey, manilaMinutes(Date.now()))
      .slice()
      .sort((a, b) => (b.dateKey < a.dateKey ? -1 : b.dateKey > a.dateKey ? 1 : 0));
  }, [manage, knownMeetings, all, noClass]);

  const recentSessions = useMemo(
    () =>
      [...all]
        .sort((a, b) => (b.dateKey < a.dateKey ? -1 : b.dateKey > a.dateKey ? 1 : b.takenAtMillis - a.takenAtMillis))
        .slice(0, 20),
    [all],
  );

  const filteredStudents = useMemo(() => {
    const q = studentQuery.trim().toLowerCase();
    return studentDashboards
      .filter((s) => {
        if (studentFilter === 'absences' && s.absent === 0) return false;
        if (studentFilter === 'perfect' && !s.perfect) return false;
        if (q && !s.name.toLowerCase().includes(q) && !s.member.name.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => b.absent - a.absent || b.late - a.late || a.name.localeCompare(b.name));
  }, [studentDashboards, studentFilter, studentQuery]);

  const counts = (absent: number, late: number, excused: number) => (
    <>
      {absent > 0 && <Badge tone="danger">{`${absent} absent`}</Badge>}
      {late > 0 && <Badge tone="warning">{`${late} late`}</Badge>}
      {excused > 0 && <Badge tone="info">{`${excused} excused`}</Badge>}
    </>
  );

  const [untaken, setUntaken] = useState<{ dateKey: string; courseId: string }[] | null>(null);
  function exportAttendance() {
    const missing = untakenMeetings(knownMeetings, all, noClass, manilaDay(Date.now()).dateKey, manilaMinutes(Date.now()));
    if (missing.length > 0) setUntaken(missing);
    else writeExport();
  }
  function writeExport() {
    const courses = [...state.courses].sort((x, y) => x.name.localeCompare(y.name));
    const students = byLastName(state.members).map((m) => ({
      id: m.id,
      name: listName(m),
      excludedCourseIds: m.excludedCourseIds,
      irregular: m.irregular,
    }));
    const cancellations = { noClass, meetings, todayKey: manilaDay(Date.now()).dateKey };
    const sheets = attendanceExportSheets(courses, students, all, cancellations).map((s) => ({ ...s, widths: [30, 10, ...s.rows[0].slice(2).map(() => 10)] }));
    if (sheets.length === 0) return;
    const bytes = xlsxFile(sheets);
    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    saveFile(`${state.room?.name ?? 'class'} attendance.xlsx`, blob, actions.showNotice).catch((e) => actions.showNotice(friendlyMessage(e)));
  }

  function openMissingSession(dateKey: string, courseId: string) {
    const dow = weekdayOf(dateKey);
    const matched = knownMeetings.find(
      (m) => attendanceCourseId(m) === courseId && meetingOccursOn(m, dateKey, dow),
    );
    setTakingTarget({ dateKey, meetingId: matched?.id });
  }

  function copyStudentReport(sd: (typeof studentDashboards)[number]) {
    const lines = [
      `${sd.member.name} (${state.room?.name ?? 'Class'})`,
      `Attendance: ${sd.rate}% (${sd.attended}/${sd.total} attended · ${sd.absent} absent, ${sd.late} late, ${sd.excused} excused)`,
      ...sd.byCourse.map((c) => {
        const marks = [
          c.aDays.length ? `Absent: ${c.aDays.map(niceDate).join(', ')}` : '',
          c.lDays.length ? `Late: ${c.lDays.map(niceDate).join(', ')}` : '',
          c.eDays.length ? `Excused: ${c.eDays.map(niceDate).join(', ')}` : '',
        ].filter(Boolean);
        return `- ${courseName(c.courseId)}: ${c.rate}% (${c.attended}/${c.taken})${marks.length ? ` · ${marks.join(' | ')}` : ''}`;
      }),
    ];
    navigator.clipboard
      ?.writeText(lines.join('\n'))
      .then(() => actions.showNotice('Attendance summary copied.'))
      .catch(() => actions.showNotice('Could not copy to clipboard.'));
  }

  const hasAny = Object.keys(totals).length > 0 || myCourseRows.length > 0 || perCourse.length > 0;
  const canTake = manage && meetings.some(meetingTracksAttendance);
  const showToolbar = canTake || (manage && perCourse.length > 0);
  const openedStudent = openStudentId ? studentDashboards.find((s) => s.member.id === openStudentId) ?? null : null;
  const openedMineRow = openMine ? myCourseRows.find((r) => r.id === openMine) ?? null : null;

  return (
    <div className="stack att-section" style={{ gap: 20 }}>
      {showToolbar && (
        <div className="ch-row ch-wrap ch-gap-2 tt-toolbar-actions" style={{ justifyContent: 'space-between' }}>
          <div className="ch-row ch-wrap ch-gap-2">
            {canTake && (
              <Button size="small" icon="check" onClick={() => setTakingTarget({})}>
                Take attendance
              </Button>
            )}
            {perCourse.length > 0 && (
              <Button size="small" variant="outline" icon="download" onClick={exportAttendance}>
                Export to Excel
              </Button>
            )}
          </div>
          <ClassWeekBadge state={state} />
        </div>
      )}

      {!hasAny && !manage ? (
        <Notice tone="info">No attendance has been recorded yet.</Notice>
      ) : (
        <>
          {/* STUDENT PERSONAL ATTENDANCE DASHBOARD */}
          <Section title="My attendance">
            {myCourseRows.length === 0 ? (
              <Notice tone="success">No absences, lates or excused days recorded for you.</Notice>
            ) : (
              <div className="stack" style={{ gap: 12 }}>
                <div className="card att-kpi-strip">
                  <div className="att-kpi-cell">
                    <span className="tiny muted">Attendance rate</span>
                    <span className={'att-kpi-val att-rate-' + rateTone(mySummary.rate)}>{`${mySummary.rate}%`}</span>
                    <span className="tiny muted">{`${mySummary.attended} of ${mySummary.totalTaken} attended`}</span>
                  </div>
                  <div className="att-kpi-cell">
                    <span className="tiny muted">Sessions recorded</span>
                    <span className="att-kpi-val">{mySummary.totalTaken}</span>
                    <span className="tiny muted">{`Across ${myCourseRows.length} course${myCourseRows.length === 1 ? '' : 's'}`}</span>
                  </div>
                  <div className="att-kpi-cell">
                    <span className="tiny muted">Standing</span>
                    {mySummary.totalAbsent + mySummary.totalLate + mySummary.totalExcused === 0 ? (
                      <>
                        <span className="att-kpi-val att-kpi-status">Perfect</span>
                        <span className="tiny muted">No misses recorded</span>
                      </>
                    ) : (
                      <div className="ch-row ch-wrap" style={{ gap: 6, marginTop: 4 }}>
                        {counts(mySummary.totalAbsent, mySummary.totalLate, mySummary.totalExcused)}
                      </div>
                    )}
                  </div>
                </div>

                <Card flush>
                  <div className="att-course-grid">
                    {myCourseRows.map((row) => (
                      <button key={row.id} type="button" className="att-course-row" onClick={() => setOpenMine(row.id)}>
                        <span className="att-course-main">
                          <span className="att-course-name">
                            <span className="home-course-sq" style={{ background: courseColor(row.id), marginTop: 4 }} aria-hidden />
                            <span className="att-course-title">{courseName(row.id)}</span>
                          </span>
                          <span className="att-course-sub">{`${row.attended} of ${row.taken} attended`}</span>
                        </span>
                        <span className="att-course-right">
                          {row.a.length + row.l.length + row.e.length > 0 && counts(row.a.length, row.l.length, row.e.length)}
                          <span className={'att-pct-num att-rate-' + rateTone(row.rate)}>{`${row.rate}%`}</span>
                          <span className="home-news-chev" aria-hidden>›</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </Card>
              </div>
            )}

            {openedMineRow && (
              <Dialog
                title={`My attendance: ${courseName(openedMineRow.id)}`}
                onClose={() => setOpenMine(null)}
                actions={
                  <button className="btn text" onClick={() => setOpenMine(null)}>
                    Close
                  </button>
                }
              >
                <div className="stack" style={{ gap: 14 }}>
                  <div className="att-mini-stats">
                    <div className="att-mini-box">
                      <span className="tiny muted">Rate</span>
                      <span className={'bold att-rate-' + rateTone(openedMineRow.rate)}>{`${openedMineRow.rate}%`}</span>
                    </div>
                    <div className="att-mini-box">
                      <span className="tiny muted">Present</span>
                      <span className="bold">{Math.max(0, openedMineRow.taken - openedMineRow.a.length - openedMineRow.l.length - openedMineRow.e.length)}</span>
                    </div>
                    <div className="att-mini-box">
                      <span className="tiny muted">Late</span>
                      <span className="bold">{openedMineRow.l.length}</span>
                    </div>
                    <div className="att-mini-box">
                      <span className="tiny muted">Absent</span>
                      <span className="bold">{openedMineRow.a.length}</span>
                    </div>
                  </div>
                  {openedMineRow.a.length + openedMineRow.l.length + openedMineRow.e.length === 0 ? (
                    <Notice tone="success">No absences, lates or excused days in this course.</Notice>
                  ) : (
                    ([['Absent', openedMineRow.a], ['Late', openedMineRow.l], ['Excused', openedMineRow.e]] as const).map(([label, list]) => {
                      const days = list.map((x) => x.dateKey).sort();
                      if (days.length === 0) return null;
                      return (
                        <div key={label}>
                          <div className="ch-small ch-muted" style={{ fontWeight: 700, marginBottom: 4 }}>{`${label} (${days.length})`}</div>
                          <div className="att-date-chips">
                            {days.map((day) => (
                              <span
                                key={day}
                                className={'att-date-chip ' + (label === 'Absent' ? 'danger' : label === 'Late' ? 'warn' : 'info')}
                                title={niceDate(day)}
                              >
                                {shortDay(day)}
                              </span>
                            ))}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </Dialog>
            )}
          </Section>

          {/* OFFICER ATTENDANCE COMMAND CENTER */}
          {manage && (
            <Section
              title="Class attendance"
              action={
                perCourse.length > 0 ? (
                  <div className="home-work-tabs" role="tablist" aria-label="Class attendance views">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={officerTab === 'courses'}
                      className={officerTab === 'courses' ? 'active' : ''}
                      onClick={() => setOfficerTab('courses')}
                    >
                      By course
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={officerTab === 'students'}
                      className={officerTab === 'students' ? 'active' : ''}
                      onClick={() => setOfficerTab('students')}
                    >
                      Students
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={officerTab === 'sessions'}
                      className={officerTab === 'sessions' ? 'active' : ''}
                      onClick={() => setOfficerTab('sessions')}
                    >
                      Sessions
                    </button>
                  </div>
                ) : undefined
              }
            >
              {perCourse.length === 0 ? (
                <Notice tone="info">
                  {canTake
                    ? 'No attendance taken yet. Use "Take attendance" above to record a session.'
                    : 'Add a meeting in Timetable first, then take attendance here.'}
                </Notice>
              ) : (
                <div className="stack" style={{ gap: 14 }}>
                  {/* Missing attendance quick catch-up strip */}
                  {missingSessions.length > 0 && (
                    <div className="card att-missing-card">
                      <div className="att-missing-head">
                        <span className="att-missing-title">
                          {`${missingSessions.length} past meeting${missingSessions.length === 1 ? '' : 's'} without attendance`}
                        </span>
                        <span className="tiny muted">Take now or mark No classes in Timetable</span>
                      </div>
                      <div className="att-missing-list">
                        {missingSessions.slice(0, 3).map((u) => (
                          <div key={`${u.dateKey}|${u.courseId}`} className="att-missing-row">
                            <span className="small">
                              <span className="att-missing-date">{niceDate(u.dateKey)}</span> · {courseName(u.courseId)}
                            </span>
                            <Button size="small" variant="outline" onClick={() => openMissingSession(u.dateKey, u.courseId)}>
                              Take now
                            </Button>
                          </div>
                        ))}
                        {missingSessions.length > 3 && (
                          <span className="tiny muted">{`+${missingSessions.length - 3} more untaken session${missingSessions.length - 3 === 1 ? '' : 's'}`}</span>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Officer KPI Summary Strip */}
                  <div className="card att-kpi-strip">
                    <div className="att-kpi-cell">
                      <span className="tiny muted">Class average</span>
                      <span className={'att-kpi-val att-rate-' + rateTone(classOverview.avgRate)}>{`${classOverview.avgRate}%`}</span>
                      <span className="tiny muted">{`${all.length} session${all.length === 1 ? '' : 's'} logged`}</span>
                    </div>
                    <div className="att-kpi-cell">
                      <span className="tiny muted">Courses tracked</span>
                      <span className="att-kpi-val">{perCourse.length}</span>
                      <span className="tiny muted">{`Of ${state.courses.length} course${state.courses.length === 1 ? '' : 's'}`}</span>
                    </div>
                    <div className="att-kpi-cell">
                      <span className="tiny muted">Untaken</span>
                      <span className={'att-kpi-val ' + (missingSessions.length > 0 ? 'att-rate-warn' : '')}>
                        {missingSessions.length}
                      </span>
                      <span className="tiny muted">{missingSessions.length === 0 ? 'All caught up' : 'Need attendance'}</span>
                    </div>
                  </div>

                  {/* SUB-VIEW 1: BY COURSE */}
                  {officerTab === 'courses' && (
                    <Card flush>
                      <div className="att-course-grid">
                        {perCourse.map((c) => (
                          <button key={c.courseId} type="button" className="att-course-row" onClick={() => setOpenCourse(c.courseId)}>
                            <span className="att-course-main">
                              <span className="att-course-name">
                                <span className="home-course-sq" style={{ background: courseColor(c.courseId), marginTop: 4 }} aria-hidden />
                                <span className="att-course-title">{courseName(c.courseId)}</span>
                              </span>
                              <span className="att-course-sub">{`${c.taken} session${c.taken === 1 ? '' : 's'} · ${c.enrolled} enrolled`}</span>
                            </span>
                            <span className="att-course-right">
                              <span className={'att-pct-num att-rate-' + rateTone(c.avgRate)}>{`${c.avgRate}%`}</span>
                              <span className="home-news-chev" aria-hidden>›</span>
                            </span>
                          </button>
                        ))}
                      </div>
                    </Card>
                  )}

                  {/* SUB-VIEW 2: BY STUDENT */}
                  {officerTab === 'students' && (
                    <div className="stack" style={{ gap: 10 }}>
                      <SearchInput
                        value={studentQuery}
                        onChange={(e) => setStudentQuery(e.target.value)}
                        placeholder="Search students"
                        aria-label="Search student attendance"
                      />
                      <div className="chips" role="tablist" aria-label="Filter student attendance">
                        {([
                          ['all', `All (${studentDashboards.length})`],
                          ['absences', 'Has absences'],
                          ['perfect', 'Perfect'],
                        ] as const).map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            role="tab"
                            aria-selected={studentFilter === id}
                            className={'chip' + (studentFilter === id ? ' selected' : '')}
                            onClick={() => setStudentFilter(id)}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      <Card flush>
                        {filteredStudents.length === 0 ? (
                          <p className="empty">No students match this filter.</p>
                        ) : (
                          filteredStudents.map((sd) => {
                            const role = state.roleOf(sd.member);
                            return (
                              <button
                                key={sd.member.id}
                                type="button"
                                className="list-row clickable"
                                onClick={() => setOpenStudentId(sd.member.id)}
                              >
                                <Avatar photo={state.avatars.get(sd.member.id)} name={sd.member.name} color={hexColor(role?.colorHex, '#6B768A')} size={36} />
                                <span className="grow ellipsis-box">
                                  <span className="title ellipsis">{sd.name}</span>
                                  <span className="sub ellipsis">{`${sd.rate}% · ${sd.attended} of ${sd.total} sessions`}</span>
                                </span>
                                <span className="ch-row ch-wrap" style={{ gap: 6, justifyContent: 'flex-end' }}>
                                  {!sd.perfect && counts(sd.absent, sd.late, sd.excused)}
                                </span>
                                <span className="home-news-chev" aria-hidden>›</span>
                              </button>
                            );
                          })
                        )}
                      </Card>
                    </div>
                  )}

                  {/* SUB-VIEW 3: RECENT SESSIONS */}
                  {officerTab === 'sessions' && (
                    <Card flush>
                      {recentSessions.map((s) => {
                        const mtg = meetings.find((m) => m.id === s.meetingId);
                        return (
                          <ListRow
                            key={s.id}
                            title={
                              <span className="att-course-name">
                                <span className="home-course-sq" style={{ background: courseColor(s.courseId), marginTop: 0 }} aria-hidden />
                                <span>{courseName(s.courseId)}</span>
                              </span>
                            }
                            subtitle={`${niceDate(s.dateKey)}${mtg ? ` · ${clockText(mtg.startMinutes)}` : ''} · ${sheetSummary(s)} · by ${takerName(s.takenByUid)}`}
                            actions={
                              <span className="ch-row" style={{ gap: 4 }}>
                                {mtg && (
                                  <Button
                                    size="small"
                                    variant="text"
                                    onClick={() => setTakingTarget({ dateKey: s.dateKey, meetingId: s.meetingId })}
                                  >
                                    Edit
                                  </Button>
                                )}
                                <Button size="small" variant="text" danger onClick={() => setRemovingSheet(s)}>
                                  Remove
                                </Button>
                              </span>
                            }
                          />
                        );
                      })}
                    </Card>
                  )}
                </div>
              )}

              {/* Course Detail Dialog (with Edit + Remove per session) */}
              {!removingSheet &&
                perCourse
                  .filter((c) => c.courseId === openCourse)
                  .map((c) => (
                    <Dialog
                      key={c.courseId}
                      title={`Attendance: ${courseName(c.courseId)}`}
                      onClose={() => setOpenCourse(null)}
                      actions={
                        <button className="btn text" onClick={() => setOpenCourse(null)}>
                          Close
                        </button>
                      }
                    >
                      <div className="stack" style={{ gap: 14 }}>
                        <div className="att-mini-stats">
                          <div className="att-mini-box">
                            <span className="tiny muted">Class avg</span>
                            <span className={'bold att-rate-' + rateTone(c.avgRate)}>{`${c.avgRate}%`}</span>
                          </div>
                          <div className="att-mini-box">
                            <span className="tiny muted">Sessions</span>
                            <span className="bold">{c.taken}</span>
                          </div>
                          <div className="att-mini-box">
                            <span className="tiny muted">Enrolled</span>
                            <span className="bold">{c.enrolled}</span>
                          </div>
                        </div>
                        <div>
                          <div className="ch-small ch-muted" style={{ fontWeight: 700, marginBottom: 6 }}>
                            {`Sessions (${c.taken})`}
                          </div>
                          <Card flush>
                            {c.sheets.map((s) => {
                              const mtg = meetings.find((m) => m.id === s.meetingId);
                              return (
                                <ListRow
                                  key={s.id}
                                  title={`${niceDate(s.dateKey)}${mtg ? ` · ${clockText(mtg.startMinutes)}` : ''}`}
                                  subtitle={sheetSummary(s)}
                                  actions={
                                    <span className="ch-row" style={{ gap: 4 }}>
                                      {mtg && (
                                        <Button
                                          size="small"
                                          variant="text"
                                          onClick={() => {
                                            setOpenCourse(null);
                                            setTakingTarget({ dateKey: s.dateKey, meetingId: s.meetingId });
                                          }}
                                        >
                                          Edit
                                        </Button>
                                      )}
                                      <Button size="small" variant="text" danger onClick={() => setRemovingSheet(s)}>
                                        Remove
                                      </Button>
                                    </span>
                                  }
                                />
                              );
                            })}
                          </Card>
                        </div>
                        {c.rows.length > 0 && (
                          <div>
                            <div className="ch-small ch-muted" style={{ fontWeight: 700, marginBottom: 6 }}>
                              Absences, lates and excused
                            </div>
                            <Card flush>
                              {c.rows.map((r) => (
                                <ListRow
                                  key={r.id}
                                  title={r.name}
                                  trailing={counts(r.absent, r.late, r.excused)}
                                  onClick={() => {
                                    setOpenCourse(null);
                                    setOpenStudentId(r.id);
                                  }}
                                />
                              ))}
                            </Card>
                          </div>
                        )}
                      </div>
                    </Dialog>
                  ))}

              {/* Officer Student Attendance Profile Dialog */}
              {openedStudent && (
                <Dialog
                  title={openedStudent.name}
                  onClose={() => (setOpenStudentId(null), setExpandedStudentCourse(null))}
                  actions={
                    <>
                      <button className="btn outline small" onClick={() => copyStudentReport(openedStudent)}>
                        Copy summary
                      </button>
                      <button className="btn text" onClick={() => (setOpenStudentId(null), setExpandedStudentCourse(null))}>
                        Close
                      </button>
                    </>
                  }
                >
                  <div className="stack" style={{ gap: 14 }}>
                    <div className="att-mini-stats">
                      <div className="att-mini-box">
                        <span className="tiny muted">Rate</span>
                        <span className={'bold att-rate-' + rateTone(openedStudent.rate)}>{`${openedStudent.rate}%`}</span>
                      </div>
                      <div className="att-mini-box">
                        <span className="tiny muted">Absent</span>
                        <span className="bold">{openedStudent.absent}</span>
                      </div>
                      <div className="att-mini-box">
                        <span className="tiny muted">Late</span>
                        <span className="bold">{openedStudent.late}</span>
                      </div>
                      <div className="att-mini-box">
                        <span className="tiny muted">Excused</span>
                        <span className="bold">{openedStudent.excused}</span>
                      </div>
                    </div>
                    {openedStudent.byCourse.length === 0 ? (
                      <Notice tone="info">No attendance sheets apply to this student yet.</Notice>
                    ) : (
                      <Card flush>
                        {openedStudent.byCourse.map((c) => {
                          const hasMarks = c.aDays.length > 0 || c.lDays.length > 0 || c.eDays.length > 0;
                          const expanded = hasMarks && expandedStudentCourse === c.courseId;
                          return (
                            <div key={c.courseId} className="att-student-course-item">
                              <button
                                type="button"
                                className={'list-row att-student-course-row' + (hasMarks ? ' clickable' : '')}
                                disabled={!hasMarks}
                                aria-expanded={hasMarks ? expanded : undefined}
                                onClick={() => hasMarks && setExpandedStudentCourse(expanded ? null : c.courseId)}
                              >
                                <span className="att-course-main">
                                  <span className="att-course-top">
                                    <span className="att-course-name">
                                      <span className="home-course-sq" style={{ background: courseColor(c.courseId), marginTop: 4 }} aria-hidden />
                                      <span className="att-course-title">{courseName(c.courseId)}</span>
                                    </span>
                                    <span className="att-course-right">
                                      <span className={'att-pct-num att-rate-' + rateTone(c.rate)}>{`${c.rate}%`}</span>
                                      {hasMarks && (
                                        <Icon name="chevDown" size={14} className={'home-details-chev muted' + (expanded ? ' open' : '')} />
                                      )}
                                    </span>
                                  </span>
                                  <span className="att-student-sub">
                                    <span className="tiny muted">{`${c.attended} of ${c.taken} attended`}</span>
                                    {hasMarks && (
                                      <span className="ch-row ch-wrap" style={{ gap: 5 }}>
                                        {counts(c.aDays.length, c.lDays.length, c.eDays.length)}
                                      </span>
                                    )}
                                  </span>
                                </span>
                              </button>
                              {expanded && (
                                <div className="att-student-dates-tray">
                                  {([
                                    ['Absent', c.aDays, 'danger'],
                                    ['Late', c.lDays, 'warn'],
                                    ['Excused', c.eDays, 'info'],
                                  ] as const).map(([label, days, tone]) => {
                                    if (days.length === 0) return null;
                                    return (
                                      <div key={label} className="att-student-date-group">
                                        <span className="tiny semibold muted">{label}</span>
                                        <div className="att-date-chips">
                                          {days.map((day) => (
                                            <span key={day} className={'att-date-chip ' + tone} title={niceDate(day)}>
                                              {shortDay(day)}
                                            </span>
                                          ))}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </Card>
                    )}
                  </div>
                </Dialog>
              )}

              {removingSheet && (() => {
                const mtg = meetings.find((m) => m.id === removingSheet.meetingId);
                const remaining = all
                  .filter((s) => s.courseId === removingSheet.courseId && s.id !== removingSheet.id)
                  .map((s) => s.dateKey)
                  .sort();
                const nextFirstDateKey = remaining[0] ?? '';
                return (
                  <ConfirmDialog
                    title="Remove this attendance?"
                    text={`${courseName(removingSheet.courseId)} · ${niceDate(removingSheet.dateKey)}${mtg ? ` ${clockText(mtg.startMinutes)}` : ''} goes back to not taken. The marks saved for it are deleted.`}
                    confirm="Remove"
                    danger
                    onClose={() => setRemovingSheet(null)}
                    onConfirm={() =>
                      run(
                        'Attendance removed.',
                        () =>
                          removeAttendance(
                            db,
                            state.classId,
                            removingSheet,
                            {
                              actorUid: state.myUid,
                              kind: 'ATTENDANCE_REMOVED',
                              text: `Removed attendance: ${courseName(removingSheet.courseId)} · ${niceDate(removingSheet.dateKey)}${mtg ? `, ${clockText(mtg.startMinutes)}` : ''} · originally by ${takerName(removingSheet.takenByUid)}`,
                            },
                            nextFirstDateKey,
                            remaining.length,
                          ),
                        () => {
                          setRemovingSheet(null);
                          if (remaining.length === 0) setOpenCourse(null);
                        },
                      )
                    }
                  />
                );
              })()}
            </Section>
          )}

          {untaken && (
            <ConfirmDialog
              title={`${untaken.length} ${untaken.length === 1 ? 'class has' : 'classes have'} no attendance yet`}
              text={
                <span className="att-untaken">
                  {untaken.slice(0, 6).map((u) => (
                    <span key={`${u.dateKey}|${u.courseId}`}>{`${niceDate(u.dateKey)} · ${courseName(u.courseId)}`}</span>
                  ))}
                  {untaken.length > 6 && <span className="ch-muted">{`and ${untaken.length - 6} more`}</span>}
                </span>
              }
              confirm="Export anyway"
              onClose={() => setUntaken(null)}
              onConfirm={() => {
                setUntaken(null);
                writeExport();
              }}
            />
          )}
        </>
      )}

      {takingTarget && (
        <AttendanceDialog
          state={state}
          meetings={meetings}
          initialDateKey={takingTarget.dateKey}
          initialMeetingId={takingTarget.meetingId}
          onClose={() => setTakingTarget(null)}
        />
      )}
    </div>
  );
}

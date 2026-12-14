import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BALANCE_VISIBILITIES, byLastName, listName, type BalanceVisibility, type LedgerRecord, type Member, type RecordType } from '../../data/models';
import { Ledger } from '../../domain/ledger';
import { leaderRoleNameOf } from '../../domain/permissions';
import { LEDGER_FILTERS, LedgerView, type ChargeBatch, type LedgerEntry, type LedgerFilter } from '../../domain/ledgerView';
import { formatMoney } from '../../domain/money';
import { dayOf, monthShort, parseDay, plusDays, today, weekday, weekdayShort } from '../../domain/dates';
import { Avatar, DetailLine, Dialog, Field, courseColorOf, hexColor } from '../common';
import { SearchInput } from '../../design';
import type { ClassState } from '../classroom/ClassContext';
import { ledgerStartsOnMine } from '../settings';

// ---------------------------------------------------------------- Labels, colors and dates

export const CHARGE_COLOR = '#B91C1C';
const PAYOUT_COLOR = '#CA8A04';
const WITHDRAW_COLOR = '#0369A1';

/** What the user sees for each record type. */
export function recordLabel(type: RecordType): string {
  switch (type) {
    case 'PAYMENT':
      return 'Payment';
    case 'CHARGE':
      return 'Charge students';
    case 'WITHDRAWAL':
      return 'Withdrawal';
    case 'EXPENSE':
      return 'Pay out from fund';
    case 'OPENING':
      return 'Opening balance';
  }
}

function recordColor(type: RecordType): string {
  switch (type) {
    case 'PAYMENT':
      return 'var(--income)';
    case 'CHARGE':
      return CHARGE_COLOR;
    case 'WITHDRAWAL':
      return WITHDRAW_COLOR;
    case 'EXPENSE':
      return PAYOUT_COLOR;
    case 'OPENING':
      return 'var(--income)';
  }
}

/** "Today", "Yesterday" or "Fri, Oct 16". */
export function dayHeader(millis: number): string {
  const day = dayOf(millis);
  const now = today();
  if (day === now) return 'Today';
  if (day === plusDays(now, -1)) return 'Yesterday';
  const { month, day: d } = parseDay(day);
  return `${weekdayShort(weekday(day))}, ${monthShort(month)} ${d}`;
}

/** "Oct 18, 2026" */
export function fullDate(millis: number): string {
  const { year, month, day } = parseDay(dayOf(millis));
  return `${monthShort(month)} ${day}, ${year}`;
}

/** Signed money text: "+₱100.00" or "−₱6.00". */
export function signedMoney(centavos: number): string {
  return centavos >= 0 ? '+' + formatMoney(centavos) : '−' + formatMoney(-centavos);
}

/** "Balance ₱26.00", "Owes ₱8.00" or "Settled". */
export function balanceText(centavos: number): string {
  if (centavos > 0) return 'Balance ' + formatMoney(centavos);
  if (centavos < 0) return 'Owes ' + formatMoney(-centavos);
  return 'Settled';
}

/** The signed-in officer's own balance in one line, such as "Your balance: ₱776.00" or "You owe ₱50.00". */
export function myBalanceLine(centavos: number): string {
  if (centavos < 0) return 'You owe ' + formatMoney(-centavos);
  if (centavos > 0) return 'Your balance: ' + formatMoney(centavos);
  return 'Your balance: settled';
}

/** The amount under a "Your balance" label: a plain amount when positive, otherwise "Owes ..." or "Settled". */
export function myBalanceValue(centavos: number): string {
  return centavos > 0 ? formatMoney(centavos) : balanceText(centavos);
}

const s = (n: number) => (n === 1 ? '' : 's');

// ---------------------------------------------------------------- Building blocks

/** A small mark for each record type, drawn on a 24 by 24 grid: plus, minus, an arrow out, and a bank note. */
const TYPE_MARKS: Record<RecordType, string[]> = {
  PAYMENT: ['M12 6v12', 'M6 12h12'],
  CHARGE: ['M6 12h12'],
  WITHDRAWAL: ['M7 17L17 7', 'M9 7h8v8'],
  EXPENSE: ['M3 7h18v10H3z', 'M12 9.5a2.5 2.5 0 1 1 0 5a2.5 2.5 0 1 1 0-5z'],
  OPENING: ['M6 12h12', 'M12 6v12'],
};

function TypeMark({ type, size }: { type: RecordType; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      {TYPE_MARKS[type].map((d) => (
        <path key={d} d={d} fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
      ))}
    </svg>
  );
}

/** The record type as a soft circle in its color, for rows with no person (class charges and pay-outs). */
export function TypeIcon({ type, size = 40 }: { type: RecordType; size?: number }) {
  return (
    <span className="type-icon" style={{ '--c': recordColor(type), width: size, height: size } as CSSProperties}>
      <TypeMark type={type} size={Math.round(size * 0.5)} />
    </span>
  );
}

/** An amount with a smaller peso sign, for the big numbers at the top of a card. */
function BigMoney({ centavos }: { centavos: number }) {
  const text = formatMoney(centavos);
  const sign = text.indexOf('₱');
  return (
    <div className="money-big">
      {text.slice(0, sign)}
      <span className="peso">₱</span>
      {text.slice(sign + 1)}
    </div>
  );
}

export function Tag({ text, color }: { text: string; color: string }) {
  return (
    <span className="tag" style={{ color, background: `color-mix(in srgb, ${color} 14%, transparent)` }}>
      {text}
    </span>
  );
}

/** One ledger line. Used on the Ledger tab and in "Recent" on Home. */
export function EntryRow({ entry, state, onClick, mine }: { entry: LedgerEntry; state: ClassState; onClick?: () => void; mine?: boolean }) {
  const paidOut = useMemo(() => Ledger.paidOutBatchIds(state.records), [state.records]);
  let title: string;
  let subtitle: string;
  const courseOf = (id: string) => state.courses.find((c) => c.id === id)?.name ?? '';
  // In a list of only the viewer's own records, their name on every row says nothing: the row leads with what it was for.
  const own = entry.kind === 'single' && entry.record.memberId === state.myUid && (!!mine || !state.seeAll);
  if (entry.kind === 'batch') {
    const each = entry.perMemberCentavos !== null ? ' × ' + formatMoney(entry.perMemberCentavos) : '';
    const course = courseOf(entry.courseId);
    title = entry.note.trim() || course || 'Charge';
    subtitle = `Charge · ${entry.count} student${s(entry.count)}${each}` + (course ? ` · ${course}` : '');
  } else {
    const r = entry.record;
    const withNote = (text: string) => text + (r.note.trim() ? ` · ${r.note}` : '');
    const course = courseOf(r.courseId);
    const note = r.note.trim();
    switch (own ? `OWN_${r.type}` : r.type) {
      case 'OWN_PAYMENT':
        [title, subtitle] = [note || 'Payment', note ? 'Payment' : ''];
        break;
      case 'OWN_WITHDRAWAL':
        [title, subtitle] = [note || 'Withdrawal', note ? 'Withdrawal' : ''];
        break;
      case 'OWN_OPENING':
        [title, subtitle] = [note || 'Opening balance', note ? 'Opening balance' : ''];
        break;
      case 'OWN_CHARGE':
        [title, subtitle] = [note || course || 'Charge', note && course ? `Charge · ${course}` : note || course ? 'Charge' : ''];
        break;
      case 'PAYMENT':
        [title, subtitle] = [r.memberName, withNote('Payment')];
        break;
      case 'WITHDRAWAL':
        [title, subtitle] = [r.memberName, withNote('Withdrawal from balance')];
        break;
      case 'EXPENSE':
        [title, subtitle] = [r.note.trim() || 'Pay-out', 'Paid out from fund' + (r.paidTo.trim() ? ` to ${r.paidTo}` : '')];
        break;
      case 'OPENING':
        [title, subtitle] = [r.memberName, withNote('Opening balance')];
        break;
      default:
        [title, subtitle] = [note || course || 'Charge', `Charge · ${r.memberName}` + (note && course ? ` · ${course}` : '')];
    }
  }
  const amount = LedgerView.displayAmount(entry);
  const voided = entry.kind === 'batch' ? entry.voided : entry.record.voidedAtMillis > 0;
  const struck = voided ? { textDecoration: 'line-through', opacity: 0.6 } : undefined;
  const photoOwner = entry.kind === 'single' && entry.record.memberId && !own ? entry.record : null;
  const role = photoOwner ? state.roleOf(state.members.find((m) => m.id === photoOwner.memberId)) : null;
  const courseColor = courseColorOf(state.courses.find((c) => c.id === (entry.kind === 'batch' ? entry.courseId : entry.record.courseId)));
  const content = (
    <>
      {photoOwner && (
        <Avatar photo={state.avatars.get(photoOwner.memberId)} name={photoOwner.memberName} color={hexColor(role?.colorHex, '#6B768A')} size={34} />
      )}
      <span className="grow ellipsis-box">
        <span className="ledger-row-title ellipsis" style={struck}>
          {courseColor && <span className="home-course-sq" style={{ background: courseColor, marginRight: 7 }} aria-hidden />}
          {title}
        </span>
        {subtitle && <span className="sub ellipsis">{subtitle}</span>}
      </span>
      <span className="end-col">
        <span className={'ledger-row-amt money ' + (amount >= 0 ? 'income' : 'expense')} style={struck}>{signedMoney(amount)}</span>
        {voided && <Tag text="Voided" color="var(--error)" />}
        {!voided &&
          entry.kind === 'batch' &&
          (paidOut.has(entry.batchId) ? <span className="tiny muted">Paid out</span> : <Tag text="Not yet paid out" color="var(--pending)" />)}
      </span>
    </>
  );
  return onClick ? (
    <button type="button" className="list-row" onClick={onClick}>
      {content}
    </button>
  ) : (
    <div className="list-row">{content}</div>
  );
}

function SummaryTile({ label, centavos }: { label: string; centavos: number }) {
  return (
    <div className="summary-tile">
      <span className="small soft ellipsis">{label}</span>
      <span className="bold">{formatMoney(centavos)}</span>
    </div>
  );
}

/** The class fund: Cash on hand, Net collected, Charged to members, what is waiting to be paid out, and the books check. */
export function FundSummaryCard({ records, title }: { records: LedgerRecord[]; title?: string }) {
  const withdrawn = Ledger.total(records, 'WITHDRAWAL');
  const difference = Ledger.booksDifference(records);
  return (
    <div className="card hero ledger-hero-card">
      {title && <div className="bold" style={{ fontSize: 17, marginBottom: 6 }}>{title}</div>}
      <div className="ledger-hero-head">
        <span className="small semibold muted">Cash on hand</span>
        <span className={'ledger-books-pill ' + (difference === 0 ? 'ok' : 'off')}>
          {difference === 0
            ? '✓ Books balanced'
            : `⚠ Books off by ${formatMoney(Math.abs(difference))}. A record may be missing or entered wrong.`}
        </span>
      </div>
      <BigMoney centavos={Ledger.cashOnHand(records)} />
      <div className="tiles ledger-tiles">
        <SummaryTile label="Net collected" centavos={Ledger.netCollected(records)} />
        <SummaryTile label="Charged to members" centavos={Ledger.total(records, 'CHARGE')} />
        <SummaryTile label="Waiting to be paid out" centavos={Ledger.awaitingPayout(records)} />
        <SummaryTile label="Available cash" centavos={Ledger.availableCash(records)} />
      </div>
      {withdrawn > 0 && (
        <div className="small muted ledger-withdrawn-note">
          {formatMoney(Ledger.total(records, 'PAYMENT'))} paid in, {formatMoney(withdrawn)} withdrawn.
        </div>
      )}
    </div>
  );
}

/** A member's own balance as the headline, with what they paid in and were charged. */
export function MyBalanceCard({ records, balanceCentavos, myUid }: { records: LedgerRecord[]; balanceCentavos: number; myUid: string }) {
  const mine = records.filter((r) => r.memberId === myUid);
  const owes = balanceCentavos < 0;
  const withdrawn = Ledger.total(mine, 'WITHDRAWAL');
  return (
    <div className={'card hero ledger-hero-card' + (owes ? ' owes hero-error' : '')}>
      <div className="ledger-hero-head">
        <span className="small semibold muted">{owes ? 'You owe' : 'Your balance'}</span>
        <span className={'home-bal-pill ' + (owes ? 'owes' : balanceCentavos > 0 ? 'credit' : 'settled')}>
          {owes ? 'Owes' : balanceCentavos > 0 ? 'Credit' : 'Settled'}
        </span>
      </div>
      <BigMoney centavos={owes ? -balanceCentavos : balanceCentavos} />
      <div className="small muted" style={{ marginTop: 2 }}>
        {owes ? 'Please settle it with your class officers.' : balanceCentavos > 0 ? 'Credit that will cover your next class charges.' : 'You are all settled.'}
      </div>
      <div className="tiles ledger-tiles">
        <SummaryTile label="You paid in" centavos={Ledger.total(mine, 'PAYMENT')} />
        <SummaryTile label="Charged to you" centavos={Ledger.total(mine, 'CHARGE')} />
      </div>
      {withdrawn > 0 && (
        <div className="small muted ledger-withdrawn-note">
          You withdrew {formatMoney(withdrawn)} in total.
        </div>
      )}
    </div>
  );
}

/**
 * The ledger card at the top of Home and Ledger. Officers who manage the ledger see the class fund;
 * everyone else sees what matters to them: their own balance, or what they owe.
 */
export function LedgerSummaryCard({ state }: { state: ClassState }) {
  return state.can('RECORDS_MANAGE') ? (
    <>
      <FundSummaryCard records={state.records} />
      {/* Treasurers see what they wrote, as the class sees it. */}
      <HowToPayCard state={state} />
    </>
  ) : (
    <>
      <MyBalanceCard records={state.records} balanceCentavos={state.balanceOf(state.myUid)} myUid={state.myUid} />
      <HowToPayCard state={state} />
    </>
  );
}

/** The payment instructions set in Ledger settings. Nothing when none are set. */
function HowToPayCard({ state }: { state: ClassState }) {
  if (!state.room?.paymentInfo.trim()) return null;
  return (
    <div className="card ledger-how-to-pay">
      <div className="tiny semibold muted" style={{ textTransform: 'uppercase', letterSpacing: '0.05em' }}>How to pay</div>
      <p style={{ margin: '5px 0 0', whiteSpace: 'pre-wrap', fontSize: 13.5, lineHeight: 1.5 }}>{state.room.paymentInfo}</p>
    </div>
  );
}

const VISIBILITY_LABELS: Record<BalanceVisibility, string> = {
  EVERYONE: 'The whole class',
  OFFICERS: 'Officers only',
  TREASURERS: 'Treasurers only',
};

/** Who may see every balance, and how to pay. Changed by anyone who manages the records. */
export function LedgerSettingsCard({ state, onSave }: { state: ClassState; onSave: (visibility: BalanceVisibility, paymentInfo: string) => void }) {
  const room = state.room;
  const [visibility, setVisibility] = useState<BalanceVisibility>(room?.balanceVisibility ?? 'EVERYONE');
  const [info, setInfo] = useState(room?.paymentInfo ?? '');
  const [open, setOpen] = useState(false);
  if (!room) return null;
  const changed = visibility !== room.balanceVisibility || info.trim() !== room.paymentInfo;
  return (
    <>
      <div className="card stack" style={{ gap: 10 }}>
        <div className="row" style={{ gap: 10 }}>
          <span className="bold grow">Ledger settings</span>
          <button type="button" className="btn outline small" onClick={() => setOpen(true)}>
            Edit
          </button>
        </div>
        <DetailLine label="Balances" value={VISIBILITY_LABELS[room.balanceVisibility]} width={110} />
        <DetailLine label="How to pay" value={room.paymentInfo.trim() || <span className="muted">Not set yet</span>} width={110} />
      </div>
      {open && (
        <Dialog
          title="Ledger settings"
          onClose={() => setOpen(false)}
          actions={
            <>
              <button className="btn text" onClick={() => setOpen(false)}>
                Cancel
              </button>
              <button className="btn solid" disabled={!changed} onClick={() => (onSave(visibility, info), setOpen(false))}>
                Save
              </button>
            </>
          }
        >
          <div className="stack">
            <Field label="Who can see every balance" help={`The ${leaderRoleNameOf(state.roles)} and treasurers always see everything.`}>
              <select value={visibility} onChange={(e) => setVisibility(e.target.value as BalanceVisibility)}>
                {BALANCE_VISIBILITIES.map((v) => (
                  <option key={v} value={v}>
                    {VISIBILITY_LABELS[v]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="How to pay (shown to the class)">
              <textarea value={info} rows={3} maxLength={500} placeholder="e.g. GCash 09XX XXX XXXX, or cash to the treasurer" onChange={(e) => setInfo(e.target.value)} />
            </Field>
          </div>
        </Dialog>
      )}
    </>
  );
}

// ---------------------------------------------------------------- Ledger tab

export function LedgerTab({
  state,
  onAddRecord,
  onDeleteRecord,
  onUndoCharge,
  onRecordPayout,
  onSaveSettings,
  extras,
  view = 'overview',
  claimsSection,
  statementSection,
}: {
  state: ClassState;
  onAddRecord?: () => void;
  /** Shown under the fund summary: the statement and the payment claims. */
  extras?: ReactNode;
  view?: 'overview' | 'claims' | 'statement';
  claimsSection?: ReactNode;
  statementSection?: ReactNode;
  onSaveSettings: (visibility: BalanceVisibility, paymentInfo: string) => void;
  onDeleteRecord: (record: LedgerRecord, reason: string) => void;
  onUndoCharge: (batch: ChargeBatch, reason: string) => void;
  onRecordPayout: (batchId: string) => void;
}) {
  const [params] = useSearchParams();
  const focusTx = params.get('focus') ?? '';
  const wantMine = params.get('mine') === '1';
  const isOfficer = state.can('RECORDS_MANAGE');
  const [filter, setFilter] = useState<LedgerFilter>(() => {
    if (wantMine || state.isIrregular) return 'MINE';
    if (focusTx.startsWith('tx:')) return 'ALL';
    return ledgerStartsOnMine(state.classId, !isOfficer) ? 'MINE' : 'ALL';
  });
  useEffect(() => {
    if (!focusTx.startsWith('tx:')) return;
    setSearch('');
    if (wantMine) setFilter('MINE');
    else setFilter('ALL');
  }, [focusTx, wantMine]);
  const orderedFilters = useMemo(() => {
    if (isOfficer) return LEDGER_FILTERS;
    const mineChip = LEDGER_FILTERS.find((f) => f.id === 'MINE');
    return mineChip ? [mineChip, ...LEDGER_FILTERS.filter((f) => f.id !== 'MINE')] : LEDGER_FILTERS;
  }, [isOfficer]);
  const activeFilter: LedgerFilter = state.isIrregular ? 'MINE' : filter;
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<LedgerEntry | null>(null);
  const filteredEntries = useMemo(() => LedgerView.filter(state.records, activeFilter, state.myUid), [state.records, activeFilter, state.myUid]);
  const entries = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return filteredEntries;
    const courseName = (id: string) => state.courses.find((c) => c.id === id)?.name ?? '';
    return filteredEntries.filter((e) => {
      const hay =
        e.kind === 'batch'
          ? `${e.note} ${courseName(e.courseId)} ${e.records.map((r) => r.memberName).join(' ')}`.toLowerCase()
          : `${e.record.memberName} ${e.record.note} ${e.record.paidTo} ${courseName(e.record.courseId)} ${recordLabel(e.record.type)}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [filteredEntries, search, state.courses]);
  let lastHeader = '';

  if (view === 'claims') {
    return <div className="ledger-tab">{claimsSection}</div>;
  }

  if (view === 'statement') {
    return (
      <div className="ledger-tab stack" style={{ gap: 16 }}>
        {statementSection}
        {state.can('RECORDS_MANAGE') && <LedgerSettingsCard key={`${state.room?.balanceVisibility}|${state.room?.paymentInfo}`} state={state} onSave={onSaveSettings} />}
      </div>
    );
  }

  return (
    <div className="ledger-tab ledger-split">
      <div className="stack ledger-main-col">
        {(state.records.length > 0 || (isOfficer && onAddRecord)) && (
          <div className="sched-controls-row">
            {state.records.length > 0 ? (
              <div className="grow" style={{ minWidth: 0 }}>
                <SearchInput aria-label="Search ledger" placeholder="Search by student, note or course" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
            ) : (
              <span className="grow" />
            )}
            {isOfficer && onAddRecord && (
              <button type="button" className="btn solid small sched-add-btn" onClick={onAddRecord}>
                + New record
              </button>
            )}
          </div>
        )}
        {!state.isIrregular && (
          <div className="chips" role="tablist" aria-label="Filter records">
            {orderedFilters.map((f) => (
              <button key={f.id} type="button" role="tab" aria-selected={f.id === activeFilter} className={'chip' + (f.id === activeFilter ? ' selected' : '')} onClick={() => setFilter(f.id)}>
                {f.label}
              </button>
            ))}
          </div>
        )}
        <div className="card flush ledger-list-card">
          {entries.length === 0 && (
            <p className="empty">
              {state.records.length === 0
                ? state.isIrregular
                  ? 'No records yet.'
                  : 'No records yet. Officers with the ledger permission can add one with "+ New record".'
                : search.trim()
                  ? 'Nothing matches your search.'
                  : activeFilter === 'MINE'
                    ? 'No transactions for you yet.'
                    : 'Nothing here for this filter.'}
            </p>
          )}
          {entries.map((entry) => {
            const header = dayHeader(entry.dateMillis);
            const showHeader = header !== lastHeader;
            lastHeader = header;
            return (
              <div key={entry.key}>
                {showHeader && <div className="section-label ledger-day-label">{header}</div>}
                <div data-focus-id={`tx:${entry.key}`}>
                  <EntryRow entry={entry} state={state} mine={activeFilter === 'MINE'} onClick={() => setSelected(entry)} />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="stack ledger-side">
        <div className="stack">
          <LedgerSummaryCard state={state} />
          {isOfficer && (() => {
            const myBal = state.balanceOf(state.myUid);
            return (
              <div className={'card balance-strip' + (myBal < 0 ? ' owes' : '')}>
                <span className={myBal < 0 ? 'grow ledger-bal-text money' : 'grow muted'}>
                  {myBal < 0 ? myBalanceLine(myBal) : 'Your balance'}
                </span>
                {myBal >= 0 && <span className="ledger-bal-text money">{myBalanceValue(myBal)}</span>}
              </div>
            );
          })()}
        </div>
        {extras}
        {!statementSection && isOfficer && <LedgerSettingsCard key={`${state.room?.balanceVisibility}|${state.room?.paymentInfo}`} state={state} onSave={onSaveSettings} />}
      </div>

      {selected && (
        <EntryDetailsDialog
          entry={selected}
          state={state}
          canManage={isOfficer}
          onDismiss={() => setSelected(null)}
          onDelete={(record, reason) => (setSelected(null), onDeleteRecord(record, reason))}
          onUndo={(batch, reason) => (setSelected(null), onUndoCharge(batch, reason))}
          onRecordPayout={(batchId) => (setSelected(null), onRecordPayout(batchId))}
        />
      )}
    </div>
  );
}

function EntryDetailsDialog({
  entry,
  state,
  canManage,
  onDismiss,
  onDelete,
  onUndo,
  onRecordPayout,
}: {
  entry: LedgerEntry;
  state: ClassState;
  canManage: boolean;
  onDismiss: () => void;
  onDelete: (record: LedgerRecord, reason: string) => void;
  onUndo: (batch: ChargeBatch, reason: string) => void;
  onRecordPayout: (batchId: string) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState('');
  const voided = entry.kind === 'batch' ? entry.voided : entry.record.voidedAtMillis > 0;
  const createdBy = (uid: string) => state.members.find((m) => m.id === uid)?.name ?? 'a former member';
  const payout = entry.kind === 'batch' ? LedgerView.payoutFor(entry.batchId, state.records) : null;
  // A charge that was paid out cannot be undone, and a single student's share of a charge is not deleted on its own.
  const removable = !voided && (entry.kind === 'batch' || !(entry.record.type === 'CHARGE' && entry.record.batchId));

  if (confirming) {
    return (
      <Dialog
        title={entry.kind === 'batch' ? 'Void this whole charge?' : 'Void this record?'}
        onClose={onDismiss}
        actions={
          <>
            <button className="btn text" onClick={onDismiss}>
              Cancel
            </button>
            <button className="btn text danger" disabled={!reason.trim()} onClick={() => (entry.kind === 'batch' ? onUndo(entry, reason.trim()) : onDelete(entry.record, reason.trim()))}>
              {entry.kind === 'batch' ? 'Void charge' : 'Void record'}
            </button>
          </>
        }
      >
        <p style={{ margin: 0 }}>
          {entry.kind === 'batch'
            ? `All ${entry.count} charges of "${entry.note}" stay in the list, crossed out, and the balances of those students go back up.` +
              (payout ? ' Its pay-out is voided as well.' : '')
            : 'The record stays in the list, crossed out, with your name and this reason. It is left out of every total. This cannot be undone.'}
        </p>
        <label className="small semibold muted" style={{ display: 'block', marginTop: 12 }}>
          Reason for voiding
          <textarea value={reason} maxLength={200} rows={2} style={{ display: 'block', width: '100%', marginTop: 4 }} onChange={(e) => setReason(e.target.value)} />
        </label>
      </Dialog>
    );
  }

  return (
    <Dialog
      title={recordLabel(entry.type)}
      onClose={onDismiss}
      actions={
        <>
          {canManage && removable && (
            <button className="btn text danger" style={{ marginRight: 'auto' }} onClick={() => setConfirming(true)}>
              {entry.kind === 'batch' ? 'Void charge' : 'Void record'}
            </button>
          )}
          {canManage && !voided && entry.kind === 'batch' && payout === null && (
            <button className="btn text" onClick={() => onRecordPayout(entry.batchId)}>
              Record pay-out
            </button>
          )}
          <button className="btn text" onClick={onDismiss}>
            Close
          </button>
        </>
      }
    >
      <div className="stack" style={{ gap: 6 }}>
        {voided && (
          <p className="error-text" style={{ margin: 0 }}>
            Voided
            {(() => {
              const r = entry.kind === 'batch' ? entry.records[0] : entry.record;
              return r ? ` by ${createdBy(r.voidedByUid)} on ${fullDate(r.voidedAtMillis)}: ${r.voidReason}` : '';
            })()}
          </p>
        )}
        {entry.kind === 'single' ? (
          <SingleDetails record={entry.record} state={state} createdBy={createdBy} />
        ) : (
          <>
            <DetailLine label="Description" value={entry.note} />
            {entry.perMemberCentavos !== null && <DetailLine label="Per student" value={formatMoney(entry.perMemberCentavos)} />}
            <DetailLine label="Students" value={String(entry.count)} />
            <DetailLine label="Total" value={formatMoney(entry.totalCentavos)} />
            {(() => {
              const course = state.courses.find((c) => c.id === entry.courseId);
              return course ? <DetailLine label="Course" value={course.name} /> : null;
            })()}
            <DetailLine label="Date" value={fullDate(entry.dateMillis)} />
            {entry.records[0]?.createdByUid && <DetailLine label="Recorded by" value={createdBy(entry.records[0].createdByUid)} />}
            <DetailLine
              label="Status"
              value={payout ? `Paid out ${fullDate(payout.dateMillis)}` + (payout.paidTo.trim() ? ` to ${payout.paidTo}` : '') : 'Not yet paid out'}
            />
            <hr className="divider" />
            <div className="small semibold muted" style={{ marginBottom: 4 }}>{`Charged (${entry.records.length})`}</div>
            <div className="ledger-charged-list">
              {entry.records.map((r) => (
                <div key={r.id} className="ledger-charged-row small">
                  <span className="ellipsis">{r.memberName}</span>
                  <span className="money semibold">{formatMoney(r.amountCentavos)}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}

function SingleDetails({ record: r, state, createdBy }: { record: LedgerRecord; state: ClassState; createdBy: (uid: string) => string }) {
  const charge = r.type === 'EXPENSE' ? LedgerView.chargeFor(r, state.records) : null;
  return (
    <>
      <DetailLine label="Amount" value={formatMoney(r.amountCentavos)} />
      {r.memberName.trim() && <DetailLine label="Member" value={r.memberName} />}
      {r.note.trim() && <DetailLine label={r.type === 'EXPENSE' ? 'For' : 'Note'} value={r.note} />}
      {r.paidTo.trim() && <DetailLine label="Paid to" value={r.paidTo} />}
      {r.type === 'EXPENSE' && <DetailLine label="Settles" value={charge ? `${charge.note} (${charge.count} students)` : 'A charge that no longer exists'} />}
      <DetailLine label="Date" value={fullDate(r.dateMillis)} />
      {r.createdByUid.trim() && <DetailLine label="Recorded by" value={createdBy(r.createdByUid)} />}
      {r.type === 'CHARGE' && r.batchId && (
        <p className="small muted" style={{ margin: 0 }}>
          This is one student's share of a charge. To remove it, undo the whole charge from the All filter.
        </p>
      )}
    </>
  );
}

/** The four kinds of record the + button offers. */
export function AddRecordChooser({ onPick, onDismiss }: { onPick: (type: RecordType) => void; onDismiss: () => void }) {
  const options: [RecordType, string][] = [
    ['PAYMENT', 'A student pays money in.'],
    ['CHARGE', 'Deduct an amount from each student, such as a quiz fee. You can charge by course.'],
    ['WITHDRAWAL', 'A student takes part of their balance out.'],
    ['EXPENSE', 'Pay a charge out in full, for example handing the quiz money to the professor.'],
    ['OPENING', 'What a student already had, or owed, before this class started using ClassHub.'],
  ];
  return (
    <Dialog
      title="New record"
      onClose={onDismiss}
      actions={
        <button className="btn text" onClick={onDismiss}>
          Cancel
        </button>
      }
    >
      {options.map(([type, description]) => (
        <button key={type} type="button" className="option-card" onClick={() => onPick(type)}>
          <TypeIcon type={type} />
          <span className="grow">
            <span className="bold" style={{ display: 'block' }}>{recordLabel(type)}</span>
            <span className="small muted">{description}</span>
          </span>
        </button>
      ))}
    </Dialog>
  );
}

/** Searchable list of members, last name first and sorted by it, showing each one's balance. */
export function MemberPickerDialog({ state, onPick, onDismiss }: { state: ClassState; onPick: (member: Member) => void; onDismiss: () => void }) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  // Either way of writing the name matches ("Ana Lim" or "Lim, Ana").
  const shown = byLastName(state.members).filter((m) => !q || m.name.toLowerCase().includes(q) || listName(m).toLowerCase().includes(q));
  return (
    <Dialog
      title="Choose a member"
      onClose={onDismiss}
      actions={
        <button className="btn text" onClick={onDismiss}>
          Cancel
        </button>
      }
    >
      <label className="field">
        <span>Search</span>
        <input value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
      </label>
      <div className="scroll-list">
        {shown.map((m) => (
          <button key={m.id} type="button" className="list-row" onClick={() => onPick(m)}>
            <Avatar photo={state.avatars.get(m.id)} name={m.name} color="var(--accent, #0F766E)" size={30} />
            <span className="grow">
              <span style={{ display: 'block' }}>{listName(m)}</span>
              <span className="sub">{balanceText(state.balanceOf(m.id))}</span>
            </span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}

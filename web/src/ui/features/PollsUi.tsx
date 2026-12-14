/*
 * Class Polls (inside the News tab): interactive single/multi-choice polls, optional anonymous voting,
 * cross-class shared polls with trusted partner classes, per-class notification toggles, percentage bars,
 * and an officer-only list of who has not voted (not on anonymous polls).
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { db } from '../../data/firebase';
import { friendlyMessage } from '../../data/errors';
import { tapHaptic } from '../../data/native';
import { byLastName, listName } from '../../data/models';
import { usePartnerClasses } from '../../data/partners';
import {
  POLL_MAX_OPTIONS,
  POLL_OPTION_MAX,
  POLL_QUESTION_MAX,
  castPollVote,
  createPoll,
  deletePoll,
  setPollClosed,
  updatePoll,
  updateSharedPollLocalTag,
  type Poll,
  type PollVote,
} from '../../data/polls';
import { myAccent } from '../settings';
import { isPollOpen, pollEligibleUids, tallyPoll, togglePollChoice } from '../../domain/pollLogic';
import { Button, Card, Notice, Switch } from '../../design';
import { ConfirmDialog, Dialog, Field, hexColor, shortDateTime } from '../common';
import { celebrateCreate } from '../motionFx';
import { useClass, type ClassState } from '../classroom/ClassContext';
import { MoreMenu } from '../MoreMenu';
import { SharedClassesHint, TagBadge, TagSelect } from './ForumUi';

function useRun() {
  const { actions } = useClass();
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const run = (success: string, work: () => Promise<unknown>, onDone?: () => void) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    work()
      .then(() => {
        if (success) actions.showNotice(success);
        onDone?.();
      })
      .catch((e) => actions.showNotice(friendlyMessage(e)))
      .finally(() => {
        inFlight.current = false;
        setBusy(false);
      });
  };
  return Object.assign(run, { busy });
}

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

export function PollsView({ state, polls, votes }: { state: ClassState; polls: Poll[] | undefined; votes: PollVote[] }) {
  const manage = state.can('ANNOUNCEMENTS_MANAGE');
  const [tag, setTag] = useState('*');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'closed'>('all');
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<{ poll: Poll; hasVotes: boolean } | null>(null);
  const [taggingShared, setTaggingShared] = useState<Poll | null>(null);
  const [deleting, setDeleting] = useState<Poll | null>(null);
  const run = useRun();
  const now = Date.now();

  const visible = useMemo(() => {
    return (polls ?? []).filter((p) => {
      if (!(manage || state.takes(p.courseId))) return false;
      if (tag !== '*' && p.courseId !== tag) return false;
      const open = isPollOpen(p, now);
      if (statusFilter === 'open' && !open) return false;
      if (statusFilter === 'closed' && open) return false;
      return true;
    });
  }, [polls, manage, state, tag, statusFilter, now]);

  return (
    <div className="stack news-feed">
      {(manage || (polls ?? []).length > 0) && (
        <div className="news-toolbar">
          <div className="news-toolbar-filters">
            {(polls ?? []).length > 0 && (
              <div className="home-work-tabs" role="tablist" aria-label="Filter polls by status">
                {([
                  ['all', 'All'],
                  ['open', 'Open'],
                  ['closed', 'Closed'],
                ] as const).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    role="tab"
                    aria-selected={statusFilter === k}
                    className={statusFilter === k ? 'active' : ''}
                    onClick={() => setStatusFilter(k)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            {(polls ?? []).length > 0 && state.courses.length > 0 && (
              <TagSelect state={state} value={tag} onChange={setTag} label="Tag" all />
            )}
          </div>
          {manage && (
            <Button size="small" icon="plus" onClick={() => setCreating(true)}>
              New poll
            </Button>
          )}
        </div>
      )}
      {polls && visible.length === 0 && (
        <Notice tone="info">
          {statusFilter === 'open'
            ? 'No open polls right now.'
            : statusFilter === 'closed'
              ? 'No closed polls yet.'
              : tag === '*'
                ? 'No polls yet.'
                : 'No polls with this tag.'}
        </Notice>
      )}
      {visible.map((poll) => (
        <PollCard
          key={poll.id}
          state={state}
          poll={poll}
          votes={votes.filter((v) => v.pollId === poll.id)}
          manage={manage}
          onEdit={(hasVotes) => setEditing({ poll, hasVotes })}
          onChangeTag={() => setTaggingShared(poll)}
          onToggleClosed={() => {
            const currentlyOpen = isPollOpen(poll, Date.now());
            run(
              currentlyOpen ? 'Poll closed.' : 'Poll reopened.',
              () => setPollClosed(db, state.myUid, state.classId, poll, currentlyOpen),
            );
          }}
          onDelete={() => setDeleting(poll)}
        />
      ))}
      {creating && <NewPollDialog state={state} onClose={() => setCreating(false)} />}
      {editing && (
        <EditPollDialog
          state={state}
          poll={editing.poll}
          hasVotes={editing.hasVotes}
          onClose={() => setEditing(null)}
        />
      )}
      {taggingShared && <SharedPollTagDialog state={state} poll={taggingShared} onClose={() => setTaggingShared(null)} />}
      {deleting && (
        <ConfirmDialog
          title={`Delete "${deleting.question}"?`}
          text={
            deleting.shared
              ? 'The poll and all its votes will be removed for everyone in all linked classes.'
              : 'The poll and all its votes will be removed for everyone in the class.'
          }
          confirm="Delete"
          danger
          onClose={() => setDeleting(null)}
          onConfirm={() => run('Poll deleted.', () => deletePoll(db, state.myUid, state.classId, deleting), () => setDeleting(null))}
        />
      )}
    </div>
  );
}

function PollCard({
  state,
  poll,
  votes,
  manage,
  onEdit,
  onChangeTag,
  onToggleClosed,
  onDelete,
}: {
  state: ClassState;
  poll: Poll;
  votes: PollVote[];
  manage: boolean;
  onEdit: (hasVotes: boolean) => void;
  onChangeTag: () => void;
  onToggleClosed: () => void;
  onDelete: () => void;
}) {
  const { actions } = useClass();
  const [showVoters, setShowVoters] = useState(false);
  const [showUnvoted, setShowUnvoted] = useState(false);
  const [optimistic, setOptimistic] = useState<number[] | null>(null);
  const [justVoted, setJustVoted] = useState<{ idx: number; key: number } | null>(null);
  const voteTimer = useRef<number | null>(null);
  const flushTimer = useRef<number | null>(null);
  const inFlight = useRef(false);
  const queued = useRef<number[] | null>(null);
  const lastWriteAt = useRef(0);
  useEffect(() => () => {
    if (voteTimer.current !== null) window.clearTimeout(voteTimer.current);
    if (flushTimer.current !== null) window.clearTimeout(flushTimer.current);
  }, []);
  const open = isPollOpen(poll, Date.now());
  const isHost = !poll.shared || poll.hostClassId === state.classId;
  const eligibleMembers = useMemo(
    () =>
      byLastName(
        poll.courseId
          ? state.members.filter((m) => !m.excludedCourseIds.includes(poll.courseId))
          : state.members.filter((m) => !m.irregular),
      ),
    [state.members, poll.courseId],
  );
  const myVote = votes.find((v) => v.uid === state.myUid);
  const serverChoices = myVote?.choices ?? [];
  const serverKey = [...serverChoices].sort((a, b) => a - b).join(',');
  const optimisticKey = optimistic ? [...optimistic].sort((a, b) => a - b).join(',') : null;
  const myChoices = optimistic ?? serverChoices;

  // Clear optimistic overlay seamlessly once the live snapshot catches up (prevents 1-frame flicker).
  useEffect(() => {
    if (optimisticKey !== null && !inFlight.current && queued.current === null && optimisticKey === serverKey) {
      setOptimistic(null);
    }
  }, [optimisticKey, serverKey]);

  // An anonymous poll's votes are private: its counts come from the poll itself, and only your own ballot loads.
  const tally = useMemo(() => {
    const base = !poll.anonymous
      ? tallyPoll(
          poll,
          votes,
          pollEligibleUids(
            eligibleMembers.map((m) => m.id),
            votes,
            !!poll.shared,
          ),
        )
      : (() => {
          const counts = poll.options.map((_, i) => Math.max(0, poll.tally?.[String(i)] ?? 0));
          const totalVotes = counts.reduce((a, b) => a + b, 0);
          return {
            counts,
            totalVotes,
            totalVoters: Math.max(0, poll.voters ?? 0),
            votedUids: new Set<string>(),
            unvotedUids: [] as string[],
          };
        })();
    if (optimistic === null) return base;
    const counts = base.counts.map((c, i) =>
      Math.max(0, c + Number(optimistic.includes(i)) - Number(serverChoices.includes(i))),
    );
    const totalVotes = counts.reduce((a, b) => a + b, 0);
    const voterDelta = Number(optimistic.length > 0) - Number(serverChoices.length > 0);
    const totalVoters = Math.max(0, base.totalVoters + voterDelta);
    return { ...base, counts, totalVotes, totalVoters };
  }, [poll, votes, eligibleMembers, optimistic, serverChoices]);
  const authorName =
    state.members.find((m) => m.id === poll.createdByUid)?.name ??
    (poll.shared && poll.hostClassId ? `${poll.linkedClasses?.[poll.hostClassId]?.name ?? 'Partner class'} officer` : 'An officer');
  const unvotedMembers = poll.anonymous ? [] : eligibleMembers.filter((m) => !tally.votedUids.has(m.id));
  const denom = poll.multi ? Math.max(1, tally.totalVoters) : Math.max(1, tally.totalVotes);
  const linkedList = poll.shared
    ? (poll.linkedClassIds ?? []).map((cid, idx) => ({
        classId: cid,
        ...(poll.linkedClasses?.[cid] ?? { name: cid, tag: `S${idx + 1}` }),
      }))
    : [];

  async function flushVote() {
    if (inFlight.current) return;
    const target = queued.current;
    if (target === null) return;
    const minGap = poll.anonymous ? 650 : 250;
    const wait = minGap - (Date.now() - lastWriteAt.current);
    if (wait > 0) {
      if (flushTimer.current !== null) window.clearTimeout(flushTimer.current);
      flushTimer.current = window.setTimeout(() => {
        flushTimer.current = null;
        void flushVote();
      }, wait);
      return;
    }
    queued.current = null;
    inFlight.current = true;
    lastWriteAt.current = Date.now();
    try {
      const voterMeta = poll.shared
        ? {
            name: state.me ? listName(state.me) : 'Member',
            tag: poll.linkedClasses?.[state.classId]?.tag ?? guessSectionTag(state.room?.name ?? ''),
          }
        : undefined;
      await castPollVote(db, state.classId, poll, state.myUid, target, voterMeta);
      // Wait briefly for the live snapshot to match before clearing optimistic state.
      if (queued.current === null) {
        if (flushTimer.current !== null) window.clearTimeout(flushTimer.current);
        flushTimer.current = window.setTimeout(() => {
          flushTimer.current = null;
          if (!inFlight.current && queued.current === null) setOptimistic(null);
        }, 900);
      }
    } catch (e) {
      queued.current = null;
      setOptimistic(null);
      actions.showNotice(friendlyMessage(e));
    } finally {
      inFlight.current = false;
      if (queued.current !== null) void flushVote();
    }
  }

  function pick(index: number) {
    if (!open) return;
    const next = togglePollChoice(myChoices, index, poll.multi, poll.maxChoices);
    if (next.length === myChoices.length && next.every((v, i) => v === myChoices[i])) {
      actions.showNotice(`You can pick up to ${poll.maxChoices} choices.`);
      return;
    }
    tapHaptic('light');
    setOptimistic(next);
    setJustVoted((prev) => ({ idx: index, key: (prev?.key ?? 0) + 1 }));
    if (voteTimer.current !== null) window.clearTimeout(voteTimer.current);
    voteTimer.current = window.setTimeout(() => setJustVoted(null), 680);
    queued.current = next;
    void flushVote();
  }

  return (
    <Card data-focus-id={`poll:${poll.id}`} className={'news-poll-card' + (!open ? ' closed' : '')}>
      <div className="stack" style={{ gap: 11 }}>
        <div className="card-head">
          <div className="stack" style={{ gap: 5, minWidth: 0, flex: 1 }}>
            <div className="news-meta-line">
              <span className={open ? 'news-status-accent' : 'news-status-warn'}>
                {open ? 'Open' : 'Closed'}
              </span>
              {open && poll.closesAtMillis ? (
                <>
                  <span aria-hidden>·</span>
                  <span>{`Closes ${shortDateTime(poll.closesAtMillis)}`}</span>
                </>
              ) : null}
              {poll.anonymous && (
                <>
                  <span aria-hidden>·</span>
                  <span>Anonymous</span>
                </>
              )}
              {poll.multi && (
                <>
                  <span aria-hidden>·</span>
                  <span>{`Up to ${poll.maxChoices} choices`}</span>
                </>
              )}
            </div>
            <div className="news-poll-title" style={{ overflowWrap: 'anywhere' }}>
              {poll.question}
            </div>
            <div className="news-meta-line">
              {poll.courseId && state.courses.some((c) => c.id === poll.courseId) && (
                <>
                  <TagBadge state={state} courseId={poll.courseId} />
                  <span aria-hidden>·</span>
                </>
              )}
              <span>{`${authorName} · ${shortDateTime(poll.createdAtMillis)}`}</span>
              {poll.shared && (
                <>
                  <span aria-hidden>·</span>
                  <SharedClassesHint linkedList={linkedList} currentClassId={state.classId} />
                </>
              )}
            </div>
          </div>
          <MoreMenu
            label={`More for "${poll.question}"`}
            title={poll.question}
            items={[
              manage && isHost && { label: 'Edit poll', icon: 'edit', onClick: () => onEdit(tally.totalVoters > 0) },
              manage && !isHost && state.courses.length > 0 && { label: 'Change course tag', icon: 'edit', onClick: onChangeTag },
              manage && { label: open ? 'Close poll' : 'Reopen poll', icon: 'lock', onClick: onToggleClosed },
              manage && isHost && { label: 'Delete', icon: 'trash', danger: true, onClick: onDelete },
            ]}
          />
        </div>

        <div className="stack" style={{ gap: 8 }}>
          {poll.options.map((label, idx) => {
            const chosen = myChoices.includes(idx);
            const count = tally.counts[idx] ?? 0;
            const pct = tally.totalVoters > 0 ? Math.round((count / denom) * 100) : 0;
            const optionVoters = !poll.anonymous && showVoters
              ? votes
                  .filter((v) => v.choices.includes(idx))
                  .map((v) => {
                    const local = state.members.find((m) => m.id === v.uid);
                    const name = local ? listName(local) : v.name || 'Classmate';
                    const cid = v.classId || (local ? state.classId : '');
                    const tag = poll.shared ? (v.tag || (cid ? poll.linkedClasses?.[cid]?.tag : '')) : '';
                    return { uid: v.uid, name, classId: cid, tag };
                  })
                  .sort((a, b) => a.name.localeCompare(b.name))
              : [];
            return (
              <div key={idx} className="stack" style={{ gap: 6 }}>
                <button
                  type="button"
                  className={'poll-opt' + (poll.multi ? ' multi' : '') + (chosen ? ' chosen' : '') + (justVoted?.idx === idx ? ' just-voted' : '')}
                  disabled={!open}
                  aria-pressed={chosen}
                  onClick={() => pick(idx)}
                >
                  <span className="poll-bar" style={{ width: `${pct}%` }} aria-hidden />
                  <span className="poll-radio" aria-hidden>
                    {chosen && <span className="poll-check-glyph">✓</span>}
                  </span>
                  <span className="poll-label">{label}</span>
                  <span className="poll-pct">{`${pct}% (${count})`}</span>
                </button>
                {optionVoters.length > 0 && (
                  <div className="poll-chips" style={{ paddingLeft: 6 }}>
                    {optionVoters.map((v) => (
                      <span key={v.uid} className="poll-name-chip" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <span>{v.uid === state.myUid ? `${v.name} (you)` : v.name}</span>
                        {v.tag && (
                          <span
                            className="grp-sec-tag"
                            style={classTintStyle(state, v.classId, poll.linkedClasses?.[v.classId]?.accentColor)}
                          >
                            {v.tag}
                          </span>
                        )}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="news-card-footer">
          <span className="ch-small ch-muted">
            {poll.shared
              ? `${tally.totalVoters} voted`
              : `${tally.totalVoters} of ${eligibleMembers.length} voted`}
          </span>
          <div className="ch-row ch-wrap ch-gap-1" style={{ alignItems: 'center' }}>
            {!poll.anonymous && tally.totalVoters > 0 && (
              <button type="button" className="btn text small" onClick={() => setShowVoters(!showVoters)}>
                {showVoters ? 'Hide voters ▴' : 'Show voters ▾'}
              </button>
            )}
            {manage && unvotedMembers.length > 0 && (
              <button type="button" className="btn text small" onClick={() => setShowUnvoted(!showUnvoted)}>
                {poll.shared
                  ? `Not voted in this class (${unvotedMembers.length}) ${showUnvoted ? '▴' : '▾'}`
                  : `Not voted yet (${unvotedMembers.length}) ${showUnvoted ? '▴' : '▾'}`}
              </button>
            )}
          </div>
        </div>

        {manage && showUnvoted && unvotedMembers.length > 0 && (
          <div className="poll-unvoted">
            <span className="tiny bold muted" style={{ textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              {poll.shared
                ? `Not voted in this class (${unvotedMembers.length}) · Officers only`
                : `Not voted yet (${unvotedMembers.length}) · Officers only`}
            </span>
            <div className="poll-chips">
              {unvotedMembers.map((m) => (
                <span key={m.id} className="poll-name-chip">
                  {listName(m)}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}

function NewPollDialog({ state, onClose }: { state: ClassState; onClose: () => void }) {
  const run = useRun();
  const partners = usePartnerClasses(db, state.classId, true).data ?? [];
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [courseId, setCourseId] = useState('');
  const [multi, setMulti] = useState(false);
  const [maxChoices, setMaxChoices] = useState(2);
  const [anonymous, setAnonymous] = useState(false);
  const [closeDate, setCloseDate] = useState('');
  const [selectedPartnerIds, setSelectedPartnerIds] = useState<string[]>([]);
  const [notifyOwnClass, setNotifyOwnClass] = useState(true);
  const [notifyPartners, setNotifyPartners] = useState(true);

  const selectedPartners = useMemo(
    () => partners.filter((p) => selectedPartnerIds.includes(p.partnerClassId)),
    [partners, selectedPartnerIds],
  );
  const togglePartner = (partnerClassId: string, on: boolean) => {
    setSelectedPartnerIds((prev) =>
      on ? (prev.includes(partnerClassId) ? prev : [...prev, partnerClassId].slice(0, 3)) : prev.filter((id) => id !== partnerClassId),
    );
  };

  const filledOptions = options.map((o) => o.trim()).filter(Boolean);
  const valid = !!question.trim() && filledOptions.length >= 2;
  const updateOption = (i: number, value: string) => setOptions((prev) => prev.map((x, idx) => (idx === i ? value.slice(0, POLL_OPTION_MAX) : x)));
  const removeOption = (i: number) => setOptions((prev) => (prev.length <= 2 ? prev : prev.filter((_, idx) => idx !== i)));

  function save() {
    if (!valid) return;
    const closesAtMillis = closeDate ? new Date(`${closeDate}T23:59:59+08:00`).getTime() : 0;
    const ownName = state.room?.name ?? '';
    run(
      selectedPartners.length > 0 ? 'Shared poll created.' : 'Poll created.',
      () =>
        createPoll(db, state.myUid, state.classId, {
          question,
          options,
          courseId,
          courseName: state.courses.find((c) => c.id === courseId)?.name ?? '',
          multi,
          maxChoices,
          anonymous,
          closesAtMillis,
          notifyOwnClass,
          partnerClasses: selectedPartners,
          notifyPartners,
          hostClassName: ownName,
          hostTag: guessSectionTag(ownName),
          hostAccentColor: state.room?.accentColor ?? '',
        }),
      () => {
        celebrateCreate('poll', selectedPartners.length > 0 ? 'Shared poll live' : 'Poll live');
        onClose();
      },
    );
  }

  return (
    <Dialog
      title="New poll"
      onClose={run.busy ? () => undefined : onClose}
      actions={
        <>
          <button type="button" className="btn text" disabled={run.busy} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn solid" disabled={!valid || run.busy} onClick={save}>
            {run.busy ? 'Creating…' : 'Create poll'}
          </button>
        </>
      }
    >
      <div className="stack">
        <Field label="Question">
          <input
            value={question}
            maxLength={POLL_QUESTION_MAX}
            placeholder="e.g. Preferred schedule for FCO dry-run?"
            onChange={(e) => setQuestion(e.target.value)}
          />
        </Field>
        <div className="stack" style={{ gap: 8 }}>
          <span className="small semibold muted">Choices</span>
          {options.map((opt, i) => (
            <div key={i} className="row" style={{ gap: 6 }}>
              <input
                className="input grow"
                value={opt}
                maxLength={POLL_OPTION_MAX}
                placeholder={`Choice ${i + 1}`}
                onChange={(e) => updateOption(i, e.target.value)}
              />
              {options.length > 2 && (
                <button type="button" className="btn text small danger" aria-label={`Remove choice ${i + 1}`} onClick={() => removeOption(i)}>
                  ✕
                </button>
              )}
            </div>
          ))}
          {options.length < POLL_MAX_OPTIONS && (
            <button type="button" className="btn outline small" style={{ alignSelf: 'flex-start' }} onClick={() => setOptions([...options, ''])}>
              + Add choice
            </button>
          )}
        </div>
        {state.courses.length > 0 && (
          <Field label="Course tag / Who votes">
            <TagSelect state={state} value={courseId} onChange={setCourseId} label="Course tag" />
          </Field>
        )}
        {partners.length > 0 && (
          <div className="stack" style={{ gap: 6 }}>
            <span className="small semibold muted">Include partner classes</span>
            {partners.map((p) => (
              <Switch
                key={p.partnerClassId}
                checked={selectedPartnerIds.includes(p.partnerClassId)}
                onChange={(on) => togglePartner(p.partnerClassId, on)}
                label={p.name}
                description="Members in this partner class can view and vote on this poll."
              />
            ))}
          </div>
        )}
        <Switch checked={multi} onChange={setMulti} label="Allow multiple choices" />
        {multi && (
          <Field label="Maximum choices per student">
            <select value={Math.min(maxChoices, Math.max(2, filledOptions.length))} onChange={(e) => setMaxChoices(Number(e.target.value))}>
              {Array.from({ length: Math.max(1, filledOptions.length - 1) }, (_, i) => i + 2).map((n) => (
                <option key={n} value={n}>
                  Up to {n}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Switch
          checked={anonymous}
          onChange={setAnonymous}
          label="Anonymous votes"
          description="Hide who voted for each choice. When off, members can see who voted for what."
        />
        <Field label="Close automatically after (optional)">
          <input type="date" min={toManilaDateInput(Date.now())} value={closeDate} onChange={(e) => setCloseDate(e.target.value)} />
        </Field>
        <div className="stack" style={{ gap: 6 }}>
          <span className="small semibold muted">Notifications</span>
          <Switch
            checked={notifyOwnClass}
            onChange={setNotifyOwnClass}
            label={`Notify ${state.room?.name || 'this class'}`}
            description="Send a push notification to members of this class."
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
      </div>
    </Dialog>
  );
}

function toManilaDateInput(ms: number): string {
  if (!ms || ms <= 0) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(ms));
  const y = parts.find((p) => p.type === 'year')?.value ?? '';
  const m = parts.find((p) => p.type === 'month')?.value ?? '';
  const d = parts.find((p) => p.type === 'day')?.value ?? '';
  return y && m && d ? `${y}-${m}-${d}` : '';
}

function EditPollDialog({
  state,
  poll,
  hasVotes,
  onClose,
}: {
  state: ClassState;
  poll: Poll;
  hasVotes: boolean;
  onClose: () => void;
}) {
  const run = useRun();
  const initialCount = poll.options.length;
  const [question, setQuestion] = useState(poll.question);
  const [options, setOptions] = useState<string[]>(() => [...poll.options]);
  const [courseId, setCourseId] = useState(poll.courseId);
  const [multi, setMulti] = useState(poll.multi);
  const [maxChoices, setMaxChoices] = useState(Math.max(2, poll.maxChoices));
  const [closeDate, setCloseDate] = useState(() => toManilaDateInput(poll.closesAtMillis));

  const filledOptions = options.map((o) => o.trim()).filter(Boolean);
  // After votes, a multiple-choice poll stays one and its limit only goes up: a lower limit would leave
  // ballots holding more choices than the poll allows.
  const keepMulti = hasVotes && poll.multi;
  const minPick = keepMulti ? Math.max(2, poll.maxChoices) : 2;
  const existingKept = !hasVotes || options.slice(0, initialCount).every((o) => o.trim().length > 0);
  const valid = !!question.trim() && filledOptions.length >= 2 && existingKept;
  const updateOption = (i: number, value: string) =>
    setOptions((prev) => prev.map((x, idx) => (idx === i ? value.slice(0, POLL_OPTION_MAX) : x)));
  const canRemoveOption = (i: number) => options.length > 2 && (!hasVotes || i >= initialCount);
  const removeOption = (i: number) => {
    if (!canRemoveOption(i)) return;
    setOptions((prev) => prev.filter((_, idx) => idx !== i));
  };

  function save() {
    if (!valid) return;
    const closesAtMillis = closeDate ? new Date(`${closeDate}T23:59:59+08:00`).getTime() : 0;
    run(
      'Poll updated.',
      () =>
        updatePoll(db, state.myUid, state.classId, poll, {
          question,
          options,
          courseId,
          courseName: state.courses.find((c) => c.id === courseId)?.name ?? '',
          multi,
          maxChoices,
          closesAtMillis,
        }),
      onClose,
    );
  }

  return (
    <Dialog
      title="Edit poll"
      onClose={run.busy ? () => undefined : onClose}
      actions={
        <>
          <button type="button" className="btn text" disabled={run.busy} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn solid" disabled={!valid || run.busy} onClick={save}>
            {run.busy ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <div className="stack">
        <Field label="Question">
          <input
            value={question}
            maxLength={POLL_QUESTION_MAX}
            placeholder="Poll question"
            onChange={(e) => setQuestion(e.target.value)}
          />
        </Field>
        <div className="stack" style={{ gap: 8 }}>
          <span className="small semibold muted">Choices</span>
          {hasVotes && (
            <span className="tiny muted">
              Existing choices cannot be removed after votes have been cast. You can still rename them or add new choices.
            </span>
          )}
          {options.map((opt, i) => (
            <div key={i} className="row" style={{ gap: 6 }}>
              <input
                className="input grow"
                value={opt}
                maxLength={POLL_OPTION_MAX}
                placeholder={`Choice ${i + 1}`}
                onChange={(e) => updateOption(i, e.target.value)}
              />
              {canRemoveOption(i) && (
                <button
                  type="button"
                  className="btn text small danger"
                  aria-label={`Remove choice ${i + 1}`}
                  onClick={() => removeOption(i)}
                >
                  ✕
                </button>
              )}
            </div>
          ))}
          {options.length < POLL_MAX_OPTIONS && (
            <button
              type="button"
              className="btn outline small"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => setOptions([...options, ''])}
            >
              + Add choice
            </button>
          )}
        </div>
        {state.courses.length > 0 && (
          <Field label="Course tag / Who votes">
            <TagSelect state={state} value={courseId} onChange={setCourseId} label="Course tag" />
          </Field>
        )}
        <Switch checked={multi} onChange={setMulti} label="Allow multiple choices" disabled={keepMulti} />
        {multi && (
          <Field label="Maximum choices per student">
            <select
              value={Math.min(Math.max(maxChoices, minPick), Math.max(minPick, filledOptions.length))}
              onChange={(e) => setMaxChoices(Number(e.target.value))}
            >
              {Array.from({ length: Math.max(1, filledOptions.length - minPick + 1) }, (_, i) => i + minPick).map((n) => (
                <option key={n} value={n}>
                  Up to {n}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Close automatically after (optional)">
          <input type="date" min={toManilaDateInput(Date.now())} value={closeDate} onChange={(e) => setCloseDate(e.target.value)} />
        </Field>
      </div>
    </Dialog>
  );
}

function SharedPollTagDialog({ state, poll, onClose }: { state: ClassState; poll: Poll; onClose: () => void }) {
  const run = useRun();
  const [courseId, setCourseId] = useState(poll.courseId);
  return (
    <Dialog
      title="Course tag for this class"
      onClose={run.busy ? () => undefined : onClose}
      actions={
        <>
          <button type="button" className="btn text" disabled={run.busy} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn solid"
            disabled={run.busy}
            onClick={() => run('Course tag updated.', () => updateSharedPollLocalTag(db, state.classId, poll, courseId), onClose)}
          >
            Save
          </button>
        </>
      }
    >
      <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>
          {`Pick which course in ${state.room?.name || 'this class'} this shared poll applies to.`}
        </p>
        <Field label="Course tag">
          <TagSelect state={state} value={courseId} onChange={setCourseId} label="Course tag" />
        </Field>
      </div>
    </Dialog>
  );
}

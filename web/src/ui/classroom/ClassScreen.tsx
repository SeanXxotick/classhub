import { FileViewerScreen, ScheduleFileViewerScreen, SubmissionFileViewerScreen } from '../contents/FileViewer';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { ContentItem, JoinRequest, Member, Permission, ScheduleItem } from '../../data/models';
import { db } from '../../data/firebase';
import { useAnnouncements, useClaims, useCommentsSince, useMyComments } from '../../data/features';
import { useForum, useForumAnswersSince, useForumAuthors } from '../../data/forum';
import { useGroupings, type Grouping } from '../../data/groupings';
import { usePartnerClasses, usePartnerRosters, type PartnerMemberEntry } from '../../data/partners';
import { useMyBallots, usePolls, usePollVotes, useSharedPolls, type Poll } from '../../data/polls';
import { matchCourseByName } from '../../domain/courseMatch';
import { buildRouletteSteps, pickRandomIndex, playRouletteReveal, playRouletteTick } from '../../domain/roulette';
import { isPollOpen } from '../../domain/pollLogic';
import { useSharedAnnouncements } from '../../data/sharedAnnouncements';
import { forumUnseen } from '../../domain/forumUnseen';
import { markTabsSeen, useTabsSeen } from '../../data/tabsSeen';
import { countLabel, groupingAttentionCount, SEEN_TABS, unseenCounts, type SeenTab } from '../../domain/tabCounts';
import { AttendanceCard, ClaimsCard, ClassWeekBadge, NewsTab, RemindersCard, StatementCard, TimetableCard, TodayCard } from '../features/FeatureUi';
import { GroupingsView } from '../features/GroupingsUi';
import { InviteDialog } from './InviteDialog';
import { Ledger } from '../../domain/ledger';
import { LedgerView, type LedgerEntry } from '../../domain/ledgerView';
import { formatMoney } from '../../domain/money';
import { ScheduleLogic } from '../../domain/scheduleLogic';
import { ScheduleView, type ScheduleFilter } from '../../domain/scheduleView';
import { dayOf, monthLong, parseDay, weekday, weekdayLong, type DayKey } from '../../domain/dates';
import { Avatar, ConfirmDialog, CourseDot, DetailLine, Dialog, Icon, Loading, RoleChip, TopBar, courseColorOf, hexColor, shortDateTime } from '../common';
import { Icon as DesignIcon, SearchInput } from '../../design';
import { activeTheme, effectiveClassAccent, myAccent, setPinned, setViewAsMember, startTab, useSettingsVersion } from '../settings';
import { ContentFormScreen, ContentsTab, openLink } from '../contents/ContentsUi';
import { AddRecordChooser, balanceText, dayHeader as ledgerDayHeader, LedgerTab, signedMoney } from '../ledger/LedgerUi';
import { ChargeStudentsScreen, RecordRoute } from '../ledger/RecordForms';
import { kindLabel, longDay, monthDay, ScheduleDetailsDialog, ScheduleFormScreen, ScheduleTab } from '../schedule/ScheduleUi';
import { ClassProvider, useClass, type ClassState } from './ClassContext';
import { byLastName, listName, PERMISSIONS } from '../../data/models';
import { CLASS_TABS, tabShownIn, type ClassTabId } from './classTabs';
import { HistoryScreen } from './HistoryScreen';
import { ClassSettingsScreen, CoursesScreen, MemberDetailScreen, permissionLabel, RoleEditorScreen, RolesScreen } from './ManageScreens';
import { MyCoursesScreen, MySettingsScreen } from './MySettingsScreen';
import { SetupChecklist, Welcome } from './Onboarding';
import { ThemeHeroSprite } from './ThemeHeroSprite';
import { useMyClasses } from '../classes/ClassesScreens';
import { useAvatars, useClassAccents } from '../../data/photoRepo';

/** Phone top bar title: the class name that opens a menu to switch class or go to All classes (the sidebar does this on desktop). */
function PhoneClassTitle({ state, name }: { state: ClassState; name: string }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const { classes } = useMyClasses(state.myUid);
  const ids = useMemo(() => classes?.map((c) => c.classId) ?? [], [classes]);
  const accents = useClassAccents(ids);
  useSettingsVersion();
  const go = (to: string) => {
    setOpen(false);
    navigate(to);
  };
  return (
    <>
      <span className="wide-only">{name}</span>
      <button
        type="button"
        className="phone-class-title phone-only"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="ellipsis">{name}</span>
        <DesignIcon name="chevDown" size={16} className={'class-switcher-chev' + (open ? ' open' : '')} />
      </button>
      {open &&
        createPortal(
          <>
            <div className="phone-class-scrim" onClick={() => setOpen(false)} />
            <div className="class-dropdown-menu phone-class-menu" role="menu" aria-label="Switch class">
              <button type="button" role="menuitem" className="class-dropdown-item" onClick={() => go('/')}>
                <span className="grow ellipsis">All classes</span>
              </button>
              {classes && classes.length > 0 && <div className="class-dropdown-sep" role="separator" />}
              <div className="class-dropdown-list">
                {(classes ?? []).map((c) => {
                  const current = c.classId === state.classId;
                  const color = hexColor(effectiveClassAccent(myAccent(c.classId) ?? accents.get(c.classId)));
                  return (
                    <button
                      key={c.classId}
                      type="button"
                      role="menuitemradio"
                      aria-checked={current}
                      className={'class-dropdown-item' + (current ? ' active' : '')}
                      onClick={() => (current ? setOpen(false) : go(`/class/${c.classId}`))}
                    >
                      <span className="home-course-sq" style={{ background: color, marginTop: 0 }} aria-hidden />
                      <span className="grow ellipsis">{c.className}</span>
                      {current && <DesignIcon name="check" size={15} className="class-dropdown-check" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </>,
          document.body,
        )}
    </>
  );
}

const s = (n: number) => (n === 1 ? '' : 's');

/** /class/:classId/* : keeps the class live for every screen inside it, in the class's accent color. */
export function ClassRoute({ uid }: { uid: string }) {
  const { classId = '' } = useParams();
  return (
    <ClassProvider key={classId} classId={classId} uid={uid}>
      <ClassFrame />
    </ClassProvider>
  );
}

function ClassFrame() {
  const { state, actions } = useClass();
  useSettingsVersion();
  const navigate = useNavigate();
  const [navCounts, setNavCounts] = useState<Partial<Record<ClassTabId, number>>>({});
  const rawClassAccent = hexColor(myAccent(state.classId) ?? state.room?.accentColor);
  const accent = hexColor(effectiveClassAccent(rawClassAccent));

  // Removed from the class, or the class was deleted: forget it and go back to My classes.
  useEffect(() => {
    if (!state.removed) return;
    actions.forgetClass();
    setPinned(state.classId, false);
    navigate('/', { replace: true });
  }, [state.removed, state.classId, actions, navigate]);

  // The browser tab shows the class's name.
  const roomName = state.room?.name;
  useEffect(() => {
    if (!roomName) return;
    document.title = `${roomName} · ClassHub`;
    return () => {
      document.title = 'ClassHub';
    };
  }, [roomName]);

  return (
    <div className="accented ch-accented class-frame" style={{ '--accent': accent, '--ch-accent': accent, '--class-accent': rawClassAccent } as CSSProperties}>
      <ClassSidebarPortal state={state} accent={accent} counts={navCounts} />
      <Routes>
        <Route index element={<ClassScreen onCountsChange={setNavCounts} />} />
        <Route path="member/:memberId" element={<MemberDetailScreen />} />
        <Route path="roles" element={<RolesScreen />} />
        <Route path="roles/:roleId" element={<RoleEditorScreen />} />
        <Route path="courses" element={<CoursesScreen />} />
        <Route path="settings" element={<ClassSettingsScreen />} />
        <Route path="history" element={<HistoryScreen />} />
        <Route path="mine" element={<MySettingsScreen />} />
        <Route path="mine/courses" element={<MyCoursesScreen />} />
        <Route path="record/:type" element={<RecordRoute />} />
        <Route path="charge" element={<ChargeStudentsScreen />} />
        <Route path="content/:contentId" element={<ContentFormScreen />} />
        <Route path="file/:contentId" element={<FileViewerScreen />} />
        <Route path="submission-file/:submissionId" element={<SubmissionFileViewerScreen />} />
        <Route path="schedule-file/:itemId/:fileKey" element={<ScheduleFileViewerScreen />} />
        <Route path="schedule/:itemId" element={<ScheduleFormScreen />} />
        <Route path="*" element={<ClassScreen onCountsChange={setNavCounts} />} />
      </Routes>
    </div>
  );
}

/** Portals the active class's section links and Manage shortcuts into the desktop sidebar. */
function ClassSidebarPortal({
  state,
  accent,
  counts,
}: {
  state: ClassState;
  accent: string;
  counts: Partial<Record<ClassTabId, number>>;
}) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setSlot(document.getElementById('class-sidebar-slot'));
  }, []);
  const room = state.room;
  if (!slot || !room || !state.me) return null;

  const base = `/class/${state.classId}`;
  const isIndex = pathname === base || pathname === `${base}/`;
  const tabs = CLASS_TABS.filter((t) => tabShownIn(t.id, room));
  const wanted = params.get('tab') ?? startTab(state.classId) ?? 'HOME';
  const activeTab: ClassTabId | null = isIndex ? tabs.find((t) => t.id === wanted)?.id ?? 'HOME' : null;
  const canRoles = state.can('ROLES_MANAGE');
  const canSettings = state.can('CLASS_SETTINGS');
  const goTab = (id: ClassTabId) => {
    const query = id === 'HOME' && !startTab(state.classId) ? '' : `?tab=${id}`;
    navigate(`${base}${query}`, { replace: isIndex });
  };

  return createPortal(
    <div className="accented ch-accented side-class-nav" style={{ '--accent': accent, '--ch-accent': accent } as CSSProperties}>
      <nav className="side-nav-group" aria-label="Class sections">
        <div className="side-label">Workspace</div>
        {tabs.map((t) => {
          const active = activeTab === t.id;
          const n = active ? 0 : counts[t.id] ?? 0;
          return (
            <button
              key={t.id}
              type="button"
              className={'side-item' + (active ? ' active' : '')}
              aria-current={active ? 'page' : undefined}
              title={t.label}
              onClick={() => goTab(t.id)}
            >
              <Icon name={t.icon} size={20} />
              <span className="side-item-label">{t.label}</span>
              {n > 0 && <span className="side-count">{countLabel(n)}</span>}
            </button>
          );
        })}
      </nav>
      {(canRoles || canSettings) && (
        <nav className="side-nav-group" aria-label="Manage class">
          <div className="side-label">Manage</div>
          {canSettings && (
            <button
              type="button"
              className={'side-item' + (pathname.startsWith(`${base}/courses`) ? ' active' : '')}
              title={`Courses (${state.courses.length})`}
              onClick={() => navigate(`${base}/courses`)}
            >
              <Icon name="ic_sched_book" size={20} />
              <span className="side-item-label">Courses</span>
              <span className="side-item-meta tiny muted">{state.courses.length}</span>
            </button>
          )}
          {canRoles && (
            <button
              type="button"
              className={'side-item' + (pathname.startsWith(`${base}/roles`) ? ' active' : '')}
              title={`Roles (${state.roles.length})`}
              onClick={() => navigate(`${base}/roles`)}
            >
              <Icon name="ic_tab_members" size={20} />
              <span className="side-item-label">Roles</span>
              <span className="side-item-meta tiny muted">{state.roles.length}</span>
            </button>
          )}
          {canSettings && (
            <button
              type="button"
              className={'side-item' + (pathname.startsWith(`${base}/settings`) ? ' active' : '')}
              title="Class settings"
              onClick={() => navigate(`${base}/settings`)}
            >
              <Icon name="ic_my_settings" size={20} />
              <span className="side-item-label">Settings</span>
            </button>
          )}
          {canSettings && (
            <button
              type="button"
              className={'side-item' + (pathname.startsWith(`${base}/history`) ? ' active' : '')}
              title="History log"
              onClick={() => navigate(`${base}/history`)}
            >
              <Icon name="ic_sched_clock" size={20} />
              <span className="side-item-label">History</span>
            </button>
          )}
        </nav>
      )}
    </div>,
    slot,
  );
}

function ClassScreen({ onCountsChange }: { onCountsChange?: (c: Partial<Record<ClassTabId, number>>) => void }) {
  const { state, actions } = useClass();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [choosingRecord, setChoosingRecord] = useState(false);
  useSettingsVersion();
  const room = state.room;
  const base = `/class/${state.classId}`;

  // Opens on the tab chosen in My settings (Home if none, or if that tab was turned off).
  const tabs = CLASS_TABS.filter((t) => tabShownIn(t.id, room));
  const wanted = params.get('tab') ?? startTab(state.classId) ?? 'HOME';
  const tab: ClassTabId = tabs.find((t) => t.id === wanted)?.id ?? 'HOME';
  // The day picked in the schedule's week strip; adding a schedule item starts on it.
  const dayParam = params.get('day');
  const scheduleDay: DayKey | null = dayParam && /^\d{4}-\d{2}-\d{2}$/.test(dayParam) ? dayParam : null;

  const setTab = (id: ClassTabId) => setParams(id === 'HOME' && !startTab(state.classId) ? {} : { tab: id }, { replace: true });
  const setScheduleDay = (day: DayKey | null) => setParams(day ? { tab: 'SCHEDULE', day } : { tab: 'SCHEDULE' }, { replace: true });
  const viewParam = params.get('view') ?? '';
  const schedView: 'deliverables' | 'timetable' | 'attendance' =
    viewParam === 'timetable' || viewParam === 'attendance' ? viewParam : 'deliverables';
  const setSchedView = (v: 'deliverables' | 'timetable' | 'attendance') =>
    setParams(v === 'deliverables' ? { tab: 'SCHEDULE' } : { tab: 'SCHEDULE', view: v }, { replace: true });
  const ledgerView: 'overview' | 'claims' | 'statement' =
    viewParam === 'claims' || viewParam === 'statement' ? viewParam : 'overview';
  const setLedgerView = (v: 'overview' | 'claims' | 'statement') =>
    setParams(v === 'overview' ? { tab: 'LEDGER' } : { tab: 'LEDGER', view: v }, { replace: true });

  const onToggleDone = (item: ScheduleItem, done: boolean) => actions.setDone(item, done);

  // The red counts: what is new on each tab since this user last opened it (domain/tabCounts).
  const hasMe = !!state.me;
  const ledgerManage = hasMe && state.can('RECORDS_MANAGE');
  const pendingClaimsCount = (useClaims(db, state.classId, state.myUid, hasMe && tab === 'LEDGER', ledgerManage).data ?? []).filter((c) => c.status === 'PENDING').length;
  const seen = useTabsSeen(db, state.myUid, state.classId);
  const newsOn = hasMe && tabs.some((t) => t.id === 'NEWS');
  const localPosts = useAnnouncements(db, state.classId, newsOn).data ?? [];
  const sharedAnnouncements = useSharedAnnouncements(db, state.classId, newsOn, false, state.courses);
  const posts = [...localPosts, ...sharedAnnouncements.posts];
  const localPolls = usePolls(db, state.classId, newsOn).data ?? [];
  const homeVotesOn = newsOn && tab === 'HOME';
  const sharedPolls = useSharedPolls(db, state.classId, state.myUid, newsOn, homeVotesOn, state.courses);
  const localPollVotesRes = usePollVotes(db, state.classId, homeVotesOn);
  const localBallotsRes = useMyBallots(db, state.classId, state.myUid, homeVotesOn);
  const allPolls = [...localPolls, ...sharedPolls.polls];
  const localPollVotesReady = localPollVotesRes.data !== undefined && localBallotsRes.data !== undefined;
  const myVotedPollIds = useMemo(() => {
    const ids = new Set<string>();
    const collect = (list: readonly { pollId: string; uid: string; choices: readonly number[] }[] | undefined) => {
      if (!list) return;
      for (const v of list) {
        if (v.uid === state.myUid && v.choices.length > 0) ids.add(v.pollId);
      }
    };
    collect(localPollVotesRes.data);
    collect(localBallotsRes.data);
    collect(sharedPolls.votes);
    return ids;
  }, [localPollVotesRes.data, localBallotsRes.data, sharedPolls.votes, state.myUid]);
  const groupings = useGroupings(db, state.classId, hasMe).data ?? [];
  const groupActions = groupingAttentionCount(groupings, state.myUid, state.can('MEMBERS_MANAGE'), state.takes);
  const newComments = useCommentsSince(db, state.classId, seen?.NEWS ?? 0, newsOn && !!seen).data ?? [];
  const myComments = useMyComments(db, state.classId, state.myUid, newsOn && !!seen).data ?? [];
  // The Forum counts on the News tab too: new questions, and answers or replies to this member's posts.
  const allQuestions = useForum(db, state.classId, state.can('ANNOUNCEMENTS_MANAGE'), newsOn).data ?? [];
  const questions = state.can('ANNOUNCEMENTS_MANAGE') ? allQuestions : allQuestions.filter((q) => state.takes(q.courseId));
  const myForumIds = new Set((useForumAuthors(db, state.classId, state.myUid, false, newsOn).data ?? []).map((a) => a.id));
  const forumAnswers = useForumAnswersSince(db, state.classId, seen?.NEWS ?? 0, newsOn && !!seen).data ?? [];
  const forumNew = forumUnseen(questions, forumAnswers, state.myUid, myForumIds, seen?.NEWS ?? 0).total;
  const tabCounts = unseenCounts({
    seen,
    myUid: state.myUid,
    records: state.records,
    schedule: state.schedule,
    contents: state.contents,
    posts,
    polls: allPolls,
    comments: newComments,
    myCommentIds: new Set(myComments.map((c) => c.id)),
    joinRequests: state.can('MEMBERS_MANAGE') ? state.joinRequests.length : 0,
    pendingSubmissions: state.can('CONTENTS_MANAGE') ? state.contentSubmissions.length : 0,
    groupActions,
    isIrregular: state.isIrregular,
    takes: state.takes,
  });
  const counts = { ...tabCounts, NEWS: tabCounts.NEWS + forumNew };
  const countsKey = `${counts.LEDGER}|${counts.SCHEDULE}|${counts.CONTENTS}|${counts.NEWS}|${counts.MEMBERS}`;
  useEffect(() => {
    onCountsChange?.(counts);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [countsKey, onCountsChange]);
  // The open tab never shows a count.
  const countOf = (id: ClassTabId) => (id === tab || id === 'HOME' ? 0 : counts[id]);
  const tabLabel = (id: ClassTabId, label: string) => {
    const n = countOf(id);
    return n === 0 ? undefined : `${label}, ${n} ${id === 'MEMBERS' ? 'need attention' : 'new'}`;
  };
  // The first visit since counts began starts every tab at zero, so old posts never count.
  const firstVisit = seen === null;
  useEffect(() => {
    if (hasMe && firstVisit) markTabsSeen(db, state.myUid, state.classId, SEEN_TABS).catch(() => undefined);
  }, [hasMe, firstVisit, state.myUid, state.classId]);
  // Opening a tab clears its count; so does leaving it, for what came in while it was open.
  useEffect(() => {
    const open = tab as SeenTab;
    if (!hasMe || !SEEN_TABS.includes(open)) return;
    const mark = () => {
      markTabsSeen(db, state.myUid, state.classId, [open]).catch(() => undefined);
    };
    mark();
    return mark;
  }, [tab, hasMe, state.myUid, state.classId]);

  const focusParam = params.get('focus') ?? '';
  useEffect(() => {
    if (!focusParam) return;
    let done = false;
    let clearHighlightTimer: number | null = null;
    const selector = `[data-focus-id="${CSS.escape(focusParam)}"]`;

    const trigger = (el: HTMLElement) => {
      done = true;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (!focusParam.startsWith('meeting:')) {
        el.classList.remove('ch-focus-highlight');
        // Force reflow so rapid consecutive clicks replay the animation.
        void el.offsetWidth;
        el.classList.add('ch-focus-highlight');
        clearHighlightTimer = window.setTimeout(() => {
          el.classList.remove('ch-focus-highlight');
        }, 2200);
      }
      setParams(
        (prev) => {
          if (!prev.has('focus')) return prev;
          const next = new URLSearchParams(prev);
          next.delete('focus');
          return next;
        },
        { replace: true },
      );
    };

    const tryFind = () => {
      if (done) return true;
      const el = document.querySelector<HTMLElement>(selector);
      if (el) {
        window.requestAnimationFrame(() => trigger(el));
        return true;
      }
      return false;
    };

    let obs: MutationObserver | null = null;
    let giveUpTimer: number | null = null;
    if (!tryFind()) {
      obs = new MutationObserver(() => {
        if (tryFind() && obs) {
          obs.disconnect();
          obs = null;
        }
      });
      obs.observe(document.body, { childList: true, subtree: true });
      giveUpTimer = window.setTimeout(() => {
        obs?.disconnect();
        obs = null;
      }, 2500);
    }

    return () => {
      done = true;
      obs?.disconnect();
      if (giveUpTimer !== null) window.clearTimeout(giveUpTimer);
      if (clearHighlightTimer !== null) window.clearTimeout(clearHighlightTimer);
    };
  }, [focusParam, tab, setParams]);

  const activeTabMeta = tabs.find((t) => t.id === tab);
  return (
    <>
      <TopBar
        title={room ? <PhoneClassTitle state={state} name={room.name} /> : ''}
        subtitle={activeTabMeta && activeTabMeta.id !== 'HOME' ? activeTabMeta.label : undefined}
        desktopHidden={tab === 'HOME'}
        actions={
          room && (
            <span className="topbar-actions-group">
              <button
                className={tab === 'HOME' ? 'icon-btn phone-only' : 'icon-btn'}
                title="My settings for this class"
                aria-label="My settings for this class"
                onClick={() => navigate(`${base}/mine`)}
              >
                <Icon name="ic_my_settings" />
              </button>
            </span>
          )
        }
      />
      <div className={'page' + (tab === 'HOME' ? ' page-home' : '')}>
        {state.previewAsMember && (
          <div className="preview-member-bar" role="status">
            <span className="small semibold">Viewing as a regular member</span>
            <button type="button" className="btn outline small" onClick={() => setViewAsMember(state.classId, false)}>
              Exit preview
            </button>
          </div>
        )}
        {room && !state.loading && (
          <nav className="tabs wide-only" aria-label="Class sections">
            {tabs.map((t) => (
              <button key={t.id} type="button" data-tour={`tab-${t.id}`} className={'tab' + (t.id === tab ? ' selected' : '')} aria-current={t.id === tab ? 'page' : undefined} aria-label={tabLabel(t.id, t.label)} onClick={() => setTab(t.id)}>
                <Icon name={t.icon} size={20} />
                {t.label}
                {countOf(t.id) > 0 && <span className="tab-count" aria-hidden>{countLabel(countOf(t.id))}</span>}
              </button>
            ))}
          </nav>
        )}
        {room && state.me && !state.loading && !state.error && <Welcome state={state} />}
        {state.loading ? (
          <Loading />
        ) : state.error ? (
          <p className="error-text center" style={{ padding: 32 }}>{state.error}</p>
        ) : !room || !state.me ? null : tab === 'HOME' ? (
          <HomeTab
            state={state}
            posts={posts}
            polls={allPolls}
            myVotedPollIds={myVotedPollIds}
            localPollVotesReady={localPollVotesReady}
            sharedVotesLoaded={sharedPolls.votesLoaded}
            onSeeLedger={(focusKey, mineOnly) => {
              const p: Record<string, string> = { tab: 'LEDGER' };
              if (focusKey) p.focus = `tx:${focusKey}`;
              if (mineOnly) p.mine = '1';
              setParams(p, { replace: true });
            }}
            onSeeLedgerSettings={() => setParams({ tab: 'LEDGER', view: 'statement' }, { replace: true })}
            onSeeSchedule={() => setTab('SCHEDULE')}
            onSeeOverdue={() => setParams({ tab: 'SCHEDULE', filter: 'OVERDUE' }, { replace: true })}
            onSeeTimetable={(meetingId, dateKey) => {
              const p: Record<string, string> = { tab: 'SCHEDULE', view: 'timetable' };
              if (dateKey) p.day = dateKey;
              if (meetingId) p.focus = `meeting:${meetingId}`;
              setParams(p, { replace: true });
            }}
            onSeeCourseContents={(courseId) => setParams({ tab: 'CONTENTS', course: courseId }, { replace: true })}
            onSeeNews={(postId) => {
              const p: Record<string, string> = { tab: 'NEWS' };
              if (postId) p.focus = `post:${postId}`;
              setParams(p, { replace: true });
            }}
            onSeePolls={(pollId) => {
              const p: Record<string, string> = { tab: 'NEWS', polls: '1' };
              if (pollId) p.focus = `poll:${pollId}`;
              setParams(p, { replace: true });
            }}
            onToggleDone={onToggleDone}
          />
        ) : tab === 'NEWS' ? (
          <NewsTab state={state} />
        ) : tab === 'MEMBERS' ? (
          <MembersTab state={state} groupings={groupings} groupActions={groupActions} onApprove={actions.approveRequest} onReject={actions.rejectRequest} onOpenMember={(id) => navigate(`${base}/member/${id}`)} />
        ) : tab === 'LEDGER' ? (
          <div className="stack" style={{ gap: 16 }}>
            <div className="ch-segmented ch-full news-switch" role="tablist" aria-label="Ledger sections">
              <button type="button" role="tab" aria-selected={ledgerView === 'overview'} className={ledgerView === 'overview' ? 'ch-selected' : ''} onClick={() => setLedgerView('overview')}>
                Overview
              </button>
              <button type="button" role="tab" aria-selected={ledgerView === 'claims'} className={ledgerView === 'claims' ? 'ch-selected' : ''} onClick={() => setLedgerView('claims')}>
                Claims
                {pendingClaimsCount > 0 && <span className="news-count">{countLabel(pendingClaimsCount)}</span>}
              </button>
              <button type="button" role="tab" aria-selected={ledgerView === 'statement'} className={ledgerView === 'statement' ? 'ch-selected' : ''} onClick={() => setLedgerView('statement')}>
                Statement
              </button>
            </div>
            <LedgerTab
              state={state}
              view={ledgerView}
              onAddRecord={() => setChoosingRecord(true)}
              claimsSection={
                <div className="stack" style={{ gap: 16 }}>
                  <ClaimsCard state={state} />
                  <RemindersCard state={state} />
                </div>
              }
              statementSection={<StatementCard state={state} />}
              onDeleteRecord={actions.deleteRecord}
              onUndoCharge={actions.undoCharge}
              onSaveSettings={(visibility, info) => actions.saveLedgerSettings(visibility, info)}
              onRecordPayout={(batchId) => navigate(`${base}/record/EXPENSE?batch=${encodeURIComponent(batchId)}`)}
            />
          </div>
        ) : tab === 'SCHEDULE' ? (
          <div className="stack" style={{ gap: 16 }}>
            <div className="ch-segmented ch-full news-switch" role="tablist" aria-label="Schedule sections">
              <button type="button" role="tab" aria-selected={schedView === 'deliverables'} className={schedView === 'deliverables' ? 'ch-selected' : ''} onClick={() => setSchedView('deliverables')}>
                Deliverables
              </button>
              <button type="button" role="tab" aria-selected={schedView === 'timetable'} className={schedView === 'timetable' ? 'ch-selected' : ''} onClick={() => setSchedView('timetable')}>
                Timetable
              </button>
              <button type="button" role="tab" aria-selected={schedView === 'attendance'} className={schedView === 'attendance' ? 'ch-selected' : ''} onClick={() => setSchedView('attendance')}>
                Attendance
              </button>
            </div>
            {schedView === 'deliverables' ? (
              <ScheduleTab
                state={state}
                selectedDay={scheduleDay}
                initialFilter={(params.get('filter') as ScheduleFilter | null) ?? undefined}
                onSelectDay={setScheduleDay}
                onAdd={() => navigate(`${base}/schedule/new` + (scheduleDay ? `?day=${scheduleDay}` : ''))}
                onEdit={(id) => navigate(`${base}/schedule/${id}`)}
                onToggleDone={onToggleDone}
                onSetCancelled={actions.setCancelled}
              />
            ) : schedView === 'timetable' ? (
              <TimetableCard state={state} />
            ) : (
              <AttendanceCard state={state} />
            )}
          </div>
        ) : (
          <ContentsTab
            state={state}
            onAdd={() => navigate(`${base}/content/new`)}
            onSubmit={() => navigate(`${base}/content/submit`)}
            onEdit={(id) => navigate(`${base}/content/${id}`)}
            onNotice={actions.showNotice}
          />
        )}
      </div>

      {room && (
        <nav className="bottom-nav phone-only" aria-label="Class sections">
          {tabs.map((t) => (
            <button key={t.id} type="button" data-tour={`tab-${t.id}`} className={t.id === tab ? 'selected' : ''} aria-current={t.id === tab ? 'page' : undefined} aria-label={tabLabel(t.id, t.label)} onClick={() => setTab(t.id)}>
              <span className="nav-icon">
                <Icon name={t.icon} size={24} />
                {countOf(t.id) > 0 && <span className="tab-count" aria-hidden>{countLabel(countOf(t.id))}</span>}
              </span>
              {t.label}
            </button>
          ))}
        </nav>
      )}

      {choosingRecord && (
        <AddRecordChooser
          onPick={(type) => {
            setChoosingRecord(false);
            navigate(type === 'CHARGE' ? `${base}/charge` : `${base}/record/${type}`);
          }}
          onDismiss={() => setChoosingRecord(false)}
        />
      )}
    </>
  );
}

// ---------------------------------------------------------------- Home

function HomeTab({
  state,
  posts,
  polls,
  myVotedPollIds,
  localPollVotesReady,
  sharedVotesLoaded,
  onSeeLedger,
  onSeeLedgerSettings,
  onSeeSchedule,
  onSeeOverdue,
  onSeeTimetable,
  onSeeCourseContents,
  onSeeNews,
  onSeePolls,
  onToggleDone,
}: {
  state: ClassState;
  posts: { id: string; title: string; body: string; pinned: boolean; courseId: string; createdByUid: string; createdByName?: string; createdAtMillis: number; shared?: boolean; linkedClasses?: Record<string, { tag: string }> }[];
  polls: Poll[];
  myVotedPollIds: ReadonlySet<string>;
  localPollVotesReady: boolean;
  sharedVotesLoaded: ReadonlySet<string>;
  onSeeLedger: (focusKey?: string, mineOnly?: boolean) => void;
  onSeeLedgerSettings: () => void;
  onSeeSchedule: () => void;
  onSeeOverdue: () => void;
  onSeeTimetable: (meetingId?: string, dateKey?: string) => void;
  onSeeCourseContents: (courseId: string) => void;
  onSeeNews: (postId?: string) => void;
  onSeePolls: (pollId?: string) => void;
  onToggleDone: (item: ScheduleItem, done: boolean) => void;
}) {
  const { actions } = useClass();
  const navigate = useNavigate();
  const [confirmNewCode, setConfirmNewCode] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [openedScheduleId, setOpenedScheduleId] = useState<string | null>(null);
  const [workTab, setWorkTab] = useState<'todo' | 'done'>('todo');
  const [countdownIdx, setCountdownIdx] = useState(0);
  const [balanceExpanded, setBalanceExpanded] = useState(false);
  const [permsExpanded, setPermsExpanded] = useState(false);
  const room = state.room!;
  const base = `/class/${state.classId}`;
  const canRoles = state.can('ROLES_MANAGE');
  const canCourses = state.can('CLASS_SETTINGS');
  const [now, setNow] = useState(() => Date.now());
  const todayKey = dayOf(now);
  const todayParts = parseDay(todayKey);
  const heroDate = `${weekdayLong(weekday(todayKey))}, ${monthLong(todayParts.month)} ${todayParts.day}`;

  // Home is personal: an officer who sees every course still gets only their own here.
  const mySchedule = state.schedule.filter((i) => state.takes(i.courseId));
  const overdueItems = ScheduleView.filter(mySchedule, 'OVERDUE', now, state.myDone);
  const upcomingItems = ScheduleView.filter(mySchedule, 'UPCOMING', now, state.myDone);
  const upcomingTests = ScheduleLogic.upcomingAssessments(mySchedule, now, state.myDone);
  const activeTest = upcomingTests.length > 0 ? upcomingTests[Math.min(countdownIdx, upcomingTests.length - 1)] : null;
  const activeTestLive = room.scheduleEnabled && !!activeTest && ScheduleLogic.isLiveCountdown(activeTest, now);
  useEffect(() => {
    const interval = activeTestLive ? 1000 : 60_000;
    const id = window.setInterval(() => setNow(Date.now()), interval);
    return () => window.clearInterval(id);
  }, [activeTestLive]);
  const todoItems = upcomingItems;
  const doneItems = ScheduleView.filter(mySchedule, 'DONE', now, state.myDone);
  const shownWork = (workTab === 'todo' ? todoItems : doneItems).slice(0, 4);
  const moreWorkCount = (workTab === 'todo' ? todoItems.length : doneItems.length) - shownWork.length;

  const ledgerOfficer = state.can('RECORDS_MANAGE');
  const myBal = state.balanceOf(state.myUid);
  const myRecords = useMemo(() => state.records.filter((r) => r.memberId === state.myUid), [state.records, state.myUid]);
  const myPaid = Ledger.total(myRecords, 'PAYMENT');
  const myCharged = Ledger.total(myRecords, 'CHARGE');
  const myWithdrawn = Ledger.total(myRecords, 'WITHDRAWAL');
  const fundCash = Ledger.cashOnHand(state.records);
  const fundDiff = Ledger.booksDifference(state.records);
  const fundWaiting = Ledger.awaitingPayout(state.records);
  const fundAvailable = Ledger.availableCash(state.records);
  const fundNet = Ledger.netCollected(state.records);
  const fundCharged = Ledger.total(state.records, 'CHARGE');
  const liveRecords = useMemo(() => Ledger.live(state.records), [state.records]);
  const recent = (ledgerOfficer ? LedgerView.entries(liveRecords) : LedgerView.filter(liveRecords, 'MINE', state.myUid)).slice(0, 3);
  const defaultRoleName = state.roles.find((r) => r.id === room.defaultRoleId)?.name ?? 'Member';
  const visiblePosts = useMemo(
    () =>
      posts
        .filter((p) => state.takes(p.courseId))
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAtMillis - a.createdAtMillis),
    [posts, state],
  );
  const firstPost = visiblePosts[0] ?? null;
  const unvotedPoll = useMemo(() => {
    const open = polls
      .filter((p) => {
        if (!state.takes(p.courseId)) return false;
        if (!isPollOpen(p, now)) return false;
        const ready = p.shared ? sharedVotesLoaded.has(p.id) : localPollVotesReady;
        if (!ready) return false;
        return !myVotedPollIds.has(p.id);
      })
      .sort((a, b) => b.createdAtMillis - a.createdAtMillis);
    return open[0] ?? null;
  }, [polls, state, now, sharedVotesLoaded, localPollVotesReady, myVotedPollIds]);
  const secondPost = !unvotedPoll ? visiblePosts[1] ?? null : null;
  const openedSchedule = openedScheduleId ? state.schedule.find((i) => i.id === openedScheduleId) : undefined;
  const activePerms = PERMISSIONS.filter((p) => moduleOn(state, p));
  const hasAnyPerm = activePerms.some((p) => state.can(p));
  const shareCode = () => setInviteOpen(true);

  const txMeta = (entry: LedgerEntry) => {
    const courseOf = (id: string) => state.courses.find((c) => c.id === id);
    const roleColorOf = (memberId: string) => {
      const m = state.members.find((x) => x.id === memberId);
      return hexColor(m ? state.roleOf(m)?.colorHex : undefined, '#6B768A');
    };
    const amount = LedgerView.displayAmount(entry);
    const voided = entry.kind === 'batch' ? entry.voided : entry.record.voidedAtMillis > 0;
    const dateLabel = ledgerDayHeader(entry.dateMillis);
    if (entry.kind === 'batch') {
      const course = courseOf(entry.courseId);
      const title = entry.note.trim() || course?.name || 'Charge';
      const solo = entry.records.length === 1 ? entry.records[0] : null;
      return {
        title,
        sub: `${dateLabel} · Charge (${entry.count} student${s(entry.count)})`,
        courseColor: courseColorOf(course),
        amount,
        voided,
        avatar: solo
          ? { photo: state.avatars.get(solo.memberId), name: solo.memberName || 'Student', color: roleColorOf(solo.memberId) }
          : null,
      };
    }
    const r = entry.record;
    const course = courseOf(r.courseId);
    const own = !ledgerOfficer || (r.memberId === state.myUid && !state.seeAll);
    const note = r.note.trim();
    let title = note || r.memberName || 'Record';
    let kind = 'Record';
    if (r.type === 'PAYMENT') {
      title = own ? note || 'Payment' : r.memberName;
      kind = note && !own ? `Payment · ${note}` : 'Payment';
    } else if (r.type === 'CHARGE') {
      title = note || course?.name || 'Charge';
      kind = own ? 'Charge' : `Charge · ${r.memberName}`;
    } else if (r.type === 'EXPENSE') {
      title = note || 'Pay-out';
      kind = r.paidTo.trim() ? `Paid to ${r.paidTo}` : 'Pay-out';
    } else if (r.type === 'WITHDRAWAL') {
      title = own ? note || 'Withdrawal' : r.memberName;
      kind = 'Withdrawal';
    } else if (r.type === 'OPENING') {
      title = own ? note || 'Opening balance' : r.memberName;
      kind = 'Opening balance';
    }
    const hasStudent = ledgerOfficer && r.type !== 'EXPENSE' && !!r.memberId;
    const repeatKind = title.trim().toLowerCase() === kind.trim().toLowerCase();
    return {
      title,
      sub: repeatKind ? dateLabel : `${dateLabel} · ${kind}`,
      courseColor: courseColorOf(course),
      amount,
      voided,
      avatar: hasStudent
        ? { photo: state.avatars.get(r.memberId), name: r.memberName || 'Student', color: roleColorOf(r.memberId) }
        : null,
    };
  };

  return (
    <div className="home-sheet">
      {/* Warm Editorial Date + Class Identity Hero */}
      <section className="home-hero" aria-label={room.name}>
        <div className="home-hero-main">
          <h1 className="home-hero-date">{heroDate}</h1>
          <div className="home-hero-identity">
            <Avatar photo={state.classPhoto} name={room.name} color="var(--accent, #0F766E)" size={32} circle={false} />
            <span className="home-hero-class-name">{room.name}</span>
            <ClassWeekBadge state={state} />
            <span className="small semibold muted class-meta">
              <span>{state.members.length} member{s(state.members.length)}</span>
              {state.onlineUids.size > 0 && (
                <>
                  <span aria-hidden>·</span>
                  <span className="online-meta" title={`${state.onlineUids.size} online right now`}>
                    <span className="online-dot" aria-hidden />
                    {state.onlineUids.size} online
                  </span>
                </>
              )}
              <span aria-hidden>·</span>
              <span>{state.myRole?.name ?? 'Member'}</span>
            </span>
          </div>
          {room.description.trim() && <p className="home-hero-desc muted">{room.description}</p>}
        </div>
        <button
          type="button"
          className="icon-btn wide-only home-hero-settings"
          title="My settings for this class"
          aria-label="My settings for this class"
          onClick={() => navigate(`${base}/mine`)}
        >
          <Icon name="ic_my_settings" />
        </button>
        <ThemeHeroSprite />
      </section>

      <div className="home-sheet-body">
        <SetupChecklist state={state} go={{ courses: () => navigate(`${base}/courses`), timetable: onSeeTimetable, ledger: onSeeLedgerSettings, invite: shareCode, news: onSeeNews }} />

        {(canRoles || canCourses) && (
          <section className="home-section phone-only">
            <SectionHead title="Manage" />
            <div className="card manage-card">
              {canRoles && (
                <button className="btn outline small" onClick={() => navigate(`${base}/roles`)}>
                  Roles ({state.roles.length})
                </button>
              )}
              {canCourses && (
                <button className="btn outline small" onClick={() => navigate(`${base}/courses`)}>
                  Courses ({state.courses.length})
                </button>
              )}
              {canCourses && (
                <button className="btn outline small" onClick={() => navigate(`${base}/settings`)}>
                  Class settings
                </button>
              )}
              {canCourses && (
                <button className="btn outline small" onClick={() => navigate(`${base}/history`)}>
                  History log
                </button>
              )}
            </div>
          </section>
        )}

        {/* Upcoming Quiz / Exam / Recitation Countdown: above Coming up & Next class on desktop, below Manage on phones */}
        {room.scheduleEnabled && activeTest && (() => {
          const readout = ScheduleLogic.countdownReadout(activeTest, now);
          const testDay = dayOf(activeTest.dueMillis);
          const testTime = ScheduleLogic.formatDueTime(activeTest.dueTimeMinutes);
          const testCourse = state.courses.find((c) => c.id === activeTest.courseId);
          const testColor = courseColorOf(testCourse) ?? 'var(--accent)';
          const linkedContents = (activeTest.contentIds ?? [])
            .map((id) => state.contents.find((c) => c.id === id))
            .filter((c): c is ContentItem => !!c);
          const courseContentCount =
            room.contentsEnabled !== false && activeTest.courseId
              ? state.contents.filter((c) => c.courseId === activeTest.courseId).length
              : 0;
          const visibleLinks = linkedContents.slice(0, 3);
          const extraLinks = linkedContents.length - visibleLinks.length;
          const isUrgent = ScheduleLogic.daysUntil(activeTest.dueMillis, now) <= 1;
          const idx = Math.min(countdownIdx, upcomingTests.length - 1);

          return (
            <section
              className={'home-countdown-card' + (isUrgent ? ' urgent' : '')}
              style={{ '--cd-color': testColor } as CSSProperties}
              aria-label={`Upcoming ${kindLabel(activeTest.kind)} countdown`}
            >
              <div className="home-countdown-top">
                <button
                  key={activeTest.id}
                  type="button"
                  className="home-countdown-main"
                  onClick={() => setOpenedScheduleId(activeTest.id)}
                >
                  <div className={'home-countdown-tile' + (readout.live ? ' live' : '')} aria-hidden>
                    <span className="home-countdown-val">{readout.value}</span>
                    <span className="home-countdown-unit">{readout.unit}</span>
                  </div>
                  <div className="home-countdown-info">
                    <div className="home-countdown-meta">
                      <span className="home-countdown-kind">{kindLabel(activeTest.kind)}</span>
                      {testCourse && (
                        <>
                          <span aria-hidden>·</span>
                          <span className="home-countdown-course">
                            <span className="home-course-sq" style={{ background: testColor, marginTop: 0 }} aria-hidden />
                            <span className="ellipsis">{testCourse.name}</span>
                          </span>
                        </>
                      )}
                    </div>
                    <div className="home-countdown-title">{activeTest.title}</div>
                    <div className="home-countdown-date">
                      {longDay(testDay)}
                      {testTime ? ` (${testTime})` : ''}
                    </div>
                  </div>
                </button>
                {upcomingTests.length > 1 && (
                  <div className="home-countdown-nav">
                    <span className="tiny muted">{`${idx + 1}/${upcomingTests.length}`}</span>
                    <button
                      type="button"
                      className="save-png-step-btn"
                      aria-label="Previous upcoming assessment"
                      disabled={idx === 0}
                      onClick={() => setCountdownIdx((v) => Math.max(0, v - 1))}
                    >
                      ‹
                    </button>
                    <button
                      type="button"
                      className="save-png-step-btn"
                      aria-label="Next upcoming assessment"
                      disabled={idx >= upcomingTests.length - 1}
                      onClick={() => setCountdownIdx((v) => Math.min(upcomingTests.length - 1, v + 1))}
                    >
                      ›
                    </button>
                  </div>
                )}
              </div>

              {(visibleLinks.length > 0 || (linkedContents.length === 0 && courseContentCount > 0)) && (
                <div className="home-countdown-shortcuts">
                  <span className="home-countdown-shortcuts-label">
                    <DesignIcon name="book" size={13} />
                    <span>{visibleLinks.length > 0 ? 'Coverage' : 'Study files'}</span>
                  </span>
                  <div className="home-countdown-chips">
                    {visibleLinks.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        className="home-countdown-chip"
                        title={c.title}
                        onClick={() => {
                          if (c.file) navigate(`${base}/file/${c.id}`);
                          else openLink(c.url, actions.showNotice);
                        }}
                      >
                        <DesignIcon name={c.file ? 'file' : 'link'} size={13} />
                        <span className="ellipsis">{c.title}</span>
                      </button>
                    ))}
                    {extraLinks > 0 && (
                      <button
                        type="button"
                        className="home-countdown-chip more"
                        onClick={() => setOpenedScheduleId(activeTest.id)}
                      >
                        {`+${extraLinks} more`}
                      </button>
                    )}
                    {linkedContents.length === 0 && courseContentCount > 0 && (
                      <button
                        type="button"
                        className="home-countdown-chip"
                        onClick={() => onSeeCourseContents(activeTest.courseId)}
                      >
                        <span>{`Open course files (${courseContentCount}) ›`}</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </section>
          );
        })()}

        {/* Asymmetric 2-Column Main Area: Work + News on Left, Next Class + Balance on Right */}
        <div className="home-v2-grid">
          <div className="home-v2-left">
            {room.scheduleEnabled && (
              <section className="home-section home-work-section">
                <div className="home-sec-head">
                  <div className="home-sec-title-wrap">
                    <h2>Coming up</h2>
                    {todoItems.length > 0 && <span className="home-count-pill">{todoItems.length}</span>}
                    {overdueItems.length > 0 && (
                      <button type="button" className="home-overdue-pill clickable" onClick={onSeeOverdue}>
                        {overdueItems.length} overdue ›
                      </button>
                    )}
                  </div>
                  <div className="home-sec-controls">
                    <div className="home-work-tabs" role="tablist" aria-label="Filter coming up">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={workTab === 'todo'}
                        className={workTab === 'todo' ? 'active' : ''}
                        onClick={() => setWorkTab('todo')}
                      >
                        To do
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={workTab === 'done'}
                        className={workTab === 'done' ? 'active' : ''}
                        onClick={() => setWorkTab('done')}
                      >
                        Done
                      </button>
                    </div>
                    <button type="button" className="btn text small" onClick={onSeeSchedule}>
                      Schedule ›
                    </button>
                  </div>
                </div>

                <div className="home-work-list">
                  {shownWork.length === 0 ? (
                    <div className="empty-quiet home-work-empty">
                      <span className="empty-check" aria-hidden>✓</span>
                      <span>
                        {workTab === 'todo'
                          ? overdueItems.length > 0
                            ? 'Nothing upcoming. Review overdue items in Schedule.'
                            : 'Nothing due soon. You are all caught up.'
                          : 'No completed items yet.'}
                      </span>
                    </div>
                  ) : (
                    shownWork.map((item) => {
                      const done = state.myDone.has(item.id);
                      const cancelled = ScheduleLogic.isCancelled(item);
                      const overdue = ScheduleView.isOverdue(item, now, done);
                      const label = ScheduleView.dueLabel(item, now, done);
                      const dueDay = dayOf(item.dueMillis);
                      const courseDoc = state.courses.find((c) => c.id === item.courseId);
                      const files = item.files ?? [];
                      const openOnlyFile = () => navigate(`${base}/schedule-file/${item.id}/${files[0].key}`);

                      const dueToday = !done && !cancelled && !overdue && dueDay === todayKey;
                      return (
                        <div
                          key={item.id}
                          className={
                            'home-work-row' +
                            (done || cancelled ? ' is-done' : '') +
                            (overdue && !done && !cancelled ? ' is-overdue' : '') +
                            (dueToday ? ' is-today' : '')
                          }
                          style={courseDoc ? ({ '--row-course': courseColorOf(courseDoc) } as CSSProperties) : undefined}
                          role="button"
                          tabIndex={0}
                          onClick={() => setOpenedScheduleId(item.id)}
                          onKeyDown={(e) => {
                            if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) {
                              e.preventDefault();
                              setOpenedScheduleId(item.id);
                            }
                          }}
                        >
                          {!cancelled ? (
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
                              {files.length === 1 ? (
                                <button
                                  type="button"
                                  className="home-attach-chip clickable"
                                  title={`Open ${files[0].name}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openOnlyFile();
                                  }}
                                >
                                  <DesignIcon name="paperclip" size={12} />
                                  <span>1</span>
                                </button>
                              ) : files.length > 1 ? (
                                <span className="home-attach-chip" title={`${files.length} attached files`}>
                                  <DesignIcon name="paperclip" size={12} />
                                  <span>{files.length}</span>
                                </span>
                              ) : null}
                            </div>
                            {courseDoc && (
                              <div className="home-work-sub">
                                <span className="home-course-sq" style={{ background: courseColorOf(courseDoc) }} aria-hidden />
                                <span>{courseDoc.name}</span>
                              </div>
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
                    })
                  )}
                  {moreWorkCount > 0 && (
                    <button type="button" className="home-work-more" onClick={onSeeSchedule}>
                      See {moreWorkCount} more item{s(moreWorkCount)} in Schedule ›
                    </button>
                  )}
                </div>
              </section>
            )}

            {room.announcementsEnabled !== false && (firstPost || unvotedPoll) && (
              <section className="home-section home-news-section">
                <div className="home-sec-head">
                  <div className="home-sec-title-wrap">
                    <h2>Class news</h2>
                  </div>
                  <button type="button" className="btn text small" onClick={() => onSeeNews()}>
                    News ›
                  </button>
                </div>
                <div className="home-news-list">
                  {[firstPost, secondPost].filter((p): p is NonNullable<typeof firstPost> => p !== null).map((post) => {
                    const postCourse = post.courseId ? state.courses.find((c) => c.id === post.courseId) : undefined;
                    return (
                      <button key={post.id} type="button" className="home-news-strip" onClick={() => onSeeNews(post.id)}>
                        <span className="home-news-copy">
                          <span className="home-news-title-row">
                            <span className="home-news-title">{post.title}</span>
                            {post.pinned && <span className="pill home-news-pin">Pinned</span>}
                          </span>
                          <span className="home-news-meta">
                            {postCourse && (
                              <>
                                <span className="home-course-sq" style={{ background: courseColorOf(postCourse), marginTop: 0 }} aria-hidden />
                                <span>{postCourse.name}</span>
                                <span>·</span>
                              </>
                            )}
                            <span>{state.members.find((m) => m.id === post.createdByUid)?.name ?? post.createdByName ?? 'Officer'}</span>
                            <span>·</span>
                            <span>{shortDateTime(post.createdAtMillis)}</span>
                          </span>
                        </span>
                        <span className="home-news-chev" aria-hidden>›</span>
                      </button>
                    );
                  })}

                  {unvotedPoll && (() => {
                    const pollCourse = unvotedPoll.courseId ? state.courses.find((c) => c.id === unvotedPoll.courseId) : undefined;
                    return (
                      <button type="button" className="home-news-strip home-poll-strip" onClick={() => onSeePolls(unvotedPoll.id)}>
                        <span className="home-news-copy">
                          <span className="home-news-title-row">
                            <span className="home-news-title">{unvotedPoll.question}</span>
                            <span className="pill home-poll-badge">Open poll</span>
                          </span>
                          <span className="home-news-meta">
                            {pollCourse && (
                              <>
                                <span className="home-course-sq" style={{ background: courseColorOf(pollCourse), marginTop: 0 }} aria-hidden />
                                <span>{pollCourse.name}</span>
                                <span>·</span>
                              </>
                            )}
                            <span>{unvotedPoll.options.length} choices</span>
                            <span>·</span>
                            <span className="home-poll-cta">Vote now</span>
                          </span>
                        </span>
                        <span className="home-news-chev" aria-hidden>›</span>
                      </button>
                    );
                  })()}
                </div>
              </section>
            )}
          </div>

          <div className="home-v2-right">
            {room.scheduleEnabled !== false && (
              <div className="home-today">
                <TodayCard state={state} onSeeTimetable={onSeeTimetable} />
              </div>
            )}

            {room.ledgerEnabled && (
              <section className="home-section home-balance-section">
                <div className="home-sec-head">
                  <h2>Your balance</h2>
                  <button type="button" className="btn text small" onClick={() => onSeeLedger()}>
                    Ledger ›
                  </button>
                </div>
                <div className={'card home-balance-card ' + (myBal < 0 ? 'owes' : myBal > 0 ? 'credit' : 'settled')}>
                  <div className="home-balance-zone">
                    <div className="home-balance-top">
                      <span className="home-balance-figure money">
                        {formatMoney(myBal < 0 ? -myBal : myBal)}
                      </span>
                      <span className={'home-bal-pill ' + (myBal < 0 ? 'owes' : myBal > 0 ? 'credit' : 'settled')}>
                        {myBal < 0 ? 'Owes' : myBal > 0 ? 'Credit' : 'Settled'}
                      </span>
                    </div>
                    <p className="home-balance-note">
                      {myBal < 0
                        ? 'Please settle it with your class officers.'
                        : myBal > 0
                          ? 'Credit that will cover your next class charges.'
                          : 'You are all settled.'}
                    </p>
                    {myBal < 0 && room.paymentInfo.trim() && (
                      <p className="home-pay-inline">
                        <span className="home-pay-label">How to pay:</span> {room.paymentInfo.trim()}
                      </p>
                    )}
                    <button
                      type="button"
                      className="home-details-toggle"
                      aria-expanded={balanceExpanded}
                      onClick={() => setBalanceExpanded((v) => !v)}
                    >
                      <span>Balance details</span>
                      <DesignIcon name="chevDown" size={14} className={'home-details-chev' + (balanceExpanded ? ' open' : '')} />
                    </button>

                    {balanceExpanded && (
                      <div className="home-balance-breakdown">
                        <div className="home-bd-row">
                          <span>You paid in</span>
                          <span className="money income">{formatMoney(myPaid)}</span>
                        </div>
                        <div className="home-bd-row">
                          <span>Charged to you</span>
                          <span className="money">{formatMoney(myCharged)}</span>
                        </div>
                        {myWithdrawn > 0 && (
                          <div className="home-bd-row">
                            <span>Withdrawn</span>
                            <span className="money">{formatMoney(myWithdrawn)}</span>
                          </div>
                        )}
                        {ledgerOfficer && (
                          <>
                            <div className="home-bd-sep" />
                            <div className="home-bd-row">
                              <span>Net collected (class)</span>
                              <span className="money">{formatMoney(fundNet)}</span>
                            </div>
                            <div className="home-bd-row">
                              <span>Charged to members</span>
                              <span className="money">{formatMoney(fundCharged)}</span>
                            </div>
                            <div className="home-bd-row">
                              <span>Waiting to be paid out</span>
                              <span className="money">{formatMoney(fundWaiting)}</span>
                            </div>
                            <div className="home-bd-row">
                              <span>Available cash</span>
                              <span className="money semibold">{formatMoney(fundAvailable)}</span>
                            </div>
                          </>
                        )}
                        {myBal >= 0 && room.paymentInfo.trim() && (
                          <div className="home-bd-pay">
                            <span className="tiny semibold muted">How to pay</span>
                            <span>{room.paymentInfo.trim()}</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {ledgerOfficer && (
                    <div className="home-balance-fund">
                      <div className="home-fund-row">
                        <span className="muted small">Class fund</span>
                        <span className="home-fund-amt money">
                          {formatMoney(fundCash)}
                        </span>
                      </div>
                      <div className="home-fund-sub">
                        <span className={fundDiff === 0 ? 'income' : 'error-text'}>
                          {fundDiff === 0 ? '✓ Books balanced' : `⚠ Off by ${formatMoney(Math.abs(fundDiff))}`}
                        </span>
                        {fundWaiting > 0 && (
                          <span className="muted money">{formatMoney(fundWaiting)} to pay out</span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </section>
            )}
          </div>
        </div>

        {/* Full-Width 3-Column Recent Transactions Strip */}
        {room.ledgerEnabled && (
          <section className="home-section">
            <div className="home-sec-head">
              <h2>{ledgerOfficer ? 'Recent transactions' : 'My recent transactions'}</h2>
            </div>
            {recent.length === 0 ? (
              <div className="home-tx-empty muted small">
                {ledgerOfficer ? 'No transactions yet.' : 'No transactions for you yet.'}
              </div>
            ) : (
              <div className="home-tx-strip">
                {recent.map((entry) => {
                  const tx = txMeta(entry);
                  return (
                    <button
                      key={entry.key}
                      type="button"
                      className="home-tx-cell"
                      onClick={() => onSeeLedger(entry.key, !ledgerOfficer)}
                    >
                      {tx.avatar && (
                        <Avatar photo={tx.avatar.photo} name={tx.avatar.name} color={tx.avatar.color} size={32} />
                      )}
                      <span className="home-tx-info">
                        <span className={'home-tx-title ellipsis' + (tx.voided ? ' struck muted' : '')}>
                          {tx.courseColor && (
                            <span className="home-course-sq" style={{ background: tx.courseColor, marginRight: 6 }} aria-hidden />
                          )}
                          {tx.title}
                        </span>
                        <span className="home-tx-sub ellipsis">{tx.sub}</span>
                      </span>
                      <span
                        className={
                          'home-tx-amt money ' +
                          (tx.voided ? 'muted struck' : tx.amount >= 0 ? 'income' : 'expense')
                        }
                      >
                        {signedMoney(tx.amount)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Compact Single-Row Officer Invite Bar */}
        {state.can('MEMBERS_MANAGE') && (
          <section className="card home-invite-bar" aria-label="Invite students">
            <div className="home-invite-copy">
              <span className="home-invite-title">Invite students</span>
              <span className="small muted">Students join as {defaultRoleName}.</span>
            </div>
            <div className="invite-code home-invite-code">{room.inviteCode}</div>
            <div className="home-invite-actions">
              <button type="button" className="btn solid small" onClick={shareCode}>
                Share invite
              </button>
              <button type="button" className="btn outline small" disabled={actions.busy} onClick={() => setConfirmNewCode(true)}>
                New code
              </button>
            </div>
          </section>
        )}

        {/* Quiet Footer + Collapsible "What you can do" */}
        <footer className="home-footer-wrap">
          <div className="home-footer-row">
            <span className="tiny muted">
              {hasAnyPerm ? 'Officer access' : 'View-only access'}
            </span>
            <button
              type="button"
              className="home-perms-toggle"
              aria-expanded={permsExpanded}
              onClick={() => setPermsExpanded((v) => !v)}
            >
              <span>What you can do</span>
              <DesignIcon name="chevDown" size={13} className={'home-details-chev' + (permsExpanded ? ' open' : '')} />
            </button>
          </div>
          {permsExpanded && (
            <div className="card home-perms-panel">
              {!hasAnyPerm ? (
                <p className="small muted" style={{ margin: 0 }}>
                  <b style={{ color: 'var(--on-surface)' }}>{state.myRole?.name ?? 'Member'}</b> · View-only access. Officers manage the ledger, schedule, contents and news.
                </p>
              ) : (
                <div className="home-perms-grid">
                  {activePerms.map((p) => (
                    <PermissionLine key={p} label={permissionLabel(p)[0]} allowed={state.can(p)} />
                  ))}
                </div>
              )}
            </div>
          )}
        </footer>
      </div>

      {openedSchedule && (
        <ScheduleDetailsDialog
          item={openedSchedule}
          state={state}
          progress={state.progress}
          now={now}
          onDismiss={() => setOpenedScheduleId(null)}
          onEdit={() => (setOpenedScheduleId(null), navigate(`${base}/schedule/${openedSchedule.id}`))}
          onToggleDone={(done) => onToggleDone(openedSchedule, done)}
          onSetCancelled={(cancelled) => (setOpenedScheduleId(null), actions.setCancelled(openedSchedule, cancelled))}
        />
      )}

      {inviteOpen && (
        <InviteDialog className={room.name} code={room.inviteCode} roleName={defaultRoleName} notify={actions.showNotice} onClose={() => setInviteOpen(false)} />
      )}

      {confirmNewCode && (
        <ConfirmDialog
          title="Make a new invite code?"
          text={`The current code ${room.inviteCode} will stop working. People already in the class stay.`}
          confirm="Make new code"
          onClose={() => setConfirmNewCode(false)}
          onConfirm={actions.regenerateInviteCode}
        />
      )}
    </div>
  );
}

/** A section title above its card, with an optional line under it and a link on the right. */
function SectionHead({ title, sub, action }: { title: string; sub?: ReactNode; action?: ReactNode }) {
  return (
    <div className="section-head">
      <span className="grow">
        <h2>{title}</h2>
        {sub}
      </span>
      {action}
    </div>
  );
}

function PermissionLine({ label, allowed }: { label: string; allowed: boolean }) {
  return (
    <div className="row" style={{ padding: '3px 0', gap: 0 }}>
      <span className="bold" style={{ width: 22, color: allowed ? 'var(--primary)' : 'var(--muted)' }} aria-hidden>
        {allowed ? '✓' : '✕'}
      </span>
      <span className={allowed ? '' : 'muted'}>
        {label}
        <span className="sr-only">{allowed ? ': allowed' : ': not allowed'}</span>
      </span>
    </div>
  );
}

// ---------------------------------------------------------------- Members

function MembersTab({
  state,
  groupings,
  groupActions,
  onOpenMember,
  onApprove,
  onReject,
}: {
  state: ClassState;
  groupings: Grouping[];
  groupActions: number;
  onOpenMember: (id: string) => void;
  onApprove: (request: JoinRequest) => void;
  onReject: (request: JoinRequest) => void;
}) {
  const canManage = state.can('MEMBERS_MANAGE');
  const [params, setParams] = useSearchParams();
  const inGroups = params.get('view') === 'groups';
  const setView = (view: 'members' | 'groups') =>
    setParams(view === 'groups' ? { tab: 'MEMBERS', view: 'groups' } : { tab: 'MEMBERS' }, { replace: true });
  const joinCount = canManage ? state.joinRequests.length : 0;

  return (
    <div className="stack">
      <div className="ch-segmented ch-full news-switch" role="group" aria-label="Members">
        <button type="button" className={!inGroups ? 'ch-selected' : ''} aria-pressed={!inGroups} onClick={() => setView('members')}>
          Members ({state.members.length})
          {inGroups && joinCount > 0 && <span className="news-count">{countLabel(joinCount)}</span>}
        </button>
        <button type="button" className={inGroups ? 'ch-selected' : ''} aria-pressed={inGroups} onClick={() => setView('groups')}>
          Groups
          {!inGroups && groupActions > 0 && <span className="news-count">{countLabel(groupActions)}</span>}
        </button>
      </div>
      {inGroups ? (
        <GroupingsView state={state} />
      ) : (
        <>
          {canManage && state.joinRequests.length > 0 && (
            <div className="card flush members-pending-card">
              <div className="members-card-head small semibold">
                <span>Waiting for approval ({state.joinRequests.length})</span>
              </div>
              {state.joinRequests.map((r) => (
                <div key={r.uid} className="list-row">
                  <Avatar name={r.name} color="#6B768A" />
                  <span className="grow ellipsis-box">
                    <span className="title ellipsis">{r.name}</span>
                    <span className="sub ellipsis">Pending approval</span>
                  </span>
                  <button type="button" className="btn text small" onClick={() => onReject(r)}>
                    Reject
                  </button>
                  <button type="button" className="btn solid small" onClick={() => onApprove(r)}>
                    Approve
                  </button>
                </div>
              ))}
            </div>
          )}
          <MembersList state={state} groupings={groupings} canManage={canManage} onOpenMember={onOpenMember} />
        </>
      )}
    </div>
  );
}

interface MembersFilterState {
  search: string;
  filter: 'ALL' | 'OWES' | 'OFFICERS' | 'IRREGULAR';
  courseFilter: string;
  includePartners: boolean;
  muted: boolean;
}
const membersFilterCache = new Map<string, MembersFilterState>();

type DisplayedMember =
  | { kind: 'own'; key: string; member: Member }
  | { kind: 'partner'; key: string; member: Member; partnerEntry: PartnerMemberEntry };

function MembersList({
  state,
  groupings,
  canManage,
  onOpenMember,
}: {
  state: ClassState;
  groupings: Grouping[];
  canManage: boolean;
  onOpenMember: (id: string) => void;
}) {
  const saved = membersFilterCache.get(state.classId);
  const [search, setSearch] = useState(saved?.search ?? '');
  const [filter, setFilter] = useState<'ALL' | 'OWES' | 'OFFICERS' | 'IRREGULAR'>(saved?.filter ?? 'ALL');
  const [courseFilter, setCourseFilter] = useState(saved?.courseFilter ?? '*');
  const [includePartners, setIncludePartners] = useState(saved?.includePartners ?? false);
  const [muted, setMuted] = useState(saved?.muted ?? false);
  const [viewingPartner, setViewingPartner] = useState<PartnerMemberEntry | null>(null);
  useEffect(() => {
    membersFilterCache.set(state.classId, { search, filter, courseFilter, includePartners, muted });
  }, [state.classId, search, filter, courseFilter, includePartners, muted]);
  const [rouletteIdx, setRouletteIdx] = useState<number | null>(null);
  const [winner, setWinner] = useState<DisplayedMember | null>(null);
  const rowRefs = useRef<(HTMLElement | null)[]>([]);
  const timersRef = useRef<number[]>([]);
  const spinning = rouletteIdx !== null;

  const partners = usePartnerClasses(db, state.classId, true).data ?? [];
  const hasPartners = partners.length > 0;
  const partnersActive = includePartners && hasPartners;
  const partnerRosters = usePartnerRosters(db, partners, partnersActive);

  const partnerUids = useMemo(
    () => (partnersActive ? partnerRosters.entries.map((e) => e.member.id) : []),
    [partnersActive, partnerRosters.entries],
  );
  const partnerAvatars = useAvatars(partnerUids);

  const canFilterOwes = state.room?.ledgerEnabled !== false && state.seeAll;
  const hasIrregular = canManage && state.members.some((m) => m.irregular);
  const onlineCount = state.onlineUids.size;
  const hasOnline = onlineCount > 0;
  const filterableCourses = useMemo(
    () => (state.isIrregular && !canManage ? state.courses.filter((c) => state.takes(c.id)) : state.courses),
    [state, canManage],
  );
  const activeCourse = courseFilter !== '*' && filterableCourses.some((c) => c.id === courseFilter) ? courseFilter : '*';
  const activeCourseObj = activeCourse !== '*' ? filterableCourses.find((c) => c.id === activeCourse) ?? null : null;
  const activeFilter =
    (filter === 'OWES' && !canFilterOwes) || (filter === 'IRREGULAR' && !hasIrregular)
      ? 'ALL'
      : filter;
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);

  const allEntries = useMemo<DisplayedMember[]>(() => {
    const ownIds = new Set(state.members.map((m) => m.id));
    const list: DisplayedMember[] = state.members.map((member) => ({ kind: 'own', key: `own:${member.id}`, member }));
    if (partnersActive) {
      const seenPartnerUids = new Set<string>();
      for (const entry of partnerRosters.entries) {
        if (ownIds.has(entry.member.id) || seenPartnerUids.has(entry.member.id)) continue;
        seenPartnerUids.add(entry.member.id);
        list.push({ kind: 'partner', key: `partner:${entry.partner.partnerClassId}:${entry.member.id}`, member: entry.member, partnerEntry: entry });
      }
    }
    const order = new Map<string, number>();
    byLastName(list.map((e) => e.member)).forEach((m, i) => {
      if (!order.has(m.id)) order.set(m.id, i);
    });
    return [...list].sort((a, b) => (order.get(a.member.id) ?? 0) - (order.get(b.member.id) ?? 0));
  }, [state.members, partnersActive, partnerRosters.entries]);

  const shown = useMemo(() => {
    return allEntries.filter((entry) => {
      const m = entry.member;
      if (entry.kind === 'own') {
        if (activeCourse !== '*' && m.excludedCourseIds.includes(activeCourse)) return false;
        if (activeFilter === 'OWES' && canFilterOwes && state.balanceOf(m.id) >= 0) return false;
        if (activeFilter === 'OFFICERS') {
          const role = state.roleOf(m);
          if (!role || (!role.locked && role.permissions.length === 0)) return false;
        }
        if (activeFilter === 'IRREGULAR' && !m.irregular) return false;
        if (words.length === 0) return true;
        const roleName = state.roleOf(m)?.name ?? '';
        const hay = `${m.name} ${listName(m)} ${roleName}${m.irregular ? ' outside block section irregular' : ''}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      } else {
        const pe = entry.partnerEntry;
        if (activeCourseObj) {
          const matchedId = matchCourseByName(activeCourseObj.name, pe.courses);
          // If the partner class does not have this course, exclude its members from the filtered list.
          if (!matchedId || m.excludedCourseIds.includes(matchedId)) return false;
        }
        if (activeFilter === 'OWES') return false;
        if (activeFilter === 'OFFICERS' && !pe.isOfficer) return false;
        if (activeFilter === 'IRREGULAR' && !m.irregular) return false;
        if (words.length === 0) return true;
        const roleName = pe.role?.name ?? '';
        const hay = `${m.name} ${listName(m)} ${roleName} ${pe.partner.tag} ${pe.partner.name}${m.irregular ? ' outside block section irregular' : ''}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      }
    });
  }, [allEntries, activeCourse, activeCourseObj, activeFilter, canFilterOwes, state, words]);

  const clearTimers = () => {
    for (const id of timersRef.current) window.clearTimeout(id);
    timersRef.current = [];
  };

  useEffect(() => {
    return () => clearTimers();
  }, []);

  // Cancel spin if the visible list changes mid-spin.
  const shownKey = shown.map((e) => e.key).join('|');
  useEffect(() => {
    clearTimers();
    setRouletteIdx(null);
  }, [shownKey]);

  const startRoulette = () => {
    if (shown.length === 0 || spinning) return;
    clearTimers();
    setWinner(null);
    const chosenIdx = pickRandomIndex(shown.length);
    const chosenEntry = shown[chosenIdx];
    const steps = buildRouletteSteps(shown.length, chosenIdx, 2200);

    for (const step of steps) {
      const id = window.setTimeout(() => {
        setRouletteIdx(step.index);
        if (!muted) playRouletteTick(step.progress);
        const el = rowRefs.current[step.index];
        if (el) el.scrollIntoView({ block: 'nearest', behavior: 'auto' });
      }, step.atMs);
      timersRef.current.push(id);
    }

    const revealDelay = (steps[steps.length - 1]?.atMs ?? 0) + 380;
    const revealId = window.setTimeout(() => {
      setRouletteIdx(null);
      setWinner(chosenEntry);
      if (!muted) playRouletteReveal();
    }, revealDelay);
    timersRef.current.push(revealId);
  };

  const partnerLabel =
    partners.length === 1 ? `Include ${partners[0].tag || partners[0].name}` : 'Include partner classes';
  const partnerTagsSummary = partners.map((p) => p.tag || p.name).join(', ');
  const totalCount = allEntries.length;
  const isFiltered = words.length > 0 || activeFilter !== 'ALL' || activeCourse !== '*';

  const avatarOf = (entry: DisplayedMember) =>
    entry.kind === 'own' ? state.avatars.get(entry.member.id) : partnerAvatars.get(entry.member.id);

  const chipOf = (entry: DisplayedMember): { label: string; color: string } => {
    const role = entry.kind === 'partner' ? entry.partnerEntry.role : state.roleOf(entry.member);
    return {
      label: role?.name ?? 'No role',
      color: role?.colorHex ?? '#6B768A',
    };
  };

  return (
    <div className="stack">
      {spinning && createPortal(<div className="roulette-scrim" aria-hidden />, document.body)}
      {state.members.length > 0 && (
        <div className="members-toolbar">
          <div className="members-toolbar-controls">
            <SearchInput aria-label="Search members" placeholder="Search members" value={search} onChange={(e) => setSearch(e.target.value)} />
            {filterableCourses.length > 0 && (
              <select
                className="input members-course-select"
                aria-label="Filter members by course"
                value={activeCourse}
                onChange={(e) => setCourseFilter(e.target.value)}
              >
                <option value="*">All courses</option>
                {filterableCourses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="chips" role="tablist" aria-label="Filter members">
            {(
              [
                ['ALL', 'All'],
                ...(canFilterOwes ? ([['OWES', 'Owes money']] as const) : []),
                ['OFFICERS', 'Officers'],
                ...(hasIrregular ? ([['IRREGULAR', 'Outside block']] as const) : []),
              ] as const
            ).map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={activeFilter === id} className={'chip' + (activeFilter === id ? ' selected' : '')} onClick={() => setFilter(id)}>
                {label}
              </button>
            ))}
            {hasPartners && (
              <button
                type="button"
                aria-pressed={includePartners}
                className={'chip partner-toggle-chip' + (includePartners ? ' selected' : '')}
                onClick={() => setIncludePartners((v) => !v)}
              >
                {includePartners ? '✓ ' : '+ '}
                {partnerLabel}
              </button>
            )}
          </div>
        </div>
      )}
      <div className={'card flush' + (spinning ? ' roulette-card-active' : '')}>
        <div className="members-card-head small muted">
          <span>
            {isFiltered
              ? `${shown.length} of ${totalCount} member${s(totalCount)}`
              : `${totalCount} member${s(totalCount)}`}
            {partnersActive ? ` (incl. ${partnerTagsSummary})` : ''}
          </span>
          {hasOnline && (
            <>
              <span aria-hidden>·</span>
              <span className="online-meta">
                <span className="online-dot" aria-hidden />
                {onlineCount} online
              </span>
            </>
          )}
          {canManage && !partnersActive && (
            <>
              <span aria-hidden>·</span>
              <span>Tap someone to set their role or courses</span>
            </>
          )}
        </div>
        {partnersActive && partnerRosters.loading && allEntries.length === state.members.length && (
          <p className="small muted" style={{ padding: '10px 16px', margin: 0 }}>Loading partner class members…</p>
        )}
        {shown.length === 0 ? (
          <p className="empty" style={{ padding: 20 }}>Nothing matches.</p>
        ) : (
          <div className={'members-grid' + (spinning ? ' roulette-spinning' : '')}>
            {shown.map((entry, idx) => (
              <MemberRow
                key={entry.key}
                rowRef={(el) => {
                  rowRefs.current[idx] = el;
                }}
                member={entry.member}
                state={state}
                avatarPhoto={avatarOf(entry)}
                partnerEntry={entry.kind === 'partner' ? entry.partnerEntry : undefined}
                isMe={entry.member.id === state.myUid}
                rouletteState={spinning ? (rouletteIdx === idx ? 'active' : 'dim') : 'idle'}
                onClick={
                  spinning
                    ? undefined
                    : entry.kind === 'own'
                      ? () => onOpenMember(entry.member.id)
                      : () => setViewingPartner(entry.partnerEntry)
                }
              />
            ))}
          </div>
        )}
        {shown.length > 0 && (
          <div className="members-roulette-foot">
            <button
              type="button"
              className="btn outline small members-roulette-btn"
              disabled={spinning}
              onClick={startRoulette}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <polyline points="16 3 21 3 21 8" />
                <line x1="4" y1="20" x2="21" y2="3" />
                <polyline points="21 16 21 21 16 21" />
                <line x1="15" y1="15" x2="21" y2="21" />
                <line x1="4" y1="4" x2="9" y2="9" />
              </svg>
              <span>{spinning ? 'Picking…' : `Pick random member (${shown.length})`}</span>
            </button>
            <button
              type="button"
              className="icon-btn roulette-mute-btn"
              title={muted ? 'Unmute roulette sound' : 'Mute roulette sound'}
              aria-label={muted ? 'Unmute roulette sound' : 'Mute roulette sound'}
              aria-pressed={muted}
              onClick={() => setMuted((m) => !m)}
            >
              {muted ? (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                  <line x1="23" y1="9" x2="17" y2="15" />
                  <line x1="17" y1="9" x2="23" y2="15" />
                </svg>
              ) : (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                  <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                  <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                </svg>
              )}
            </button>
          </div>
        )}
      </div>

      {viewingPartner && (() => {
        const pe = viewingPartner;
        const roleColor = pe.role?.colorHex ?? '#6B768A';
        const partnerGroupings = groupings.filter(
          (g) =>
            g.shared &&
            (g.linkedClassIds?.includes(pe.partner.partnerClassId) ||
              g.groups.some((slot) => slot.memberUids.includes(pe.member.id))),
        );
        return (
          <Dialog
            title="Partner class member"
            onClose={() => setViewingPartner(null)}
            actions={
              <button type="button" className="btn text" onClick={() => setViewingPartner(null)}>
                Close
              </button>
            }
          >
            <div className="stack" style={{ gap: 14 }}>
              <div className="partner-detail-head">
                <Avatar photo={partnerAvatars.get(pe.member.id)} name={pe.member.name} color={hexColor(roleColor, '#6B768A')} size={60} />
                <div className="grow ellipsis-box">
                  <div className="bold" style={{ fontSize: 17 }}>{pe.member.name}</div>
                  <div className="row wrap" style={{ gap: 6, marginTop: 4 }}>
                    {pe.member.irregular ? (
                      <>
                        <RoleChip name="Outside block" color="#D97706" />
                        {pe.isOfficer && pe.role && <RoleChip name={pe.role.name} color={pe.role.colorHex} />}
                      </>
                    ) : (
                      <RoleChip name={pe.role?.name ?? 'No role'} color={roleColor} />
                    )}
                  </div>
                </div>
              </div>

              <div className="stack" style={{ gap: 6 }}>
                <DetailLine
                  label="Class"
                  value={pe.partner.tag ? `${pe.partner.name} (${pe.partner.tag})` : pe.partner.name}
                  width={72}
                />
              </div>

              <div className="stack" style={{ gap: 8 }}>
                <div className="small bold muted">PARTNERED IN GROUPINGS</div>
                {partnerGroupings.length === 0 ? (
                  <p className="small muted" style={{ margin: 0 }}>
                    No shared groupings with this partner class yet.
                  </p>
                ) : (
                  <div className="stack" style={{ gap: 6 }}>
                    {partnerGroupings.map((g) => {
                      const courseDoc = state.courses.find((c) => c.id === g.courseId);
                      const slot = g.groups.find((sl) => sl.memberUids.includes(pe.member.id));
                      const withYou = !!slot && slot.memberUids.includes(state.myUid);
                      return (
                        <div key={g.id} className="partner-grouping-row">
                          <div className="partner-grouping-course">
                            {courseDoc && <CourseDot color={courseColorOf(courseDoc)} />}
                            <span className="semibold">{courseDoc?.name ?? 'General'}</span>
                          </div>
                          <div className="small muted">
                            {g.title}
                            {slot ? ` · ${slot.name}${withYou ? ' (same group as you)' : ''}` : ' · Not grouped yet'}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </Dialog>
        );
      })()}

      {winner && (() => {
        const chip = chipOf(winner);
        const online = winner.kind === 'own' && state.onlineUids.has(winner.member.id);
        return (
          <Dialog
            title="Random pick"
            onClose={() => setWinner(null)}
            actions={
              <>
                <button
                  type="button"
                  className="btn outline"
                  onClick={() => {
                    setWinner(null);
                    window.setTimeout(() => startRoulette(), 40);
                  }}
                >
                  Pick again
                </button>
                <button type="button" className="btn solid" onClick={() => setWinner(null)}>
                  Done
                </button>
              </>
            }
          >
            <div className="roulette-reveal">
              {(() => {
                const pal = activeTheme().palette;
                const colors =
                  pal === 'kawaii-pink'
                    ? ['#ec4899', '#f472b6', '#db2777', '#a855f7', '#fb7185']
                    : pal === 'calico-cat'
                      ? ['#e87a2e', '#b84d18', '#4a3225', '#f48fa8', '#fde68a']
                      : pal === 'goth'
                        ? ['#e11d48', '#c9b8d9', '#9f1239', '#d4a359', '#ede6e8']
                        : pal === 'synthwave'
                          ? ['#ff7edb', '#36f9f6', '#fede5d', '#c92fa5', '#36f9f6']
                          : pal === 'minecraft'
                            ? ['#59b848', '#bef264', '#72cf5f', '#eab308', '#367c2b']
                            : pal === 'spotify'
                              ? ['#1ed760', '#4ade80', '#86efac', '#ffffff', '#16a34a']
                              : pal === 'claude-code'
                                ? ['#d97757', '#f0b89c', '#f3ede4', '#8eb093', '#bf5736']
                                : [hexColor(chip.color, '#0F766E'), '#38bdf8', '#f59e0b', '#ec4899', '#4ade80'];
                const shape =
                  pal === 'minecraft' || pal === 'calico-cat'
                    ? ' pixel'
                    : pal === 'kawaii-pink'
                      ? ' hearts'
                      : '';
                const pieces = [
                  [-92, -46, -140, 0],
                  [-68, -74, 120, 40],
                  [-38, -86, -85, 70],
                  [-14, -92, 160, 20],
                  [18, -90, -110, 55],
                  [44, -84, 130, 85],
                  [72, -70, -150, 35],
                  [94, -44, 145, 65],
                  [-84, -14, 95, 110],
                  [84, -16, -95, 120],
                  [-52, -52, 210, 95],
                  [54, -50, -210, 105],
                ] as const;
                return (
                  <span className={'roulette-confetti' + shape} aria-hidden>
                    {pieces.map(([cx, cy, cr, cd], i) => (
                      <i
                        key={i}
                        style={
                          {
                            '--cx': `${cx}px`,
                            '--cy': `${cy}px`,
                            '--cr': `${cr}deg`,
                            '--cd': `${cd}ms`,
                            '--cc': colors[i % colors.length],
                          } as CSSProperties
                        }
                      />
                    ))}
                  </span>
                );
              })()}
              <span className="roulette-avatar-stage">
                <span className="roulette-halo" aria-hidden />
                <span className="avatar-presence-wrap">
                  <Avatar photo={avatarOf(winner)} name={winner.member.name} color={hexColor(chip.color, '#6B768A')} size={76} />
                  {online && <span className="avatar-online-dot" style={{ width: 14, height: 14 }} title="Online now" aria-label="Online now" />}
                </span>
              </span>
              <div className="roulette-reveal-name">{winner.member.name}</div>
              <div className="roulette-reveal-chips">
                <RoleChip name={chip.label} color={chip.color} />
                {winner.member.irregular && <RoleChip name="Outside block" color="#D97706" />}
              </div>
              {winner.kind === 'partner' && (
                <span className="small muted">{winner.partnerEntry.partner.name}</span>
              )}
            </div>
          </Dialog>
        );
      })()}
    </div>
  );
}

/** The module a permission belongs to. Permissions that are not listed work with every module off. */
const PERMISSION_MODULE: Partial<Record<Permission, 'ledgerEnabled' | 'scheduleEnabled' | 'contentsEnabled' | 'announcementsEnabled'>> = {
  RECORDS_MANAGE: 'ledgerEnabled',
  SCHEDULE_MANAGE: 'scheduleEnabled',
  ATTENDANCE_MANAGE: 'scheduleEnabled',
  CONTENTS_MANAGE: 'contentsEnabled',
  ANNOUNCEMENTS_MANAGE: 'announcementsEnabled',
};
const moduleOn = (state: ClassState, p: Permission): boolean => {
  const module = PERMISSION_MODULE[p];
  return !module || state.room?.[module] !== false;
};

function MemberRow({
  member,
  state,
  avatarPhoto,
  partnerEntry,
  isMe,
  rouletteState = 'idle',
  rowRef,
  onClick,
}: {
  member: Member;
  state: ClassState;
  avatarPhoto?: string;
  partnerEntry?: PartnerMemberEntry;
  isMe: boolean;
  rouletteState?: 'idle' | 'active' | 'dim';
  rowRef?: (el: HTMLElement | null) => void;
  onClick?: () => void;
}) {
  const isPartner = !!partnerEntry;
  const role = isPartner ? partnerEntry.role : state.roleOf(member);
  const isOfficerRole = !!role && (role.locked || role.permissions.length > 0);
  // Only officers who set courses or charge by course see who skips a course; classmates do not.
  const showCourses = !isPartner && (state.can('MEMBERS_MANAGE') || state.can('RECORDS_MANAGE'));
  const skipped = showCourses ? state.courses.filter((c) => member.excludedCourseIds.includes(c.id)).length : 0;
  const takenCount = showCourses ? state.courses.length - skipped : 0;
  const courseNote = !showCourses
    ? null
    : member.irregular && state.courses.length > 0
      ? `Takes ${takenCount} course${s(takenCount)}`
      : skipped > 0
        ? `Does not take ${skipped} course${s(skipped)}`
        : null;
  const balance = isPartner ? 0 : state.balanceOf(member.id);
  const showBalance = !isPartner && state.room?.ledgerEnabled !== false && (state.seeAll || isMe);
  const online = !isPartner && state.onlineUids.has(member.id);
  const partnerSub = partnerEntry ? partnerEntry.partner.tag || partnerEntry.partner.name : null;
  const avatarColor = hexColor(role?.colorHex, '#6B768A');
  const rowClass =
    'list-row' +
    (rouletteState === 'active' ? ' roulette-active' : rouletteState === 'dim' ? ' roulette-dim' : '');

  const content = (
    <>
      <span className="avatar-presence-wrap">
        <Avatar photo={avatarPhoto ?? state.avatars.get(member.id)} name={member.name} color={avatarColor} />
        {online && <span className="avatar-online-dot" title="Online now" aria-label="Online now" />}
      </span>
      <span className="grow ellipsis-box">
        <span className="title ellipsis">{isMe ? `${listName(member)} (you)` : listName(member)}</span>
        {(showBalance || courseNote || partnerSub) && (
          <span className="sub" style={{ whiteSpace: 'normal', lineHeight: 1.35 }}>
            {partnerSub && <span>{partnerSub}</span>}
            {showBalance && (
              <span style={balance < 0 ? { color: 'var(--error)' } : undefined}>{balanceText(balance)}</span>
            )}
            {showBalance && courseNote && ' · '}
            {courseNote && <span style={{ whiteSpace: 'nowrap' }}>{courseNote}</span>}
          </span>
        )}
      </span>
      {member.irregular ? (
        <>
          <RoleChip name="Outside block" color="#D97706" />
          {isOfficerRole && role && <RoleChip name={role.name} color={role.colorHex} />}
        </>
      ) : (
        <RoleChip name={role?.name ?? 'No role'} color={role?.colorHex ?? '#6B768A'} />
      )}
    </>
  );
  return onClick ? (
    <button ref={rowRef} type="button" className={rowClass} onClick={onClick}>
      {content}
    </button>
  ) : (
    <div ref={rowRef} className={rowClass}>
      {content}
    </div>
  );
}


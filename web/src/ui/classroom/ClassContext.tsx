import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../../data/firebase';
import { fromDoc, useDocValue, useQueryList } from '../../data/live';
import { readFast } from '../../data/paths';
import { friendlyMessage, isPermissionDenied } from '../../data/errors';
import * as classRepo from '../../data/classRepo';
import * as classes from '../../data/classes';
import * as membership from '../../data/membership';
import * as ledgerStore from '../../data/ledgerStore';
import * as openings from '../../data/openingBalances';
import { useCharges, useFundSummary, useJoinRequests, useLedgerUpkeep, usePendingOpeningBalances, useVisibleRecords } from '../../data/hooks';
import * as dataRepo from '../../data/classDataRepo';
import * as contentSubs from '../../data/contentSubmissions';
import {
  cancelClassFileSync,
  collectEligibleClassFiles,
  deleteFile,
  filesEnabled,
  syncClassFiles,
} from '../../data/files';
import { tapHaptic } from '../../data/native';
import { queueNotice } from '../../data/notify';
import { syncPartnerIds, usePartnerClasses } from '../../data/partners';
import * as photoRepo from '../../data/photoRepo';
import { useClassPresence } from '../../data/presence';
import {
  newClassRoom,
  newContentItem,
  newMember,
  sortNameOf,
  newRole,
  newScheduleItem,
  type BalanceVisibility,
  type Charge,
  type ClassRoom,
  type ContentItem,
  type ContentSubmission,
  type JoinRequest,
  type PendingOpeningBalance,
  type StoredFundSummary,
  type Course,
  type LedgerRecord,
  type Member,
  type Permission,
  type Role,
  type ScheduleItem,
  type StudentProgress,
} from '../../data/models';
import { Ledger } from '../../domain/ledger';
import { can as roleCan, leaderRoleNameOf, RoleRules } from '../../domain/permissions';
import { ClassRules, CourseRules, MemberRules, compareStrings, sortByName } from '../../domain/classRules';
import { LedgerForms } from '../../domain/ledgerForms';
import { type ChargePreview } from '../../domain/chargePlanner';
import type { ChargeBatch } from '../../domain/ledgerView';
import { formatMoney } from '../../domain/money';
import { ScheduleForms } from '../../domain/scheduleView';
import { ScheduleLogic } from '../../domain/scheduleLogic';
import { ContentRules } from '../../domain/contentRules';
import { ContentIcons, ScheduleIcons } from '../../domain/iconStyles';
import { useNotice } from '../common';
import { celebrateCreate, type CreateFxKind } from '../motionFx';
import { autoCacheFiles, autoCacheWifiOnly, useSettingsVersion, viewAsMember } from '../settings';

/** Everything the class screens show, kept live from Firestore (the Android ClassUiState). */
export interface ClassState {
  classId: string;
  myUid: string;
  loading: boolean;
  room: ClassRoom | null;
  me: Member | null;
  roles: Role[];
  members: Member[];
  courses: Course[];
  /** The records this user may read: all of them, or only their own plus the pay-outs (see seeAll). */
  records: LedgerRecord[];
  /** True when this user may read every record (and so every balance). */
  seeAll: boolean;
  /** The fund totals kept by the treasurers, readable by every member. */
  summary: StoredFundSummary | null;
  charges: Charge[];
  /** Students waiting for approval (empty unless this user manages members). */
  joinRequests: JoinRequest[];
  /** Opening balances waiting for a student to join (records managers only). */
  pendingOpenings: PendingOpeningBalance[];
  contents: ContentItem[];
  /** Pending submissions (for CONTENTS_MANAGE officers) or this member's own submissions (pending/declined). */
  contentSubmissions: ContentSubmission[];
  schedule: ScheduleItem[];
  /** Schedule items the signed-in student marked done. */
  myDone: Set<string>;
  /** Every student's done marks. */
  progress: StudentProgress[];
  avatars: Map<string, string>;
  classPhoto: string | null;
  /** Current class members who have an active live session right now. */
  onlineUids: ReadonlySet<string>;
  error: string | null;
  balances: Map<string, number>;
  /** The class is gone, or this user is no longer in it. */
  removed: boolean;
  myRole: Role | null;
  /** True when the user's real role has any officer permission (even while previewing as a member). */
  isOfficer: boolean;
  /** True when an officer has turned on the client-side "View as member" preview. */
  previewAsMember: boolean;
  /** True when this member is marked as an irregular student (course-scoped view only). */
  isIrregular: boolean;
  balanceOf: (memberId: string) => number;
  roleOf: (member: Member | null | undefined) => Role | null;
  can: (permission: Permission) => boolean;
  /** False for a course this user does not take (and for untagged class-wide items when irregular). */
  takes: (courseId: string | null | undefined) => boolean;
}

type Done = () => void;

/** The officer and member actions (the Android ClassViewModel). Each checks permission first and reports through the snackbar. */
export interface ClassActions {
  busy: boolean;
  showNotice: (message: string) => void;
  regenerateInviteCode: () => void;
  saveSettings: (updated: ClassRoom, onDone?: Done) => void;
  setClassPhoto: (photo: string) => void;
  removeClassPhoto: () => void;
  setRole: (member: Member, roleId: string, onDone?: Done) => void;
  setCoursesTaken: (member: Member, taken: Set<string>, onDone?: Done) => void;
  setIrregular: (member: Member, irregular: boolean, onDone?: Done) => void;
  removeMember: (member: Member, onDone?: Done) => void;
  leaveClass: (newMayorUid: string | null, onDone: Done) => void;
  deleteClass: (onDone: Done) => void;
  saveRole: (role: Role, onDone?: Done) => void;
  deleteRole: (role: Role, onDone?: Done) => void;
  addCourse: (name: string, onDone?: Done) => void;
  /** Renames a course and/or changes its color, in one write. */
  editCourse: (course: Course, changes: { name?: string; color?: string }, onDone?: Done) => void;
  deleteCourse: (course: Course, onDone?: Done) => void;
  approveRequest: (request: JoinRequest) => void;
  rejectRequest: (request: JoinRequest) => void;
  saveLedgerSettings: (balanceVisibility: BalanceVisibility, paymentInfo: string, onDone?: Done) => void;
  addOpeningBalance: (member: Member, amountCentavos: number, note: string, onDone?: Done) => void;
  addRecord: (record: LedgerRecord, onDone?: Done) => void;
  addPayout: (charge: ChargeBatch | null, paidTo: string, dateMillis: number, onDone?: Done) => void;
  chargeStudents: (preview: ChargePreview, note: string, courseId: string, dateMillis: number, payNow: boolean, paidTo: string, onDone?: Done) => void;
  /** Voids a record: it stays in the list, crossed out, with the reason. */
  deleteRecord: (record: LedgerRecord, reason: string) => void;
  /** Voids a whole charge (its pay-out first when it was paid out). */
  undoCharge: (batch: ChargeBatch, reason: string) => void;
  saveScheduleItem: (item: ScheduleItem, onDone?: Done) => void;
  setCancelled: (item: ScheduleItem, cancelled: boolean) => void;
  setDone: (item: ScheduleItem, done: boolean) => void;
  deleteScheduleItem: (item: ScheduleItem, onDone?: Done) => void;
  saveContent: (item: ContentItem, onDone?: Done) => void;
  deleteContent: (item: ContentItem, onDone?: Done) => void;
  submitContent: (draft: Pick<ContentSubmission, 'courseId' | 'title' | 'url' | 'kind' | 'note' | 'icon' | 'color' | 'file'>, onDone?: Done) => void;
  approveContentSubmission: (submission: ContentSubmission, onDone?: Done) => void;
  declineContentSubmission: (submission: ContentSubmission, reason: string, onDone?: Done) => void;
  deleteContentSubmission: (submission: ContentSubmission, onDone?: Done) => void;
  forgetClass: () => void;
}

const ClassContext = createContext<{ state: ClassState; actions: ClassActions } | null>(null);

export function useClass(): { state: ClassState; actions: ClassActions } {
  const value = useContext(ClassContext);
  if (!value) throw new Error('useClass is used outside a class');
  return value;
}

const s = (n: number) => (n === 1 ? '' : 's');

const checkedSortNames = new Set<string>();

export function ClassProvider({ classId, uid, children }: { classId: string; uid: string; children: ReactNode }) {
  const room = useDocValue(`class/${classId}`, classRepo.classDoc(classId), (d) => fromDoc(newClassRoom({}), d));
  const me = useDocValue(`me/${classId}/${uid}`, doc(classRepo.membersOf(classId), uid), (d) => fromDoc(newMember({}), d));
  // The other lists are read only while the user is a member; the rules refuse them otherwise.
  const allowed = !!me.data;

  // Keeps this member's last-name-first form in step with their profile, so lists can sort by last name.
  const myName = me.data?.name;
  const mySortName = me.data?.sortName ?? '';
  useEffect(() => {
    if (!myName) return;
    const sig = `${classId}|${uid}|${myName}|${mySortName}`;
    if (checkedSortNames.has(sig)) return;
    checkedSortNames.add(sig);
    let stale = false;
    readFast(doc(db, 'users', uid))
      .then((profile) => {
        const wanted = sortNameOf(profile.get('firstName') ?? '', profile.get('middleInitial') ?? '', profile.get('lastName') ?? '');
        if (!stale && wanted && wanted !== mySortName) return updateDoc(doc(classRepo.membersOf(classId), uid), { sortName: wanted });
      })
      .catch(() => {
        checkedSortNames.delete(sig);
      });
    return () => {
      stale = true;
    };
  }, [classId, uid, myName, mySortName]);
  const roles = useQueryList(`roles/${classId}/${allowed}`, allowed ? classRepo.rolesOf(classId) : null, (d) => fromDoc(newRole({}), d));
  const members = useQueryList(`members/${classId}/${allowed}`, allowed ? classRepo.membersOf(classId) : null, (d) => fromDoc(newMember({}), d));
  const courses = useQueryList(`courses/${classId}/${allowed}`, allowed ? classRepo.coursesOf(classId) : null, (d) => fromDoc<Course>({ id: '', name: '', color: '' }, d));
  const visible = useVisibleRecords(db, classId, uid);
  const records = useMemo(() => ({ data: allowed ? visible.data?.records : [], error: visible.error }), [allowed, visible]);
  const seeAll = visible.data?.scope === 'ALL';
  const myRoleEarly = roles.data?.find((r) => r.id === me.data?.roleId) ?? null;
  const manageRecords = allowed && roleCan(myRoleEarly, 'RECORDS_MANAGE');
  const manageContents = allowed && roleCan(myRoleEarly, 'CONTENTS_MANAGE');
  const summary = useFundSummary(db, classId, allowed);
  const charges = useCharges(db, classId, allowed);
  const joinRequests = useJoinRequests(db, classId, allowed && roleCan(myRoleEarly, 'MEMBERS_MANAGE'));
  const pendingOpenings = usePendingOpeningBalances(db, classId, manageRecords);
  useLedgerUpkeep(db, classId, uid, manageRecords);
  const contents = useQueryList(`contents/${classId}/${allowed}`, allowed ? dataRepo.contentsOf(classId) : null, (d) => fromDoc(newContentItem({}), d));
  const contentSubmissions = contentSubs.useContentSubmissions(db, classId, uid, allowed, manageContents);
  const schedule = useQueryList(`schedule/${classId}/${allowed}`, allowed ? dataRepo.scheduleOf(classId) : null, (d) => fromDoc(newScheduleItem({}), d));
  const progress = useQueryList(`progress/${classId}/${allowed}`, allowed ? dataRepo.progressOf(classId) : null, (d) =>
    fromDoc<StudentProgress>({ id: '', done: {} }, d),
  );
  const classPhoto = useDocValue(`classPhoto/${classId}/${allowed}`, allowed ? doc(db, 'classPhotos', classId) : null, (d) =>
    typeof d.get('photo') === 'string' ? (d.get('photo') as string) : null,
  );
  const memberIds = useMemo(() => (members.data ?? []).map((m) => m.id), [members.data]);

  const avatars = photoRepo.useAvatars(memberIds);
  const rawOnlineUids = useClassPresence(classId, uid, allowed);
  const partners = usePartnerClasses(db, classId, allowed);
  const partnerIdList = useMemo(
    () => (partners.data ?? []).map((p) => p.partnerClassId).filter(Boolean).slice(0, 4),
    [partners.data],
  );
  const roomPartnerKey = [...(room.data?.partnerIds ?? [])].sort().join(',');
  const wantedPartnerKey = [...partnerIdList].sort().join(',');
  const partnersLoaded = partners.data !== undefined;
  const roomLoaded = !!room.data && room.data.deletingAtMillis === 0;
  const syncedPartnerRef = useRef<string>('');
  useEffect(() => {
    if (!allowed || !roomLoaded || !partnersLoaded) return;
    if (roomPartnerKey === wantedPartnerKey) return;
    const syncSig = `${classId}|${wantedPartnerKey}`;
    if (syncedPartnerRef.current === syncSig) return;
    syncedPartnerRef.current = syncSig;
    void syncPartnerIds(db, classId, partnerIdList);
  }, [allowed, roomLoaded, partnersLoaded, roomPartnerKey, wantedPartnerKey, classId, partnerIdList]);
  const settingsVer = useSettingsVersion();

  const state = useMemo<ClassState>(() => {
    const coreErrors = [room.error, me.error, roles.error, members.error, courses.error, records.error, contents.error, schedule.error].filter(Boolean);
    const denied = coreErrors.some(isPermissionDenied);
    const otherError = coreErrors.find((e) => !isPermissionDenied(e));
    const meValue = me.data ?? null;
    const lists = [roles, members, courses, records, contents, schedule];
    const loading = !denied && !otherError && (room.data === undefined || me.data === undefined || (meValue !== null && lists.some((l) => l.data === undefined)));
    const memberList = sortByName(members.data ?? []);
    const recordList = Ledger.withCurrentNames([...(records.data ?? [])].sort((a, b) => b.dateMillis - a.dateMillis), memberList);
    const roleList = [...(roles.data ?? [])].sort(
      (a, b) => Number(b.locked) - Number(a.locked) || compareStrings(a.name.toLowerCase(), b.name.toLowerCase()),
    );
    const roomValue = denied ? null : room.data ?? null;
    const progressList = progress.data ?? [];
    const mine = progressList.find((p) => p.id === uid);
    const balances = Ledger.memberBalances(memberList, recordList);
    const roleOf = (m: Member | null | undefined) => (m ? roleList.find((r) => r.id === m.roleId) ?? null : null);
    const realRole = roleOf(meValue);
    const isOfficer = !!realRole && (realRole.locked || realRole.permissions.length > 0);
    const previewAsMember = isOfficer && viewAsMember(classId);
    const myRole = previewAsMember
      ? roleList.find((r) => r.id === roomValue?.defaultRoleId && !r.locked && r.permissions.length === 0) ?? null
      : realRole;
    const can = (p: Permission) => !previewAsMember && roleCan(realRole, p);
    const isIrregular = !!meValue?.irregular;
    const effectiveSeeAll = isIrregular ? false : previewAsMember ? roomValue?.balanceVisibility === 'EVERYONE' : seeAll;
    const error = otherError ? friendlyMessage(otherError) : null;
    // A student sees nothing of a course they do not take. Irregular students also skip untagged block-wide items.
    const skipped = new Set(meValue?.excludedCourseIds ?? []);
    const takes = (courseId: string | null | undefined) =>
      isIrregular ? !!courseId && !skipped.has(courseId) : !courseId || !skipped.has(courseId);
    const allContents = contents.data ?? [];
    const allSchedule = [...(schedule.data ?? [])].sort(ScheduleLogic.compareDue);
    const memberIdSet = new Set(memberList.map((m) => m.id));
    const onlineUids = new Set<string>();
    for (const id of rawOnlineUids) {
      if (memberIdSet.has(id)) onlineUids.add(id);
    }
    return {
      classId,
      myUid: uid,
      loading,
      room: roomValue,
      me: denied ? null : meValue,
      roles: roleList,
      members: memberList,
      courses: [...(courses.data ?? [])].sort((a, b) => compareStrings(a.name.toLowerCase(), b.name.toLowerCase())),
      records: isIrregular
        ? recordList.filter((r) => r.memberId === uid)
        : effectiveSeeAll
          ? recordList
          : recordList.filter((r) => r.memberId === uid || r.type === 'EXPENSE'),
      seeAll: effectiveSeeAll,
      summary: summary.data ?? null,
      charges: charges.data ?? [],
      joinRequests: can('MEMBERS_MANAGE') ? joinRequests.data ?? [] : [],
      pendingOpenings: can('RECORDS_MANAGE') ? pendingOpenings.data ?? [] : [],
      contents: can('CONTENTS_MANAGE') ? allContents : allContents.filter((i) => takes(i.courseId)),
      contentSubmissions: [...(contentSubmissions.data ?? [])]
        .filter((sub) => (can('CONTENTS_MANAGE') ? sub.status === 'PENDING' : sub.submittedByUid === uid))
        .sort((a, b) => b.submittedAtMillis - a.submittedAtMillis),
      schedule: can('SCHEDULE_MANAGE') ? allSchedule : allSchedule.filter((i) => takes(i.courseId)),
      myDone: new Set(Object.keys(mine?.done ?? {})),
      progress: progressList,
      avatars,
      classPhoto: classPhoto.data ?? null,
      onlineUids,
      error,
      balances,
      removed: !loading && !error && (roomValue === null || meValue === null || denied),
      myRole,
      isOfficer,
      previewAsMember,
      isIrregular,
      balanceOf: (id) => balances.get(id) ?? 0,
      roleOf,
      can,
      takes,
    };
  }, [classId, uid, room, me, roles, members, courses, records, seeAll, summary, charges, joinRequests, pendingOpenings, contents, contentSubmissions, schedule, progress, avatars, classPhoto, rawOnlineUids, settingsVer]);

  const notice = useNotice();
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const stateRef = useRef(state);
  stateRef.current = state;

  const runAction = useCallback(
    (
      success: string | null,
      onDone: Done | undefined,
      block: () => Promise<unknown>,
      celebrate?: { kind: CreateFxKind; label?: string },
    ) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      block()
        .then(() => {
          if (celebrate) celebrateCreate(celebrate.kind, celebrate.label);
          else tapHaptic('confirm');
          if (success) notice(success);
          onDone?.();
        })
        .catch((e) => notice(friendlyMessage(e)))
        .finally(() => {
          busyRef.current = false;
          setBusy(false);
        });
    },
    [notice],
  );

  const actions = useMemo<ClassActions>(() => {
    const st = () => stateRef.current;
    const deny = (message: string) => notice(message);
    return {
      busy,
      showNotice: notice,

      regenerateInviteCode() {
        const r = st().room;
        if (!r) return;
        runAction(null, undefined, async () => {
          const code = await classes.regenerateInviteCode(db, uid, classId);
          notice(`New invite code: ${code}. The old code no longer works.`);
        });
      },

      // ---- Class settings ----

      saveSettings(updated, onDone) {
        const c = st();
        if (!c.room) return;
        if (!c.can('CLASS_SETTINGS')) return deny('You do not have permission to change class settings.');
        const problem = ClassRules.checkName(updated.name);
        if (problem) return deny(problem);
        const next: classes.ClassSettingsChanges = {
          name: updated.name.trim(),
          description: updated.description.trim(),
          accentColor: updated.accentColor,
          ledgerEnabled: updated.ledgerEnabled,
          scheduleEnabled: updated.scheduleEnabled,
          contentsEnabled: updated.contentsEnabled,
          announcementsEnabled: updated.announcementsEnabled,
          timetableEnabled: updated.timetableEnabled,
          scheduleIcons: ScheduleIcons.sanitize(updated.scheduleIcons),
          scheduleColors: ScheduleIcons.sanitizeColors(updated.scheduleColors),
          contentIcons: ContentIcons.sanitize(updated.contentIcons),
          contentColors: ContentIcons.sanitizeColors(updated.contentColors),
        };
        runAction('Class settings saved.', onDone, () => classes.updateClassSettings(db, uid, classId, next));
      },

      setClassPhoto(photo) {
        if (!st().can('CLASS_SETTINGS')) return deny('You do not have permission to change the class photo.');
        runAction('Class photo updated.', undefined, () => photoRepo.setClassPhoto(uid, classId, photo));
      },

      removeClassPhoto() {
        if (!st().can('CLASS_SETTINGS')) return deny('You do not have permission to change the class photo.');
        runAction('Class photo removed.', undefined, () => photoRepo.setClassPhoto(uid, classId, null));
      },

      // ---- Members ----

      setRole(member, roleId, onDone) {
        const c = st();
        const ownerUid = c.room?.ownerUid ?? '';
        if (!c.can('MEMBERS_MANAGE')) return deny('You do not have permission to change roles.');
        if (!MemberRules.canChangeRole(uid, member, ownerUid)) return deny("This member's role cannot be changed.");
        if (!MemberRules.assignableRoles(c.roles).some((r) => r.id === roleId)) return deny("Pick one of the class's roles.");
        runAction(`${member.name}'s role was updated.`, onDone, () => membership.changeMemberRole(db, uid, classId, member.id, roleId));
      },

      setCoursesTaken(member, taken, onDone) {
        const c = st();
        if (!c.can('MEMBERS_MANAGE')) return deny('You do not have permission to change courses.');
        const excluded = c.courses.map((x) => x.id).filter((id) => !taken.has(id));
        runAction(`${member.name}'s courses were saved.`, onDone, () => membership.setMemberCourses(db, uid, classId, member.id, excluded));
      },

      setIrregular(member, irregular, onDone) {
        const c = st();
        if (!c.can('MEMBERS_MANAGE')) return deny('You do not have permission to change member status.');
        runAction(
          irregular ? `${member.name} is now marked as outside this block section.` : `${member.name} is now part of this block section.`,
          onDone,
          () => membership.setMemberIrregular(db, uid, classId, member.id, irregular),
        );
      },

      removeMember(member, onDone) {
        const c = st();
        if (!c.can('MEMBERS_MANAGE')) return deny('You do not have permission to remove members.');
        if (!MemberRules.canRemove(uid, member, c.room?.ownerUid ?? '')) return deny('This member cannot be removed.');
        runAction(`${member.name} was removed from the class.`, onDone, () => membership.removeMember(db, uid, classId, member.id));
      },

      leaveClass(newMayorUid, onDone) {
        const c = st();
        const leaderName = leaderRoleNameOf(c.roles);
        const handOver = MemberRules.mustHandOver(uid, c.room?.ownerUid ?? '');
        if (!handOver) return runAction(null, onDone, () => membership.leaveClass(db, uid, classId, 'Left the class'));
        if (!newMayorUid) return deny(`Choose the new ${leaderName} before you leave.`);
        if (!MemberRules.mayorCandidates(uid, c.members).some((m) => m.id === newMayorUid)) return deny('Choose someone who is still in the class.');
        runAction(null, onDone, () => membership.handOverAndLeave(db, uid, classId, newMayorUid, leaderName));
      },

      deleteClass(onDone) {
        const c = st();
        const leaderName = leaderRoleNameOf(c.roles);
        if (!c.room || c.room.ownerUid !== uid) return deny(`Only the ${leaderName} can delete the class.`);
        if (!c.seeAll || !Ledger.canCloseBooks(c.records)) return deny('Everyone must be settled and the class fund must be empty before the class can be deleted.');
        runAction(`${c.room.name} was deleted.`, onDone, () => classes.deleteClass(db, uid, classId));
      },

      // ---- Roles ----

      saveRole(role, onDone) {
        const c = st();
        if (!c.can('ROLES_MANAGE')) return deny('You do not have permission to edit roles.');
        if (!RoleRules.canEdit(role)) return deny(`The ${role.name} role cannot be changed.`);
        if (!RoleRules.isNameValid(role.name, c.roles, role.id)) return deny('Use a role name of up to 24 characters that no other role uses.');
        runAction(
          `Role "${role.name.trim()}" saved.`,
          onDone,
          () => membership.saveRole(db, uid, classId, { ...role, name: role.name.trim() }, c.roles),
          !role.id ? { kind: 'role', label: 'Role created' } : undefined,
        );
      },

      deleteRole(role, onDone) {
        const c = st();
        const defaultRoleId = c.room?.defaultRoleId ?? '';
        if (!c.can('ROLES_MANAGE')) return deny('You do not have permission to delete roles.');
        if (!RoleRules.canDelete(role, defaultRoleId)) return deny(`The ${role.name} role cannot be deleted.`);
        runAction(`Role "${role.name}" deleted.`, onDone, () => membership.deleteRole(db, uid, classId, role.id));
      },

      // ---- Courses ----

      addCourse(name, onDone) {
        const c = st();
        if (!c.can('CLASS_SETTINGS')) return deny('You do not have permission to edit courses.');
        if (!CourseRules.isNameValid(name, c.courses)) return deny(`Use a course name of up to ${CourseRules.MAX_NAME} characters that is not already listed.`);
        runAction(
          `Added ${name.trim()}.`,
          onDone,
          () => classRepo.addCourse(classId, name, { actorUid: uid, kind: 'COURSE_ADDED', text: `Added course: ${name.trim()}` }),
          { kind: 'course', label: 'Course added' },
        );
      },

      editCourse(course, changes, onDone) {
        const c = st();
        if (!c.can('CLASS_SETTINGS')) return deny('You do not have permission to edit courses.');
        const { name, color } = changes;
        if (name !== undefined && !CourseRules.isNameValid(name, c.courses, course.id)) {
          return deny(`Use a course name of up to ${CourseRules.MAX_NAME} characters that is not already listed.`);
        }
        if (color !== undefined && !/^#[0-9a-fA-F]{6}$/.test(color)) return deny('Choose one of the colors.');
        if (name === undefined && color === undefined) return onDone?.();
        const parts = [name !== undefined && `renamed ${course.name} → ${name.trim()}`, color !== undefined && (name !== undefined ? 'changed color' : `changed color of ${course.name}`)].filter(Boolean);
        const text = parts.join(' and ');
        runAction(name !== undefined ? `Saved ${name.trim()}.` : `Color of ${course.name} changed.`, onDone, () =>
          classRepo.updateCourse(classId, course.id, changes, { actorUid: uid, kind: 'COURSE_EDITED', text: text.charAt(0).toUpperCase() + text.slice(1) }),
        );
      },

      deleteCourse(course, onDone) {
        if (!st().can('CLASS_SETTINGS')) return deny('You do not have permission to edit courses.');
        const withMeetings = st().can('SCHEDULE_MANAGE');
        runAction(`Deleted ${course.name}.`, onDone, () =>
          classRepo.deleteCourse(classId, course.id, withMeetings, {
            actorUid: uid, kind: 'COURSE_DELETED', text: `Deleted course: ${course.name}${withMeetings ? ' (+ meetings)' : ''}`,
          }),
        );
      },

      // ---- Joining ----

      approveRequest(request) {
        if (!st().can('MEMBERS_MANAGE')) return deny('You do not have permission to approve requests.');
        runAction(`${request.name} is now in the class.`, undefined, () => membership.approveJoinRequest(db, uid, classId, request.uid));
      },

      rejectRequest(request) {
        if (!st().can('MEMBERS_MANAGE')) return deny('You do not have permission to reject requests.');
        runAction(`The request of ${request.name} was rejected.`, undefined, () => membership.rejectJoinRequest(db, uid, classId, request.uid));
      },

      // ---- Ledger ----

      saveLedgerSettings(balanceVisibility, paymentInfo, onDone) {
        if (!st().can('RECORDS_MANAGE')) return deny('You do not have permission to change the ledger settings.');
        runAction('Ledger settings saved.', onDone, () => classes.updateLedgerSettings(db, uid, classId, { balanceVisibility, paymentInfo: paymentInfo.trim() }));
      },

      addOpeningBalance(member, amountCentavos, note, onDone) {
        if (!st().can('RECORDS_MANAGE')) return deny('You do not have permission to add ledger records.');
        if (!amountCentavos) return deny('Enter an opening balance that is not zero.');
        runAction(
          `Opening balance of ${formatMoney(amountCentavos)} for ${member.name} saved.`,
          onDone,
          () => openings.addOpeningBalance(db, uid, classId, { memberId: member.id, memberName: member.name, amountCentavos, note }),
          { kind: 'record', label: 'Opening balance saved' },
        );
      },

      addRecord(record, onDone) {
        const c = st();
        if (!c.can('RECORDS_MANAGE')) return deny('You do not have permission to add ledger records.');
        const error = LedgerForms.checkRecord(
          record.type,
          record.amountCentavos > 0 ? record.amountCentavos : null,
          record.memberId,
        );
        if (error) return deny(error);
        const label =
          record.type === 'WITHDRAWAL'
            ? `Withdrawal of ${formatMoney(record.amountCentavos)} by ${record.memberName} saved.`
            : `Payment of ${formatMoney(record.amountCentavos)} from ${record.memberName} saved.`;
        const input = { memberId: record.memberId, memberName: record.memberName, amountCentavos: record.amountCentavos, dateMillis: record.dateMillis, note: record.note };
        runAction(
          label,
          onDone,
          () => (record.type === 'WITHDRAWAL' ? ledgerStore.addWithdrawal(db, uid, classId, input) : ledgerStore.addPayment(db, uid, classId, input)),
          { kind: 'record', label: record.type === 'WITHDRAWAL' ? 'Withdrawal recorded' : 'Payment recorded' },
        );
      },

      addPayout(charge, paidTo, dateMillis, onDone) {
        const c = st();
        if (!c.can('RECORDS_MANAGE')) return deny('You do not have permission to record pay-outs.');
        const alreadyPaid = !!charge && Ledger.paidOutBatchIds(c.records).has(charge.batchId);
        const problem = LedgerForms.checkPayout(charge, alreadyPaid);
        if (problem || !charge) return deny(problem ?? 'Choose the charge this pay-out is for.');
        const batchId = charge.batchId;
        runAction(
          `Paid out ${formatMoney(charge.totalCentavos)} for "${charge.note}".`,
          onDone,
          () => ledgerStore.payOutCharge(db, uid, classId, batchId, { paidTo, dateMillis }),
          { kind: 'record', label: 'Pay-out recorded' },
        );
      },

      chargeStudents(preview, note, courseId, dateMillis, payNow, paidTo, onDone) {
        if (!st().can('RECORDS_MANAGE')) return deny('You do not have permission to charge students.');
        const problem = LedgerForms.checkCharge(preview.perMemberCentavos > 0 ? preview.perMemberCentavos : null, note, preview.charged.length);
        if (problem) return deny(problem);
        const shares = preview.charged.map((m) => ({ memberId: m.id, memberName: m.name, amountCentavos: preview.perMemberCentavos }));
        const n = preview.charged.length;
        const message =
          `Charged ${n} student${s(n)} ${formatMoney(preview.perMemberCentavos)} each (${formatMoney(preview.totalCentavos)} in total)` +
          (payNow ? ' and recorded the pay-out.' : '.');
        runAction(
          message,
          onDone,
          () => ledgerStore.chargeStudents(db, uid, classId, { note: note.trim(), courseId, dateMillis, shares, payout: payNow ? { paidTo } : undefined }),
          { kind: 'record', label: 'Charge created' },
        );
      },

      deleteRecord(record, reason) {
        if (!st().can('RECORDS_MANAGE')) return deny('You do not have permission to void ledger records.');
        if (record.type === 'CHARGE' && record.batchId) return deny('This is part of a charge to several students. Void the whole charge instead.');
        const message = record.type === 'EXPENSE' ? 'Pay-out voided. Its charge is waiting to be paid out again.' : 'Record voided.';
        runAction(message, undefined, () => ledgerStore.voidRecord(db, uid, classId, record.id, reason));
      },

      undoCharge(batch, reason) {
        if (!st().can('RECORDS_MANAGE')) return deny('You do not have permission to void charges.');
        runAction(`Charge "${batch.note}" voided for ${batch.count} student${s(batch.count)}.`, undefined, () =>
          ledgerStore.voidCharge(db, uid, classId, batch.batchId, reason, { voidPayoutFirst: true }),
        );
      },

      // ---- Schedule ----

      saveScheduleItem(item, onDone) {
        if (!st().can('SCHEDULE_MANAGE')) return deny('You do not have permission to manage the schedule.');
        const problem = ScheduleForms.check(item.title);
        if (problem) return deny(problem);
        const dueTimeMinutes = ScheduleLogic.normalizeDueTime(item.dueTimeMinutes);
        const contentIds = ScheduleLogic.isAssessmentKind(item.kind)
          ? [...new Set((item.contentIds ?? []).filter((id) => typeof id === 'string' && id.trim()))].slice(0, 15)
          : [];
        const clean = { ...item, title: item.title.trim(), note: item.note.trim(), dueTimeMinutes, contentIds, files: (item.files ?? []).slice(0, 5) };
        if (!clean.id) {
          runAction(
            `Added "${clean.title}".`,
            onDone,
            async () => {
              await dataRepo.addScheduleItem(classId, { ...clean, createdByUid: uid });
              const due = new Date(clean.dueMillis).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
              const timeSuffix = clean.dueTimeMinutes != null ? ` (${ScheduleLogic.formatDueTime(clean.dueTimeMinutes)})` : '';
              void queueNotice(db, uid, classId, { kind: 'SCHEDULE_NEW', audience: clean.courseId ? 'COURSE' : 'CLASS', audienceId: clean.courseId, title: `New on the schedule: ${clean.title}`, body: `Due ${due}${timeSuffix}` });
            },
            { kind: 'schedule', label: 'Added to schedule' },
          );
        }
        else {
          const before = st().schedule.find((x) => x.id === clean.id);
          const day = (millis: number) => new Date(millis).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
          const dueText = (millis: number, mins?: number | null) => {
            const t = ScheduleLogic.formatDueTime(mins);
            return t ? `${day(millis)} (${t})` : day(millis);
          };
          const diffs: string[] = [];
          if (before && before.title !== clean.title) diffs.push(`renamed to "${clean.title}"`);
          if (before && dueText(before.dueMillis, before.dueTimeMinutes) !== dueText(clean.dueMillis, clean.dueTimeMinutes)) {
            diffs.push(`due ${dueText(before.dueMillis, before.dueTimeMinutes)} → ${dueText(clean.dueMillis, clean.dueTimeMinutes)}`);
          }
          if (before && before.kind !== clean.kind) diffs.push(`type ${before.kind.toLowerCase()} → ${clean.kind.toLowerCase()}`);
          if (before && before.courseId !== clean.courseId) diffs.push('updated course');
          if (before && before.note.trim() !== clean.note) diffs.push('updated note');
          const beforeFiles = before?.files ?? [];
          const beforeKeys = beforeFiles.map((f) => f.key).join(',');
          const afterKeys = clean.files.map((f) => f.key).join(',');
          const beforeNames = beforeFiles.map((f) => `${f.key}:${f.name}`).join(',');
          const afterNames = clean.files.map((f) => `${f.key}:${f.name}`).join(',');
          if (before && beforeKeys !== afterKeys) diffs.push('updated attachments');
          else if (before && beforeNames !== afterNames) diffs.push('renamed attachment');
          const beforeCoverage = [...(before?.contentIds ?? [])].sort().join(',');
          const afterCoverage = [...clean.contentIds].sort().join(',');
          if (before && beforeCoverage !== afterCoverage) diffs.push('updated study materials');
          const text = diffs.length > 0 ? `Edited "${before?.title ?? clean.title}": ${diffs.join(' · ')}` : `Edited "${clean.title}"`;
          runAction(`Saved "${clean.title}".`, onDone, () => dataRepo.updateScheduleItem(classId, clean, { actorUid: uid, kind: 'SCHEDULE_EDITED', text }));
        }
      },

      setCancelled(item, cancelled) {
        if (!st().can('SCHEDULE_MANAGE')) return deny('You do not have permission to manage the schedule.');
        const message = cancelled ? `"${item.title}" is cancelled for the class.` : `"${item.title}" is active again.`;
        const text = cancelled ? `Cancelled "${item.title}"` : `Restored "${item.title}"`;
        runAction(message, undefined, () => dataRepo.setScheduleStatus(classId, item.id, cancelled ? 'CANCELLED' : 'PENDING', { actorUid: uid, kind: 'SCHEDULE_EDITED', text }));
      },

      setDone(item, done) {
        if (ScheduleLogic.isCancelled(item)) return deny('This item was cancelled, so there is nothing to mark.');
        const message = done ? `Marked "${item.title}" as done.` : `Marked "${item.title}" as not done.`;
        runAction(message, undefined, () => (done ? dataRepo.markDone(classId, uid, item.id) : dataRepo.markNotDone(classId, uid, item.id)));
      },

      deleteScheduleItem(item, onDone) {
        if (!st().can('SCHEDULE_MANAGE')) return deny('You do not have permission to manage the schedule.');
        const due = new Date(item.dueMillis).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
        runAction(`Deleted "${item.title}".`, onDone, async () => {
          await dataRepo.deleteScheduleItem(classId, item.id, { actorUid: uid, kind: 'SCHEDULE_DELETED', text: `Deleted "${item.title}" · due ${due}` });
          for (const f of item.files ?? []) void deleteFile(classId, f.key).catch(() => undefined);
        });
      },

      // ---- Class contents ----

      saveContent(item, onDone) {
        if (!st().can('CONTENTS_MANAGE')) return deny('You do not have permission to manage class contents.');
        const problem = ContentRules.check(item.title, item.url, !!item.file);
        if (problem) return deny(problem);
        const clean = { ...item, title: item.title.trim(), url: item.file ? '' : ContentRules.normalizeUrl(item.url), note: item.note.trim(), kind: item.file ? 'FILE' as const : item.kind };
        if (!clean.id) {
          runAction(
            `Added "${clean.title}".`,
            onDone,
            () => dataRepo.addContent(classId, { ...clean, createdByUid: uid, createdAtMillis: Date.now() }),
            { kind: 'content', label: 'Content added' },
          );
        } else {
          const before = st().contents.find((x) => x.id === clean.id);
          const diffs: string[] = [];
          if (before && before.title !== clean.title) diffs.push(`renamed to "${clean.title}"`);
          if (before?.file && clean.file && before.file.key !== clean.file.key) diffs.push('replaced file');
          else if (before?.file && clean.file && before.file.name !== clean.file.name && before.title === clean.title) diffs.push(`renamed file to "${clean.file.name}"`);
          else if (before && !before.file && before.url !== clean.url) diffs.push('updated link');
          if (before && before.note.trim() !== clean.note) diffs.push('updated note');
          if (before && before.courseId !== clean.courseId) diffs.push('updated course');
          const text = diffs.length > 0 ? `Edited "${before?.title ?? clean.title}": ${diffs.join(' · ')}` : `Edited "${clean.title}"`;
          runAction(`Saved "${clean.title}".`, onDone, () => dataRepo.updateContent(classId, clean, { actorUid: uid, kind: 'CONTENT_EDITED', text }));
        }
      },

      deleteContent(item, onDone) {
        if (!st().can('CONTENTS_MANAGE')) return deny('You do not have permission to manage class contents.');
        runAction(`Deleted "${item.title}".`, onDone, async () => {
          await dataRepo.deleteContent(classId, item.id, { actorUid: uid, kind: 'CONTENT_DELETED', text: `Deleted ${item.file ? 'file' : 'link'} "${item.title}"` });
          // The file goes too; if this fails (offline), the files Worker's daily clean-up removes it.
          if (item.file) void deleteFile(classId, item.file.key).catch(() => undefined);
        });
      },

      submitContent(draft, onDone) {
        const c = st();
        if (!c.me) return deny('You must be in this class to submit content.');
        const problem = ContentRules.check(draft.title, draft.url, !!draft.file);
        if (problem) return deny(problem);
        const clean = {
          ...draft,
          title: draft.title.trim(),
          url: draft.file ? '' : ContentRules.normalizeUrl(draft.url),
          note: draft.note.trim(),
          kind: draft.file ? ('FILE' as const) : draft.kind,
        };
        runAction(
          `Submitted "${clean.title}" for approval.`,
          onDone,
          () => contentSubs.submitContent(db, classId, uid, c.me?.name ?? 'A classmate', clean),
          { kind: 'content', label: 'Content submitted' },
        );
      },

      approveContentSubmission(submission, onDone) {
        if (!st().can('CONTENTS_MANAGE')) return deny('You do not have permission to approve content.');
        runAction(
          `Approved "${submission.title}". It is now in Contents.`,
          onDone,
          () => contentSubs.approveContentSubmission(db, uid, classId, submission),
          { kind: 'content', label: 'Content approved' },
        );
      },

      declineContentSubmission(submission, reason, onDone) {
        if (!st().can('CONTENTS_MANAGE')) return deny('You do not have permission to decline content.');
        runAction(`Declined "${submission.title}".`, onDone, () =>
          contentSubs.declineContentSubmission(db, uid, classId, submission, reason),
        );
      },

      deleteContentSubmission(submission, onDone) {
        const c = st();
        const isOwn = submission.submittedByUid === uid;
        if (!isOwn && !c.can('CONTENTS_MANAGE')) return deny('You cannot remove this submission.');
        const msg = submission.status === 'PENDING' ? `Withdrew "${submission.title}".` : 'Dismissed.';
        runAction(msg, onDone, () => contentSubs.deleteContentSubmission(db, classId, submission));
      },

      forgetClass() {
        // A class that was deleted can leave this user's entry behind; removing it clears it from My classes.
        if (stateRef.current.room === null && stateRef.current.me) membership.leaveClass(db, uid, classId).catch(() => {});
      },
    };
  }, [busy, classId, uid, notice, runAction]);

  // Gently pre-cache uploaded Contents and Schedule files in the background when opted in on this device.
  const autoCacheOn = autoCacheFiles(classId);
  const wifiOnly = autoCacheWifiOnly(classId);
  const eligibleFilesForCache = useMemo(
    () => (filesEnabled && autoCacheOn && !state.loading && state.me ? collectEligibleClassFiles(state.contents, state.schedule, state.takes) : []),
    [autoCacheOn, state.loading, state.me, state.contents, state.schedule, state.takes],
  );
  const eligibleCacheSignature = useMemo(
    () => eligibleFilesForCache.map((f) => f.key).join(','),
    [eligibleFilesForCache],
  );

  useEffect(() => {
    if (!filesEnabled || !autoCacheOn) {
      cancelClassFileSync(classId);
      return;
    }
    if (state.loading || !state.me || eligibleFilesForCache.length === 0) return;

    const trigger = () => {
      void syncClassFiles(classId, eligibleFilesForCache, { wifiOnly });
    };
    const tid = window.setTimeout(trigger, 1200);

    const conn = (navigator as unknown as { connection?: EventTarget }).connection;
    window.addEventListener('online', trigger);
    conn?.addEventListener?.('change', trigger);
    return () => {
      window.clearTimeout(tid);
      window.removeEventListener('online', trigger);
      conn?.removeEventListener?.('change', trigger);
    };
    // eligibleCacheSignature tracks file list membership cleanly without restarting on unrelated renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classId, autoCacheOn, wifiOnly, state.loading, state.me?.id, eligibleCacheSignature]);

  useEffect(() => () => cancelClassFileSync(classId), [classId]);

  const value = useMemo(() => ({ state, actions }), [state, actions]);
  return <ClassContext.Provider value={value}>{children}</ClassContext.Provider>;
}

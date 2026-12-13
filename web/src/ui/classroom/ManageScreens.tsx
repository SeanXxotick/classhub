import { useState, type CSSProperties, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { CONTENT_KINDS, PERMISSIONS, SCHEDULE_KINDS, newRole, type ClassRoom, type ContentKind, type Course, type Member, type Permission, type Role, type ScheduleKind } from '../../data/models';
import { ClassRules, CourseRules, MemberRules } from '../../domain/classRules';
import { ContentIcons, IconLibrary, ScheduleIcons } from '../../domain/iconStyles';
import { Ledger } from '../../domain/ledger';
import { LedgerView } from '../../domain/ledgerView';
import { formatMoney } from '../../domain/money';
import { LEADER_ROLE_PRESETS, RoleRules, leaderRoleNameOf } from '../../domain/permissions';
import {
  ACCENT_CHOICES,
  COURSE_COLORS,
  NEUTRAL_ICON,
  Avatar,
  CourseDot,
  ColorPicker,
  ConfirmDialog,
  Dialog,
  Field,
  ROLE_COLOR_CHOICES,
  RoleChip,
  Spinner,
  StyledIcon,
  Switch,
  hexColor,
  initialsOf,
  useBack,
  usePhotoPicker,
} from '../common';
import { balanceText, EntryRow } from '../ledger/LedgerUi';
import { kindLabel as scheduleKindLabel } from '../schedule/ScheduleUi';
import { myAccent, setPinned } from '../settings';
import { db } from '../../data/firebase';
import { friendlyMessage } from '../../data/errors';
import { updateLockedRole } from '../../data/membership';
import { useClass } from './ClassContext';
import { RolloverCard } from './RolloverDialog';
import { NoAccess, SubPage } from './SubPage';

/** The title and description of each permission, as in the role editor. */
export function permissionLabel(p: Permission): [string, string] {
  switch (p) {
    case 'RECORDS_MANAGE':
      return ['Manage ledger records', 'Payments, charging students, withdrawals and pay-outs'];
    case 'SCHEDULE_MANAGE':
      return ['Manage schedule', 'Deliverables, quizzes and exams, the weekly timetable and days with no classes'];
    case 'MEMBERS_MANAGE':
      return ['Manage members', 'Approve join requests, assign roles, set courses, remove members, invite code'];
    case 'ROLES_MANAGE':
      return ['Manage roles', 'Create, edit and delete roles'];
    case 'CLASS_SETTINGS':
      return ['Class settings and courses', 'Name, photo, color, icons, modules, the course list, and the history log of what officers did'];
    case 'CONTENTS_MANAGE':
      return ['Manage class contents', 'Add, edit and remove links to files, videos and websites'];
    case 'ANNOUNCEMENTS_MANAGE':
      return ['Manage announcements', 'Post, pin, edit and delete announcements'];
    case 'ATTENDANCE_MANAGE':
      return ['Take attendance', 'Record who was present, late, absent or excused at each class meeting'];
  }
}

/** One word per permission, named after the tab it opens up, for the Roles list. */
const PERMISSION_SHORT: Record<Permission, string> = {
  RECORDS_MANAGE: 'Ledger',
  SCHEDULE_MANAGE: 'Schedule',
  MEMBERS_MANAGE: 'Members',
  ROLES_MANAGE: 'Roles',
  CLASS_SETTINGS: 'Settings',
  CONTENTS_MANAGE: 'Contents',
  ANNOUNCEMENTS_MANAGE: 'News',
  ATTENDANCE_MANAGE: 'Attendance',
};

/** "All permissions", "View only", up to four short names, or the first three and how many more. */
function roleSummary(role: { locked: boolean; permissions: readonly string[] }): string {
  const names = PERMISSIONS.filter((p) => role.permissions.includes(p)).map((p) => PERMISSION_SHORT[p]);
  if (role.locked || names.length === PERMISSIONS.length) return 'All permissions';
  if (names.length === 0) return 'View only';
  if (names.length <= 4) return names.join(', ');
  return `${names.slice(0, 3).join(', ')} +${names.length - 3} more`;
}

const s = (n: number) => (n === 1 ? '' : 's');

function ColorDot({ hex }: { hex: string }) {
  return <span className="color-dot" style={{ background: hexColor(hex, '#6B768A') }} />;
}

// ---------------------------------------------------------------- Member detail

/** /class/:classId/member/:memberId */
export function MemberDetailScreen() {
  const { memberId = '' } = useParams();
  const { state } = useClass();
  const member = state.members.find((m) => m.id === memberId);
  return (
    <SubPage title={member?.name ?? 'Member'}>
      {!member ? (
        <NoAccess what="see this member, or they are no longer in the class" />
      ) : (
        // Everyone may open a classmate: officers who manage members can change things, the rest only look.
        <MemberDetailContent key={member.id} member={member} readOnly={!state.can('MEMBERS_MANAGE')} />
      )}
    </SubPage>
  );
}

function MemberDetailContent({ member, readOnly }: { member: Member; readOnly: boolean }) {
  const { state, actions } = useClass();
  const back = useBack(`/class/${state.classId}?tab=MEMBERS`);
  const ownerUid = state.room?.ownerUid ?? '';
  const canChangeRole = MemberRules.canChangeRole(state.myUid, member, ownerUid);
  const canRemove = MemberRules.canRemove(state.myUid, member, ownerUid);
  const currentRole = state.roleOf(member);
  const takenNow = state.courses.map((c) => c.id).filter((id) => !member.excludedCourseIds.includes(id));

  const [roleDraft, setRoleDraft] = useState<{ from: string; id: string }>({ from: member.roleId, id: member.roleId });
  const selectedRoleId = roleDraft.from === member.roleId ? roleDraft.id : member.roleId;
  const takenKey = `${member.excludedCourseIds.join(',')}|${state.courses.map((c) => c.id).join(',')}`;
  const [takenDraft, setTakenDraft] = useState<{ key: string; ids: Set<string> } | null>(null);
  const taken = takenDraft?.key === takenKey ? takenDraft.ids : new Set(takenNow);
  const coursesChanged = taken.size !== takenNow.length || takenNow.some((id) => !taken.has(id));
  const [confirmRemove, setConfirmRemove] = useState(false);
  const balance = state.balanceOf(member.id);
  const statement = LedgerView.statement(member.id, state.records);
  // The summary starts with the 5 latest records; "See more" adds 10 at a time. Opening another member starts over.
  const [more, setMore] = useState<{ id: string; count: number }>({ id: member.id, count: 5 });
  const shown = more.id === member.id ? more.count : 5;

  const setTaken = (id: string, on: boolean) => {
    const next = new Set(taken);
    if (on) next.add(id);
    else next.delete(id);
    setTakenDraft({ key: takenKey, ids: next });
  };

  const roleAccent = hexColor(currentRole?.colorHex, '#6B768A');

  return (
    <div className="stack">
      <div className="card member-hero-card" style={{ '--member-accent': roleAccent } as CSSProperties}>
        <div className="row" style={{ gap: 14 }}>
          <Avatar photo={state.avatars.get(member.id)} name={member.name} color={roleAccent} size={56} />
          <span className="grow ellipsis-box">
            <span className="member-hero-name ellipsis">{member.id === state.myUid ? `${member.name} (you)` : member.name}</span>
            <span className="small muted">{member.irregular ? 'Irregular student' : 'Class member'}</span>
            <span className="row wrap" style={{ gap: 6, marginTop: 6 }}>
              {member.irregular && <RoleChip name="Irregular" color="#D97706" />}
              <RoleChip name={currentRole?.name ?? 'No role'} color={currentRole?.colorHex ?? '#6B768A'} />
            </span>
          </span>
        </div>
      </div>

      {state.room?.ledgerEnabled !== false && (state.seeAll || member.id === state.myUid) && (
        <div className="card flush">
          <div className="members-card-head row" style={{ justifyContent: 'space-between' }}>
            <span className="small semibold muted">Balance</span>
            <span className={'home-bal-pill ' + (balance < 0 ? 'owes' : balance > 0 ? 'credit' : 'settled')}>
              {balance < 0 ? 'Owes' : balance > 0 ? 'Credit' : 'Settled'}
            </span>
          </div>
          <div className="member-bal-figure money" style={{ color: balance < 0 ? 'var(--ch-danger)' : undefined }}>
            {balanceText(balance)}
          </div>
          {statement.length === 0 ? (
            <p className="small muted" style={{ margin: '0 16px 14px' }}>No ledger records yet.</p>
          ) : (
            <div className="member-bal-list">
              {statement.slice(0, shown).map((record) => (
                <EntryRow key={record.id} entry={{ kind: 'single', key: 'r:' + record.id, type: record.type, dateMillis: record.dateMillis, record }} state={state} mine />
              ))}
            </div>
          )}
          {statement.length > shown && (
            <div style={{ padding: '6px 12px 10px' }}>
              <button type="button" className="btn text small" onClick={() => setMore({ id: member.id, count: shown + 10 })}>
                See more
              </button>
            </div>
          )}
        </div>
      )}

      {readOnly && (
        <div className="card flush">
          <div className="members-card-head small semibold muted">Courses</div>
          <div style={{ padding: '6px 16px' }}>
            {state.courses.length === 0 ? (
              <p className="muted" style={{ margin: '8px 0' }}>This class has no courses yet.</p>
            ) : (
              state.courses.map((course) => {
                const takes = !member.excludedCourseIds.includes(course.id);
                return (
                  <div key={course.id} className="row" style={{ padding: '9px 0' }}>
                    <CourseDot color={course.color || 'var(--accent)'} />
                    <span className="grow" style={takes ? undefined : { color: 'var(--muted)', textDecoration: 'line-through' }}>{course.name}</span>
                    <span className="small muted">{takes ? 'Takes' : 'Does not take'}</span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {!readOnly && (
      <div className="card flush">
        <div className="members-card-head small semibold muted">Role</div>
        <div style={{ padding: '10px 16px 14px' }}>
          {!canChangeRole ? (
            <p className="muted" style={{ margin: 0 }}>{member.id === ownerUid ? `The ${leaderRoleNameOf(state.roles)}'s role cannot be changed.` : 'You cannot change your own role.'}</p>
          ) : member.irregular ? (
            <p className="muted" style={{ margin: 0 }}>Turn off Irregular student below before assigning a different role.</p>
          ) : (
            <div role="radiogroup" aria-label="Role">
              {MemberRules.assignableRoles(state.roles).map((role) => (
                <label key={role.id} className="radio-row">
                  <input type="radio" name="role" checked={role.id === selectedRoleId} onChange={() => setRoleDraft({ from: member.roleId, id: role.id })} />
                  <ColorDot hex={role.colorHex} />
                  <span className="grow">{role.name}</span>
                </label>
              ))}
              <button
                className="btn solid block"
                style={{ marginTop: 10 }}
                disabled={actions.busy || selectedRoleId === member.roleId}
                onClick={() => actions.setRole(member, selectedRoleId)}
              >
                Save role
              </button>
            </div>
          )}
        </div>
      </div>
      )}

      {!readOnly && canChangeRole && (member.irregular || !(currentRole && (currentRole.locked || currentRole.permissions.length > 0))) && (
      <div className="card flush">
        <div className="members-card-head small semibold muted">Enrollment status</div>
        <div style={{ padding: '4px 16px' }}>
          <Switch
            label="Irregular student"
            sub="Only sees announcements, schedule, contents, groups, and polls for the courses they take. Excluded from whole-class charges and block fund totals."
            checked={!!member.irregular}
            onChange={(on) => actions.setIrregular(member, on)}
          />
        </div>
      </div>
      )}

      {!readOnly && (
      <div className="card flush">
        <div className="members-card-head row" style={{ justifyContent: 'space-between' }}>
          <span className="small semibold muted">Courses</span>
          {member.irregular && state.courses.length > 0 && taken.size > 0 && (
            <button type="button" className="btn text small" style={{ padding: '2px 6px', minHeight: 'auto' }} onClick={() => setTakenDraft({ key: takenKey, ids: new Set() })}>
              Uncheck all
            </button>
          )}
        </div>
        <div style={{ padding: '6px 16px 14px' }}>
          {member.irregular && state.courses.length > 0 && (
            <p className="small muted" style={{ margin: '6px 0 6px' }}>
              Turn on only the courses this irregular student takes.
            </p>
          )}
          {state.courses.length === 0 ? (
            <p className="muted" style={{ margin: '8px 0 0' }}>This class has no courses yet. Add them under Home → Courses.</p>
          ) : (
            <>
              {state.courses.map((course) => {
                const takes = taken.has(course.id);
                return <Switch key={course.id} label={course.name} sub={takes ? undefined : 'Does not take this course'} checked={takes} onChange={(on) => setTaken(course.id, on)} />;
              })}
              <button className="btn solid block" style={{ marginTop: 10 }} disabled={actions.busy || !coursesChanged} onClick={() => actions.setCoursesTaken(member, taken)}>
                Save courses
              </button>
            </>
          )}
        </div>
      </div>
      )}

      {!readOnly && canRemove && (
        <button className="btn outline danger block" disabled={actions.busy} onClick={() => setConfirmRemove(true)}>
          Remove from class
        </button>
      )}

      {confirmRemove && (
        <ConfirmDialog
          title={`Remove ${member.name}?`}
          text="They lose access to this class. Their past ledger records stay. They can rejoin with the invite code."
          confirm="Remove"
          danger
          onClose={() => setConfirmRemove(false)}
          onConfirm={() => actions.removeMember(member, back)}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Roles list

/** /class/:classId/roles */
export function RolesScreen() {
  const { state, actions } = useClass();
  const navigate = useNavigate();
  const canManage = state.can('ROLES_MANAGE');
  const myRoleId = state.members.find((m) => m.id === state.myUid)?.roleId;
  const [editingLocked, setEditingLocked] = useState<Role | null>(null);
  const [lockedName, setLockedName] = useState('');
  const [tagColor, setTagColor] = useState('');
  const [savingLocked, setSavingLocked] = useState(false);
  const defaultRoleName = state.roles.find((r) => r.id === state.room?.defaultRoleId)?.name ?? 'Member';
  const lockedNameOk = editingLocked ? RoleRules.isNameValid(lockedName, state.roles, editingLocked.id) : false;
  const lockedChanged = editingLocked
    ? lockedName.trim() !== editingLocked.name || tagColor.toLowerCase() !== hexColor(editingLocked.colorHex, '#7C3AED').toLowerCase()
    : false;
  return (
    <SubPage
      title="Roles"
      actions={
        canManage && (
          <button className="btn solid small" onClick={() => navigate(`/class/${state.classId}/roles/new`)}>
            + New role
          </button>
        )
      }
    >
      {!canManage ? (
        <NoAccess what="manage roles" />
      ) : (
        <div className="card flush">
          <div className="members-card-head small semibold muted">
            {`${state.roles.length} role${s(state.roles.length)} · New members join as ${defaultRoleName}`}
          </div>
          {state.roles.map((role) => {
            const holders = MemberRules.holders(role, state.members);
            const summary = roleSummary(role);
            const content = (
              <>
                <ColorDot hex={role.colorHex} />
                <span className="grow">
                  <span className="title">{role.name}</span>
                  <span className="sub">
                    {summary} · {holders} member{s(holders)}
                  </span>
                </span>
                <span className="muted">{role.locked ? (role.id === myRoleId ? 'Edit ›' : 'Locked') : role.id === myRoleId ? 'Your role' : '›'}</span>
              </>
            );
            return role.locked && role.id === myRoleId ? (
              <button
                key={role.id}
                type="button"
                className="list-row"
                aria-label={`${role.name}, edit role name and tag color`}
                onClick={() => {
                  setLockedName(role.name);
                  setTagColor(hexColor(role.colorHex, '#7C3AED'));
                  setEditingLocked(role);
                }}
              >
                {content}
              </button>
            ) : role.locked || role.id === myRoleId ? (
              // Nobody edits the role they hold (the rules refuse it), so it is not a link.
              <div key={role.id} className="list-row">
                {content}
              </div>
            ) : (
              <button key={role.id} type="button" className="list-row" onClick={() => navigate(`/class/${state.classId}/roles/${role.id}`)}>
                {content}
              </button>
            );
          })}
          {editingLocked && (
            <Dialog
              title={`Edit ${editingLocked.name}`}
              onClose={() => !savingLocked && setEditingLocked(null)}
              actions={
                <>
                  <button type="button" className="btn text" disabled={savingLocked} onClick={() => setEditingLocked(null)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn solid"
                    disabled={savingLocked || !lockedNameOk || !lockedChanged}
                    onClick={() => {
                      setSavingLocked(true);
                      updateLockedRole(db, state.myUid, state.classId, editingLocked.id, { name: lockedName, colorHex: tagColor }, state.roles)
                        .then(() => {
                          actions.showNotice('Role updated.');
                          setEditingLocked(null);
                        })
                        .catch((e) => actions.showNotice(friendlyMessage(e)))
                        .finally(() => setSavingLocked(false));
                    }}
                  >
                    {savingLocked ? <Spinner small /> : 'Save'}
                  </button>
                </>
              }
            >
              <div className="stack">
                <p className="small muted" style={{ margin: 0 }}>
                  Permissions on this role are locked. Only you can change its name and tag color.
                </p>
                <div className="stack" style={{ gap: 8 }}>
                  <Field
                    label="Role name"
                    help={lockedName.trim() && !lockedNameOk ? <span className="error-text">Another role already uses this name.</span> : undefined}
                  >
                    <input
                      value={lockedName}
                      placeholder="e.g. Mayor, President, Beadle"
                      maxLength={24}
                      onChange={(e) => setLockedName(e.target.value)}
                    />
                  </Field>
                  <div className="chips" role="group" aria-label="Recommended role names">
                    {LEADER_ROLE_PRESETS.map((preset) => {
                      const chosen = lockedName.trim().toLowerCase() === preset.toLowerCase();
                      return (
                        <button
                          key={preset}
                          type="button"
                          aria-pressed={chosen}
                          className={'chip' + (chosen ? ' selected' : '')}
                          onClick={() => setLockedName(preset)}
                        >
                          {preset}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <span className="small semibold muted">Tag color</span>
                <ColorPicker label="Tag color" choices={['#7C3AED', ...ROLE_COLOR_CHOICES]} selected={tagColor} onSelect={setTagColor} custom />
                <div className="row">
                  <span className="muted">Preview</span>
                  <RoleChip name={lockedName.trim() || editingLocked.name} color={tagColor} />
                </div>
              </div>
            </Dialog>
          )}
        </div>
      )}
    </SubPage>
  );
}

// ---------------------------------------------------------------- Role editor

/** /class/:classId/roles/:roleId ("new" when creating a role). */
export function RoleEditorScreen() {
  const { roleId = 'new' } = useParams();
  const { state } = useClass();
  const isNew = roleId === 'new';
  const existing = isNew ? undefined : state.roles.find((r) => r.id === roleId);
  return (
    <SubPage title={existing ? 'Edit role' : 'New role'}>
      {!state.can('ROLES_MANAGE') ? (
        <NoAccess what="manage roles" />
      ) : !isNew && !existing ? (
        <NoAccess what="edit this role, or it was deleted" />
      ) : existing && !RoleRules.canEdit(existing) ? (
        <NoAccess what={`edit the ${existing.name} role`} />
      ) : existing && existing.id === state.members.find((m) => m.id === state.myUid)?.roleId ? (
        <p className="empty">{`You hold the ${existing.name} role, so you cannot edit it. Ask the ${leaderRoleNameOf(state.roles)}.`}</p>
      ) : (
        <RoleEditorContent key={existing?.id ?? 'new'} existing={existing} />
      )}
    </SubPage>
  );
}

function RoleEditorContent({ existing }: { existing: Role | undefined }) {
  const { state, actions } = useClass();
  const back = useBack(`/class/${state.classId}/roles`);
  const [name, setName] = useState(existing?.name ?? '');
  const [color, setColor] = useState(existing?.colorHex ?? ROLE_COLOR_CHOICES[0]);
  const [permissions, setPermissions] = useState(() => new Set(existing?.permissions ?? []));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const defaultRoleId = state.room?.defaultRoleId ?? '';
  const defaultRoleName = state.roles.find((r) => r.id === defaultRoleId)?.name ?? 'Member';
  const nameOk = RoleRules.isNameValid(name, state.roles, existing?.id ?? '');

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!nameOk) return;
    actions.saveRole(
      newRole({ id: existing?.id ?? '', name, colorHex: color, permissions: PERMISSIONS.filter((p) => permissions.has(p)) }),
      back,
    );
  }

  const holders = existing ? MemberRules.holders(existing, state.members) : 0;

  return (
    <form className="stack" onSubmit={submit} noValidate>
      <div className="card stack">
        <Field label="Role name" help={name.trim() && !nameOk ? <span className="error-text">Another role already uses this name.</span> : undefined}>
          <input value={name} placeholder="e.g. PIO, Auditor, Class Rep" onChange={(e) => setName(e.target.value.slice(0, 24))} />
        </Field>
        <span className="small semibold muted">Color</span>
        <ColorPicker label="Role color" choices={ROLE_COLOR_CHOICES} selected={color} onSelect={setColor} custom />
        <div className="row">
          <span className="muted">Preview</span>
          <RoleChip name={name.trim() || 'Role'} color={color} />
        </div>
      </div>
      <div className="card flush">
        <div className="members-card-head small semibold muted">Permissions</div>
        <div style={{ padding: '4px 16px' }}>
          {PERMISSIONS.map((p) => {
            const [title, subtitle] = permissionLabel(p);
            return (
              <Switch
                key={p}
                label={title}
                sub={subtitle}
                checked={permissions.has(p)}
                onChange={(on) => {
                  const next = new Set(permissions);
                  if (on) next.add(p);
                  else next.delete(p);
                  setPermissions(next);
                }}
              />
            );
          })}
        </div>
      </div>
      <button className="btn solid big block" type="submit" disabled={actions.busy || !nameOk}>
        {actions.busy ? <Spinner small /> : existing ? 'Save role' : 'Create role'}
      </button>
      {existing && RoleRules.canDelete(existing, defaultRoleId) && (
        <button type="button" className="btn outline danger block" disabled={actions.busy} onClick={() => setConfirmDelete(true)}>
          Delete role
        </button>
      )}
      {confirmDelete && existing && (
        <ConfirmDialog
          title={`Delete ${existing.name}?`}
          text={holders === 0 ? 'No one has this role.' : `${holders} member${s(holders)} with this role will become ${defaultRoleName}.`}
          confirm="Delete"
          danger
          onClose={() => setConfirmDelete(false)}
          onConfirm={() => actions.deleteRole(existing, back)}
        />
      )}
    </form>
  );
}

// ---------------------------------------------------------------- Courses

/** /class/:classId/courses */
export function CoursesScreen() {
  const { state, actions } = useClass();
  const [newName, setNewName] = useState('');
  const [editing, setEditing] = useState<Course | null>(null);

  if (!state.can('CLASS_SETTINGS')) {
    return (
      <SubPage title="Courses">
        <NoAccess what="edit courses" />
      </SubPage>
    );
  }

  const regularMembers = state.members.filter((m) => !m.irregular);
  const irregularMembers = state.members.filter((m) => m.irregular);
  const courseSub = (course: Course) => {
    const takers = CourseRules.takers(course, state.members);
    const regularSkipped = regularMembers.filter((m) => m.excludedCourseIds.includes(course.id)).length;
    const irregularTaking = irregularMembers.filter((m) => !m.excludedCourseIds.includes(course.id)).length;
    const count = `${takers} student${takers === 1 ? '' : 's'}`;
    if (regularMembers.length === 0) return count;
    const parts: string[] = [];
    if (regularSkipped > 0) parts.push(`${regularSkipped} regular skipped`);
    if (irregularTaking > 0) parts.push(`+${irregularTaking} irregular`);
    return parts.length > 0 ? `${count} · ${parts.join(', ')}` : count;
  };

  return (
    <SubPage title="Courses" wide>
      <div className="stack">
        <form
          className="card courses-add-bar"
          onSubmit={(e) => {
            e.preventDefault();
            if (newName.trim()) actions.addCourse(newName, () => setNewName(''));
          }}
          noValidate
        >
          <span className="grow">
            <Field label="New course">
              <input value={newName} placeholder="e.g. Operations Research" onChange={(e) => setNewName(e.target.value.slice(0, CourseRules.MAX_NAME))} />
            </Field>
          </span>
          <button className="btn solid" type="submit" disabled={actions.busy || !newName.trim()}>
            + Add course
          </button>
        </form>
        <div className="card flush">
          <div className="members-card-head small semibold muted">
            {`${state.courses.length} course${s(state.courses.length)} · Tap a course to rename or pick its color`}
          </div>
          {state.courses.length === 0 ? (
            <p className="muted" style={{ margin: 0, padding: '16px' }}>
              No courses yet. Add the subjects your class takes, then mark who does not take each one from their member page.
            </p>
          ) : (
            <div className="courses-grid">
              {state.courses.map((course) => (
                <button key={course.id} type="button" className="list-row" onClick={() => setEditing(course)}>
                  <span className="avatar" aria-hidden style={{ width: 42, height: 42, borderRadius: 11, background: course.color || 'var(--accent, #0F766E)', color: '#fff', fontSize: 14 }}>
                    {initialsOf(course.name)}
                  </span>
                  <span className="grow ellipsis-box">
                    <span className="title">{course.name}</span>
                    <span className="sub">{courseSub(course)}</span>
                  </span>
                  <span className="muted">›</span>
                </button>
              ))}
            </div>
          )}
          <p className="small muted manage-card-foot">
            A new course includes everyone. Mark the students who do not take it on their member page: charges by course skip them, and they do not see its schedule, contents, meetings or attendance.
          </p>
        </div>
      </div>
      {editing && <CourseDialog key={editing.id} course={editing} onClose={() => setEditing(null)} />}
    </SubPage>
  );
}

function CourseDialog({ course, onClose }: { course: Course; onClose: () => void }) {
  const { state, actions } = useClass();
  // The class's own palette: the standard colors, then custom colors other courses already use, so they can be reused.
  const palette = [...new Set([...COURSE_COLORS, ...state.courses.map((c) => (c.id === course.id ? '' : (c.color ?? '').toUpperCase()))])].filter(Boolean);
  const [rename, setRename] = useState(course.name);
  const [color, setColor] = useState(course.color ?? '');
  const [confirmDelete, setConfirmDelete] = useState(false);
  if (confirmDelete) {
    return (
      <ConfirmDialog
        title={`Delete ${course.name}?`}
        text="Past charges stay in the ledger. You will not be able to charge by this course anymore, and its meetings leave the timetable."
        confirm="Delete"
        danger
        onClose={onClose}
        onConfirm={() => actions.deleteCourse(course)}
      />
    );
  }
  const renamed = rename.trim() !== course.name;
  const recolored = color !== (course.color ?? '');
  const canSave = !!rename.trim() && (renamed || recolored);
  const save = () => actions.editCourse(course, { ...(renamed && { name: rename }), ...(recolored && { color }) }, onClose);
  return (
    <Dialog
      title="Edit course"
      onClose={onClose}
      actions={
        <>
          <button className="btn text danger" style={{ marginRight: 'auto' }} onClick={() => setConfirmDelete(true)}>
            Delete
          </button>
          <button className="btn text" onClick={onClose}>
            Cancel
          </button>
          <button className="btn text" disabled={!canSave} onClick={save}>
            Save
          </button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (canSave) save();
        }}
      >
        <Field label="Course name">
          <input value={rename} onChange={(e) => setRename(e.target.value.slice(0, CourseRules.MAX_NAME))} />
        </Field>
        <div className="small semibold muted" style={{ margin: '14px 0 6px' }}>
          Color in the timetable
        </div>
        <ColorPicker label="Course color" choices={palette} selected={color} onSelect={setColor} custom />
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Class settings

function contentKindLabel(kind: ContentKind): string {
  return kind === 'FILE' ? 'File' : kind === 'VIDEO' ? 'Video' : 'Website';
}

const sameMap = (a: Record<string, string>, b: Record<string, string>) => {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
};

/** /class/:classId/settings */
export function ClassSettingsScreen() {
  const { state } = useClass();
  const room = state.room;
  return (
    <SubPage title="Class settings">
      {!room ? null : !state.can('CLASS_SETTINGS') ? <NoAccess what="change class settings" /> : <ClassSettingsContent key={room.id} room={room} />}
    </SubPage>
  );
}

function ClassSettingsContent({ room }: { room: ClassRoom }) {
  const { state, actions } = useClass();
  const [name, setName] = useState(room.name);
  const [description, setDescription] = useState(room.description);
  const [accent, setAccent] = useState(room.accentColor);
  const [ledger, setLedger] = useState(room.ledgerEnabled);
  const [schedule, setSchedule] = useState(room.scheduleEnabled);
  const [contents, setContents] = useState(room.contentsEnabled);
  const [news, setNews] = useState(room.announcementsEnabled);
  const [scheduleIcons, setScheduleIcons] = useState(room.scheduleIcons);
  const scheduleColors = room.scheduleColors;
  const [contentIcons, setContentIcons] = useState(room.contentIcons);
  const contentColors = room.contentColors;
  const [pickingSchedule, setPickingSchedule] = useState<ScheduleKind | null>(null);
  const [pickingContent, setPickingContent] = useState<ContentKind | null>(null);
  const error = ClassRules.checkName(name);
  const [pickPhoto, photoInput] = usePhotoPicker(actions.setClassPhoto, actions.showNotice);
  const changed =
    name.trim() !== room.name ||
    description.trim() !== room.description ||
    accent.toLowerCase() !== room.accentColor.toLowerCase() ||
    ledger !== room.ledgerEnabled ||
    schedule !== room.scheduleEnabled ||
    contents !== room.contentsEnabled ||
    news !== room.announcementsEnabled ||
    !sameMap(ScheduleIcons.sanitize(scheduleIcons), ScheduleIcons.sanitize(room.scheduleIcons)) ||
    !sameMap(ScheduleIcons.sanitizeColors(scheduleColors), ScheduleIcons.sanitizeColors(room.scheduleColors)) ||
    !sameMap(ContentIcons.sanitize(contentIcons), ContentIcons.sanitize(room.contentIcons)) ||
    !sameMap(ContentIcons.sanitizeColors(contentColors), ContentIcons.sanitizeColors(room.contentColors));

  function save() {
    actions.saveSettings({
      ...room,
      name,
      description,
      accentColor: accent,
      ledgerEnabled: ledger,
      scheduleEnabled: schedule,
      contentsEnabled: contents,
      announcementsEnabled: news,
      scheduleIcons,
      scheduleColors,
      contentIcons,
      contentColors,
    });
  }

  // Preview the chosen accent on this screen before saving.
  return (
    <div className="stack accented ch-accented" style={{ '--accent': hexColor(accent), '--ch-accent': hexColor(accent) } as CSSProperties}>
      {photoInput}
      <div className="card stack">
        <div className="settings-preview-hero row">
          <Avatar photo={state.classPhoto} name={name.trim() || 'Class'} color="var(--accent, #0F766E)" size={56} circle={false} />
          <span className="grow ellipsis-box">
            <span className="bold ellipsis" style={{ display: 'block', fontSize: 18 }}>{name.trim() || 'Class name'}</span>
            {description.trim() && <span className="small muted ellipsis" style={{ display: 'block' }}>{description}</span>}
            <span className="tiny muted" style={{ marginTop: 2 }}>Live preview</span>
          </span>
        </div>
        <div className="row">
          <span className="small semibold muted grow">Class photo</span>
          <button type="button" className="btn outline small" disabled={actions.busy} onClick={pickPhoto}>
            {state.classPhoto ? 'Change photo' : 'Add photo'}
          </button>
          {state.classPhoto && (
            <button type="button" className="btn text small danger" disabled={actions.busy} onClick={actions.removeClassPhoto}>
              Remove
            </button>
          )}
        </div>
        <Field label="Class name" help={error ? <span className="error-text">{error}</span> : undefined}>
          <input value={name} onChange={(e) => setName(e.target.value.slice(0, ClassRules.MAX_NAME))} />
        </Field>
        <Field label="Description (optional)">
          <input value={description} placeholder="e.g. 1st Semester, AY 2026-2027" onChange={(e) => setDescription(e.target.value.slice(0, ClassRules.MAX_DESCRIPTION))} />
        </Field>
        <span className="small semibold muted">Accent color</span>
        <ColorPicker label="Accent color" choices={ACCENT_CHOICES} selected={accent} onSelect={setAccent} custom />
        {myAccent(state.classId) && <span className="small muted">You use your own color on this device, set in My settings.</span>}
      </div>

      <div className="card flush">
        <div className="members-card-head small semibold muted">Modules</div>
        <div style={{ padding: '6px 16px 8px' }}>
          <p className="small muted" style={{ margin: '4px 0 4px' }}>
            Turning a module off hides its tab. Nothing is deleted.
          </p>
          <Switch label="Ledger" sub="Class fund, charges, payments and balances" checked={ledger} onChange={setLedger} />
          <Switch label="Schedule" sub="Deliverables, quizzes and exams, with the weekly timetable and attendance" checked={schedule} onChange={setSchedule} />
          <Switch label="Contents" sub="Links to files, videos and websites" checked={contents} onChange={setContents} />
          <Switch label="News" sub="Announcements from the officers" checked={news} onChange={setNews} />
          <Switch label="Members" sub="Always on" checked disabled onChange={() => {}} />
        </div>
      </div>

      <div className="card flush">
        <div className="members-card-head small semibold muted">Schedule icons</div>
        <div style={{ padding: '6px 16px 10px' }}>
          <p className="small muted" style={{ margin: '4px 0 6px' }}>
            Its color comes from the item's course.
          </p>
          {SCHEDULE_KINDS.map((kind) => {
            const icon = ScheduleIcons.iconFor(kind, scheduleIcons);
            const color = NEUTRAL_ICON;
            return (
              <IconStyleRow
                key={kind}
                label={scheduleKindLabel(kind)}
                icon={icon}
                color={color}
                isDefault={icon === ScheduleIcons.DEFAULTS[kind]}
                onChange={() => setPickingSchedule(kind)}
              />
            );
          })}
        </div>
      </div>

      <div className="card flush">
        <div className="members-card-head small semibold muted">Content icons</div>
        <div style={{ padding: '6px 16px 10px' }}>
          <p className="small muted" style={{ margin: '4px 0 6px' }}>One link can have its own icon and color from its edit screen.</p>
          {CONTENT_KINDS.map((kind) => {
            const icon = ContentIcons.iconFor(kind, contentIcons);
            const color = NEUTRAL_ICON;
            return (
              <IconStyleRow
                key={kind}
                label={contentKindLabel(kind)}
                icon={icon}
                color={color}
                isDefault={icon === ContentIcons.DEFAULTS[kind]}
                onChange={() => setPickingContent(kind)}
              />
            );
          })}
        </div>
      </div>

      <button className="btn solid big block" disabled={actions.busy || !changed || error !== null} onClick={save}>
        {actions.busy ? <Spinner small /> : 'Save settings'}
      </button>

      {room.ownerUid === state.myUid && <RolloverCard room={room} />}
      {room.ownerUid === state.myUid && <DeleteClassCard room={room} />}

      {pickingSchedule && (
        <IconStylePicker
          title={scheduleKindLabel(pickingSchedule)}
          icon={ScheduleIcons.iconFor(pickingSchedule, scheduleIcons)}
          color={NEUTRAL_ICON}
          defaultIcon={ScheduleIcons.DEFAULTS[pickingSchedule]}
          defaultColor={NEUTRAL_ICON}
          noColor
          onDone={(icon) => {
            setScheduleIcons({ ...scheduleIcons, [pickingSchedule]: icon });
            setPickingSchedule(null);
          }}
          onDismiss={() => setPickingSchedule(null)}
        />
      )}
      {pickingContent && (
        <IconStylePicker
          title={contentKindLabel(pickingContent)}
          icon={ContentIcons.iconFor(pickingContent, contentIcons)}
          color={NEUTRAL_ICON}
          defaultIcon={ContentIcons.DEFAULTS[pickingContent]}
          defaultColor={NEUTRAL_ICON}
          noColor
          onDone={(icon) => {
            setContentIcons({ ...contentIcons, [pickingContent]: icon });
            setPickingContent(null);
          }}
          onDismiss={() => setPickingContent(null)}
        />
      )}
    </div>
  );
}

/** People listed by name before "and N more". */
const SHOWN_UNSETTLED = 5;

/**
 * The Mayor deletes the class for everyone. Allowed only once the books are closed: every balance
 * (former members too) is zero and the class fund is empty, so no money is lost track of.
 */
function DeleteClassCard({ room }: { room: ClassRoom }) {
  const { state, actions } = useClass();
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState('');
  const unsettled = Ledger.unsettled(state.records);
  const cash = Ledger.cashOnHand(state.records);
  const waiting = Ledger.awaitingPayout(state.records);
  const ready = unsettled.length === 0 && cash === 0;
  const others = state.members.length - 1;

  return (
    <div className="card flush manage-danger-card">
      <div className="members-card-head small semibold">Delete class</div>
      <div className="stack" style={{ gap: 10, padding: '12px 16px 16px' }}>
        <p className="small muted" style={{ margin: 0 }}>
          Deletes {room.name} for everyone, with its ledger, schedule, timetable, attendance, contents, announcements, courses and roles. This cannot be undone.
        </p>
        {!ready && (
          <div className="small" role="status">
            <p className="semibold" style={{ margin: 0 }}>You can delete the class once everyone is settled and the class fund is empty.</p>
            <ul className="plain-list">
              {unsettled.slice(0, SHOWN_UNSETTLED).map((p) => (
                <li key={p.memberId}>
                  {p.balanceCentavos < 0 ? `${p.name} owes ${formatMoney(-p.balanceCentavos)}` : `${p.name} has ${formatMoney(p.balanceCentavos)} left`}
                </li>
              ))}
              {unsettled.length > SHOWN_UNSETTLED && <li>and {unsettled.length - SHOWN_UNSETTLED} more</li>}
              {waiting > 0 && <li>{formatMoney(waiting)} of charges is waiting to be paid out</li>}
              {/* Balances and charges explain the money in the fund; anything else means the books are off. */}
              {unsettled.length === 0 && waiting === 0 && cash !== 0 && <li>The class fund still shows {formatMoney(cash)}. A record may be missing.</li>}
            </ul>
          </div>
        )}
        <button type="button" className="btn outline danger block" disabled={!ready || actions.busy} onClick={() => (setTyped(''), setConfirming(true))}>
          Delete class
        </button>
      </div>

      {confirming && (
        <Dialog
          title={`Delete ${room.name}?`}
          onClose={() => setConfirming(false)}
          actions={
            <>
              <button type="button" className="btn text" onClick={() => setConfirming(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn text danger"
                disabled={typed.trim() !== room.name.trim() || actions.busy}
                onClick={() =>
                  actions.deleteClass(() => {
                    setPinned(state.classId, false);
                    navigate('/', { replace: true });
                  })
                }
              >
                {actions.busy ? <Spinner small /> : 'Delete class'}
              </button>
            </>
          }
        >
          <p style={{ margin: 0 }}>
            {others > 0
              ? `The class disappears for you and the ${others} other member${others === 1 ? '' : 's'}. Its ledger history, schedule, timetable, attendance, contents, announcements, courses and roles are deleted for good.`
              : 'Its ledger history, schedule, timetable, attendance, contents, announcements, courses and roles are deleted for good.'}
          </p>
          <Field label="Type the class name to confirm">
            <input value={typed} placeholder={room.name} autoComplete="off" onChange={(e) => setTyped(e.target.value)} />
          </Field>
        </Dialog>
      )}
    </div>
  );
}

/** One type's current icon and color, with "Change". */
function IconStyleRow({ label, icon, color, isDefault, onChange }: { label: string; icon: string; color: string; isDefault: boolean; onChange: () => void }) {
  return (
    <div className="row" style={{ padding: '6px 0' }}>
      <StyledIcon icon={icon} color={color} label={label} />
      <span className="grow">
        <span className="semibold" style={{ display: 'block' }}>{label}</span>
        {isDefault && <span className="small muted">Default</span>}
      </span>
      <button type="button" className="btn text" onClick={onChange}>
        Change
      </button>
    </div>
  );
}

/** A grid of icons and a row of colors for one type. */
export function IconStylePicker({
  title,
  icon,
  color,
  defaultIcon,
  defaultColor,
  onDone,
  onDismiss,
  noColor,
}: {
  title: string;
  icon: string;
  color: string;
  defaultIcon: string;
  defaultColor: string;
  /** Icon only: the color is not the user's to choose here. */
  noColor?: boolean;
  onDone: (icon: string, color: string) => void;
  onDismiss: () => void;
}) {
  const [pickedIcon, setPickedIcon] = useState(icon);
  const [pickedColor, setPickedColor] = useState(color);
  return (
    <Dialog
      title={
        <span className="row">
          <StyledIcon icon={pickedIcon} color={pickedColor} />
          {title}
        </span>
      }
      onClose={onDismiss}
      actions={
        <>
          <button className="btn text" style={{ marginRight: 'auto' }} onClick={() => (setPickedIcon(defaultIcon), setPickedColor(defaultColor))}>
            Use default
          </button>
          <button className="btn text" onClick={onDismiss}>
            Cancel
          </button>
          <button className="btn text" onClick={() => onDone(pickedIcon, pickedColor)}>
            Done
          </button>
        </>
      }
    >
      <span className="small semibold muted">Icon</span>
      <div className="icon-grid" role="radiogroup" aria-label="Icon">
        {IconLibrary.ICONS.map((key) => (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={key === pickedIcon}
            aria-label={key}
            className={'icon-choice' + (key === pickedIcon ? ' selected' : '')}
            onClick={() => setPickedIcon(key)}
          >
            <StyledIcon icon={key} color={pickedColor} size={24} box={34} />
          </button>
        ))}
      </div>
      {!noColor && <span className="small semibold muted">Color</span>}
      {!noColor && <ColorPicker label="Icon color" choices={IconLibrary.COLORS} selected={pickedColor} onSelect={setPickedColor} />}
    </Dialog>
  );
}

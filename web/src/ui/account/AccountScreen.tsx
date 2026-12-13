import { db } from '../../data/firebase';
import { NOTICE_KINDS, mutedKinds, pushState, setMutedKinds, turnOffPush, turnOnPush, type NoticeKind, type PushState } from '../../data/notify';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import * as authRepo from '../../data/authRepo';
import { friendlyMessage } from '../../data/errors';
import type { AppUser } from '../../data/models';
import { removeAvatar, setAvatar, useAvatar } from '../../data/photoRepo';
import { installCard, type InstallCard } from '../../domain/installCard';
import { NameRules, personName, type PersonName } from '../../domain/nameRules';
import { Card, Icon as DesignIcon, ListRow, Switch, TypeIcon } from '../../design';
import { Avatar, Dialog, Field, PasswordInput, Spinner, TopBar, useBack, useNotice, usePhotoPicker } from '../common';
import { replayWelcome } from '../classroom/Onboarding';
import { activeTheme, setThemeMode, systemPrefersDark, themeMode, useSettingsVersion, type ThemeMode } from '../settings';
import { THEMES, THEME_GROUPS, type ThemeSpec } from '../../domain/themes';

/** Where the Android app is downloaded from (the same page the Android update prompt opens). */
export const ANDROID_DOWNLOAD_URL = 'https://classhub-975eb.web.app/download';

export function thisDeviceCard(): InstallCard {
  const nav = navigator as Navigator & { standalone?: boolean };
  return installCard({
    userAgent: nav.userAgent,
    maxTouchPoints: nav.maxTouchPoints || 0,
    standalone: nav.standalone === true || matchMedia('(display-mode: standalone)').matches,
    androidApp: !!(window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.(),
  });
}

type DeleteStep = { kind: 'checking' } | { kind: 'mustHandOver'; classNames: string[] } | { kind: 'confirm'; error: string | null };

export function AccountScreen({ user }: { user: AppUser }) {
  const notice = useNotice();
  const navigate = useNavigate();
  const back = useBack('/');
  const photo = useAvatar(user.uid);
  const [busy, setBusy] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [deleteStep, setDeleteStep] = useState<DeleteStep | null>(null);
  useSettingsVersion();
  const [card] = useState(thisDeviceCard);

  async function run(success: string | null, block: () => Promise<unknown>, onDone?: () => void) {
    if (busy) return;
    setBusy(true);
    try {
      await block();
      if (success) notice(success);
      onDone?.();
    } catch (e) {
      notice(friendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const [pickPhoto, photoInput] = usePhotoPicker((p) => run('Profile photo updated.', () => setAvatar(user.uid, p)), notice);

  /** Opens the delete dialog, first checking that the user is not the Mayor of any class. */
  async function startDelete() {
    setDeleteStep({ kind: 'checking' });
    try {
      const owned = await authRepo.classesIOwn();
      setDeleteStep(owned.length === 0 ? { kind: 'confirm', error: null } : { kind: 'mustHandOver', classNames: owned });
    } catch (e) {
      notice(friendlyMessage(e));
      setDeleteStep(null);
    }
  }

  /** On success the sign-in is gone, so the app returns to the sign-in screen by itself. */
  async function deleteAccount(password: string) {
    if (busy) return;
    if (!password) return setDeleteStep({ kind: 'confirm', error: 'Enter your password.' });
    setBusy(true);
    try {
      await authRepo.deleteAccount(password);
      setDeleteStep(null);
      navigate('/', { replace: true });
    } catch (e) {
      setDeleteStep({ kind: 'confirm', error: friendlyMessage(e).replace('The email or password is incorrect.', 'That password is incorrect.') });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <TopBar title="Account" back={back} />
      <div className="page narrow">
        {photoInput}
        <div className="stack">
          <div className="card account-hero-card">
            <div className="row" style={{ gap: 16 }}>
              <Avatar photo={photo} name={user.displayName} color="var(--accent, #0F766E)" size={64} />
              <span className="grow ellipsis-box">
                <span className="account-hero-name ellipsis">{user.displayName}</span>
                <span className="small muted ellipsis">{user.email}</span>
                <span className="row wrap" style={{ gap: 6, marginTop: 8 }}>
                  <button type="button" className="btn outline small" disabled={busy} onClick={pickPhoto}>
                    {photo ? 'Change photo' : 'Add photo'}
                  </button>
                  {photo && (
                    <button type="button" className="btn text small danger" disabled={busy} onClick={() => run('Profile photo removed.', () => removeAvatar(user.uid))}>
                      Remove
                    </button>
                  )}
                </span>
              </span>
            </div>
            <p className="small muted account-hero-foot">
              Shows in every class you are in.
            </p>
          </div>

          <NameCard key={`${user.displayName}|${user.firstName}|${user.middleInitial}|${user.lastName}`} user={user} busy={busy} onSave={(name) => run('Name saved. It now shows in all your classes.', () => authRepo.updateName(name))} />

          <AppearanceCard notice={notice} />

          <NotificationsCard uid={user.uid} notice={notice} />

          {card === 'android' && (
            <div className="card stack" style={{ gap: 8 }}>
              <div className="bold">Get the Android app</div>
              <p className="small muted" style={{ margin: 0 }}>
                Get notifications on your phone.
              </p>
              <a className="btn outline" href={ANDROID_DOWNLOAD_URL} target="_blank" rel="noopener noreferrer">
                Download for Android
              </a>
            </div>
          )}

          {card === 'iphone' && (
            <div className="card stack" style={{ gap: 8 }}>
              <div className="bold">Install on iPhone</div>
              <p className="small muted" style={{ margin: 0 }}>
                Add ClassHub to your home screen and it opens like an app, full screen with its own icon.
              </p>
              <ol className="small install-steps">
                <li>
                  Tap the <b>Share</b> button in Safari (the square with an arrow pointing up).
                </li>
                <li>
                  Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>.
                </li>
                <li>Open ClassHub from your home screen and sign in.</li>
              </ol>
              <p className="tiny muted" style={{ margin: 0 }}>
                For reminders, turn on notifications here after opening ClassHub from the home screen. This needs iOS 16.4 or newer.
              </p>
            </div>
          )}

          <Card flush>
            <div className="members-card-head small semibold muted">Security and guide</div>
            <ListRow
              leading={<TypeIcon icon="key" tone="primary" />}
              title="Change password"
              subtitle="Update your sign-in password"
              chevron
              onClick={() => navigate('/account/password')}
            />
            <ListRow
              leading={<TypeIcon icon="info" tone="neutral" />}
              title="Show the tutorial again"
              subtitle="Replay the short ClassHub tutorial next time you open a class"
              chevron
              onClick={() => (replayWelcome(), notice('The tutorial will show the next time you open a class.'))}
            />
          </Card>

          <div className="account-danger-group stack" style={{ gap: 8 }}>
            <button type="button" className="btn outline danger block" onClick={() => setConfirmSignOut(true)}>
              Sign out
            </button>
            <button type="button" className="btn text danger block" disabled={busy} onClick={startDelete}>
              Delete account
            </button>
          </div>
        </div>
      </div>

      {deleteStep && <DeleteAccountDialog step={deleteStep} busy={busy} onDelete={deleteAccount} onCancel={() => !busy && setDeleteStep(null)} />}

      {confirmSignOut && (
        <Dialog
          title="Sign out?"
          onClose={() => setConfirmSignOut(false)}
          actions={
            <>
              <button className="btn text" onClick={() => setConfirmSignOut(false)}>
                Cancel
              </button>
              <button className="btn text" onClick={() => (setConfirmSignOut(false), navigate('/', { replace: true }), void authRepo.signOut())}>
                Sign out
              </button>
            </>
          }
        >
          <p style={{ margin: 0 }}>You can sign back in any time with your email and password.</p>
        </Dialog>
      )}
    </>
  );
}

/** First name, middle initial and last name. Saving updates the name in every class the student is in. */
function NameCard({ user, busy, onSave }: { user: AppUser; busy: boolean; onSave: (name: PersonName) => void }) {
  // Older accounts only have one line; split it as a starting point the student can correct.
  const saved: PersonName = user.firstName.trim() || user.lastName.trim() ? personName(user.firstName, user.middleInitial, user.lastName) : NameRules.split(user.displayName);
  const [first, setFirst] = useState(saved.first);
  const [initial, setInitial] = useState(saved.middleInitial);
  const [last, setLast] = useState(saved.last);
  const edited = personName(first, initial, last);
  const a = NameRules.cleaned(edited);
  const b = NameRules.cleaned(saved);
  const changed = a.first !== b.first || a.middleInitial !== b.middleInitial || a.last !== b.last;
  const problem = changed ? NameRules.check(edited) : null;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (changed && !problem) onSave(edited);
  }

  return (
    <form className="card stack" style={{ gap: 8 }} onSubmit={submit} noValidate>
      <div className="bold">Your name</div>
      <Field label="First name">
        <input value={first} autoComplete="given-name" onChange={(e) => setFirst(e.target.value.slice(0, NameRules.MAX_PART_LENGTH))} />
      </Field>
      <div className="field-row">
        <div style={{ width: 90 }}>
          <Field label="M.I.">
            <input value={initial} autoComplete="additional-name" onChange={(e) => setInitial(NameRules.cleanInitial(e.target.value))} />
          </Field>
        </div>
        <div className="grow">
          <Field label="Last name">
            <input value={last} autoComplete="family-name" onChange={(e) => setLast(e.target.value.slice(0, NameRules.MAX_PART_LENGTH))} />
          </Field>
        </div>
      </div>
      {changed && (
        <>
          <p className="small muted" style={{ margin: 0 }}>Shown as: {NameRules.display(edited)}</p>
          {problem && <p className="error-text small" style={{ margin: 0 }}>{problem}</p>}
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn text" disabled={busy} onClick={() => (setFirst(saved.first), setInitial(saved.middleInitial), setLast(saved.last))}>
              Undo
            </button>
            <button type="submit" className="btn solid" disabled={busy || problem !== null}>
              Save name
            </button>
          </div>
        </>
      )}
    </form>
  );
}

/** Checks for classes to hand over, then asks for the password before deleting everything. */
function DeleteAccountDialog({ step, busy, onDelete, onCancel }: { step: DeleteStep; busy: boolean; onDelete: (password: string) => void; onCancel: () => void }) {
  const [password, setPassword] = useState('');
  if (step.kind === 'checking') {
    return (
      <Dialog
        title="Delete account"
        onClose={onCancel}
        actions={
          <button className="btn text" onClick={onCancel}>
            Cancel
          </button>
        }
      >
        <div className="row">
          <Spinner small />
          Checking your classes.
        </div>
      </Dialog>
    );
  }
  if (step.kind === 'mustHandOver') {
    return (
      <Dialog
        title="Choose a new Mayor first"
        onClose={onCancel}
        actions={
          <button className="btn text" onClick={onCancel}>
            OK
          </button>
        }
      >
        <p style={{ margin: 0 }}>
          You are the Mayor of {step.classNames.join(', ')}. A class always needs a Mayor, so open {step.classNames.length === 1 ? 'that class' : 'each class'}, click My
          settings at the top, and leave the class by making someone else the Mayor. Then come back here.
        </p>
      </Dialog>
    );
  }
  return (
    <Dialog
      title="Delete your account?"
      onClose={onCancel}
      actions={
        <>
          <button className="btn text" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
          <button className="btn text danger" disabled={busy} onClick={() => onDelete(password)}>
            {busy ? 'Deleting' : 'Delete account'}
          </button>
        </>
      }
    >
      <p style={{ margin: 0 }}>
        This cannot be undone. You will leave all your classes, and your name, photo and done marks will be erased. Ledger records with your name stay in each class, because
        they are part of the class fund's history.
      </p>
      <p className="semibold" style={{ margin: 0 }}>
        If you still have money left in a class fund, or still owe money, settle it with your class officers first.
      </p>
      <form onSubmit={(e) => (e.preventDefault(), onDelete(password))}>
        <PasswordInput label="Your password" value={password} onChange={setPassword} autoComplete="current-password" help={step.error ?? undefined} />
      </form>
      {step.error && <span className="sr-only" role="alert">{step.error}</span>}
    </Dialog>
  );
}

const NOTICE_COPY: Record<NoticeKind, { title: string; desc: string }> = {
  SCHEDULE_NEW: { title: 'Deadlines, quizzes & exams', desc: 'When officers add something new to the schedule' },
  DUE_TOMORROW: { title: 'Evening reminders', desc: 'The night before a deliverable is due' },
  NO_CLASS: { title: 'No classes', desc: 'Class cancellations and suspension notices' },
  ANNOUNCEMENT: { title: 'Announcements', desc: 'New posts from your class officers' },
  COMMENT: { title: 'Comments & replies', desc: 'Comments on your posts and replies to your comments' },
  FORUM_QUESTION: { title: 'Forum questions', desc: 'When classmates ask a new question' },
  FORUM_ANSWER: { title: 'Forum answers', desc: 'Answers and replies on your Forum threads' },
  CLAIM_DECIDED: { title: 'Payment claim decisions', desc: 'When your payment claim is confirmed or rejected' },
  PAYMENT_DUE: { title: 'Payment reminders', desc: 'Reminders to settle what you owe the class fund' },
  GROUP_JOIN_REQUEST: { title: 'Group join requests', desc: 'When someone asks to join your group' },
  GROUP_REMINDER: { title: 'Weekly group reminder', desc: 'When you have not joined an open group yet' },
  CONTENT_DECIDED: { title: 'Content submissions', desc: 'When your submitted file or link is approved or declined' },
  JOIN_APPROVED: { title: 'Class join approvals', desc: 'When an officer approves your request to join' },
  CLAIM_SENT: { title: 'Student payment claims', desc: 'When a classmate submits a payment claim' },
  JOIN_REQUEST: { title: 'Class join requests', desc: 'When someone asks to join your class' },
  CONTENT_SUBMITTED: { title: 'Student content submissions', desc: 'When a classmate submits a file or link for review' },
};

const NOTICE_GROUPS: readonly { id: string; title: string; kinds: readonly NoticeKind[] }[] = [
  { id: 'schedule', title: 'Schedule & timetable', kinds: ['SCHEDULE_NEW', 'DUE_TOMORROW', 'NO_CLASS'] },
  { id: 'news', title: 'News & Forum', kinds: ['ANNOUNCEMENT', 'COMMENT', 'FORUM_QUESTION', 'FORUM_ANSWER'] },
  { id: 'ledger', title: 'Ledger & groups', kinds: ['CLAIM_DECIDED', 'PAYMENT_DUE', 'GROUP_JOIN_REQUEST', 'GROUP_REMINDER'] },
  { id: 'class', title: 'Contents & membership', kinds: ['CONTENT_DECIDED', 'JOIN_APPROVED'] },
  { id: 'officers', title: 'For officers', kinds: ['CLAIM_SENT', 'JOIN_REQUEST', 'CONTENT_SUBMITTED'] },
];

/** Notifications on this phone or browser: master switch and categorized toggles. */
function NotificationsCard({ uid, notice }: { uid: string; notice: (message: string) => void }) {
  const [state, setState] = useState<PushState>(pushState());
  const [muted, setMuted] = useState<NoticeKind[]>(mutedKinds());
  const [working, setWorking] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const activeCount = NOTICE_KINDS.length - muted.length;

  async function toggleMaster(wantOn: boolean) {
    if (working) return;
    setWorking(true);
    try {
      if (wantOn) {
        const next = await turnOnPush(db, uid);
        setState(next);
        notice(
          next === 'on'
            ? 'Notifications are on for this device.'
            : next === 'blocked'
              ? 'Notifications are blocked. Allow them for ClassHub in your settings.'
              : 'Notifications were not turned on.',
        );
      } else {
        await turnOffPush(db);
        setState('off');
        setExpanded(false);
        notice('Notifications are off for this device.');
      }
    } catch {
      notice('Notifications could not be updated. Check your connection and try again.');
    } finally {
      setWorking(false);
    }
  }

  function saveMuted(next: NoticeKind[]) {
    setMuted(next);
    setMutedKinds(db, uid, next).catch(() => notice('That could not be saved. Try again.'));
  }

  function toggleKind(kind: NoticeKind) {
    const next = muted.includes(kind) ? muted.filter((k) => k !== kind) : [...muted, kind];
    saveMuted(next);
  }

  const subtitle =
    state === 'on'
      ? muted.length === 0
        ? `On for this device · All ${NOTICE_KINDS.length} alerts active`
        : `On for this device · ${activeCount} of ${NOTICE_KINDS.length} active`
      : state === 'off'
        ? 'Off for this device'
        : state === 'blocked'
          ? 'Blocked in browser or device settings'
          : 'Not available in this browser';

  return (
    <Card flush>
      <div className="notif-master-row">
        <TypeIcon icon="bell" tone={state === 'on' ? 'primary' : 'neutral'} />
        <span className="grow ellipsis-box">
          <span className="semibold" style={{ display: 'block' }}>Notifications</span>
          <span className="small muted">{subtitle}</span>
        </span>
        {(state === 'on' || state === 'off') && (
          <input
            type="checkbox"
            role="switch"
            aria-label="Notifications for this device"
            className="ch-switch"
            checked={state === 'on'}
            disabled={working}
            onChange={(e) => void toggleMaster(e.target.checked)}
          />
        )}
      </div>

      {state === 'unsupported' && (
        <p className="small muted notif-note">
          This browser cannot show notifications. On an iPhone, add ClassHub to the Home Screen first.
        </p>
      )}
      {state === 'blocked' && (
        <p className="small muted notif-note">
          Notifications are blocked for ClassHub. Allow them in your browser or phone settings, then come back here.
        </p>
      )}
      {state === 'off' && (
        <p className="small muted notif-note">
          Turn on to get alerts on this device for announcements, deadlines, payment claims and group requests.
        </p>
      )}

      {state === 'on' && (
        <>
          <button
            type="button"
            className="notif-expand-btn"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
          >
            <span className="grow">Customize alert types</span>
            <span className="small muted">{`${activeCount}/${NOTICE_KINDS.length}`}</span>
            <DesignIcon name="chevDown" size={16} className={'notif-expand-chev' + (expanded ? ' open' : '')} />
          </button>

          {expanded && (
            <div className="notif-groups">
              <div className="notif-quick-bar">
                <span className="tiny muted">Applies to this device only</span>
                <button
                  type="button"
                  className="btn text small"
                  onClick={() => saveMuted(muted.length === 0 ? [...NOTICE_KINDS] : [])}
                >
                  {muted.length === 0 ? 'Mute all' : 'Enable all'}
                </button>
              </div>
              {NOTICE_GROUPS.map((group) => (
                <div key={group.id} className="notif-group">
                  <div className="notif-group-head">{group.title}</div>
                  <div className="notif-group-list">
                    {group.kinds.map((kind) => {
                      const copy = NOTICE_COPY[kind];
                      return (
                        <div key={kind} className="notif-switch-item">
                          <Switch
                            checked={!muted.includes(kind)}
                            onChange={() => toggleKind(kind)}
                            label={copy.title}
                            description={copy.desc}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </Card>
  );
}

function ThemeSwatch({ swatches, system }: { swatches?: readonly [string, string, string, string]; system?: boolean }) {
  if (system || !swatches) {
    return (
      <span className="theme-swatch-badge system" aria-hidden>
        <i style={{ background: '#f5f6f8' }} />
        <i style={{ background: '#11141b' }} />
      </span>
    );
  }
  return (
    <span className="theme-swatch-badge" aria-hidden>
      <i style={{ background: swatches[0] }} />
      <i style={{ background: swatches[1] }} />
      <i style={{ background: swatches[2] }} />
      <i style={{ background: swatches[3] }} />
    </span>
  );
}

/** Dropdown theme picker with grouped Classic, Editor, and Pop & signature palettes. */
function AppearanceCard({ notice }: { notice: (m: string) => void }) {
  useSettingsVersion();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  const mode = themeMode();
  const current = activeTheme();
  const osLabel = systemPrefersDark() ? 'Basic Dark' : 'Basic Light';

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function pick(next: ThemeMode, spec?: ThemeSpec) {
    setThemeMode(next);
    setOpen(false);
    if (next === 'CURSED') {
      notice('Cursed mode enabled. Good luck reading anything. (Switch back here anytime)');
    } else if (spec?.overridesClassColor) {
      notice(`${spec.name} enabled. This theme overrides custom class colors on this device.`);
    }
  }

  return (
    <div className="card stack" style={{ gap: 10 }}>
      <div>
        <div className="bold">Appearance</div>
        <div className="small muted">Choose how ClassHub looks on this device.</div>
      </div>

      <div className="theme-picker" ref={wrapRef}>
        <button
          type="button"
          className={'theme-trigger' + (open ? ' open' : '')}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label="Theme"
          onClick={() => setOpen((o) => !o)}
        >
          <ThemeSwatch swatches={mode === 'SYSTEM' ? undefined : current.swatches} system={mode === 'SYSTEM'} />
          <span className="theme-trigger-copy">
            <span className="theme-trigger-title">
              <span>{mode === 'SYSTEM' ? 'Device setting' : current.name}</span>
              <span className="theme-pill subtle">
                {mode === 'SYSTEM' ? osLabel : current.dark ? 'Dark' : 'Light'}
              </span>
              {mode !== 'SYSTEM' && current.flair && <span className="theme-pill">{current.flair}</span>}
            </span>
            <span className="theme-trigger-sub">
              {mode === 'SYSTEM' ? `Follows your device preference (${osLabel})` : current.tagline}
            </span>
          </span>
          <DesignIcon name="chevDown" size={16} className={'theme-trigger-chev' + (open ? ' open' : '')} />
        </button>

        {open && (
          <div className="theme-menu" role="listbox" aria-label="Color themes">
            <button
              type="button"
              role="option"
              aria-selected={mode === 'SYSTEM'}
              className={'theme-option' + (mode === 'SYSTEM' ? ' selected' : '')}
              onClick={() => pick('SYSTEM')}
            >
              <ThemeSwatch system />
              <span className="theme-option-copy">
                <span className="theme-option-name">
                  <span>Device setting</span>
                  <span className="theme-pill subtle">{osLabel}</span>
                </span>
                <span className="theme-option-tag">Automatically matches your device light or dark mode</span>
              </span>
              {mode === 'SYSTEM' && <DesignIcon name="check" size={16} className="theme-option-check" />}
            </button>

            {THEME_GROUPS.map((group) => {
              const items = THEMES.filter((t) => t.group === group.id);
              return (
                <div key={group.id}>
                  <div className="theme-menu-sep" role="separator" />
                  <div className="theme-group-head">
                    <span>{group.label}</span>
                    {group.note && <span className="theme-group-note">{group.note}</span>}
                  </div>
                  {items.map((t) => {
                    const selected = mode === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        className={'theme-option' + (selected ? ' selected' : '')}
                        onClick={() => pick(t.id, t)}
                      >
                        <ThemeSwatch swatches={t.swatches} />
                        <span className="theme-option-copy">
                          <span className="theme-option-name">
                            <span>{t.name}</span>
                            <span className="theme-pill subtle">{t.dark ? 'Dark' : 'Light'}</span>
                            {t.flair && <span className="theme-pill">{t.flair}</span>}
                          </span>
                          <span className="theme-option-tag">{t.tagline}</span>
                        </span>
                        {selected && <DesignIcon name="check" size={16} className="theme-option-check" />}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {mode !== 'SYSTEM' && current.overridesClassColor && (
        <div className="theme-override-note" role="note">
          <DesignIcon name="info" size={16} />
          <span>
            <b>{current.name}</b> overrides custom class colors inside your classes so the palette stays cohesive. Outside classes, ClassHub keeps its signature green.
          </span>
        </div>
      )}
    </div>
  );
}

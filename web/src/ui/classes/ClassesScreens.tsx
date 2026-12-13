import { useEffect, useMemo, useState, type CSSProperties, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Avatar, hexColor, ColorPicker, ACCENT_CHOICES, Dialog, Field, Spinner, TopBar, useBack, Loading } from '../common';
import { celebrateCreate } from '../motionFx';
import { db } from '../../data/firebase';
import { useMyClasses as useMyClassesLive } from '../../data/hooks';
import { createClass } from '../../data/classes';
import { cancelJoinRequest, lookupInvite, requestToJoin } from '../../data/membership';
import { useAvatar, useClassAccents, useClassPhotos } from '../../data/photoRepo';
import { friendlyMessage } from '../../data/errors';
import type { AppUser, ClassMembership, JoinRequest } from '../../data/models';
import { Icon as DesignIcon } from '../../design';
import { ClassRules, compareStrings } from '../../domain/classRules';
import { InviteCode } from '../../domain/inviteCode';
import { LEADER_ROLE_PRESETS, RoleRules } from '../../domain/permissions';
import { effectiveClassAccent, myAccent, pinnedClasses, useSettingsVersion } from '../settings';
import { InfoButton } from './AboutDialog';

/** The "My classes" list, sorted by name with pinned classes first. Null while loading. */
export function useMyClasses(uid: string): { classes: (ClassMembership & { description?: string })[] | null; requests: JoinRequest[]; error: string | null } {
  const live = useMyClassesLive(db, uid);
  useSettingsVersion();
  const pinned = pinnedClasses();
  const classes = live.data
    ? live.data.classes
        // A class that no longer exists, or is being deleted, is not listed.
        .filter((c) => c.room !== null && !(c.room && c.room.deletingAtMillis > 0))
        .map((c) => ({
          classId: c.classId,
          className: c.room?.name ?? '',
          description: c.room?.description?.trim() || '',
          joinedAtMillis: c.member.joinedAtMillis,
        }))
        .sort((a, b) => compareStrings(a.className.toLowerCase(), b.className.toLowerCase()))
        .sort((a, b) => Number(pinned.has(b.classId)) - Number(pinned.has(a.classId)))
    : null;
  const requests = (live.data?.requests ?? []).map((r) => ({ ...r.request, id: r.classId }));
  return { classes, requests, error: live.error ? friendlyMessage(live.error) : null };
}

export function ClassesScreen({ user }: { user: AppUser }) {
  const { classes, requests, error } = useMyClasses(user.uid);
  const classIds = useMemo(() => classes?.map((c) => c.classId) ?? [], [classes]);
  const photos = useClassPhotos(classIds);
  const accents = useClassAccents(classIds);
  const avatar = useAvatar(user.uid);
  const [adding, setAdding] = useState(false);
  const navigate = useNavigate();
  useSettingsVersion();
  const pinned = pinnedClasses();
  const isEmpty = classes !== null && classes.length === 0 && requests.length === 0;

  return (
    <>
      <TopBar
        title="My classes"
        actions={
          <span className="topbar-actions-group">
            <button type="button" className="btn solid small wide-only" onClick={() => setAdding(true)}>
              + Add a class
            </button>
            <InfoButton placement="header" />
            {isEmpty && (
              <Link className="btn text phone-only" to="/account">
                Account
              </Link>
            )}
          </span>
        }
      />
      <div className="page">
        {classes === null ? (
          <Loading />
        ) : classes.length === 0 && requests.length === 0 ? (
          <div className="card classes-empty-card stack">
            <Avatar photo={avatar} name={user.displayName} color="#0F766E" size={56} />
            <h2 style={{ fontSize: 22, margin: 0, color: 'var(--on-surface)' }}>Hi, {user.displayName}!</h2>
            <p className="muted" style={{ margin: 0, maxWidth: 380 }}>
              You are not in any classes yet. Create a class as Mayor or join one with an invite code.
            </p>
            {error && <p className="error-text" style={{ margin: 0 }}>{error}</p>}
            <div className="row wrap" style={{ justifyContent: 'center', gap: 10, marginTop: 4 }}>
              <button type="button" className="btn solid" onClick={() => setAdding(true)}>
                + Add a class
              </button>
            </div>
          </div>
        ) : (
          <div className="stack">
            <Link to="/account" className="card classes-profile-bar link-reset phone-only">
              <Avatar photo={avatar} name={user.displayName} color="#0F766E" size={44} />
              <span className="grow ellipsis-box">
                <span className="semibold ellipsis classes-profile-name">{user.displayName}</span>
                <span className="small muted ellipsis">
                  {classes.length} {classes.length === 1 ? 'class' : 'classes'} · {user.email}
                </span>
              </span>
              <span className="small semibold classes-profile-cta">Account</span>
              <DesignIcon name="chev" size={16} className="muted" />
            </Link>

            <div className="grid-2 classes-grid">
              {classes.map((m) => {
                const c = hexColor(effectiveClassAccent(myAccent(m.classId) ?? accents.get(m.classId)), '#0F766E');
                const isPinned = pinned.has(m.classId);
                return (
                  <Link
                    key={m.classId}
                    to={`/class/${m.classId}`}
                    className="card row class-tile"
                    style={{ '--tile-accent': c } as CSSProperties}
                  >
                    <Avatar photo={photos.get(m.classId)} name={m.className} color={c} size={46} circle={false} />
                    <span className="grow ellipsis-box">
                      <span className="semibold ellipsis" style={{ display: 'block', fontSize: 15.5 }}>{m.className}</span>
                      {m.description && <span className="small muted ellipsis" style={{ display: 'block', marginTop: 1 }}>{m.description}</span>}
                    </span>
                    {isPinned && <span className="pill class-pin-pill">Pinned</span>}
                    <DesignIcon name="chev" size={16} className="muted" />
                  </Link>
                );
              })}
            </div>

            {requests.length > 0 && (
              <div className="card flush members-pending-card">
                <div className="members-card-head small semibold">
                  Waiting for approval ({requests.length})
                </div>
                {requests.map((r) => (
                  <div key={r.id} className="list-row">
                    <span className="grow ellipsis-box">
                      <span className="title ellipsis">{r.className}</span>
                      <span className="sub">An officer of the class has to approve your request.</span>
                    </span>
                    <button type="button" className="btn text small" onClick={() => cancelJoinRequest(db, user.uid, r.id).catch(() => {})}>
                      Cancel request
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      <button className="btn solid fab phone-only" onClick={() => setAdding(true)}>
        +&nbsp; Add a class
      </button>
      <InfoButton placement="corner" />
      {adding && <AddClassDialog onClose={() => setAdding(false)} onPick={(to) => (setAdding(false), navigate(to))} />}
    </>
  );
}

/** Where a link shared to ClassHub lands: pick the class, and its Add content form opens with the link filled in. */
export function ShareScreen({ user }: { user: AppUser }) {
  const { classes } = useMyClasses(user.uid);
  const [params] = useSearchParams();
  const back = useBack('/');
  const text = params.get('text') ?? '';
  // Many apps put the link in "text" instead of "url".
  const link = params.get('url') || (/https?:\/\/\S+/.exec(text)?.[0] ?? '');
  const title = params.get('title') ?? '';
  const query = new URLSearchParams({ url: link, title }).toString();
  return (
    <>
      <TopBar title="Share to ClassHub" back={back} backLabel="Cancel" />
      <div className="page narrow">
        <div className="card stack">
          <p className="muted" style={{ margin: 0, overflowWrap: 'anywhere' }}>{link ? `Add this link to a class: ${link}` : 'Nothing to add: the shared item has no link.'}</p>
          {classes === null ? <Loading /> : classes.length === 0 ? <p className="muted">You are not in any classes yet.</p> : null}
          {link &&
            (classes ?? []).map((c) => (
              <Link key={c.classId} className="btn outline block" to={`/class/${c.classId}/content/new?${query}`} replace>
                {c.className}
              </Link>
            ))}
        </div>
      </div>
    </>
  );
}

export function AddClassDialog({ onClose, onPick }: { onClose: () => void; onPick: (route: string) => void }) {
  return (
    <Dialog
      title="Add a class"
      onClose={onClose}
      actions={
        <button className="btn text" onClick={onClose}>
          Close
        </button>
      }
    >
      <button className="card list-row" style={{ display: 'block', padding: 16 }} onClick={() => onPick('/create')}>
        <span className="bold" style={{ display: 'block' }}>Create a class</span>
        <span className="small muted">For class officers. Set up the class and name your role (e.g. Mayor or President).</span>
      </button>
      <button className="card list-row" style={{ display: 'block', padding: 16 }} onClick={() => onPick('/join')}>
        <span className="bold" style={{ display: 'block' }}>Join with a code</span>
        <span className="small muted">For students. Ask a class officer for the invite code.</span>
      </button>
    </Dialog>
  );
}

export function CreateClassScreen({ user }: { user: AppUser }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [leaderRole, setLeaderRole] = useState<string>('Mayor');
  const [accent, setAccent] = useState(ACCENT_CHOICES[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const back = useBack('/');

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const problem = ClassRules.checkName(name) ?? RoleRules.checkLeaderName(leaderRole);
    if (problem) return setError(problem);
    setBusy(true);
    try {
      const { classId } = await createClass(
        db,
        { uid: user.uid, name: user.displayName },
        { name: name.trim(), description, accentColor: accent, leaderRoleName: leaderRole.trim() },
      );
      celebrateCreate('class', 'Class created');
      navigate(`/class/${classId}`, { replace: true });
    } catch (err) {
      setError(friendlyMessage(err));
      setBusy(false);
    }
  }

  return (
    <>
      <TopBar title="Create class" back={busy ? undefined : back} backLabel="Cancel" />
      <div className="page narrow">
        <form className="card stack" onSubmit={submit} noValidate>
          <Field label="Class name">
            <input value={name} placeholder="e.g. BSM CS 3A" maxLength={60} onChange={(e) => (setName(e.target.value), setError(null))} />
          </Field>
          <Field label="Description (optional)">
            <input value={description} placeholder="e.g. 1st Semester, AY 2026-2027" maxLength={ClassRules.MAX_DESCRIPTION} onChange={(e) => setDescription(e.target.value)} />
          </Field>
          <div className="stack" style={{ gap: 8 }}>
            <Field label="Your role" help="You hold every permission for this class. Pick a recommendation or type your own.">
              <input
                value={leaderRole}
                placeholder="e.g. Mayor, President, Beadle"
                maxLength={24}
                onChange={(e) => (setLeaderRole(e.target.value), setError(null))}
              />
            </Field>
            <div className="chips" role="group" aria-label="Recommended role names">
              {LEADER_ROLE_PRESETS.map((preset) => {
                const chosen = leaderRole.trim().toLowerCase() === preset.toLowerCase();
                return (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={chosen}
                    className={'chip' + (chosen ? ' selected' : '')}
                    onClick={() => (setLeaderRole(preset), setError(null))}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
          </div>
          <span className="small semibold muted">Accent color</span>
          <ColorPicker label="Accent color" choices={ACCENT_CHOICES} selected={accent} onSelect={setAccent} custom />
          {error && <p className="error-text" role="alert" style={{ margin: 0 }}>{error}</p>}
          <button className="btn solid big block" type="submit" disabled={busy}>
            {busy ? <Spinner small /> : 'Create class'}
          </button>
        </form>
      </div>
    </>
  );
}

export function JoinClassScreen({ user }: { user: AppUser }) {
  const params = useParams();
  const [code, setCode] = useState(() => InviteCode.normalize(params.code ?? '').slice(0, InviteCode.LENGTH));
  const [preview, setPreview] = useState<{ code: string; className: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const back = useBack('/');

  // Look the class up as soon as a full code is there (typed, or from an invite link).
  useEffect(() => {
    if (code.length !== InviteCode.LENGTH || !InviteCode.isValid(code) || preview?.code === code) return;
    let live = true;
    lookupInvite(db, code)
      .catch(() => null)
      .then((invite) => live && setPreview({ code, className: invite?.className ?? null }));
    return () => {
      live = false;
    };
  }, [code, preview?.code]);

  const className = preview?.code === code ? preview.className : null;
  const noMatch = preview !== null && preview.code === code && preview.className === null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!InviteCode.isValid(code)) return setError(`Invite codes have ${InviteCode.LENGTH} letters and numbers.`);
    setBusy(true);
    try {
      await requestToJoin(db, { uid: user.uid, name: user.displayName }, code);
      navigate('/', { replace: true });
    } catch (err) {
      setError(friendlyMessage(err));
      setBusy(false);
    }
  }

  return (
    <>
      <TopBar title="Join a class" back={busy ? undefined : back} backLabel="Cancel" />
      <div className="page narrow">
        <form className="card stack" onSubmit={submit} noValidate>
          <p className="muted" style={{ margin: 0 }}>Ask a class officer for the {InviteCode.LENGTH}-character invite code.</p>
          <Field label="Invite code">
            <input
              value={code}
              className="mono"
              style={{ fontSize: 26, letterSpacing: 6, textAlign: 'center', textTransform: 'uppercase' }}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => (setCode(InviteCode.normalize(e.target.value).slice(0, InviteCode.LENGTH)), setError(null))}
            />
          </Field>
          {className !== null ? (
            <div className="card hero">
              <div className="small soft">You are invited to</div>
              <div style={{ fontSize: 22, fontWeight: 800 }}>{className}</div>
            </div>
          ) : (
            noMatch && <p className="error-text" style={{ margin: 0 }}>That code does not match any class. Check it with a class officer.</p>
          )}
          {error && <p className="error-text" role="alert" style={{ margin: 0 }}>{error}</p>}
          <button className="btn solid big block" type="submit" disabled={busy || code.length !== InviteCode.LENGTH}>
            {busy ? <Spinner small /> : className ? `Ask to join ${className}` : 'Ask to join'}
          </button>
        </form>
      </div>
    </>
  );
}

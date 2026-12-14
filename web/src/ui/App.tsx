import { useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import * as authRepo from '../data/authRepo';
import { clearLiveCache } from '../data/live';
import type { AppUser } from '../data/models';
import { useAvatar, useClassAccents, useClassPhotos } from '../data/photoRepo';
import { AccountScreen, ANDROID_DOWNLOAD_URL, thisDeviceCard } from './account/AccountScreen';
import { AuthScreen, ChangePasswordScreen } from './auth/AuthScreens';
import { AddClassDialog, ClassesScreen, CreateClassScreen, JoinClassScreen, ShareScreen, useMyClasses } from './classes/ClassesScreens';
import { ClassRoute } from './classroom/ClassScreen';
import { Avatar, Loading, hexColor, useBack } from './common';
import { Icon as DesignIcon } from '../design';
import { Logo } from './Logo';
import { effectiveClassAccent, myAccent, useSettingsVersion } from './settings';
import { UpdateBanner } from './UpdateBanner';

/** Lets the Android APK's Back button close dialogs/menus or navigate back before minimizing. */
function AndroidBackHandler() {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  useEffect(() => {
    const win = window as unknown as { __classhubBack?: () => 'handled' | 'exit' };
    win.__classhubBack = () => {
      // 1. Close any open modal dialog or menu first (all listen to Escape).
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        return 'handled';
      }
      // 2. Already on the root screen: let Android minimize the app.
      if (pathname === '/' && !search) return 'exit';
      // 3. Go back in React Router history when there is a previous entry, else return to My classes.
      const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
      if (idx > 0) navigate(-1);
      else navigate('/', { replace: true });
      return 'handled';
    };
    return () => {
      delete win.__classhubBack;
    };
  }, [navigate, pathname, search]);
  return null;
}

/** Signed out: sign in or create an account. A temporary password must be changed first. Then the app. */
export function App() {
  const session = authRepo.useSession();
  const uid = session.state === 'signedIn' ? session.user.uid : '';
  useEffect(() => {
    return () => clearLiveCache();
  }, [uid]);
  const body =
    session.state === 'loading' ? (
      <Loading />
    ) : session.state === 'signedOut' ? (
      // The address is kept, so an invite link opened while signed out still lands on Join after signing in.
      <AuthScreen />
    ) : session.user.mustChangePassword ? (
      <ChangePasswordScreen name={session.user.displayName} email={session.user.email} forced onDone={() => {}} onLeave={() => void authRepo.signOut()} />
    ) : (
      <SignedIn user={session.user} />
    );
  return (
    <>
      <AndroidBackHandler />
      {body}
    </>
  );
}

function SignedIn({ user }: { user: AppUser }) {
  return (
    <div className="app">
      <Sidebar user={user} />
      <main className="main">
        <UpdateBanner />
        <Routes>
          <Route path="/" element={<ClassesScreen user={user} />} />
          <Route path="/account" element={<AccountScreen user={user} />} />
          <Route path="/account/password" element={<PasswordRoute user={user} />} />
          <Route path="/create" element={<CreateClassScreen user={user} />} />
          <Route path="/join" element={<JoinClassScreen user={user} />} />
          <Route path="/share" element={<ShareScreen user={user} />} />
          <Route path="/join/:code" element={<JoinClassScreen user={user} />} />
          <Route path="/class/:classId/*" element={<ClassRoute uid={user.uid} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}

function PasswordRoute({ user }: { user: AppUser }) {
  const back = useBack('/account');
  return <ChangePasswordScreen name={user.displayName} email={user.email} forced={false} onDone={back} onLeave={back} />;
}

/** The wide-screen sidebar: Class switcher dropdown, active class workspace slot, and Account. Hidden on phones. */
function Sidebar({ user }: { user: AppUser }) {
  const { classes } = useMyClasses(user.uid);
  useSettingsVersion();
  const classIds = useMemo(() => classes?.map((c) => c.classId) ?? [], [classes]);
  const photos = useClassPhotos(classIds);
  const accents = useClassAccents(classIds);
  const avatar = useAvatar(user.uid);
  const [adding, setAdding] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuTop, setMenuTop] = useState(64);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const activeClassId = pathname.match(/^\/class\/([^/]+)/)?.[1] ?? null;
  const activeClass = classes?.find((c) => c.classId === activeClassId) ?? null;
  const itemClass = ({ isActive }: { isActive: boolean }) => 'side-item' + (isActive ? ' active' : '');

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointer = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const activeColor = activeClass ? hexColor(effectiveClassAccent(myAccent(activeClass.classId) ?? accents.get(activeClass.classId)), '#0F766E') : '#0F766E';

  return (
    <aside className="sidebar" aria-label="ClassHub">
      <NavLink to="/" className="brand link-reset" title="ClassHub">
        <Logo size={32} />
        <span className="brand-name">ClassHub</span>
      </NavLink>

      <div className="class-dropdown-wrap" ref={dropdownRef}>
        <button
          type="button"
          className={'class-switcher-btn' + (menuOpen ? ' open' : '')}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          title={activeClass ? `${activeClass.className} (Switch class)` : 'Select a class'}
          onClick={() => {
            if (!menuOpen && dropdownRef.current) {
              setMenuTop(Math.max(12, Math.round(dropdownRef.current.getBoundingClientRect().top)));
            }
            setMenuOpen((o) => !o);
          }}
        >
          {activeClass ? (
            <Avatar photo={photos.get(activeClass.classId)} name={activeClass.className} color={activeColor} size={32} circle={false} />
          ) : (
            <span className="class-switcher-empty" aria-hidden>
              <DesignIcon name="home" size={17} />
            </span>
          )}
          <span className="side-wide-only grow ellipsis-box">
            <span className="semibold ellipsis" style={{ display: 'block', fontSize: 13.5 }}>
              {activeClass ? activeClass.className : classes === null ? 'Loading…' : 'Select a class'}
            </span>
            {classes && (
              <span className="tiny muted" style={{ display: 'block' }}>
                {`${classes.length} class${classes.length === 1 ? '' : 'es'}`}
              </span>
            )}
          </span>
          <DesignIcon name="chevDown" size={16} className={'side-wide-only class-switcher-chev' + (menuOpen ? ' open' : '')} />
        </button>

        {menuOpen && (
          <div className="class-dropdown-menu" style={{ top: menuTop }} role="menu" aria-label="Switch class">
            <button
              type="button"
              role="menuitem"
              className={'class-dropdown-item' + (pathname === '/' ? ' active' : '')}
              onClick={() => (setMenuOpen(false), navigate('/'))}
            >
              <span className="class-switcher-empty" aria-hidden>
                <DesignIcon name="home" size={15} />
              </span>
              <span className="grow ellipsis">All classes</span>
              {pathname === '/' && <DesignIcon name="check" size={15} className="class-dropdown-check" />}
            </button>
            {classes && classes.length > 0 && <div className="class-dropdown-sep" role="separator" />}
            <div className="class-dropdown-list">
              {classes === null ? (
                <div className="small muted" style={{ padding: '8px 10px' }}>Loading…</div>
              ) : classes.length === 0 ? (
                <div className="small muted" style={{ padding: '8px 10px' }}>No classes yet.</div>
              ) : (
                classes.map((m) => {
                  const isCurrent = m.classId === activeClassId;
                  const c = hexColor(effectiveClassAccent(myAccent(m.classId) ?? accents.get(m.classId)), '#0F766E');
                  return (
                    <button
                      key={m.classId}
                      type="button"
                      role="menuitemradio"
                      aria-checked={isCurrent}
                      className={'class-dropdown-item' + (isCurrent ? ' active' : '')}
                      title={m.className}
                      onClick={() => (setMenuOpen(false), navigate(`/class/${m.classId}`))}
                    >
                      <Avatar photo={photos.get(m.classId)} name={m.className} color={c} size={26} circle={false} />
                      <span className="grow ellipsis">{m.className}</span>
                      {isCurrent && <DesignIcon name="check" size={15} className="class-dropdown-check" style={{ color: c }} />}
                    </button>
                  );
                })
              )}
            </div>
            <div className="class-dropdown-sep" role="separator" />
            <button
              type="button"
              role="menuitem"
              className="class-dropdown-item"
              onClick={() => (setMenuOpen(false), setAdding(true))}
            >
              <span className="side-plus" style={{ width: 26, height: 26 }} aria-hidden>+</span>
              <span className="grow">Add a class</span>
            </button>
          </div>
        )}
      </div>

      <div id="class-sidebar-slot" className="class-sidebar-slot" />
      <div className="side-spacer" />
      {thisDeviceCard() === 'android' && (
        <a
          className="side-item"
          href={ANDROID_DOWNLOAD_URL}
          target="_blank"
          rel="noopener noreferrer"
          title="Get the Android app"
        >
          <DesignIcon name="phone" size={20} />
          <span className="side-item-label">App</span>
        </a>
      )}
      <NavLink
        to="/account"
        className={itemClass}
        title={user.email ? `${user.displayName} (${user.email})` : user.displayName}
      >
        <Avatar photo={avatar} name={user.displayName} color="#0F766E" size={28} />
        <span className="side-item-label">Account</span>
      </NavLink>
      {adding && <AddClassDialog onClose={() => setAdding(false)} onPick={(to) => (setAdding(false), navigate(to))} />}
    </aside>
  );
}

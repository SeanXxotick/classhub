import { useSyncExternalStore } from 'react';
import { syncSystemBars } from '../data/native';

/*
 * Settings kept in this browser only, like the Android app's per-phone AppSettings: the theme,
 * pinned classes and the tab each class opens on. Storage can be blocked (private windows), so
 * every read and write is guarded and the defaults still work.
 */

export type ThemeMode = 'SYSTEM' | 'LIGHT' | 'DARK';

const KEY_THEME = 'classhub.theme';
const KEY_PINNED = 'classhub.pinned';
const tabKey = (classId: string) => `classhub.tab.${classId}`;

const listeners = new Set<() => void>();
let version = 0;

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Storage is blocked; the setting lasts until the page is closed.
  }
  memory.set(key, value);
  version++;
  listeners.forEach((l) => l());
}

// What was set while storage is blocked.
const memory = new Map<string, string | null>();
const get = (key: string) => (memory.has(key) ? memory.get(key)! : read(key));

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Re-renders the caller whenever a setting changes. */
export function useSettingsVersion(): number {
  return useSyncExternalStore(subscribe, () => version);
}

export function themeMode(): ThemeMode {
  const t = get(KEY_THEME);
  return t === 'LIGHT' || t === 'DARK' ? t : 'SYSTEM';
}

export function setThemeMode(mode: ThemeMode) {
  write(KEY_THEME, mode);
  applyTheme();
}

const darkQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;

/** Puts the chosen light or dark theme on the page. */
export function applyTheme() {
  const mode = themeMode();
  const dark = mode === 'DARK' || (mode === 'SYSTEM' && !!darkQuery?.matches);
  // Always set explicitly: tokens.css only ignores the OS dark preference when data-theme is "light".
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0f141c' : '#0F766E');
  syncSystemBars(dark);
}

darkQuery?.addEventListener('change', applyTheme);

export function pinnedClasses(): Set<string> {
  try {
    const list = JSON.parse(get(KEY_PINNED) ?? '[]');
    return new Set(Array.isArray(list) ? list.filter((x) => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function setPinned(classId: string, pinned: boolean) {
  const set = pinnedClasses();
  if (pinned) set.add(classId);
  else set.delete(classId);
  write(KEY_PINNED, JSON.stringify([...set]));
}

/** The tab this class opens on (a tab name such as "SCHEDULE"), or null for Home. */
export function startTab(classId: string): string | null {
  return get(tabKey(classId));
}

export function setStartTab(classId: string, tab: string) {
  write(tabKey(classId), tab);
}

const accentKey = (classId: string) => `classhub.accent.${classId}`;
const ledgerKey = (classId: string) => `classhub.ledger.${classId}`;
const KEY_CONTENT_ICONS = 'classhub.contentIcons';

/** Whether item icons are shown in the Contents tab on this device (defaults to true). */
export function showContentIcons(): boolean {
  return get(KEY_CONTENT_ICONS) !== '0';
}

export function setShowContentIcons(show: boolean) {
  write(KEY_CONTENT_ICONS, show ? null : '0');
}

/** This device's own accent color for a class, or null to use the class color. */
export function myAccent(classId: string): string | null {
  const hex = get(accentKey(classId));
  return hex && /^#[0-9a-f]{6}$/i.test(hex) ? hex : null;
}

export function setMyAccent(classId: string, hex: string | null) {
  write(accentKey(classId), hex);
}

/** Whether the Ledger tab opens on the member's own records. */
export function ledgerStartsOnMine(classId: string): boolean {
  return get(ledgerKey(classId)) === 'MINE';
}

export function setLedgerStartsOnMine(classId: string, mine: boolean) {
  write(ledgerKey(classId), mine ? 'MINE' : null);
}

const previewKey = (classId: string) => `classhub.previewMember.${classId}`;

/** Officer-only client-side preview: hides officer controls for this session without changing any role. */
export function viewAsMember(classId: string): boolean {
  if (memory.has(previewKey(classId))) return memory.get(previewKey(classId)) === '1';
  try {
    return sessionStorage.getItem(previewKey(classId)) === '1';
  } catch {
    return false;
  }
}

export function setViewAsMember(classId: string, on: boolean) {
  const key = previewKey(classId);
  try {
    if (on) sessionStorage.setItem(key, '1');
    else sessionStorage.removeItem(key);
  } catch {
    // Storage blocked; kept in memory for this page load.
  }
  memory.set(key, on ? '1' : null);
  version++;
  listeners.forEach((l) => l());
}

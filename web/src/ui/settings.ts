import { useSyncExternalStore } from 'react';
import { syncSystemBars } from '../data/native';
import { parseThemeMode, resolveClassAccent, resolveTheme, type ThemeMode, type ThemeSpec } from '../domain/themes';

/*
 * Settings kept in this browser only, like the Android app's per-phone AppSettings: the theme,
 * pinned classes and the tab each class opens on. Storage can be blocked (private windows), so
 * every read and write is guarded and the defaults still work.
 */

export type { ThemeMode };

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
  return parseThemeMode(get(KEY_THEME));
}

export function setThemeMode(mode: ThemeMode) {
  write(KEY_THEME, mode);
  applyTheme();
}

const darkQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;

export function systemPrefersDark(): boolean {
  return !!darkQuery?.matches;
}

/** The concrete ThemeSpec currently active on this device (resolving SYSTEM against OS preference). */
export function activeTheme(): ThemeSpec {
  return resolveTheme(themeMode(), systemPrefersDark());
}

/** Applies the active theme's class-color override when enabled, otherwise keeps the class color. */
export function effectiveClassAccent(rawHex: string | null | undefined): string | null | undefined {
  return resolveClassAccent(rawHex, activeTheme());
}

/** Puts the chosen theme (light/dark base + palette) on the page. */
export function applyTheme() {
  const t = activeTheme();
  // Always set data-theme explicitly: tokens.css only ignores the OS dark preference when data-theme is "light".
  document.documentElement.dataset.theme = t.dark ? 'dark' : 'light';
  document.documentElement.dataset.palette = t.palette;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t.barColor);
  syncSystemBars(t.dark, t.barColor);
}

darkQuery?.addEventListener('change', () => {
  applyTheme();
  if (themeMode() === 'SYSTEM') {
    version++;
    listeners.forEach((l) => l());
  }
});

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

/** Whether the Ledger tab opens on the member's own records. Falls back to `defaultMine` when unset. */
export function ledgerStartsOnMine(classId: string, defaultMine = false): boolean {
  const stored = get(ledgerKey(classId));
  if (stored === 'MINE') return true;
  if (stored === 'ALL') return false;
  return defaultMine;
}

export function setLedgerStartsOnMine(classId: string, mine: boolean) {
  write(ledgerKey(classId), mine ? 'MINE' : 'ALL');
}

const previewKey = (classId: string) => `classhub.previewMember.${classId}`;
const autoCacheKey = (classId: string) => `classhub.autoCache.${classId}`;
const autoCacheWifiKey = (classId: string) => `classhub.autoCacheWifi.${classId}`;

/** Whether uploaded class files are automatically cached for offline viewing on this device (defaults to false). */
export function autoCacheFiles(classId: string): boolean {
  return get(autoCacheKey(classId)) === '1';
}

export function setAutoCacheFiles(classId: string, on: boolean) {
  write(autoCacheKey(classId), on ? '1' : null);
}

/** Whether background auto-caching should wait for Wi-Fi on cellular connections (defaults to true). */
export function autoCacheWifiOnly(classId: string): boolean {
  return get(autoCacheWifiKey(classId)) !== '0';
}

export function setAutoCacheWifiOnly(classId: string, wifiOnly: boolean) {
  write(autoCacheWifiKey(classId), wifiOnly ? null : '0');
}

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

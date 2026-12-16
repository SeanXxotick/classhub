import { useSyncExternalStore } from 'react';
import { auth } from './firebase';
import type { ContentFile, ContentItem, ScheduleItem } from './models';

/**
 * Uploaded files for Contents, kept private by the files Worker (files/src/worker.js) in Cloudflare R2.
 * Every call carries the user's Firebase sign-in; the Worker checks class membership and the
 * "Manage contents" permission. A file opened once is kept on the device (Cache API) and opens offline.
 */

/** The Worker's address (VITE_FILES_URL). Empty: uploads are not set up, and the form offers links only. */
export const FILES_URL = String(import.meta.env.VITE_FILES_URL ?? '').replace(/\/+$/, '');
export const filesEnabled = FILES_URL !== '';

export const FILE_LIMIT_BYTES = 10 * 1024 * 1024;

/** Extensions the Worker accepts (it also checks each file's first bytes). */
export const FILE_EXTENSIONS = ['pdf', 'jpg', 'jpeg', 'png', 'webp', 'gif', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'zip'] as const;
/** For the file picker. */
export const FILE_ACCEPT = FILE_EXTENSIONS.map((e) => `.${e}`).join(',');

const CACHE = 'classhub-files-v1';

export type FileView = 'PDF' | 'IMAGE' | 'OFFICE' | 'OTHER';

const OFFICE_TYPES = new Set([
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

/** How the app shows a file: PDFs and pictures by ClassHub itself, Word, PowerPoint and Excel by Microsoft's viewer. */
export function viewOf(file: Pick<ContentFile, 'mimeType'>): FileView {
  if (file.mimeType === 'application/pdf') return 'PDF';
  if (file.mimeType.startsWith('image/')) return 'IMAGE';
  if (OFFICE_TYPES.has(file.mimeType)) return 'OFFICE';
  return 'OTHER';
}

/**
 * The address of Microsoft's Office viewer showing this file. The files Worker makes a link that works without
 * signing in for 10 minutes, which the viewer fetches the file through.
 */
export async function officeViewerUrl(classId: string, key: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(`${fileUrl(classId, key)}/view`, { method: 'POST', headers: { Authorization: `Bearer ${await idToken()}` } });
  } catch {
    throw new Error('Showing this file needs internet.');
  }
  if (!res.ok) throw await failure(res);
  const { url } = (await res.json()) as { url: string };
  return `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(url)}`;
}

/** "2.4 MB", "830 KB". */
export function sizeText(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** A message when the file cannot be uploaded, before sending it; null when it can. */
export function checkFile(file: { name: string; size: number }): string | null {
  const ext = file.name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '';
  if (!(FILE_EXTENSIONS as readonly string[]).includes(ext)) return 'Only PDF, image, Word, PowerPoint, Excel and ZIP files can be uploaded.';
  if (file.size === 0) return 'This file is empty.';
  if (file.size > FILE_LIMIT_BYTES) return `This file is ${sizeText(file.size)}. Files can be up to 10 MB. Save it as a smaller PDF, or share it as a Google Drive link.`;
  return null;
}

async function idToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in again, then try once more.');
  return user.getIdToken();
}

const fileUrl = (classId: string, key: string) => `${FILES_URL}/classes/${encodeURIComponent(classId)}/files/${encodeURIComponent(key)}`;

async function failure(res: Response): Promise<Error> {
  const body = await res.json().catch(() => null);
  return new Error(typeof body?.message === 'string' ? body.message : `The file service answered ${res.status}. Try again.`);
}

export interface Usage {
  usedBytes: number;
  limitBytes: number;
}

export interface Uploaded extends ContentFile, Usage {}

/** Sends a file; onProgress gets 0 to 1. Rejects with a message to show. */
export async function uploadFile(classId: string, file: File, onProgress: (fraction: number) => void): Promise<Uploaded> {
  const problem = checkFile(file);
  if (problem) throw new Error(problem);
  const token = await idToken();
  return new Promise((resolve, reject) => {
    // XMLHttpRequest, because fetch cannot report upload progress.
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${FILES_URL}/classes/${encodeURIComponent(classId)}/files`);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onerror = () => reject(new Error('The upload stopped. Check your connection, then try again.'));
    xhr.onload = () => {
      let body: (Partial<Uploaded> & { message?: string }) | null = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        // handled below
      }
      if (xhr.status === 201 && body?.key) resolve(body as Uploaded);
      else reject(new Error(body?.message ?? `The upload failed (${xhr.status}). Try again.`));
    };
    xhr.send(file);
  });
}

/** How much of the class's 1 GB is used. */
export async function classUsage(classId: string): Promise<Usage> {
  const res = await fetch(`${FILES_URL}/classes/${encodeURIComponent(classId)}/usage`, { headers: { Authorization: `Bearer ${await idToken()}` } });
  if (!res.ok) throw await failure(res);
  return res.json();
}

export async function deleteFile(classId: string, key: string): Promise<void> {
  const res = await fetch(fileUrl(classId, key), { method: 'DELETE', headers: { Authorization: `Bearer ${await idToken()}` } });
  if (!res.ok && res.status !== 404) throw await failure(res);
  await caches.open(CACHE).then((c) => c.delete(fileUrl(classId, key))).catch(() => undefined);
  notifyCacheChange();
}

/** The file's contents: from this device when it was opened before, otherwise downloaded (and kept). */
export async function readFile(classId: string, file: ContentFile): Promise<Blob> {
  const url = fileUrl(classId, file.key);
  const cache = await caches.open(CACHE).catch(() => null);
  const kept = await cache?.match(url).catch(() => undefined);
  if (kept) return kept.blob();
  let res: Response;
  try {
    res = await fetch(url, { headers: { Authorization: `Bearer ${await idToken()}` } });
  } catch {
    throw new Error('This file has not been opened on this device yet, so it needs internet the first time.');
  }
  if (!res.ok) throw await failure(res);
  // Kept without the sign-in, keyed by the address; files never change (a new upload gets a new key).
  await cache?.put(url, res.clone()).catch(() => undefined);
  notifyCacheChange();
  return new Blob([await res.blob()], { type: file.mimeType });
}

/** Whether the file is already on this device (so it opens offline). */
export async function isKept(classId: string, key: string): Promise<boolean> {
  const cache = await caches.open(CACHE).catch(() => null);
  return !!(await cache?.match(fileUrl(classId, key)).catch(() => undefined));
}

// ---------------------------------------------------------------- Offline auto-cache manager

type NetworkInfo = { saveData?: boolean; type?: string; effectiveType?: string };
export type AutoCacheBlockReason = 'offline' | 'save-data' | 'cellular' | 'slow';

export interface ClassFileSyncStatus {
  running: boolean;
  done: number;
  total: number;
  pausedReason?: AutoCacheBlockReason;
}

const cacheListeners = new Set<() => void>();
let cacheVersion = 0;

function notifyCacheChange() {
  cacheVersion++;
  cacheListeners.forEach((fn) => fn());
}

function subscribeFileCache(listener: () => void) {
  cacheListeners.add(listener);
  return () => {
    cacheListeners.delete(listener);
  };
}

/** Re-renders the caller whenever any cached file is added, removed, or sync progress advances. */
export function useFileCacheVersion(): number {
  return useSyncExternalStore(subscribeFileCache, () => cacheVersion);
}

const classFilePrefix = (classId: string) => `${FILES_URL}/classes/${encodeURIComponent(classId)}/files/`;

/** Returns every file key already cached on this device for `classId` in one Cache API read. */
export async function keptKeysForClass(classId: string): Promise<Set<string>> {
  const keys = new Set<string>();
  if (!filesEnabled || typeof caches === 'undefined') return keys;
  const cache = await caches.open(CACHE).catch(() => null);
  if (!cache) return keys;
  const prefix = classFilePrefix(classId);
  const reqs = await cache.keys().catch(() => []);
  for (const req of reqs) {
    if (!req.url.startsWith(prefix)) continue;
    const rawKey = req.url.slice(prefix.length).split('?')[0];
    if (rawKey) {
      try {
        keys.add(decodeURIComponent(rawKey));
      } catch {
        keys.add(rawKey);
      }
    }
  }
  return keys;
}

/** Removes all offline-cached files for `classId` on this device (does not delete them from ClassHub). */
export async function clearClassFileCache(classId: string): Promise<number> {
  if (!filesEnabled || typeof caches === 'undefined') return 0;
  const cache = await caches.open(CACHE).catch(() => null);
  if (!cache) return 0;
  const prefix = classFilePrefix(classId);
  const reqs = await cache.keys().catch(() => []);
  let removed = 0;
  for (const req of reqs) {
    if (!req.url.startsWith(prefix)) continue;
    if (await cache.delete(req).catch(() => false)) removed++;
  }
  if (removed > 0) notifyCacheChange();
  return removed;
}

/** Collects deduplicated uploaded files from Contents (newest first) and Schedule attachments for courses this user takes. */
export function collectEligibleClassFiles(
  contents: readonly ContentItem[],
  schedule: readonly ScheduleItem[],
  takes: (courseId: string | null | undefined) => boolean,
): ContentFile[] {
  const seen = new Set<string>();
  const out: ContentFile[] = [];
  const sortedContents = [...contents].sort((a, b) => b.createdAtMillis - a.createdAtMillis);
  for (const item of sortedContents) {
    if (!item.file?.key || !takes(item.courseId) || seen.has(item.file.key)) continue;
    seen.add(item.file.key);
    out.push(item.file);
  }
  const sortedSchedule = [...schedule].sort((a, b) => b.createdAtMillis - a.createdAtMillis);
  for (const item of sortedSchedule) {
    if (!item.files?.length || !takes(item.courseId)) continue;
    for (const f of item.files) {
      if (!f?.key || seen.has(f.key)) continue;
      seen.add(f.key);
      out.push(f);
    }
  }
  return out;
}

/** Checks whether background auto-caching is allowed on the current connection. */
export function canAutoCacheNow(
  wifiOnly: boolean,
  env?: { onLine?: boolean; connection?: NetworkInfo | null },
): { ok: boolean; reason?: AutoCacheBlockReason } {
  const onLine = env?.onLine ?? (typeof navigator !== 'undefined' ? navigator.onLine : true);
  if (onLine === false) return { ok: false, reason: 'offline' };
  const conn: NetworkInfo | null =
    env && 'connection' in env
      ? env.connection ?? null
      : typeof navigator !== 'undefined'
        ? ((navigator as unknown as { connection?: NetworkInfo }).connection ?? null)
        : null;
  if (conn?.saveData) return { ok: false, reason: 'save-data' };
  if (wifiOnly && conn?.type === 'cellular') return { ok: false, reason: 'cellular' };
  if (conn?.effectiveType === 'slow-2g' || conn?.effectiveType === '2g') return { ok: false, reason: 'slow' };
  return { ok: true };
}

/** True when this browser/WebView exposes cellular vs Wi-Fi connection type (e.g. Android Chrome/WebView). */
export function supportsWifiDetection(): boolean {
  if (typeof navigator === 'undefined') return false;
  const conn = (navigator as unknown as { connection?: NetworkInfo }).connection;
  return !!conn && typeof conn.type === 'string';
}

const syncStatuses = new Map<string, ClassFileSyncStatus>();
const activeRuns = new Map<string, { runId: number; cancelled: boolean }>();
const sessionFailedKeys = new Set<string>();
let nextRunId = 1;

const IDLE_STATUS: ClassFileSyncStatus = { running: false, done: 0, total: 0 };

export function getClassSyncStatus(classId: string): ClassFileSyncStatus {
  return syncStatuses.get(classId) ?? IDLE_STATUS;
}

export function cancelClassFileSync(classId: string): void {
  const active = activeRuns.get(classId);
  if (active) {
    active.cancelled = true;
    activeRuns.delete(classId);
  }
  const cur = syncStatuses.get(classId);
  if (cur && (cur.running || cur.pausedReason)) {
    syncStatuses.set(classId, IDLE_STATUS);
    notifyCacheChange();
  }
}

/**
 * Gently downloads uncached uploaded files for `classId` one by one into CacheStorage.
 * Pass `manual: true` for explicit user-triggered "Save all now" (bypasses Wi-Fi-only guard, still checks online).
 */
export async function syncClassFiles(
  classId: string,
  files: readonly ContentFile[],
  options: { wifiOnly?: boolean; manual?: boolean } = {},
): Promise<{ saved: number; failed: number; skippedReason?: AutoCacheBlockReason }> {
  if (!filesEnabled || typeof caches === 'undefined' || files.length === 0) {
    syncStatuses.set(classId, IDLE_STATUS);
    notifyCacheChange();
    return { saved: 0, failed: 0 };
  }

  const net = options.manual
    ? typeof navigator !== 'undefined' && navigator.onLine === false
      ? { ok: false as const, reason: 'offline' as const }
      : { ok: true as const }
    : canAutoCacheNow(options.wifiOnly !== false);

  if (!net.ok) {
    syncStatuses.set(classId, { running: false, done: 0, total: 0, pausedReason: net.reason });
    notifyCacheChange();
    return { saved: 0, failed: 0, skippedReason: net.reason };
  }

  const kept = await keptKeysForClass(classId);
  const queue = files.filter(
    (f) => !kept.has(f.key) && (options.manual || !sessionFailedKeys.has(`${classId}:${f.key}`)),
  );
  if (queue.length === 0) {
    syncStatuses.set(classId, IDLE_STATUS);
    notifyCacheChange();
    return { saved: 0, failed: 0 };
  }

  // Replace any older run for this class cleanly.
  const prev = activeRuns.get(classId);
  if (prev) prev.cancelled = true;
  const token = { runId: nextRunId++, cancelled: false };
  activeRuns.set(classId, token);

  let saved = 0;
  let failed = 0;
  syncStatuses.set(classId, { running: true, done: 0, total: queue.length });
  notifyCacheChange();

  for (let i = 0; i < queue.length; i++) {
    if (token.cancelled) break;
    if (!options.manual) {
      const check = canAutoCacheNow(options.wifiOnly !== false);
      if (!check.ok) {
        syncStatuses.set(classId, { running: false, done: saved, total: queue.length, pausedReason: check.reason });
        activeRuns.delete(classId);
        notifyCacheChange();
        return { saved, failed, skippedReason: check.reason };
      }
    } else if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      break;
    }

    const f = queue[i];
    try {
      await readFile(classId, f);
      saved++;
    } catch {
      failed++;
      sessionFailedKeys.add(`${classId}:${f.key}`);
    }

    if (token.cancelled) break;
    syncStatuses.set(classId, { running: true, done: i + 1, total: queue.length });
    notifyCacheChange();

    if (i + 1 < queue.length) {
      await new Promise((resolve) => window.setTimeout(resolve, 150));
    }
  }

  if (activeRuns.get(classId)?.runId === token.runId) {
    activeRuns.delete(classId);
    syncStatuses.set(classId, IDLE_STATUS);
    notifyCacheChange();
  }
  return { saved, failed };
}

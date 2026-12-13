import { useEffect, useState } from 'react';
import { onDisconnect, onValue, ref, remove, set } from 'firebase/database';
import { rtdb } from './firebase';
import { extractOnlineUids, sameUidSet } from '../domain/presence';

const EMPTY_SET: ReadonlySet<string> = new Set<string>();
const HIDDEN_GRACE_MS = 30_000;

function makeSessionId(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 12);
  return `${Date.now().toString(36)}_${rand}`;
}

/**
 * Tracks live presence for a class via Firebase Realtime Database.
 *
 * Each open tab registers its own ephemeral session under
 * `presence/{classId}/{uid}/{sessionId}` with an `onDisconnect().remove()`
 * hook so abrupt closes, crashes, or dropped networks clean up automatically.
 * Closing one tab never marks a user offline while another tab stays open.
 */
export function useClassPresence(classId: string, uid: string, enabled: boolean): ReadonlySet<string> {
  const [onlineUids, setOnlineUids] = useState<ReadonlySet<string>>(EMPTY_SET);

  useEffect(() => {
    if (!rtdb || !enabled || !classId || !uid) {
      setOnlineUids(EMPTY_SET);
      return;
    }

    const db = rtdb;
    const sessionId = makeSessionId();
    const classPresenceRef = ref(db, `presence/${classId}`);
    const sessionRef = ref(db, `presence/${classId}/${uid}/${sessionId}`);
    const connectedRef = ref(db, '.info/connected');

    let disposed = false;
    let isConnected = false;
    let isAway = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    let hideTimer: ReturnType<typeof setTimeout> | null = null;

    const goOnline = () => {
      if (disposed || !isConnected || isAway) return;
      onDisconnect(sessionRef)
        .remove()
        .then(() => {
          if (disposed || !isConnected || isAway) {
            return remove(sessionRef).catch(() => undefined);
          }
          return set(sessionRef, true);
        })
        .catch(() => undefined);
    };

    const goOffline = () => {
      remove(sessionRef).catch(() => undefined);
      onDisconnect(sessionRef).cancel().catch(() => undefined);
    };

    const clearHideTimer = () => {
      if (hideTimer !== null) {
        clearTimeout(hideTimer);
        hideTimer = null;
      }
    };

    const unsubList = onValue(
      classPresenceRef,
      (snap) => {
        const next = extractOnlineUids(snap.val());
        setOnlineUids((prev) => (sameUidSet(prev, next) ? prev : next));
      },
      () => {
        setOnlineUids(EMPTY_SET);
      },
    );

    const unsubConnected = onValue(
      connectedRef,
      (snap) => {
        isConnected = snap.val() === true;
        if (isConnected && !isAway) {
          goOnline();
        }
      },
      () => undefined,
    );

    const onVisibilityChange = () => {
      if (typeof document === 'undefined') return;
      if (document.visibilityState === 'hidden') {
        clearHideTimer();
        hideTimer = setTimeout(() => {
          hideTimer = null;
          if (disposed) return;
          isAway = true;
          goOffline();
        }, HIDDEN_GRACE_MS);
      } else {
        clearHideTimer();
        const wasAway = isAway;
        isAway = false;
        if (wasAway && isConnected) {
          goOnline();
        }
      }
    };

    const onPageHide = () => {
      clearHideTimer();
      isAway = true;
      goOffline();
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', onPageHide);
    }

    return () => {
      disposed = true;
      clearHideTimer();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('pagehide', onPageHide);
      }
      unsubList();
      unsubConnected();
      goOffline();
    };
  }, [classId, uid, enabled]);

  return onlineUids;
}

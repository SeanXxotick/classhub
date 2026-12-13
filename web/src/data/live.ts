import { useEffect, useState } from 'react';
import {
  onSnapshot,
  type DocumentData,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  type FirestoreError,
  type Query,
} from 'firebase/firestore';

/** A live value from Firestore: undefined while loading, then the data, or the error that stopped it. */
export interface Live<T> {
  data: T | undefined;
  error: FirestoreError | null;
}

/**
 * Reads a document as a model: the model's defaults, then the stored fields, then the document id.
 * The Android app also stores an "id" field, which is ignored here in favor of the real document id.
 */
export function fromDoc<T extends object>(defaults: T, snap: DocumentSnapshot<DocumentData>, idField: keyof T | null = 'id' as keyof T): T {
  const data = { ...defaults, ...(snap.data() ?? {}) } as T;
  if (idField) (data as Record<string, unknown>)[idField as string] = snap.id;
  return data;
}

// ------------------------------------------------------------------ Shared ref-counted subscription hub

const DEFAULT_GRACE_MS = 60_000;

interface SharedEntry<T> {
  key: string;
  hasValue: boolean;
  value: T | undefined;
  errored: boolean;
  listeners: Set<(val: T) => void>;
  unsub: () => void;
  graceTimer: ReturnType<typeof setTimeout> | null;
}

// Keyed per Firestore instance so emulator tests (which use separate `as(uid)` instances) never share state.
const hubsByDb = new WeakMap<object, Map<string, SharedEntry<unknown>>>();
const activeMaps = new Set<Map<string, SharedEntry<unknown>>>();

function hubFor(db: object): Map<string, SharedEntry<unknown>> {
  let map = hubsByDb.get(db);
  if (!map) {
    map = new Map();
    hubsByDb.set(db, map);
    activeMaps.add(map);
  }
  return map;
}

/**
 * Shares a single live subscription across every component using the same (db, key) and holds it
 * warm for `graceMs` after the last component unmounts. That way navigating to Account or a subpage
 * and back reuses the live listener with 0 extra Firestore reads.
 */
export function subscribeShared<T>(
  db: object,
  key: string,
  start: (emit: (val: T, errored?: boolean) => void) => () => void,
  onValue: (val: T) => void,
  graceMs: number = DEFAULT_GRACE_MS,
): () => void {
  const hub = hubFor(db);
  let entry = hub.get(key) as SharedEntry<T> | undefined;

  if (!entry) {
    const created: SharedEntry<T> = {
      key,
      hasValue: false,
      value: undefined,
      errored: false,
      listeners: new Set(),
      unsub: () => {},
      graceTimer: null,
    };
    hub.set(key, created as SharedEntry<unknown>);
    created.unsub = start((val, errored = false) => {
      created.hasValue = true;
      created.value = val;
      created.errored = errored;
      created.listeners.forEach((fn) => fn(val));
      // If an error arrives while nobody is listening (during grace hold), drop it immediately.
      if (errored && created.listeners.size === 0) {
        if (created.graceTimer !== null) {
          clearTimeout(created.graceTimer);
          created.graceTimer = null;
        }
        hub.delete(key);
        created.unsub();
      }
    });
    entry = created;
  } else if (entry.graceTimer !== null) {
    clearTimeout(entry.graceTimer);
    entry.graceTimer = null;
  }

  entry.listeners.add(onValue);
  if (entry.hasValue) onValue(entry.value as T);

  let released = false;
  return () => {
    if (released || !entry) return;
    released = true;
    entry.listeners.delete(onValue);
    if (entry.listeners.size > 0) return;

    const teardown = () => {
      if (!entry || entry.listeners.size > 0) return;
      if (entry.graceTimer !== null) {
        clearTimeout(entry.graceTimer);
        entry.graceTimer = null;
      }
      if (hub.get(key) === (entry as SharedEntry<unknown>)) hub.delete(key);
      entry.unsub();
    };

    if (entry.errored || graceMs <= 0) {
      teardown();
    } else {
      entry.graceTimer = setTimeout(teardown, graceMs);
    }
  };
}

/** Immediately unsubscribes all idle (grace-held) shared listeners (call on sign-out or account change). */
export function clearLiveCache(): void {
  for (const map of activeMaps) {
    for (const [key, entry] of [...map.entries()]) {
      if (entry.graceTimer !== null) {
        clearTimeout(entry.graceTimer);
        entry.graceTimer = null;
      }
      if (entry.listeners.size === 0) {
        map.delete(key);
        entry.unsub();
      }
    }
  }
}

// ------------------------------------------------------------------ React hooks

/** Keeps a query's documents live. key must change whenever the query does; a null query yields an empty list. */
export function useQueryList<T>(key: string, query: Query<DocumentData> | null, map: (snap: DocumentSnapshot<DocumentData>) => T): Live<T[]> {
  const [state, setState] = useState<Live<T[]> & { key: string }>({ key, data: undefined, error: null });
  useEffect(() => {
    if (!query) {
      setState({ key, data: [], error: null });
      return;
    }
    setState((s) => (s.key === key ? s : { key, data: undefined, error: null }));
    return subscribeShared<Live<T[]>>(
      query.firestore,
      `q:${key}`,
      (emit) =>
        onSnapshot(
          query,
          (snap) => emit({ data: snap.docs.map(map), error: null }, false),
          (error) => emit({ data: [], error }, true),
        ),
      (val) => setState({ key, ...val }),
    );
    // The key stands for the query and the mapping.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state.key === key ? state : { data: undefined, error: null };
}

/** Keeps one document live: null while it does not exist. */
export function useDocValue<T>(key: string, ref: DocumentReference<DocumentData> | null, map: (snap: DocumentSnapshot<DocumentData>) => T): Live<T | null> {
  const [state, setState] = useState<Live<T | null> & { key: string }>({ key, data: undefined, error: null });
  useEffect(() => {
    if (!ref) {
      setState({ key, data: null, error: null });
      return;
    }
    setState((s) => (s.key === key ? s : { key, data: undefined, error: null }));
    // includeMetadataChanges: the server's "still missing" answer changes only fromCache, and without
    // this option Firestore would not report it, leaving a missing document loading forever.
    return subscribeShared<Live<T | null>>(
      ref.firestore,
      `d:${key}`,
      (emit) =>
        onSnapshot(
          ref,
          { includeMetadataChanges: true },
          (snap) => {
            // A missing document seen only in the offline cache is not proof it is gone (for example a class
            // never opened on this device), so keep waiting for the server instead of treating it as removed.
            if (!snap.exists() && snap.metadata.fromCache) return;
            emit({ data: snap.exists() ? map(snap) : null, error: null }, false);
          },
          (error) => emit({ data: null, error }, true),
        ),
      (val) => setState({ key, ...val }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state.key === key ? state : { data: undefined, error: null };
}

export type { Firestore };

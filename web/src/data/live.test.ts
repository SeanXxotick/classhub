import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearLiveCache, subscribeShared } from './live';

describe('subscribeShared live subscription hub', () => {
  afterEach(() => {
    clearLiveCache();
    vi.useRealTimers();
  });

  it('deduplicates concurrent subscribers on the same (db, key) and delivers live updates to all', () => {
    const db = {};
    let emitFn: ((v: string, err?: boolean) => void) | null = null;
    const unsub = vi.fn();
    const start = vi.fn((emit: (v: string, err?: boolean) => void) => {
      emitFn = emit;
      return unsub;
    });

    const a: string[] = [];
    const b: string[] = [];
    const stopA = subscribeShared<string>(db, 'k1', start, (v) => a.push(v), 5000);
    emitFn!('first');
    const stopB = subscribeShared<string>(db, 'k1', start, (v) => b.push(v), 5000);
    emitFn!('second');

    expect(start).toHaveBeenCalledTimes(1);
    expect(a).toEqual(['first', 'second']);
    expect(b).toEqual(['first', 'second']);

    stopA();
    expect(unsub).not.toHaveBeenCalled();
    stopB();
    expect(unsub).not.toHaveBeenCalled();
  });

  it('reuses a grace-held listener on quick remount and unsubscribes after grace expires', () => {
    vi.useFakeTimers();
    const db = {};
    let emitFn: ((v: number) => void) | null = null;
    const unsub = vi.fn();
    const start = vi.fn((emit: (v: number) => void) => {
      emitFn = emit;
      return unsub;
    });

    const got1: number[] = [];
    const stop1 = subscribeShared<number>(db, 'k2', start, (v) => got1.push(v), 60_000);
    emitFn!(42);
    stop1();

    // Re-subscribe after 15s (well within 60s grace): reuses the same listener with 0 new starts.
    vi.advanceTimersByTime(15_000);
    const got2: number[] = [];
    const stop2 = subscribeShared<number>(db, 'k2', start, (v) => got2.push(v), 60_000);
    expect(start).toHaveBeenCalledTimes(1);
    expect(got2).toEqual([42]);
    expect(unsub).not.toHaveBeenCalled();

    stop2();
    vi.advanceTimersByTime(60_000);
    expect(unsub).toHaveBeenCalledTimes(1);
  });

  it('evicts errored subscriptions immediately on unmount so retries start fresh', () => {
    vi.useFakeTimers();
    const db = {};
    const unsub = vi.fn();
    const start = vi.fn((emit: (v: string, err?: boolean) => void) => {
      emit('err', true);
      return unsub;
    });

    const stop = subscribeShared<string>(db, 'kErr', start, () => {}, 60_000);
    stop();
    expect(unsub).toHaveBeenCalledTimes(1);
  });

  it('isolates subscriptions across different Firestore instances and clears idle entries on clearLiveCache', () => {
    const dbA = {};
    const dbB = {};
    const unsubA = vi.fn();
    const unsubB = vi.fn();
    const stopA = subscribeShared<string>(dbA, 'sameKey', () => unsubA, () => {}, 60_000);
    const stopB = subscribeShared<string>(dbB, 'sameKey', () => unsubB, () => {}, 60_000);
    stopA();
    stopB();
    expect(unsubA).not.toHaveBeenCalled();
    expect(unsubB).not.toHaveBeenCalled();
    clearLiveCache();
    expect(unsubA).toHaveBeenCalledTimes(1);
    expect(unsubB).toHaveBeenCalledTimes(1);
  });
});

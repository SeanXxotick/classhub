import { describe, expect, it } from 'vitest';
import { extractOnlineUids, sameUidSet } from './presence';

describe('extractOnlineUids', () => {
  it('returns an empty set for null, undefined, or primitive snapshots', () => {
    expect(extractOnlineUids(null).size).toBe(0);
    expect(extractOnlineUids(undefined).size).toBe(0);
    expect(extractOnlineUids('bad').size).toBe(0);
    expect(extractOnlineUids(42).size).toBe(0);
  });

  it('counts each user once even with multiple open sessions or tabs', () => {
    const raw = {
      u1: { tabA: true, tabB: true },
      u2: { phone: true },
      u3: { stale: false },
      u4: {},
    };
    const result = extractOnlineUids(raw);
    expect([...result].sort()).toEqual(['u1', 'u2']);
  });

  it('filters out users who are not current members of the class', () => {
    const raw = {
      u1: { s1: true },
      outsider: { s2: true },
      u2: { s3: true },
    };
    const allowed = new Set(['u1', 'u3']);
    const result = extractOnlineUids(raw, allowed);
    expect([...result]).toEqual(['u1']);
  });
});

describe('sameUidSet', () => {
  it('compares membership regardless of insertion order', () => {
    expect(sameUidSet(new Set(['a', 'b']), new Set(['b', 'a']))).toBe(true);
    expect(sameUidSet(new Set(['a', 'b']), new Set(['a']))).toBe(false);
    expect(sameUidSet(new Set(['a']), new Set(['b']))).toBe(false);
  });
});

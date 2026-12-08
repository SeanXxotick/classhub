import { describe, expect, it } from 'vitest';
import { groupNoClass } from './noClassGroups';

const mark = (id: string, dateKey: string, reason = 'Class suspension', createdByUid = 'mayor', courseId = '') => ({
  id,
  dateKey,
  courseId,
  reason,
  createdByUid,
});
const ids = (groups: { id: string }[][]) => groups.map((g) => g.map((m) => m.id));

describe('groupNoClass', () => {
  it('keeps different days separate in date order even with the same reason and officer', () => {
    expect(ids(groupNoClass([mark('c', '2026-12-16'), mark('a', '2026-12-14'), mark('b', '2026-12-15')]))).toEqual([
      ['a'],
      ['b'],
      ['c'],
    ]);
  });

  it('groups several course marks on the same day when officer and reason match', () => {
    expect(
      ids(
        groupNoClass([
          mark('or', '2026-12-01', 'University event', 'mayor', 'or'),
          mark('se', '2026-12-01', 'University event', 'mayor', 'se'),
        ]),
      ),
    ).toEqual([['or', 'se']]);
  });

  it('keeps marks on the same day apart when the reason or officer differs', () => {
    expect(
      ids(
        groupNoClass([
          mark('a', '2026-12-01', 'Instructor not available', 'mayor', 'gt'),
          mark('b', '2026-12-01', 'University event', 'mayor', 'mm'),
          mark('c', '2026-12-01', 'University event', 'secretary', 'ra'),
        ]),
      ),
    ).toEqual([['a'], ['b'], ['c']]);
  });
});

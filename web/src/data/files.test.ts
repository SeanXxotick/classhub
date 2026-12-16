import { describe, expect, it } from 'vitest';
import { canAutoCacheNow, collectEligibleClassFiles } from './files';
import { newContentItem, newScheduleItem, type ContentFile } from './models';

const file = (key: string, sizeBytes = 1024): ContentFile => ({
  key,
  name: `${key}.pdf`,
  mimeType: 'application/pdf',
  sizeBytes,
});

describe('canAutoCacheNow', () => {
  it('blocks when offline', () => {
    expect(canAutoCacheNow(true, { onLine: false, connection: null })).toEqual({ ok: false, reason: 'offline' });
  });

  it('blocks when Data Saver is enabled', () => {
    expect(canAutoCacheNow(false, { onLine: true, connection: { saveData: true, type: 'wifi', effectiveType: '4g' } })).toEqual({
      ok: false,
      reason: 'save-data',
    });
  });

  it('respects wifiOnly on cellular connections', () => {
    expect(canAutoCacheNow(true, { onLine: true, connection: { type: 'cellular', effectiveType: '4g' } })).toEqual({
      ok: false,
      reason: 'cellular',
    });
    expect(canAutoCacheNow(false, { onLine: true, connection: { type: 'cellular', effectiveType: '4g' } })).toEqual({
      ok: true,
    });
  });

  it('blocks on 2g and slow-2g connections', () => {
    expect(canAutoCacheNow(false, { onLine: true, connection: { type: 'cellular', effectiveType: '2g' } })).toEqual({
      ok: false,
      reason: 'slow',
    });
    expect(canAutoCacheNow(true, { onLine: true, connection: { effectiveType: 'slow-2g' } })).toEqual({
      ok: false,
      reason: 'slow',
    });
  });

  it('allows normal wifi or unknown-type fast connections (e.g. desktop/iOS)', () => {
    expect(canAutoCacheNow(true, { onLine: true, connection: { type: 'wifi', effectiveType: '4g' } })).toEqual({ ok: true });
    expect(canAutoCacheNow(true, { onLine: true, connection: null })).toEqual({ ok: true });
  });
});

describe('collectEligibleClassFiles', () => {
  it('collects newest-first uploaded files only for courses taken and deduplicates keys', () => {
    const contents = [
      newContentItem({ id: 'c1', courseId: 'math', createdAtMillis: 100, file: file('old-pdf') }),
      newContentItem({ id: 'c2', courseId: 'math', createdAtMillis: 300, file: file('new-pdf') }),
      newContentItem({ id: 'c3', courseId: 'math', createdAtMillis: 400, url: 'https://drive.google.com/file/d/123' }),
      newContentItem({ id: 'c4', courseId: 'skip', createdAtMillis: 500, file: file('skipped-pdf') }),
    ];
    const schedule = [
      newScheduleItem({ id: 's1', courseId: 'math', createdAtMillis: 200, files: [file('sched-pdf'), file('new-pdf')] }),
      newScheduleItem({ id: 's2', courseId: 'skip', createdAtMillis: 600, files: [file('skipped-sched')] }),
    ];

    const list = collectEligibleClassFiles(contents, schedule, (cid) => cid !== 'skip');
    expect(list.map((f) => f.key)).toEqual(['new-pdf', 'old-pdf', 'sched-pdf']);
  });
});

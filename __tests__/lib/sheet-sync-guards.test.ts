import {
  isPostSubmitStatus,
  sheetWouldMoveStatusBackwards,
} from '@/lib/sheet-sync-guards';

describe('sheet sync status rank', () => {
  it('treats submitted and later review statuses as post-submit', () => {
    expect(isPostSubmitStatus('SUBMITTED')).toBe(true);
    expect(isPostSubmitStatus('APPROVED')).toBe(true);
    expect(isPostSubmitStatus('IN_PROGRESS')).toBe(false);
    expect(isPostSubmitStatus('ASSIGNED')).toBe(false);
  });

  it('blocks a sheet from moving a submitted job backwards', () => {
    expect(sheetWouldMoveStatusBackwards('SUBMITTED', 'ASSIGNED')).toBe(true);
    expect(sheetWouldMoveStatusBackwards('SUBMITTED', 'IN_PROGRESS')).toBe(true);
    expect(sheetWouldMoveStatusBackwards('APPROVED', 'SUBMITTED')).toBe(true);
    expect(sheetWouldMoveStatusBackwards('SUBMITTED', 'APPROVED')).toBe(false);
    expect(sheetWouldMoveStatusBackwards('IN_PROGRESS', 'ASSIGNED')).toBe(false);
  });
});

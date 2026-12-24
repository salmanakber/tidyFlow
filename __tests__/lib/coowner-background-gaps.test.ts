import { combinePermissionModes, planUnassignedAction } from '@/lib/coowner/assignment-plan';
import { nextVerifyKindAfterApproval, verifyKindForWork } from '@/lib/coowner/followup-rules';
import { noticeRetryDue, shouldRetryNotice } from '@/lib/coowner/notice-delivery';
import { withDeadline } from '@/lib/coowner/deadline';
import { canTransition, isOwnerStopped } from '@/lib/coowner/work-status';
import { agentAssignmentBlock } from '@/lib/rota-conflicts';

describe('AI Workforce background job gaps', () => {
  it('treats background Ask as Ask even when assignment is Auto', () => {
    expect(combinePermissionModes('ask', 'auto')).toBe('ask');
    expect(combinePermissionModes('auto', 'ask')).toBe('ask');
    expect(combinePermissionModes('auto', 'auto')).toBe('auto');
    expect(combinePermissionModes('off', 'auto')).toBe('off');
    expect(planUnassignedAction({ paused: false, mode: combinePermissionModes('ask', 'auto'), cleanerId: 9, alreadyAssigned: false })).toBe('ask');
  });

  it('blocks agent assignment when the cleaner overlaps or is on leave', () => {
    expect(
      agentAssignmentBlock([{ type: 'overlap', severity: 'warning', message: 'Overlaps with task "Kitchen"' }])?.type
    ).toBe('overlap');
    expect(
      agentAssignmentBlock([{ type: 'on_leave', severity: 'warning', message: 'Cleaner has approved leave request for this date' }])?.type
    ).toBe('on_leave');
    expect(agentAssignmentBlock([{ type: 'skill_mismatch', severity: 'warning', message: 'Missing skill' }])).toBeNull();
  });

  it('stops retrying a notice after the retry limit even when the next retry time is empty', () => {
    const now = new Date('2026-12-24T12:00:00.000Z');
    expect(shouldRetryNotice('failed', 4)).toBe(false);
    expect(noticeRetryDue({ status: 'failed', attempts: 4, nextRetryAt: null }, now)).toBe(false);
    expect(noticeRetryDue({ status: 'failed', attempts: 3, nextRetryAt: null }, now)).toBe(false);
    expect(noticeRetryDue({ status: 'partial', attempts: 2, nextRetryAt: new Date('2026-12-24T11:00:00.000Z') }, now)).toBe(true);
    expect(noticeRetryDue({ status: 'pending', attempts: 0, nextRetryAt: null }, now)).toBe(true);
  });

  it('returns the fallback when a Redis heartbeat lookup does not finish', async () => {
    const hung = new Promise<boolean>(() => undefined);
    await expect(withDeadline(hung, 20, false)).resolves.toBe(false);
    await expect(withDeadline(Promise.resolve(true), 50, false)).resolves.toBe(true);
  });

  it('verifies the real result after approval and closes a past job through in progress', () => {
    expect(nextVerifyKindAfterApproval('missing_photos', 'approval')).toBe('missing_photos');
    expect(nextVerifyKindAfterApproval('overdue_invoice', 'approval')).toBe('invoice');
    expect(nextVerifyKindAfterApproval('unassigned_soon', 'approval')).toBe('assignment');
    expect(verifyKindForWork('late_clock_in')).toBe('late_clock_in');
    expect(canTransition('planning', 'completed')).toBe(false);
    expect(canTransition('planning', 'in_progress')).toBe(true);
    expect(canTransition('in_progress', 'completed')).toBe(true);
  });

  it('does not resume assignment work the owner stopped or cancelled', () => {
    expect(isOwnerStopped({ reason: 'owner_stopped' })).toBe(true);
    expect(isOwnerStopped(null)).toBe(false);
  });
});

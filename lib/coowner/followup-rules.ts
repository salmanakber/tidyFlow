export type VerifyInput = {
  kind: string;
  task?: {
    assignedUserId: number | null;
    startedAt: Date | null;
    assignmentStartedAt?: Date | null;
    photoCount: number;
    status: string;
  } | null;
  invoiceStatus?: string | null;
  complaintOpen?: boolean | null;
  staffingResolved?: boolean | null;
  approvalStatus?: string | null;
  expectedCleanerId?: number | null;
};

const DONE = new Set(['COMPLETED', 'APPROVED', 'ARCHIVED']);

export function verifyOutcome(input: VerifyInput): { resolved: boolean; detail: string } {
  if (input.kind === 'assignment') {
    const assigned = Boolean(input.task?.assignedUserId);
    const matches = !input.expectedCleanerId || input.task?.assignedUserId === input.expectedCleanerId;
    return {
      resolved: assigned && matches,
      detail: assigned && matches ? 'Job is still assigned to the chosen cleaner.' : 'Job is not assigned as planned.',
    };
  }
  if (input.kind === 'missing_photos') {
    const photos = (input.task?.photoCount || 0) > 0;
    return { resolved: photos, detail: photos ? 'Completion photos are now attached.' : 'Photos are still missing.' };
  }
  if (input.kind === 'late_clock_in') {
    const started = Boolean(input.task?.startedAt || input.task?.assignmentStartedAt) || DONE.has(input.task?.status || '');
    return { resolved: started, detail: started ? 'The cleaner has started the job.' : 'The cleaner still has not clocked in.' };
  }
  if (input.kind === 'overdue_job') {
    const done = DONE.has(input.task?.status || '');
    return { resolved: done, detail: done ? 'The job is finished.' : 'The job is still open past its expected finish.' };
  }
  if (input.kind === 'invoice') {
    const paid = String(input.invoiceStatus || '').toLowerCase() === 'paid';
    return { resolved: paid, detail: paid ? 'The invoice is paid.' : 'The invoice is still unpaid.' };
  }
  if (input.kind === 'complaint') {
    const resolved = input.complaintOpen === false;
    return { resolved, detail: resolved ? 'The complaint is closed.' : 'The complaint is still open.' };
  }
  if (input.kind === 'staffing') {
    const resolved = input.staffingResolved === true;
    return { resolved, detail: resolved ? 'Staffing pressure has eased.' : 'The staffing gap is still open.' };
  }
  if (input.kind === 'approval') {
    const decided = input.approvalStatus === 'approved' || input.approvalStatus === 'declined';
    return { resolved: decided, detail: decided ? `Owner ${input.approvalStatus} the request.` : 'The approval is still waiting.' };
  }
  if (input.kind === 'commitment') {
    return { resolved: false, detail: 'The meeting commitment is still waiting for a verified result.' };
  }
  return { resolved: false, detail: 'No verification rule matched.' };
}

export function nextVerifyKindAfterApproval(kind: string, current: string | null | undefined): string | null {
  if (current && current !== 'approval') return current;
  return verifyKindForWork(kind) || current || null;
}

export function verifyKindForWork(kind: string): string | null {
  if (kind === 'unassigned_soon') return 'assignment';
  if (kind === 'missing_photos' || kind === 'followup_photos') return 'missing_photos';
  if (kind === 'late_clock_in') return 'late_clock_in';
  if (kind === 'overdue_job') return 'overdue_job';
  if (kind === 'overdue_invoice') return 'invoice';
  if (kind === 'new_complaint') return 'complaint';
  if (kind === 'staffing_gap') return 'staffing';
  if (kind === 'meeting_commitment') return 'commitment';
  return null;
}

export function canRetryFollowup(attempts: number): boolean {
  return attempts < 2;
}

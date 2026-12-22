export const TASK_STATUSES = [
  'DRAFT',
  'PLANNED',
  'ASSIGNED',
  'IN_PROGRESS',
  'SUBMITTED',
  'QA_REVIEW',
  'APPROVED',
  'REJECTED',
  'ARCHIVED',
  'COMPLETED',
  'RESERVED',
  'AWAITING',
] as const;

export type TaskStatusValue = (typeof TASK_STATUSES)[number];

const OPEN_JOB_STATUSES: TaskStatusValue[] = [
  'DRAFT',
  'PLANNED',
  'ASSIGNED',
  'IN_PROGRESS',
  'SUBMITTED',
  'QA_REVIEW',
  'RESERVED',
  'AWAITING',
  'REJECTED',
];

const DONE_JOB_STATUSES: TaskStatusValue[] = ['COMPLETED', 'APPROVED', 'ARCHIVED'];

const ALIASES: Record<string, TaskStatusValue | 'open' | 'done'> = {
  pending: 'open',
  open: 'open',
  outstanding: 'open',
  incomplete: 'open',
  unfinished: 'open',
  todo: 'open',
  upcoming: 'open',
  active: 'open',
  done: 'done',
  complete: 'done',
  completed: 'COMPLETED',
  finished: 'done',
  closed: 'done',
  planned: 'PLANNED',
  assigned: 'ASSIGNED',
  'in progress': 'IN_PROGRESS',
  in_progress: 'IN_PROGRESS',
  inprogress: 'IN_PROGRESS',
  started: 'IN_PROGRESS',
  submitted: 'SUBMITTED',
  draft: 'DRAFT',
  awaiting: 'AWAITING',
  reserved: 'RESERVED',
  rejected: 'REJECTED',
  archived: 'ARCHIVED',
  approved: 'APPROVED',
  qa: 'QA_REVIEW',
  qa_review: 'QA_REVIEW',
};

export type TaskStatusFilter =
  | { kind: 'one'; status: TaskStatusValue }
  | { kind: 'in'; statuses: TaskStatusValue[] }
  | { kind: 'none' };

export function resolveTaskStatusFilter(raw?: string | null): TaskStatusFilter {
  const value = String(raw || '').trim();
  if (!value) return { kind: 'none' };
  const upper = value.toUpperCase().replace(/[\s-]+/g, '_');
  if ((TASK_STATUSES as readonly string[]).includes(upper)) {
    return { kind: 'one', status: upper as TaskStatusValue };
  }
  const alias = ALIASES[value.toLowerCase().replace(/[\s-]+/g, '_')] || ALIASES[value.toLowerCase()];
  if (alias === 'open') return { kind: 'in', statuses: OPEN_JOB_STATUSES };
  if (alias === 'done') return { kind: 'in', statuses: DONE_JOB_STATUSES };
  if (alias) return { kind: 'one', status: alias };
  return { kind: 'none' };
}

export function resolveTaskStatusWrite(raw?: string | null): TaskStatusValue | null {
  const filter = resolveTaskStatusFilter(raw);
  if (filter.kind === 'one') return filter.status;
  if (filter.kind === 'in' && String(raw || '').trim().toLowerCase() === 'pending') return 'PLANNED';
  if (filter.kind === 'in' && ['done', 'complete', 'finished', 'closed'].includes(String(raw || '').trim().toLowerCase())) {
    return 'COMPLETED';
  }
  return null;
}

export function taskMatchesStatusFilter(status: string, raw?: string | null): boolean {
  const filter = resolveTaskStatusFilter(raw);
  if (filter.kind === 'none') return true;
  if (filter.kind === 'one') return status === filter.status;
  return filter.statuses.includes(status as TaskStatusValue);
}

export function ownerSafeToolError(message: string): string {
  const text = String(message || '');
  if (/Invalid `prisma\.|Expected TaskStatus|Invalid value for argument `status`/i.test(text)) {
    return 'Could not read those jobs just now.';
  }
  if (/Invalid `prisma\./i.test(text)) {
    return 'That action could not be completed just now.';
  }
  return text || 'Tool failed';
}

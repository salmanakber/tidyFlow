export const WORK_STATUSES = [
  'pending',
  'planning',
  'in_progress',
  'waiting_approval',
  'waiting_collab',
  'completed',
  'failed',
  'cancelled',
] as const;

export type WorkStatus = (typeof WORK_STATUSES)[number];

const OPEN = new Set(['pending', 'planning', 'in_progress', 'waiting_approval', 'waiting_collab']);

export function isOpenWorkStatus(status: string): boolean {
  return OPEN.has(status);
}

export function isAutonomyPaused(evidence: unknown): boolean {
  return Boolean(evidence && typeof evidence === 'object' && (evidence as { reason?: string }).reason === 'autonomy_paused');
}

export function isOwnerStopped(evidence: unknown): boolean {
  return Boolean(evidence && typeof evidence === 'object' && (evidence as { reason?: string }).reason === 'owner_stopped');
}

export function canTransition(from: string, to: string): boolean {
  if (from === to) return true;
  if (from === 'completed' || from === 'cancelled') return false;
  if (to === 'cancelled') return true;
  if (from === 'failed' && (to === 'pending' || to === 'planning' || to === 'completed')) return true;
  if (from === 'waiting_approval' && to === 'completed') return true;
  const allowed: Record<string, string[]> = {
    pending: ['planning', 'in_progress', 'waiting_collab', 'failed', 'cancelled'],
    planning: ['in_progress', 'waiting_approval', 'waiting_collab', 'failed', 'cancelled', 'pending'],
    in_progress: ['waiting_approval', 'waiting_collab', 'completed', 'failed', 'cancelled', 'pending'],
    waiting_approval: ['in_progress', 'completed', 'failed', 'cancelled', 'pending'],
    waiting_collab: ['pending', 'planning', 'in_progress', 'failed', 'cancelled'],
    failed: ['pending', 'planning', 'cancelled'],
  };
  return (allowed[from] || []).includes(to);
}

export function outcomeLabel(input: {
  status: string;
  actionStatus?: string | null;
  verified?: boolean | null;
}): 'completed_action' | 'recommendation' | 'attempted' | 'unresolved' {
  if (input.status === 'completed' && input.verified !== false) return 'completed_action';
  if (input.actionStatus === 'awaiting_approval' || input.status === 'waiting_approval') return 'recommendation';
  if (input.actionStatus === 'executed' && input.verified === false) return 'attempted';
  if (input.actionStatus === 'executed' && input.status !== 'completed') return 'attempted';
  return 'unresolved';
}

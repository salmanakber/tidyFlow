import { companyLocalClock } from './time';

export type AssignmentPlan = 'skip' | 'assign' | 'ask' | 'alert' | 'paused';

export function isBackgroundReason(reason: string | null | undefined): boolean {
  return String(reason || '').startsWith('Background');
}

/** Today and future jobs only. Past-dated, undated, and older jobs stay for a person. */
export function jobEligibleForAutoAssign(
  scheduledDate: Date | string | null | undefined,
  timezone: string,
  now = new Date()
): boolean {
  if (!scheduledDate) return false;
  const when = scheduledDate instanceof Date ? scheduledDate : new Date(scheduledDate);
  if (Number.isNaN(when.getTime())) return false;
  const jobDay = companyLocalClock(timezone, when).dateKey;
  const today = companyLocalClock(timezone, now).dateKey;
  return jobDay >= today;
}

export function combinePermissionModes(...modes: Array<string | null | undefined>): 'off' | 'ask' | 'auto' {
  const values = modes.map((mode) => String(mode || 'off'));
  if (values.some((mode) => mode !== 'auto' && mode !== 'ask')) return 'off';
  if (values.some((mode) => mode === 'ask')) return 'ask';
  return 'auto';
}

export function planUnassignedAction(input: {
  paused: boolean;
  mode: string | null | undefined;
  cleanerId: number | null;
  alreadyAssigned: boolean;
}): AssignmentPlan {
  if (input.alreadyAssigned) return 'skip';
  if (input.paused) return 'paused';
  const mode = String(input.mode || 'off');
  if (mode !== 'auto' && mode !== 'ask') return 'alert';
  if (!input.cleanerId) return 'alert';
  return mode === 'auto' ? 'assign' : 'ask';
}

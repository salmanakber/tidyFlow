export type AssignmentPlan = 'skip' | 'assign' | 'ask' | 'alert' | 'paused';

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

export function normalizeDependsOn(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((item) => Number(item)).filter((id) => Number.isInteger(id) && id > 0))];
}

export function hasCircularDepends(
  workId: number,
  dependsOn: number[],
  graph: Map<number, number[]>
): boolean {
  const seen = new Set<number>();
  const stack = [...dependsOn];
  while (stack.length) {
    const current = stack.pop() as number;
    if (current === workId) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    stack.push(...(graph.get(current) || []));
  }
  return false;
}

export function displayWorkStatus(input: {
  status: string;
  evidence?: unknown;
  paused?: boolean;
}): string {
  if (input.paused && !['completed', 'cancelled', 'failed'].includes(input.status)) return 'Paused';
  if (input.status === 'planning') return 'Planning';
  if (input.status === 'in_progress') return 'Running';
  if (input.status === 'waiting_approval') return 'Waiting for Approval';
  if (input.status === 'waiting_collab') return 'Waiting for Another Agent';
  if (input.status === 'completed') return 'Completed';
  if (input.status === 'failed') return 'Needs Human Attention';
  if (input.status === 'pending') return 'Running';
  return input.status.replace(/_/g, ' ');
}

export const MAX_COLLAB_HOPS = 2;
export const MAX_OPEN_COLLABS_PER_COMPANY = 12;

export type CollabEdge = {
  fromAgentId: number;
  toAgentId: number;
  correlationId: string;
  status: string;
};

export function canOpenCollab(input: {
  fromAgentId: number;
  toAgentId: number;
  hop: number;
  open: CollabEdge[];
  correlationId: string;
}): { ok: boolean; reason?: string } {
  if (input.fromAgentId === input.toAgentId) {
    return { ok: false, reason: 'An agent cannot delegate work to itself' };
  }
  if (input.hop > MAX_COLLAB_HOPS) {
    return { ok: false, reason: 'Collaboration hop limit reached' };
  }
  const openForCompany = input.open.filter((row) => row.status === 'pending');
  if (openForCompany.length >= MAX_OPEN_COLLABS_PER_COMPANY) {
    return { ok: false, reason: 'Too many open collaboration requests' };
  }
  const chain = openForCompany.filter((row) => row.correlationId === input.correlationId);
  if (chain.some((row) => row.toAgentId === input.fromAgentId && row.fromAgentId === input.toAgentId)) {
    return { ok: false, reason: 'Circular collaboration is blocked' };
  }
  if (chain.some((row) => row.fromAgentId === input.fromAgentId && row.toAgentId === input.toAgentId)) {
    return { ok: false, reason: 'That request is already open' };
  }
  return { ok: true };
}

export function collabTargetRole(kind: string, fromRole: string): string | null {
  if (kind === 'staffing' && fromRole !== 'hr') return 'hr';
  if (kind === 'complaint_ops' && fromRole !== 'operations') return 'operations';
  if (kind === 'invoice_dispute' && fromRole === 'finance') return 'customer_care';
  if (kind === 'assignment_advice' && fromRole !== 'dispatcher') return 'dispatcher';
  if (kind === 'insight_rollup') return 'insights';
  return null;
}

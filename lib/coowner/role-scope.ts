import { consultRoleFor } from './route-turn';
import { getRoleTemplate, hasAssignedRole, toolAllowedForRole } from './roles';

export type RoleTeammate = {
  id?: number;
  name: string;
  role: string;
  status?: string;
};

const ROLE_DATA: Record<string, string[]> = {
  dispatcher: ['jobs', 'cleaners', 'properties', 'issues', 'overview'],
  operations: ['jobs', 'cleaners', 'clients', 'bookings', 'properties', 'issues', 'supplies', 'overview'],
  insights: ['jobs', 'cleaners', 'clients', 'bookings', 'properties', 'issues', 'revenue', 'overview'],
  finance: ['jobs', 'clients', 'bookings', 'issues', 'revenue', 'invoices', 'overview'],
  customer_care: ['jobs', 'clients', 'bookings', 'properties', 'issues', 'overview'],
  hr: ['cleaners', 'jobs', 'overview'],
  custom: ['jobs', 'cleaners', 'clients', 'bookings', 'properties', 'issues', 'supplies', 'revenue', 'invoices', 'overview'],
};

export function roleDataKeys(role: string): string[] {
  if (!hasAssignedRole(role)) return [];
  return ROLE_DATA[role] || [];
}

export function roleAllowsData(role: string, key: string): boolean {
  return roleDataKeys(role).includes(key);
}

export function filterFactsForRole(role: string, facts: Record<string, unknown> | null | undefined): Record<string, unknown> {
  if (!facts || !hasAssignedRole(role)) return {};
  const next: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(facts)) {
    if (roleAllowsData(role, key) || key === 'date' || key === 'asOf') next[key] = value;
  }
  return next;
}

export function agentMayUseTool(role: string, toolName: string): boolean {
  return toolAllowedForRole(role, toolName);
}

const ROLE_HANDOFF_FALLBACK: Record<string, string[]> = {
  operations: ['dispatcher', 'insights', 'custom'],
  dispatcher: ['operations', 'custom'],
  insights: ['operations', 'dispatcher', 'custom'],
  finance: ['custom'],
  customer_care: ['custom'],
  hr: ['custom'],
};

function teammateWithRole(role: string, teammates: RoleTeammate[]): RoleTeammate | null {
  return (
    teammates.find((row) => row.role === role && row.status !== 'paused' && row.status !== 'archived') ||
    teammates.find((row) => row.role === role) ||
    null
  );
}

export function handlerForRole(
  role: string,
  teammates: RoleTeammate[]
): RoleTeammate | null {
  const exact = teammateWithRole(role, teammates);
  if (exact) return exact;
  for (const fallback of ROLE_HANDOFF_FALLBACK[role] || []) {
    const match = teammateWithRole(fallback, teammates);
    if (match) return match;
  }
  return null;
}

export function outOfRoleReply(input: {
  agentName: string;
  agentRole: string;
  requestedRole?: string | null;
  teammates: RoleTeammate[];
}): string {
  const requested = String(input.requestedRole || '').trim();
  const handler = requested ? handlerForRole(requested, input.teammates) : null;
  const roleLabel = requested ? getRoleTemplate(requested).label : '';
  if (handler?.name) {
    return `Ask ${handler.name}. ${handler.name} handles ${roleLabel || 'that'}.`;
  }
  if (roleLabel) {
    return `Ask the ${roleLabel} agent. They handle that.`;
  }
  return `Ask the teammate who handles that.`;
}

export function teammateForRequestedRole(
  requestedRole: string | null | undefined,
  teammates: RoleTeammate[]
): RoleTeammate | null {
  const requested = String(requestedRole || '').trim();
  if (!requested) return null;
  return handlerForRole(requested, teammates);
}

export function requestOutsideAssignedRole(input: {
  agent: { id?: number; name: string; role: string };
  text: string;
  teammates: RoleTeammate[];
}): { outside: boolean; requestedRole: string | null } {
  if (!hasAssignedRole(input.agent.role)) {
    return { outside: true, requestedRole: consultRoleFor({ id: input.agent.id || 0, name: input.agent.name, role: input.agent.role, status: 'active' }, input.text) };
  }
  if (input.agent.role === 'custom') return { outside: false, requestedRole: null };
  const requestedRole = consultRoleFor(
    { id: input.agent.id || 0, name: input.agent.name, role: input.agent.role, status: 'active' },
    input.text
  );
  if (!requestedRole || requestedRole === input.agent.role) return { outside: false, requestedRole: null };
  const handler = teammateForRequestedRole(requestedRole, input.teammates);
  if (handler && (handler.id === input.agent.id || handler.role === input.agent.role || handler.name === input.agent.name)) {
    return { outside: false, requestedRole: null };
  }
  return { outside: true, requestedRole };
}

export function noRoleReply(): string {
  return 'This agent has no assigned role, so I cannot take actions or share company data.';
}

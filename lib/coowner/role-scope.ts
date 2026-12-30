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

export function handlerForRole(
  role: string,
  teammates: RoleTeammate[]
): RoleTeammate | null {
  return (
    teammates.find((row) => row.role === role && row.status !== 'paused' && row.status !== 'archived') ||
    teammates.find((row) => row.role === role) ||
    null
  );
}

export function outOfRoleReply(input: {
  agentName: string;
  agentRole: string;
  requestedRole?: string | null;
  teammates: RoleTeammate[];
}): string {
  const requested = String(input.requestedRole || '').trim();
  const handler = requested ? handlerForRole(requested, input.teammates) : null;
  const handlerLabel = handler ? `${handler.name}` : requested ? getRoleTemplate(requested).label : '';
  if (handlerLabel) {
    return `That is not my role. ${handlerLabel} handles that.`;
  }
  return `That is not my role.`;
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
  return { outside: true, requestedRole };
}

export function noRoleReply(): string {
  return 'This agent has no assigned role, so I cannot take actions or share company data.';
}

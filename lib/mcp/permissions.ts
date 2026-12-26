import type { CoownerPermissionRecord, PermissionMode } from '@/lib/coowner/types';

export const MCP_READ_CAPABILITIES = [
  'jobs.read',
  'cleaners.read',
  'clients.read',
  'bookings.read',
  'reports.read',
  'issues.read',
  'supplies.read',
] as const;

export const MCP_WRITE_CAPABILITIES = [
  'scheduling.assign',
  'tasks.write',
  'messaging.cleaners',
  'supplies.write',
  'jobs.write',
  'clients.write',
  'bookings.write',
  'issues.write',
  'properties.write',
  'invoicing.draft',
  'invoicing.send',
] as const;

export type McpPermissionMap = Record<string, PermissionMode>;

export function defaultMcpPermissions(): McpPermissionMap {
  const next: McpPermissionMap = {};
  for (const capability of MCP_READ_CAPABILITIES) next[capability] = 'auto';
  for (const capability of MCP_WRITE_CAPABILITIES) next[capability] = 'ask';
  return next;
}

export function normalizeMcpPermissions(input?: Record<string, unknown> | null): McpPermissionMap {
  const defaults = defaultMcpPermissions();
  const next = { ...defaults };
  if (!input) return next;
  for (const capability of Object.keys(defaults)) {
    const mode = String(input[capability] || defaults[capability]);
    if (mode === 'off' || mode === 'ask' || mode === 'auto') {
      next[capability] = mode;
    }
  }
  if (next['invoicing.send'] === 'auto') next['invoicing.send'] = 'ask';
  return next;
}

export function permissionsForMcpAgent(map: McpPermissionMap): CoownerPermissionRecord[] {
  return Object.entries(normalizeMcpPermissions(map)).map(([capability, mode]) => ({
    capability,
    mode,
  }));
}

export function mcpWriteCapabilitiesAreAskByDefault(map: McpPermissionMap = defaultMcpPermissions()): boolean {
  return MCP_WRITE_CAPABILITIES.every((capability) => map[capability] !== 'auto');
}

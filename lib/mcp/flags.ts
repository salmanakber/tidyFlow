export function isMcpEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = String(env.MCP_ENABLED || '')
    .trim()
    .toLowerCase();
  if (!raw) return true;
  return raw === 'true' || raw === '1' || raw === 'yes' || raw === 'on';
}

/** Writes follow Team permissions. Set MCP_WRITES_ENABLED=false to pause every Claude and ChatGPT change. */
export function mcpWritesEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = String(env.MCP_WRITES_ENABLED || '')
    .trim()
    .toLowerCase();
  if (raw === 'false' || raw === '0' || raw === 'no' || raw === 'off') return false;
  return true;
}

export const MCP_ACCESS_ROLES = ['OWNER', 'COMPANY_ADMIN', 'MANAGER'] as const;

export function canUseMcp(role: unknown): boolean {
  return MCP_ACCESS_ROLES.includes(
    String(role || '')
      .toUpperCase()
      .trim() as (typeof MCP_ACCESS_ROLES)[number]
  );
}

export function planAllowsMcp(tier: string | null | undefined): boolean {
  const plan = String(tier || '')
    .toUpperCase()
    .trim();
  return plan === 'STANDARD' || plan === 'PREMIUM';
}

export { MCP_CONNECTOR_AGENT_NAME as MCP_AGENT_NAME } from '@/lib/coowner/mcp-agent';
export const MCP_SCOPES = ['mcp:read', 'mcp:write', 'mcp:invoice'] as const;
export type McpScope = (typeof MCP_SCOPES)[number];

export function mcpRateLimitPerHour(env: NodeJS.ProcessEnv = process.env): number {
  const value = Number(env.MCP_RATE_LIMIT_PER_HOUR || 120);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 120;
}

export function mcpSmsLimitPerHour(env: NodeJS.ProcessEnv = process.env): number {
  const value = Number(env.MCP_SMS_LIMIT_PER_HOUR || 10);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 10;
}

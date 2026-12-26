export function isMcpEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = String(env.MCP_ENABLED || '')
    .trim()
    .toLowerCase();
  if (!raw) return true;
  return raw === 'true' || raw === '1' || raw === 'yes' || raw === 'on';
}

/** Production writes stay off unless MCP_WRITES_ENABLED is explicitly on. */
export function mcpWritesEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = String(env.MCP_WRITES_ENABLED || '')
    .trim()
    .toLowerCase();
  if (raw === 'true' || raw === '1' || raw === 'yes' || raw === 'on') return true;
  if (raw === 'false' || raw === '0' || raw === 'no' || raw === 'off') return false;
  return String(env.NODE_ENV || '').toLowerCase() !== 'production';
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

export const MCP_AGENT_NAME = 'TidyFlow MCP';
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

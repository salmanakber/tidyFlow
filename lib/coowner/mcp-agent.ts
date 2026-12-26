export const MCP_CONNECTOR_AGENT_NAME = 'TidyFlow MCP';

export function isMcpConnectorAgent(agent?: { name?: string | null; connector?: boolean } | null): boolean {
  if (!agent) return false;
  if (agent.connector) return true;
  return String(agent.name || '').trim() === MCP_CONNECTOR_AGENT_NAME;
}

export const excludeMcpConnectorAgentWhere = {
  name: { not: MCP_CONNECTOR_AGENT_NAME },
};

export function mcpConnectorDisplayName(): string {
  return 'Claude & ChatGPT';
}

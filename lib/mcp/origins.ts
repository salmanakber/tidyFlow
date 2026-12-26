import { getApiOrigin, getAppOrigin } from '@/lib/domains';

export function mcpIssuer(): string {
  return getApiOrigin();
}

export function mcpResourceUrl(): string {
  return `${getApiOrigin()}/mcp`;
}

/** Public HTTPS URL Claude and ChatGPT must call. Local LAN URLs cannot be used as plugins. */
export function mcpPluginUrl(): string {
  const configured = String(process.env.MCP_PUBLIC_URL || '')
    .trim()
    .replace(/\/$/, '');
  if (configured) {
    return configured.endsWith('/mcp') ? configured : `${configured}/mcp`;
  }
  return 'https://api.tidyflowapp.com/mcp';
}

export function mcpConsentUrl(query: string): string {
  return `${getAppOrigin()}/oauth/consent${query ? `?${query}` : ''}`;
}

export function mcpCorsHeaders(): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
    'Access-Control-Allow-Headers':
      'Authorization, Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID',
    'Access-Control-Expose-Headers': 'Mcp-Session-Id, WWW-Authenticate',
  };
}

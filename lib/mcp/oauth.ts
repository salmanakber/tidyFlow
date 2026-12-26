import { MCP_SCOPES } from './flags';
import { hashSecret, pkceChallengeS256, randomToken } from './crypto';
import { mcpIssuer, mcpResourceUrl } from './origins';
import { getMcpStore, type McpClientRecord } from './store';

const ACCESS_TTL_MS = 60 * 60 * 1000;
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const CODE_TTL_MS = 5 * 60 * 1000;

export function authorizationServerMetadata() {
  const issuer = mcpIssuer();
  return {
    issuer,
    authorization_endpoint: `${issuer}/oauth/authorize`,
    token_endpoint: `${issuer}/oauth/token`,
    registration_endpoint: `${issuer}/oauth/register`,
    revocation_endpoint: `${issuer}/oauth/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: [...MCP_SCOPES],
    client_id_metadata_document_supported: true,
  };
}

export function protectedResourceMetadata() {
  return {
    resource: mcpResourceUrl(),
    authorization_servers: [mcpIssuer()],
    bearer_methods_supported: ['header'],
    scopes_supported: [...MCP_SCOPES],
  };
}

export function parseScopes(raw: unknown): string[] {
  const values = String(raw || MCP_SCOPES.join(' '))
    .split(/[,\s]+/)
    .map((item) => item.trim())
    .filter(Boolean);
  const allowed = values.filter((scope) => (MCP_SCOPES as readonly string[]).includes(scope));
  return allowed.length ? allowed : ['mcp:read'];
}

function isAllowedRedirect(uri: string): boolean {
  try {
    const url = new URL(uri);
    if (url.protocol === 'https:') return true;
    return url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
  } catch {
    return false;
  }
}

export async function registerClient(input: {
  client_name?: string;
  redirect_uris?: string[];
  token_endpoint_auth_method?: string;
}): Promise<McpClientRecord> {
  const redirectUris = (input.redirect_uris || []).filter(isAllowedRedirect);
  if (!redirectUris.length) throw new Error('At least one https or localhost redirect URI is required');
  const client: McpClientRecord = {
    clientId: `mcp_${randomToken(16)}`,
    clientName: input.client_name || 'MCP client',
    redirectUris,
    tokenEndpointAuthMethod: input.token_endpoint_auth_method || 'none',
    createdAt: new Date().toISOString(),
  };
  await getMcpStore().saveClient(client);
  return client;
}

async function clientFromCimd(clientId: string): Promise<McpClientRecord | null> {
  if (!/^https:\/\//i.test(clientId)) return null;
  try {
    const response = await fetch(clientId, { headers: { Accept: 'application/json' } });
    if (!response.ok) return null;
    const body = (await response.json()) as { redirect_uris?: string[]; client_name?: string };
    const redirectUris = (body.redirect_uris || []).filter(isAllowedRedirect);
    if (!redirectUris.length) return null;
    const client: McpClientRecord = {
      clientId,
      clientName: body.client_name || 'MCP client',
      redirectUris,
      tokenEndpointAuthMethod: 'none',
      createdAt: new Date().toISOString(),
    };
    await getMcpStore().saveClient(client);
    return client;
  } catch {
    return null;
  }
}

export async function resolveClient(clientId: string): Promise<McpClientRecord | null> {
  const existing = await getMcpStore().getClient(clientId);
  if (existing) return existing;
  return clientFromCimd(clientId);
}

export async function beginAuthorization(input: {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  scopes: string[];
  state?: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  if (input.codeChallengeMethod !== 'S256' || !input.codeChallenge) {
    return { ok: false, error: 'PKCE S256 is required' };
  }
  const client = await resolveClient(input.clientId);
  if (!client) return { ok: false, error: 'Unknown client' };
  if (!client.redirectUris.includes(input.redirectUri)) {
    return { ok: false, error: 'redirect_uri is not registered' };
  }
  return { ok: true };
}

export async function issueAuthorizationCode(input: {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  scopes: string[];
  userId: number;
  companyId: number;
}): Promise<string> {
  const code = randomToken(24);
  await getMcpStore().saveCode(hashSecret(code), {
    clientId: input.clientId,
    userId: input.userId,
    companyId: input.companyId,
    redirectUri: input.redirectUri,
    scopes: input.scopes,
    codeChallenge: input.codeChallenge,
    expiresAt: Date.now() + CODE_TTL_MS,
  });
  return code;
}

async function issueTokens(input: {
  clientId: string;
  userId: number;
  companyId: number;
  scopes: string[];
}) {
  const access = randomToken(32);
  const refresh = randomToken(32);
  const store = getMcpStore();
  const accessHash = hashSecret(access);
  const refreshHash = hashSecret(refresh);
  await store.saveToken(accessHash, {
    kind: 'access',
    clientId: input.clientId,
    userId: input.userId,
    companyId: input.companyId,
    scopes: input.scopes,
    expiresAt: Date.now() + ACCESS_TTL_MS,
    revoked: false,
  });
  await store.saveToken(refreshHash, {
    kind: 'refresh',
    clientId: input.clientId,
    userId: input.userId,
    companyId: input.companyId,
    scopes: input.scopes,
    expiresAt: Date.now() + REFRESH_TTL_MS,
    revoked: false,
  });
  const config = await store.getCompanyConfig(input.companyId);
  config.connected = true;
  config.tokenHashes = [...new Set([...(config.tokenHashes || []), accessHash, refreshHash])].slice(-40);
  await store.saveCompanyConfig(input.companyId, config);
  return {
    access_token: access,
    refresh_token: refresh,
    token_type: 'Bearer',
    expires_in: Math.floor(ACCESS_TTL_MS / 1000),
    scope: input.scopes.join(' '),
  };
}

export async function exchangeAuthorizationCode(input: {
  code: string;
  clientId: string;
  redirectUri: string;
  codeVerifier: string;
}) {
  const store = getMcpStore();
  const record = await store.takeCode(hashSecret(input.code));
  if (!record || record.expiresAt < Date.now()) throw new Error('Invalid authorization code');
  if (record.clientId !== input.clientId || record.redirectUri !== input.redirectUri) {
    throw new Error('Authorization code does not match this client');
  }
  if (pkceChallengeS256(input.codeVerifier) !== record.codeChallenge) {
    throw new Error('PKCE verification failed');
  }
  return issueTokens(record);
}

export async function refreshAccessToken(input: { refreshToken: string; clientId: string }) {
  const store = getMcpStore();
  const hash = hashSecret(input.refreshToken);
  const record = await store.getToken(hash);
  if (!record || record.kind !== 'refresh' || record.revoked || record.expiresAt < Date.now()) {
    throw new Error('Invalid refresh token');
  }
  if (record.clientId !== input.clientId) throw new Error('Refresh token does not match this client');
  await store.revokeToken(hash);
  return issueTokens(record);
}

export async function revokePresentedToken(token: string) {
  await getMcpStore().revokeToken(hashSecret(token));
}

export async function revokeCompanyTokens(companyId: number) {
  const store = getMcpStore();
  const config = await store.getCompanyConfig(companyId);
  for (const hash of config.tokenHashes || []) {
    await store.revokeToken(hash);
  }
  config.connected = false;
  config.tokenHashes = [];
  await store.saveCompanyConfig(companyId, config);
}

export async function resolveAccessToken(token: string) {
  const record = await getMcpStore().getToken(hashSecret(token));
  if (!record || record.kind !== 'access' || record.revoked || record.expiresAt < Date.now()) {
    return null;
  }
  return record;
}

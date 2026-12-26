import prisma from '@/lib/prisma';
import { defaultMcpPermissions, normalizeMcpPermissions, type McpPermissionMap } from './permissions';

export type McpCompanyConfig = {
  agentId: number | null;
  connected: boolean;
  permissions: McpPermissionMap;
  recentActions: McpActivity[];
  tokenHashes: string[];
};

export type McpActivity = {
  at: string;
  userId: number;
  tool: string;
  status: string;
  summary: string;
};

export type McpClientRecord = {
  clientId: string;
  clientName?: string;
  redirectUris: string[];
  tokenEndpointAuthMethod: string;
  createdAt: string;
};

export type McpCodeRecord = {
  clientId: string;
  userId: number;
  companyId: number;
  redirectUri: string;
  scopes: string[];
  codeChallenge: string;
  expiresAt: number;
};

export type McpTokenRecord = {
  kind: 'access' | 'refresh';
  clientId: string;
  userId: number;
  companyId: number;
  scopes: string[];
  expiresAt: number;
  revoked: boolean;
};

export type McpStore = {
  getCompanyConfig(companyId: number): Promise<McpCompanyConfig>;
  saveCompanyConfig(companyId: number, config: McpCompanyConfig): Promise<void>;
  getClient(clientId: string): Promise<McpClientRecord | null>;
  saveClient(client: McpClientRecord): Promise<void>;
  saveCode(hash: string, code: McpCodeRecord): Promise<void>;
  takeCode(hash: string): Promise<McpCodeRecord | null>;
  saveToken(hash: string, token: McpTokenRecord): Promise<void>;
  getToken(hash: string): Promise<McpTokenRecord | null>;
  revokeToken(hash: string): Promise<void>;
};

const emptyConfig = (): McpCompanyConfig => ({
  agentId: null,
  connected: false,
  permissions: defaultMcpPermissions(),
  recentActions: [],
  tokenHashes: [],
});

export function createMemoryMcpStore(): McpStore & {
  companies: Map<number, McpCompanyConfig>;
} {
  const companies = new Map<number, McpCompanyConfig>();
  const clients = new Map<string, McpClientRecord>();
  const codes = new Map<string, McpCodeRecord>();
  const tokens = new Map<string, McpTokenRecord>();
  return {
    companies,
    async getCompanyConfig(companyId) {
      return companies.get(companyId) || emptyConfig();
    },
    async saveCompanyConfig(companyId, config) {
      companies.set(companyId, {
        ...config,
        permissions: normalizeMcpPermissions(config.permissions),
        recentActions: (config.recentActions || []).slice(0, 50),
        tokenHashes: config.tokenHashes || [],
      });
    },
    async getClient(clientId) {
      return clients.get(clientId) || null;
    },
    async saveClient(client) {
      clients.set(client.clientId, client);
    },
    async saveCode(hash, code) {
      codes.set(hash, code);
    },
    async takeCode(hash) {
      const row = codes.get(hash) || null;
      if (row) codes.delete(hash);
      return row;
    },
    async saveToken(hash, token) {
      tokens.set(hash, token);
    },
    async getToken(hash) {
      return tokens.get(hash) || null;
    },
    async revokeToken(hash) {
      const row = tokens.get(hash);
      if (row) tokens.set(hash, { ...row, revoked: true });
    },
  };
}

async function readSetting(key: string): Promise<string | null> {
  const row = await prisma.systemSetting.findUnique({ where: { key }, select: { value: true } });
  return row?.value || null;
}

async function writeSetting(key: string, value: string, description: string) {
  await prisma.systemSetting.upsert({
    where: { key },
    create: { key, value, category: 'mcp', description },
    update: { value },
  });
}

function parseJson<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function createPrismaMcpStore(): McpStore {
  return {
    async getCompanyConfig(companyId) {
      const parsed = parseJson<McpCompanyConfig>(await readSetting(`mcp_company_${companyId}`));
      if (!parsed) return emptyConfig();
      return {
        agentId: parsed.agentId ?? null,
        connected: parsed.connected === true,
        permissions: normalizeMcpPermissions(parsed.permissions),
        recentActions: Array.isArray(parsed.recentActions) ? parsed.recentActions.slice(0, 50) : [],
        tokenHashes: Array.isArray(parsed.tokenHashes) ? parsed.tokenHashes : [],
      };
    },
    async saveCompanyConfig(companyId, config) {
      await writeSetting(
        `mcp_company_${companyId}`,
        JSON.stringify({
          ...config,
          permissions: normalizeMcpPermissions(config.permissions),
          recentActions: (config.recentActions || []).slice(0, 50),
          tokenHashes: config.tokenHashes || [],
        }),
        'TidyFlow MCP company config'
      );
    },
    async getClient(clientId) {
      return parseJson<McpClientRecord>(await readSetting(`mcp_client_${clientId}`));
    },
    async saveClient(client) {
      await writeSetting(`mcp_client_${client.clientId}`, JSON.stringify(client), 'TidyFlow MCP OAuth client');
    },
    async saveCode(hash, code) {
      await writeSetting(`mcp_code_${hash}`, JSON.stringify(code), 'TidyFlow MCP OAuth code');
    },
    async takeCode(hash) {
      const key = `mcp_code_${hash}`;
      const row = parseJson<McpCodeRecord>(await readSetting(key));
      if (row) await prisma.systemSetting.deleteMany({ where: { key } });
      return row;
    },
    async saveToken(hash, token) {
      await writeSetting(`mcp_token_${hash}`, JSON.stringify(token), 'TidyFlow MCP OAuth token');
    },
    async getToken(hash) {
      return parseJson<McpTokenRecord>(await readSetting(`mcp_token_${hash}`));
    },
    async revokeToken(hash) {
      const row = await this.getToken(hash);
      if (row) await this.saveToken(hash, { ...row, revoked: true });
    },
  };
}

let storeOverride: McpStore | null = null;
let prismaStore: McpStore | null = null;

export function setMcpStoreForTests(store: McpStore | null) {
  storeOverride = store;
}

export function getMcpStore(): McpStore {
  if (storeOverride) return storeOverride;
  if (!prismaStore) prismaStore = createPrismaMcpStore();
  return prismaStore;
}

export async function getMcpCompanyConfig(companyId: number): Promise<McpCompanyConfig> {
  return getMcpStore().getCompanyConfig(companyId);
}

export async function appendMcpActivity(companyId: number, activity: McpActivity) {
  const store = getMcpStore();
  const config = await store.getCompanyConfig(companyId);
  config.recentActions = [activity, ...(config.recentActions || [])].slice(0, 50);
  await store.saveCompanyConfig(companyId, config);
}

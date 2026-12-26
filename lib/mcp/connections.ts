import { getMcpStore, type McpClientRecord } from './store';
import { resolveClient } from './oauth';

export type McpAssistantConnections = {
  connected: boolean;
  claudeConnected: boolean;
  chatgptConnected: boolean;
};

function haystack(client: McpClientRecord | null, clientId: string) {
  return [clientId, client?.clientName, ...(client?.redirectUris || [])].filter(Boolean).join(' ').toLowerCase();
}

function assistantFromClient(client: McpClientRecord | null, clientId: string): 'claude' | 'chatgpt' | null {
  const text = haystack(client, clientId);
  if (/(claude\.ai|anthropic|claude)/.test(text)) return 'claude';
  if (/(chatgpt\.com|chat\.openai|openai\.com|chatgpt|openai)/.test(text)) return 'chatgpt';
  return null;
}

export async function getMcpAssistantConnections(companyId: number): Promise<McpAssistantConnections> {
  const store = getMcpStore();
  const config = await store.getCompanyConfig(companyId);
  let claudeConnected = false;
  let chatgptConnected = false;
  let live = false;

  for (const hash of config.tokenHashes || []) {
    const token = await store.getToken(hash);
    if (!token || token.revoked || token.expiresAt < Date.now()) continue;
    live = true;
    const client = (await store.getClient(token.clientId)) || (await resolveClient(token.clientId).catch(() => null));
    const assistant = assistantFromClient(client, token.clientId);
    if (assistant === 'claude') claudeConnected = true;
    if (assistant === 'chatgpt') chatgptConnected = true;
  }

  const connected = config.connected === true || live;
  if (connected && !claudeConnected && !chatgptConnected) {
    claudeConnected = true;
    chatgptConnected = true;
  }

  return { connected, claudeConnected, chatgptConnected };
}

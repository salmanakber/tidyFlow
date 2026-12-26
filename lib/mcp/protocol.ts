import { MCP_TOOLS } from './catalog';
import { MCP_UNTRUSTED_INSTRUCTIONS } from './untrusted';
import { callMcpTool } from './execute';
import { ownerFacingText } from './present';
import type { McpActor } from './access';
import type { CoownerRuntime } from '@/lib/coowner/runtime';

type JsonRpc = {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
};

const sessions = new Map<string, { createdAt: number }>();

export function createMcpSessionId(): string {
  return `mcp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function rpcResult(id: JsonRpc['id'], result: unknown) {
  return { jsonrpc: '2.0', id: id ?? null, result };
}

function rpcError(id: JsonRpc['id'], code: number, message: string) {
  return { jsonrpc: '2.0', id: id ?? null, error: { code, message } };
}

export async function handleMcpRpc(
  message: JsonRpc,
  actor: McpActor,
  extras?: { runtime?: CoownerRuntime; agentId?: number }
): Promise<{ status: number; body: unknown; sessionId?: string }> {
  if (message.method === 'notifications/initialized' || message.method === 'notifications/cancelled') {
    return { status: 202, body: null };
  }

  if (message.method === 'initialize') {
    const sessionId = createMcpSessionId();
    sessions.set(sessionId, { createdAt: Date.now() });
    return {
      status: 200,
      sessionId,
      body: rpcResult(message.id, {
        protocolVersion: '2025-03-26',
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'TidyFlow', version: '1.0.0' },
        instructions: MCP_UNTRUSTED_INSTRUCTIONS,
      }),
    };
  }

  if (message.method === 'ping') {
    return { status: 200, body: rpcResult(message.id, {}) };
  }

  if (message.method === 'tools/list') {
    return {
      status: 200,
      body: rpcResult(message.id, {
        tools: MCP_TOOLS.map((tool) => ({
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
        })),
      }),
    };
  }

  if (message.method === 'tools/call') {
    const name = String(message.params?.name || '');
    const args = (message.params?.arguments || {}) as Record<string, unknown>;
    const called = await callMcpTool({
      actor,
      name,
      args,
      runtime: extras?.runtime,
      agentId: extras?.agentId,
    });
    return {
      status: 200,
      body: rpcResult(message.id, {
        isError: !called.ok || called.status === 'denied' || called.status === 'failed',
        content: [{ type: 'text', text: ownerFacingText(called.result, called.reason) || called.reason || 'Done' }],
        structuredContent: called.result || { reason: called.reason, status: called.status },
      }),
    };
  }

  return { status: 200, body: rpcError(message.id, -32601, `Method not found: ${message.method || ''}`) };
}

export async function handleMcpPayload(
  payload: unknown,
  actor: McpActor,
  extras?: { runtime?: CoownerRuntime; agentId?: number }
) {
  if (Array.isArray(payload)) {
    const results = [];
    let sessionId: string | undefined;
    for (const item of payload) {
      const handled = await handleMcpRpc(item as JsonRpc, actor, extras);
      if (handled.sessionId) sessionId = handled.sessionId;
      if (handled.body) results.push(handled.body);
    }
    return { status: 200, body: results, sessionId };
  }
  return handleMcpRpc((payload || {}) as JsonRpc, actor, extras);
}

import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth, resolveCompanyIdAsync } from '@/lib/rbac';
import { canUseMcp, mcpWritesEnabled, planAllowsMcp } from '@/lib/mcp/flags';
import { mcpPluginUrl, mcpResourceUrl } from '@/lib/mcp/origins';
import { revokeCompanyTokens } from '@/lib/mcp/oauth';
import { getMcpCompanyConfig } from '@/lib/mcp/store';
import { getMcpAssistantConnections } from '@/lib/mcp/connections';
import { ensureMcpAgent } from '@/lib/mcp/agent';

export const dynamic = 'force-dynamic';

async function loadActor(request: NextRequest) {
  const auth = requireAuth(request);
  if (!auth) return { error: NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 }) };
  if (!canUseMcp(auth.tokenUser.role)) {
    return { error: NextResponse.json({ success: false, message: 'MCP is available to owners and managers only' }, { status: 403 }) };
  }
  const companyId = await resolveCompanyIdAsync(request, auth.tokenUser);
  if (!companyId) return { error: NextResponse.json({ success: false, message: 'Company required' }, { status: 400 }) };
  return { auth, companyId };
}

export async function GET(request: NextRequest) {
  const loaded = await loadActor(request);
  if ('error' in loaded) return loaded.error;
  const company = await prisma.company.findUnique({
    where: { id: loaded.companyId },
    select: { planTier: true },
  });
  await ensureMcpAgent(loaded.companyId);
  const [config, assistants] = await Promise.all([
    getMcpCompanyConfig(loaded.companyId),
    getMcpAssistantConnections(loaded.companyId),
  ]);
  return NextResponse.json({
    success: true,
    data: {
      url: mcpResourceUrl(),
      pluginUrl: mcpPluginUrl(),
      connected: assistants.connected,
      claudeConnected: assistants.claudeConnected,
      chatgptConnected: assistants.chatgptConnected,
      planAllowed: planAllowsMcp(company?.planTier),
      writesEnabled: mcpWritesEnabled(),
      recentActions: config.recentActions || [],
    },
  });
}

export async function DELETE(request: NextRequest) {
  const loaded = await loadActor(request);
  if ('error' in loaded) return loaded.error;
  await revokeCompanyTokens(loaded.companyId);
  return NextResponse.json({ success: true, data: { connected: false } });
}

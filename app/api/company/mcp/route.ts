import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth, resolveCompanyIdAsync } from '@/lib/rbac';
import { canUseMcp, mcpWritesEnabled, planAllowsMcp } from '@/lib/mcp/flags';
import { mcpPluginUrl, mcpResourceUrl } from '@/lib/mcp/origins';
import { revokeCompanyTokens } from '@/lib/mcp/oauth';
import { defaultMcpPermissions, normalizeMcpPermissions } from '@/lib/mcp/permissions';
import { getMcpCompanyConfig, getMcpStore } from '@/lib/mcp/store';
import { ensureMcpAgent, syncMcpAgentPermissions } from '@/lib/mcp/agent';
import { permissionsForMcpAgent } from '@/lib/mcp/permissions';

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
  const config = await getMcpCompanyConfig(loaded.companyId);
  return NextResponse.json({
    success: true,
    data: {
      url: mcpResourceUrl(),
      pluginUrl: mcpPluginUrl(),
      connected: config.connected,
      planAllowed: planAllowsMcp(company?.planTier),
      writesEnabled: mcpWritesEnabled(),
      permissions: config.permissions || defaultMcpPermissions(),
      recentActions: config.recentActions || [],
    },
  });
}

export async function PATCH(request: NextRequest) {
  const loaded = await loadActor(request);
  if ('error' in loaded) return loaded.error;
  const body = await request.json().catch(() => ({}));
  const store = getMcpStore();
  const config = await store.getCompanyConfig(loaded.companyId);
  if (body.permissions) config.permissions = normalizeMcpPermissions(body.permissions);
  await store.saveCompanyConfig(loaded.companyId, config);
  const agentId = await ensureMcpAgent(loaded.companyId);
  await syncMcpAgentPermissions(loaded.companyId, agentId, permissionsForMcpAgent(config.permissions));
  return NextResponse.json({ success: true, data: { permissions: config.permissions } });
}

export async function DELETE(request: NextRequest) {
  const loaded = await loadActor(request);
  if ('error' in loaded) return loaded.error;
  await revokeCompanyTokens(loaded.companyId);
  return NextResponse.json({ success: true, data: { connected: false } });
}

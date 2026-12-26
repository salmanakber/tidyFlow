import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getUserFromRequest } from '@/lib/auth';
import { canUseMcp, planAllowsMcp } from '@/lib/mcp/flags';
import { beginAuthorization, issueAuthorizationCode, parseScopes } from '@/lib/mcp/oauth';
import { getMcpCompanyConfig, getMcpStore } from '@/lib/mcp/store';
import { ensureMcpAgent } from '@/lib/mcp/agent';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const user = getUserFromRequest(request);
  if (!user) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  if (!canUseMcp(user.role) || !user.companyId) {
    return NextResponse.json({ success: false, message: 'MCP is available to owners and managers only' }, { status: 403 });
  }
  const company = await prisma.company.findUnique({
    where: { id: user.companyId },
    select: { name: true, planTier: true },
  });
  if (!company || !planAllowsMcp(company.planTier)) {
    return NextResponse.json({ success: false, message: 'MCP is available on Standard and Premium plans' }, { status: 403 });
  }
  return NextResponse.json({
    success: true,
    data: {
      companyName: company.name,
      role: user.role,
      scopes: parseScopes(request.nextUrl.searchParams.get('scope')),
    },
  });
}

export async function POST(request: NextRequest) {
  const user = getUserFromRequest(request);
  if (!user) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  if (!canUseMcp(user.role) || !user.companyId) {
    return NextResponse.json({ success: false, message: 'MCP is available to owners and managers only' }, { status: 403 });
  }
  const company = await prisma.company.findUnique({
    where: { id: user.companyId },
    select: { planTier: true },
  });
  if (!company || !planAllowsMcp(company.planTier)) {
    return NextResponse.json({ success: false, message: 'MCP is available on Standard and Premium plans' }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  if (body.approve !== true) {
    const redirect = new URL(String(body.redirect_uri || ''));
    redirect.searchParams.set('error', 'access_denied');
    if (body.state) redirect.searchParams.set('state', String(body.state));
    return NextResponse.json({ success: true, data: { redirectTo: redirect.toString() } });
  }

  const started = await beginAuthorization({
    clientId: String(body.client_id || ''),
    redirectUri: String(body.redirect_uri || ''),
    codeChallenge: String(body.code_challenge || ''),
    codeChallengeMethod: String(body.code_challenge_method || 'S256'),
    scopes: parseScopes(body.scope),
  });
  if ('error' in started) {
    return NextResponse.json({ success: false, message: started.error }, { status: 400 });
  }

  await ensureMcpAgent(user.companyId);
  const config = await getMcpCompanyConfig(user.companyId);
  config.connected = true;
  await getMcpStore().saveCompanyConfig(user.companyId, config);

  const code = await issueAuthorizationCode({
    clientId: String(body.client_id),
    redirectUri: String(body.redirect_uri),
    codeChallenge: String(body.code_challenge),
    scopes: parseScopes(body.scope),
    userId: user.userId,
    companyId: user.companyId,
  });
  const redirect = new URL(String(body.redirect_uri));
  redirect.searchParams.set('code', code);
  if (body.state) redirect.searchParams.set('state', String(body.state));
  return NextResponse.json({ success: true, data: { redirectTo: redirect.toString() } });
}

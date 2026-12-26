import { NextRequest, NextResponse } from 'next/server';
import { beginAuthorization, parseScopes } from '@/lib/mcp/oauth';
import { mcpConsentUrl, mcpCorsHeaders } from '@/lib/mcp/origins';
import { isLocalhostHost, resolveRequestHost } from '@/lib/domains';

export const dynamic = 'force-dynamic';

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: mcpCorsHeaders() });
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const clientId = String(params.get('client_id') || '');
  const redirectUri = String(params.get('redirect_uri') || '');
  const codeChallenge = String(params.get('code_challenge') || '');
  const codeChallengeMethod = String(params.get('code_challenge_method') || '');
  const responseType = String(params.get('response_type') || '');
  if (responseType !== 'code') {
    return NextResponse.json({ error: 'unsupported_response_type' }, { status: 400, headers: mcpCorsHeaders() });
  }
  const started = await beginAuthorization({
    clientId,
    redirectUri,
    codeChallenge,
    codeChallengeMethod,
    scopes: parseScopes(params.get('scope')),
    state: params.get('state') || undefined,
  });
  if ('error' in started) {
    return NextResponse.json({ error: started.error }, { status: 400, headers: mcpCorsHeaders() });
  }
  const host = resolveRequestHost(request);
  if (isLocalhostHost(host)) {
    const consent = new URL(`/oauth/consent?${params.toString()}`, request.url);
    if (consent.hostname === '0.0.0.0') consent.hostname = '127.0.0.1';
    return NextResponse.redirect(consent);
  }
  return NextResponse.redirect(mcpConsentUrl(params.toString()));
}

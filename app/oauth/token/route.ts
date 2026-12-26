import { NextRequest, NextResponse } from 'next/server';
import { exchangeAuthorizationCode, refreshAccessToken } from '@/lib/mcp/oauth';
import { mcpCorsHeaders } from '@/lib/mcp/origins';

export const dynamic = 'force-dynamic';

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: mcpCorsHeaders() });
}

async function readBody(request: NextRequest): Promise<Record<string, string>> {
  const contentType = request.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const json = await request.json().catch(() => ({}));
    return Object.fromEntries(Object.entries(json).map(([key, value]) => [key, String(value ?? '')]));
  }
  const text = await request.text();
  return Object.fromEntries(new URLSearchParams(text).entries());
}

export async function POST(request: NextRequest) {
  try {
    const body = await readBody(request);
    if (body.grant_type === 'authorization_code') {
      const tokens = await exchangeAuthorizationCode({
        code: body.code,
        clientId: body.client_id,
        redirectUri: body.redirect_uri,
        codeVerifier: body.code_verifier,
      });
      return NextResponse.json(tokens, { headers: mcpCorsHeaders() });
    }
    if (body.grant_type === 'refresh_token') {
      const tokens = await refreshAccessToken({
        refreshToken: body.refresh_token,
        clientId: body.client_id,
      });
      return NextResponse.json(tokens, { headers: mcpCorsHeaders() });
    }
    return NextResponse.json({ error: 'unsupported_grant_type' }, { status: 400, headers: mcpCorsHeaders() });
  } catch (error: any) {
    return NextResponse.json(
      { error: 'invalid_grant', error_description: error?.message || 'Token exchange failed' },
      { status: 400, headers: mcpCorsHeaders() }
    );
  }
}

import { NextRequest, NextResponse } from 'next/server';
import { authorizeMcpBearer } from '@/lib/mcp/access';
import { mcpCorsHeaders, mcpIssuer, mcpResourceUrl } from '@/lib/mcp/origins';
import { handleMcpPayload } from '@/lib/mcp/protocol';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function unauthorized() {
  return NextResponse.json(
    { error: 'invalid_token' },
    {
      status: 401,
      headers: {
        ...mcpCorsHeaders(),
        'WWW-Authenticate': `Bearer realm="TidyFlow MCP", resource_metadata="${mcpIssuer()}/.well-known/oauth-protected-resource"`,
      },
    }
  );
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: mcpCorsHeaders() });
}

export async function GET(request: NextRequest) {
  const auth = await authorizeMcpBearer(request.headers.get('authorization'));
  if ('status' in auth) {
    if (auth.status === 401) return unauthorized();
    return NextResponse.json({ error: auth.message }, { status: auth.status, headers: mcpCorsHeaders() });
  }
  return NextResponse.json(
    { success: true, resource: mcpResourceUrl(), transport: 'streamable-http' },
    { headers: mcpCorsHeaders() }
  );
}

export async function POST(request: NextRequest) {
  const auth = await authorizeMcpBearer(request.headers.get('authorization'));
  if ('status' in auth) {
    if (auth.status === 401) return unauthorized();
    return NextResponse.json({ error: auth.message }, { status: auth.status, headers: mcpCorsHeaders() });
  }

  const payload = await request.json().catch(() => null);
  if (!payload) {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400, headers: mcpCorsHeaders() });
  }

  const handled = await handleMcpPayload(payload, auth.actor);
  const headers: Record<string, string> = {
    ...mcpCorsHeaders(),
    'Content-Type': 'application/json',
  };
  if (handled.sessionId) headers['Mcp-Session-Id'] = handled.sessionId;
  if (handled.status === 202 || handled.body == null) {
    return new NextResponse(null, { status: 202, headers });
  }
  return NextResponse.json(handled.body, { status: handled.status, headers });
}

export async function DELETE() {
  return new NextResponse(null, { status: 204, headers: mcpCorsHeaders() });
}

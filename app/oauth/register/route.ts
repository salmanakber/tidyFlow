import { NextRequest, NextResponse } from 'next/server';
import { registerClient } from '@/lib/mcp/oauth';
import { mcpCorsHeaders } from '@/lib/mcp/origins';

export const dynamic = 'force-dynamic';

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: mcpCorsHeaders() });
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const client = await registerClient(body || {});
    return NextResponse.json(
      {
        client_id: client.clientId,
        client_name: client.clientName,
        redirect_uris: client.redirectUris,
        token_endpoint_auth_method: client.tokenEndpointAuthMethod,
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
      },
      { status: 201, headers: mcpCorsHeaders() }
    );
  } catch (error: any) {
    return NextResponse.json(
      { error: 'invalid_client_metadata', error_description: error?.message || 'Registration failed' },
      { status: 400, headers: mcpCorsHeaders() }
    );
  }
}

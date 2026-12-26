import { NextResponse } from 'next/server';
import { authorizationServerMetadata } from '@/lib/mcp/oauth';
import { mcpCorsHeaders } from '@/lib/mcp/origins';

export const dynamic = 'force-dynamic';

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: mcpCorsHeaders() });
}

export async function GET() {
  return NextResponse.json(authorizationServerMetadata(), { headers: mcpCorsHeaders() });
}

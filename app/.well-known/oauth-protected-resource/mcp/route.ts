import { NextResponse } from 'next/server';
import { protectedResourceMetadata } from '@/lib/mcp/oauth';
import { mcpCorsHeaders } from '@/lib/mcp/origins';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json(protectedResourceMetadata(), { headers: mcpCorsHeaders() });
}

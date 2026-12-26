import { NextRequest, NextResponse } from 'next/server';
import { revokePresentedToken } from '@/lib/mcp/oauth';
import { mcpCorsHeaders } from '@/lib/mcp/origins';

export const dynamic = 'force-dynamic';

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: mcpCorsHeaders() });
}

export async function POST(request: NextRequest) {
  const contentType = request.headers.get('content-type') || '';
  let token = '';
  if (contentType.includes('application/json')) {
    const body = await request.json().catch(() => ({}));
    token = String(body.token || '');
  } else {
    const text = await request.text();
    token = String(new URLSearchParams(text).get('token') || '');
  }
  if (token) await revokePresentedToken(token);
  return new NextResponse(null, { status: 200, headers: mcpCorsHeaders() });
}

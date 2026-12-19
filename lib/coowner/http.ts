import { NextResponse } from 'next/server';
import { CoownerScopeError } from './scope';

export function coownerErrorResponse(error: unknown) {
  if (error instanceof CoownerScopeError) {
    return NextResponse.json({ success: false, message: error.message }, { status: error.status });
  }
  const message = error instanceof Error ? error.message : 'Request failed';
  return NextResponse.json({ success: false, message }, { status: 500 });
}

export function sseEncode(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

import { NextRequest, NextResponse } from 'next/server';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { speakCoownerText } from '@/lib/coowner/voice';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    await requireCoownerActor(request);
    const body = (await request.json().catch(() => ({}))) as { text?: string };
    const result = await speakCoownerText(String(body.text || ''));
    return new NextResponse(new Uint8Array(result.audio), {
      status: 200,
      headers: {
        'Content-Type': result.mimeType,
        'X-Voice-Provider': result.provider,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}

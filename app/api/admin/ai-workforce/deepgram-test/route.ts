import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/rbac';
import { isPlatformAiAdmin } from '@/lib/coowner/actor';
import { testDeepgramConnection } from '@/lib/coowner/deepgram-config';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const auth = requireAuth(request);
  if (!auth) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  if (!isPlatformAiAdmin(auth.tokenUser.role)) {
    return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
  }
  const body = (await request.json().catch(() => ({}))) as { apiKey?: string };
  const result = await testDeepgramConnection(body.apiKey);
  return NextResponse.json(
    {
      success: result.ok,
      message: result.message,
      data: { ok: result.ok, audioBase64: result.audioBase64, mimeType: result.mimeType },
    },
    { status: result.ok ? 200 : 400 }
  );
}

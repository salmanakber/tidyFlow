import { NextRequest, NextResponse } from 'next/server';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { transcribeCoownerAudio } from '@/lib/coowner/voice';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    await requireCoownerActor(request);
    const formData = await request.formData();
    const file = (formData.get('audio') || formData.get('file')) as File | null;
    if (!file) {
      return NextResponse.json({ success: false, message: 'Audio is required' }, { status: 400 });
    }
    const audio = Buffer.from(await file.arrayBuffer());
    const result = await transcribeCoownerAudio(audio, file.type || 'audio/webm');
    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}

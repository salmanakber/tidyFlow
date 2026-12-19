import { NextRequest, NextResponse } from 'next/server';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { getAgentForCompany } from '@/lib/coowner/conversations';
import { normalizeAgentGender } from '@/lib/coowner/gender';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { speakCoownerText } from '@/lib/coowner/voice';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const { actor } = await requireCoownerActor(request);
    const body = (await request.json().catch(() => ({}))) as { text?: string; agentId?: number; gender?: string; language?: string };
    let gender = normalizeAgentGender(body.gender);
    let language = body.language || 'en';
    if (body.agentId) {
      const agent = await getAgentForCompany(actor.companyId, Number(body.agentId));
      if (agent) {
        gender = normalizeAgentGender(agent.voiceId);
        language = agent.voiceLanguage || language;
      }
    }
    const result = await speakCoownerText(String(body.text || ''), gender, language);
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

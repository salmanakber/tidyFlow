import { NextRequest, NextResponse } from 'next/server';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { getAgentForCompany } from '@/lib/coowner/conversations';
import { geminiVoiceForGender, normalizeAgentGender } from '@/lib/coowner/gender';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { speakCoownerText } from '@/lib/coowner/voice';
import { voiceDiag } from '@/lib/coowner/voice-diag';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const { actor } = await requireCoownerActor(request);
    const body = (await request.json().catch(() => ({}))) as {
      text?: string; agentId?: number; gender?: string; language?: string; turnId?: number;
    };
    let gender = normalizeAgentGender(body.gender);
    let language = body.language || 'en';
    let voiceName = geminiVoiceForGender(gender);
    if (body.agentId) {
      const agent = await getAgentForCompany(actor.companyId, Number(body.agentId));
      if (agent) {
        gender = normalizeAgentGender(agent.voiceId);
        language = agent.voiceLanguage || language;
        voiceName = geminiVoiceForGender(gender);
      }
    }
    const startedAt = Date.now();
    voiceDiag('fallback_rest_speak_start', { chars: String(body.text || '').length, agentId: body.agentId || null });
    const result = await speakCoownerText(String(body.text || ''), gender, language, voiceName);
    voiceDiag('fallback_rest_speak_done', { provider: result.provider, bytes: result.audio.length, elapsedMs: Date.now() - startedAt });
    return new NextResponse(new Uint8Array(result.audio), {
      status: 200,
      headers: {
        'Content-Type': result.mimeType,
        'X-Voice-Provider': result.provider,
        'X-Voice-Source': 'agent',
        'X-Voice-Turn': String(Number(body.turnId) || 0),
        'X-Voice-Agent': String(Number(body.agentId) || 0),
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}

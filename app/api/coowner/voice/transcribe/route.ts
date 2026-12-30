import { NextRequest, NextResponse } from 'next/server';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { getAgentForCompany } from '@/lib/coowner/conversations';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { transcribeCoownerAudio } from '@/lib/coowner/voice';
import { vocabularyForAgents } from '@/lib/coowner/name-aliases';
import { listActiveMeetingAgents } from '@/lib/coowner/meetings';
import { voiceDiag } from '@/lib/coowner/voice-diag';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const { actor } = await requireCoownerActor(request);
    const formData = await request.formData();
    if (formData.has('source') && formData.get('source') !== 'owner') {
      return NextResponse.json({ success: false, message: 'Owner audio required' }, { status: 400 });
    }
    const turnId = Number(formData.get('turnId') || 0);
    const file = (formData.get('audio') || formData.get('file')) as File | null;
    if (!file) {
      return NextResponse.json({ success: false, message: 'Audio is required' }, { status: 400 });
    }
    const audio = Buffer.from(await file.arrayBuffer());
    voiceDiag('fallback_transcribe', { bytes: audio.length, mimeType: file.type || 'audio/webm' });
    const agentId = Number(formData.get('agentId') || 0);
    let language = String(formData.get('language') || '');
    if (agentId) {
      const agent = await getAgentForCompany(actor.companyId, agentId);
      if (agent?.voiceLanguage) language = agent.voiceLanguage;
    }
    const agents = await listActiveMeetingAgents(actor.companyId);
    const result = await transcribeCoownerAudio(
      audio,
      file.type || 'audio/webm',
      language || null,
      vocabularyForAgents(agents.map((agent) => agent.name))
    );
    return NextResponse.json({ success: true, data: { ...result, source: 'owner', agentId: null, turnId } });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}

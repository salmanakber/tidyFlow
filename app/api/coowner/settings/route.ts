import { NextRequest, NextResponse } from 'next/server';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { getOrCreateCompanyGuardrails, updateCompanyGuardrails } from '@/lib/coowner/company-settings';
import { coownerErrorResponse } from '@/lib/coowner/http';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const { actor } = await requireCoownerActor(request);
    const data = await getOrCreateCompanyGuardrails(actor.companyId);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { actor } = await requireCoownerActor(request);
    const body = await request.json().catch(() => ({}));
    const allowed = [
      'quietHoursStart',
      'quietHoursEnd',
      'briefingHour',
      'clockInGraceMinutes',
      'followupWaitMinutes',
      'notifyInApp',
      'notifyPush',
      'notifyEmail',
      'meetingEnabled',
      'meetingTime',
      'meetingNotifyEmail',
      'meetingNotifySms',
      'autonomousEnabled',
      'backgroundAiEnabled',
      'notifySms',
      'dailyAnalysisLimit',
      'emergencyPaused',
      'meetingVoicePaused',
      'collaborationPaused',
      'pauseReason',
    ] as const;
    const patch: Record<string, unknown> = {};
    for (const key of allowed) {
      if (Object.prototype.hasOwnProperty.call(body, key)) patch[key] = body[key];
    }
    const data = await updateCompanyGuardrails(actor.companyId, patch as Parameters<typeof updateCompanyGuardrails>[1]);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}

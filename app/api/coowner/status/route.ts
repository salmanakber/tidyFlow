import { NextRequest, NextResponse } from 'next/server';
import { resolveCoownerSession } from '@/lib/coowner/actor';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { getOwnerStatus } from '@/lib/coowner/owner';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const session = await resolveCoownerSession(request);
    if (!session.allowed || !session.flagsEnabled) {
      return NextResponse.json({
        success: true,
        data: { enabled: false, voiceEnabled: false },
      });
    }
    if (!session.planAllowed) {
      return NextResponse.json({
        success: true,
        data: {
          enabled: false,
          voiceEnabled: false,
          planBlocked: true,
          planTier: session.planTier,
        },
      });
    }
    const status = await getOwnerStatus(session.actor.companyId);
    return NextResponse.json({
      success: true,
      data: { enabled: true, ...status },
    });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}

import { NextRequest, NextResponse } from 'next/server';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { getCachedBriefing } from '@/lib/coowner/briefing';
import { getCompanyTimezone } from '@/lib/coowner/company-settings';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { companyLocalClock } from '@/lib/coowner/time';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const { actor } = await requireCoownerActor(request);
    const timezone = await getCompanyTimezone(actor.companyId);
    const dateKey = companyLocalClock(timezone).dateKey;
    const briefing = await getCachedBriefing(actor.companyId, dateKey);
    return NextResponse.json({
      success: true,
      data: briefing
        ? {
            date: dateKey,
            summary: briefing.summary,
            narrative: briefing.narrative,
            generatedAt: briefing.generatedAt,
          }
        : { date: dateKey, summary: null, narrative: null, generatedAt: null },
    });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}

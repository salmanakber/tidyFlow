import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/rbac';
import { isPlatformAiAdmin } from '@/lib/coowner/actor';
import { runDailyBriefings } from '@/lib/coowner/briefing';
import { runAlertScans } from '@/lib/coowner/alerts';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const auth = requireAuth(request);
  if (!auth) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  if (!isPlatformAiAdmin(auth.tokenUser.role)) {
    return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
  }
  const body = await request.json().catch(() => ({}));
  const job = String(body.job || '');
  if (job === 'briefing') {
    return NextResponse.json({ success: true, data: await runDailyBriefings() });
  }
  if (job === 'alerts') {
    return NextResponse.json({ success: true, data: await runAlertScans() });
  }
  return NextResponse.json({ success: false, message: 'Unknown job' }, { status: 400 });
}

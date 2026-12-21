import { NextRequest, NextResponse } from 'next/server';
import { runWorkforceWorker } from '@/lib/coowner/worker';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  const cronSecret = process.env.CRON_SECRET || 'development-secret';
  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }
  try {
    const data = await runWorkforceWorker();
    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('AI Workforce worker cron error:', error);
    return NextResponse.json({ success: false, message: 'Internal server error' }, { status: 500 });
  }
}

import { NextRequest, NextResponse } from 'next/server';
import { pollAllCompanyGoogleSheets } from '@/lib/google-sheets';

export async function GET(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  const cronSecret = process.env.CRON_SECRET || 'development-secret';

  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  try {
    const results = await pollAllCompanyGoogleSheets();
    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      synced: results.filter((row) => row.ok).length,
      failed: results.filter((row) => !row.ok).length,
      results,
    });
  } catch (error: any) {
    console.error('[cron/sync-company-sheets]', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Sheet watch renew failed' },
      { status: 500 }
    );
  }
}

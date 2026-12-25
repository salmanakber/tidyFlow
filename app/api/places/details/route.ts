import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/rbac';
import { placeDetails } from '@/lib/google-places';

export async function GET(request: NextRequest) {
  const auth = requireAuth(request);
  if (!auth) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const placeId = searchParams.get('placeId')?.trim();
  if (!placeId) {
    return NextResponse.json({ success: false, message: 'placeId is required' }, { status: 400 });
  }

  try {
    const result = await placeDetails(placeId);
    if (result.ok === false) {
      return NextResponse.json({ success: false, message: result.message }, { status: result.status });
    }
    return NextResponse.json({ success: true, data: result.details });
  } catch (error) {
    console.error('[places/details]', error);
    return NextResponse.json({ success: false, message: 'Place details failed' }, { status: 500 });
  }
}

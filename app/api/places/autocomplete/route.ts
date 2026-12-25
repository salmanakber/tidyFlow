import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/rbac';
import { normalizeAddressCountryCode, DEFAULT_ADDRESS_COUNTRY } from '@/lib/address-country';
import { autocompletePlaces } from '@/lib/google-places';

export async function GET(request: NextRequest) {
  const auth = requireAuth(request);
  if (!auth) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const input = searchParams.get('input')?.trim() || '';
  const countryCode =
    normalizeAddressCountryCode(searchParams.get('countryCode')) || DEFAULT_ADDRESS_COUNTRY;

  if (input.length < 3) {
    return NextResponse.json({ success: true, data: { predictions: [] } });
  }

  try {
    const result = await autocompletePlaces(input, countryCode);
    if (result.ok === false) {
      return NextResponse.json({ success: false, message: result.message }, { status: result.status });
    }
    return NextResponse.json({
      success: true,
      data: { predictions: result.predictions, countryCode },
    });
  } catch (error) {
    console.error('[places/autocomplete]', error);
    return NextResponse.json({ success: false, message: 'Places autocomplete failed' }, { status: 500 });
  }
}

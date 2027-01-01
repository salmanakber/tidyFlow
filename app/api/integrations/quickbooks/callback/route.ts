import { NextRequest, NextResponse } from 'next/server';
import { connectQuickBooksFromCode, parseQuickBooksOAuthState } from '@/lib/quickbooks';
import { appendOAuthQuery, resolveOAuthUiRedirect } from '@/lib/integration-oauth';

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const realmId = searchParams.get('realmId');
  const error = searchParams.get('error');

  const fallback = 'tidyflow://integrations/quickbooks';
  let mobileRedirect = fallback;

  const dest = (params: Record<string, string | undefined>) =>
    NextResponse.redirect(appendOAuthQuery(resolveOAuthUiRedirect(mobileRedirect, fallback), params));

  if (state) {
    try {
      const parsed = parseQuickBooksOAuthState(state);
      mobileRedirect = parsed.mobileRedirect || mobileRedirect;
    } catch {
      mobileRedirect = fallback;
    }
  }

  if (error) {
    return dest({ error, provider: 'quickbooks', status: 'error' });
  }

  if (!code || !state || !realmId) {
    return dest({ error: 'missing_params', provider: 'quickbooks', status: 'error' });
  }

  try {
    const parsed = parseQuickBooksOAuthState(state);
    mobileRedirect = parsed.mobileRedirect || mobileRedirect;

    await connectQuickBooksFromCode({
      code,
      realmId,
      companyId: parsed.companyId,
      userId: parsed.userId,
    });

    return dest({ connected: '1', provider: 'quickbooks', status: 'connected' });
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'connection_failed';
    return dest({ error: msg, provider: 'quickbooks', status: 'error' });
  }
}

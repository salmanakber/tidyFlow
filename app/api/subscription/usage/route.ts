import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, resolveCompanyIdAsync } from '@/lib/rbac';
import { getPlanUsageSnapshot } from '@/lib/subscription';

export async function GET(request: NextRequest) {
  const auth = requireAuth(request);
  if (!auth) return NextResponse.json({ success: false, message: 'Please sign in to continue.' }, { status: 401 });

  const companyId = await resolveCompanyIdAsync(request, auth.tokenUser);
  if (!companyId) {
    return NextResponse.json({ success: false, message: 'Company required' }, { status: 400 });
  }

  const snapshot = await getPlanUsageSnapshot(companyId);
  if (!snapshot) return NextResponse.json({ success: false, message: 'Company not found' }, { status: 404 });

  // Align canAdd* with entitlement + quotas (same as blocked.*)
  const canAddCleaner = !snapshot.blocked.addCleaner;
  const canAddProperty = !snapshot.blocked.addProperty;
  const canAddManager = !snapshot.blocked.addManager;
  const canCreateInvoice = !snapshot.blocked.invoices;

  return NextResponse.json({
    success: true,
    data: {
      ...snapshot,
      canAddCleaner,
      canAddProperty,
      canAddManager,
      canCreateInvoice,
      canGeneratePdf: !snapshot.blocked.pdfGeneration,
      canUseAi: !snapshot.blocked.ai,
    },
  }, {
    headers: {
      'Cache-Control': 'no-store, no-cache, must-revalidate',
    },
  });
}

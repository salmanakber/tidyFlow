import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, resolveCompanyId, isManagerPlusRole } from '@/lib/rbac';
import { isIntegrationConnected } from '@/lib/company-integrations';
import { syncClientInvoiceToXero } from '@/lib/xero';
import { requireStandardPlusFeature } from '@/lib/subscription';
import prisma from '@/lib/prisma';
import { UserRole } from '@prisma/client';

export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const auth = requireAuth(request);
  if (!auth) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  if (!isManagerPlusRole(auth.tokenUser.role as UserRole)) {
    return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
  }

  const companyId = resolveCompanyId(request, auth.tokenUser) || auth.tokenUser.companyId;
  if (!companyId) {
    return NextResponse.json({ success: false, message: 'Company required' }, { status: 400 });
  }

  const planFeature = await requireStandardPlusFeature(companyId, 'Xero');
  if (!planFeature.allowed) {
    return NextResponse.json({ success: false, message: planFeature.message }, { status: 403 });
  }

  const invoiceId = Number(params.id);
  const invoice = await prisma.clientInvoice.findFirst({
    where: { id: invoiceId, companyId },
  });
  if (!invoice) {
    return NextResponse.json({ success: false, message: 'Invoice not found' }, { status: 404 });
  }

  const connected = await isIntegrationConnected(companyId, 'xero');
  if (!connected) {
    return NextResponse.json(
      { success: false, message: 'Xero is not connected. Connect it from Integrations.' },
      { status: 400 }
    );
  }

  try {
    const result = await syncClientInvoiceToXero(companyId, invoiceId);
    const updated = await prisma.clientInvoice.findUnique({ where: { id: invoiceId } });
    return NextResponse.json({
      success: true,
      data: {
        ...result,
        invoice: updated
          ? {
              id: updated.id,
              xeroSyncStatus: updated.xeroSyncStatus,
              xeroSyncedAt: updated.xeroSyncedAt?.toISOString(),
              xeroInvoiceNumber: updated.xeroInvoiceNumber,
              xeroSyncError: updated.xeroSyncError,
            }
          : null,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Sync failed';
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}

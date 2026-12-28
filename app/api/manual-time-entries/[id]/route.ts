import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, resolveCompanyIdAsync, isManagerPlusRole } from '@/lib/rbac';
import { UserRole } from '@prisma/client';
import { reviewManualTimeEntry } from '@/lib/manual-time';

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = requireAuth(request);
  if (!auth) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });

  const role = auth.tokenUser.role as UserRole;
  if (!isManagerPlusRole(role)) {
    return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
  }

  const companyId = await resolveCompanyIdAsync(request, auth.tokenUser);
  if (!companyId) {
    return NextResponse.json({ success: false, message: 'Company required' }, { status: 400 });
  }

  const { id } = await params;
  const body = await request.json();
  const action = String(body.action || '').toLowerCase();
  if (!['approve', 'reject'].includes(action)) {
    return NextResponse.json({ success: false, message: 'action must be approve or reject' }, { status: 400 });
  }

  try {
    const updated = await reviewManualTimeEntry({
      id: Number(id),
      companyId,
      reviewerId: auth.tokenUser.userId,
      action: action as 'approve' | 'reject',
      reviewNote: body.reviewNote ? String(body.reviewNote).trim() : null,
    });
    return NextResponse.json({ success: true, data: updated });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error.message || 'Could not review manual time' },
      { status: 400 }
    );
  }
}

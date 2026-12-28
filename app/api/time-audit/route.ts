import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth, resolveCompanyIdAsync, isManagerPlusRole } from '@/lib/rbac';
import { UserRole } from '@prisma/client';

export async function GET(request: NextRequest) {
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

  const assignmentId = request.nextUrl.searchParams.get('assignmentId');
  const events = await prisma.timeAuditEvent.findMany({
    where: {
      companyId,
      ...(assignmentId ? { assignmentId: Number(assignmentId) } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
    include: {
      actor: { select: { id: true, firstName: true, lastName: true } },
      assignment: {
        select: {
          id: true,
          userId: true,
          task: { select: { id: true, title: true } },
        },
      },
    },
  });

  return NextResponse.json({ success: true, data: events });
}

import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth, canAccessCompany, requireCompanyScope } from '@/lib/rbac';
import { UserRole } from '@prisma/client';
import { sendUserAccountUpdatedEmail } from '@/lib/email';
import { applyPayrollUserFields, PAYROLL_USER_SELECT } from '@/lib/user-payroll-fields';

// Helper: check if requester can manage target user
function canManage(requester: { role: UserRole; companyId?: number | null }, target: { role: UserRole; companyId?: number | null }) {
  const { role: rRole, companyId: rCompany } = requester;
  const { role: tRole, companyId: tCompany } = target;

  // Owner/Developer/SuperAdmin/AdminUnique can manage anyone
  if (rRole === UserRole.OWNER || rRole === UserRole.DEVELOPER || rRole === UserRole.SUPER_ADMIN || rRole === UserRole.ADMIN_UNIQUE) return true;

  // Must be same company for others
  if (!rCompany || !tCompany || rCompany !== tCompany) return false;

  // Company Admin can manage roles <= MANAGER (not global roles)
  if (rRole === UserRole.COMPANY_ADMIN) {
    return tRole === UserRole.MANAGER || tRole === UserRole.CLEANER || tRole === UserRole.COMPANY_ADMIN;
  }

  // Manager can only manage cleaners
  if (rRole === UserRole.MANAGER) {
    return tRole === UserRole.CLEANER;
  }

  // Cleaners cannot manage anyone
  return false;
}

// GET /api/users/[id]
export async function GET(_request: NextRequest, { params }: { params: { id: string } }) {
  const auth = requireAuth(_request);
  if (!auth) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  const { tokenUser } = auth;
  const requesterRole = tokenUser.role as UserRole;

  const id = Number(params.id);
  if (Number.isNaN(id)) return NextResponse.json({ success: false, message: 'Invalid id' }, { status: 400 });

  try {
    const user = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        companyId: true,
        isActive: true,
        createdAt: true,
        ...PAYROLL_USER_SELECT,
      },
    });
    if (!user) return NextResponse.json({ success: false, message: 'User not found' }, { status: 404 });

    // Access control: Owner/Developer/SuperAdmin ok; others must have company access
    if (!(requesterRole === UserRole.OWNER || requesterRole === UserRole.DEVELOPER || requesterRole === UserRole.SUPER_ADMIN)) {
      const companyId = requireCompanyScope(tokenUser);
      if (!companyId || !user.companyId || companyId !== user.companyId) {
        return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
      }
    }

    let reviewStats: {
      averageRating: number | null;
      count: number;
      recent: Array<{
        id: number;
        rating: number;
        comment: string | null;
        clientName: string | null;
        createdAt: Date;
        task?: { id: number; title: string; property?: { address: string } | null } | null;
      }>;
    } | null = null;

    if (user.role === UserRole.CLEANER) {
      const feedbackWhere = {
        OR: [
          { cleanerUserId: id },
          {
            cleanerUserId: null,
            task: {
              OR: [
                { assignedUserId: id },
                { taskAssignments: { some: { userId: id } } },
              ],
            },
          },
        ],
      };

      const [agg, recent, totalCount] = await Promise.all([
        prisma.clientFeedback.aggregate({
          where: feedbackWhere,
          _avg: { rating: true },
        }),
        prisma.clientFeedback.findMany({
          where: feedbackWhere,
          orderBy: { createdAt: 'desc' },
          take: 8,
          select: {
            id: true,
            rating: true,
            comment: true,
            clientName: true,
            createdAt: true,
            task: {
              select: {
                id: true,
                title: true,
                property: { select: { address: true } },
              },
            },
          },
        }),
        prisma.clientFeedback.count({ where: feedbackWhere }),
      ]);

      reviewStats = {
        averageRating: agg._avg.rating
          ? Math.round(agg._avg.rating * 10) / 10
          : null,
        count: totalCount,
        recent,
      };
    }

    return NextResponse.json({ success: true, data: { user, reviewStats } });
  } catch (error) {
    console.error('User GET error:', error);
    return NextResponse.json({ success: false, message: 'Internal server error' }, { status: 500 });
  }
}

// PATCH /api/users/[id]
export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = requireAuth(request);
  if (!auth) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  const { tokenUser } = auth;
  const requesterRole = tokenUser.role as UserRole;

  const id = Number(params.id);
  if (Number.isNaN(id)) return NextResponse.json({ success: false, message: 'Invalid id' }, { status: 400 });

  try {
    const target = await prisma.user.findUnique({
      where: { id },
      select: { id: true, role: true, companyId: true },
    });
    if (!target) return NextResponse.json({ success: false, message: 'User not found' }, { status: 404 });

    // Owner/Developer/SuperAdmin/AdminUnique can edit anyone; others limited by company and role
    if (!(requesterRole === UserRole.OWNER || requesterRole === UserRole.DEVELOPER || requesterRole === UserRole.SUPER_ADMIN || requesterRole === UserRole.ADMIN_UNIQUE)) {
      const scopeCompanyId = requireCompanyScope(tokenUser);
      if (!scopeCompanyId || !target.companyId || scopeCompanyId !== target.companyId) {
        return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
      }
      if (!canManage({ role: requesterRole, companyId: scopeCompanyId }, { role: target.role as UserRole, companyId: target.companyId })) {
        return NextResponse.json({ success: false, message: 'Insufficient permissions' }, { status: 403 });
      }
    }

    const body = await request.json();
    const { firstName, lastName, role, isActive, companyId: newCompanyId } = body;

    // Only Owner/Developer can reassign company or set global roles
    const data: any = {};
    if (firstName !== undefined) data.firstName = firstName;
    if (lastName !== undefined) data.lastName = lastName;

    if (role !== undefined) {
      const roleUpper = (role as string).toUpperCase() as UserRole;
      if (!Object.values(UserRole).includes(roleUpper)) {
        return NextResponse.json({ success: false, message: 'Invalid role' }, { status: 400 });
      }

      if (requesterRole === UserRole.OWNER || requesterRole === UserRole.DEVELOPER || requesterRole === UserRole.SUPER_ADMIN || requesterRole === UserRole.ADMIN_UNIQUE) {
        data.role = roleUpper;
      } else {
        // Company Admin cannot elevate to global roles; Manager cannot set admin/manager
        if (requesterRole === UserRole.COMPANY_ADMIN && (roleUpper === UserRole.OWNER || roleUpper === UserRole.DEVELOPER)) {
          return NextResponse.json({ success: false, message: 'Insufficient permissions to set this role' }, { status: 403 });
        }
        if (requesterRole === UserRole.MANAGER && (roleUpper === UserRole.COMPANY_ADMIN || roleUpper === UserRole.MANAGER || roleUpper === UserRole.DEVELOPER || roleUpper === UserRole.OWNER)) {
          return NextResponse.json({ success: false, message: 'Insufficient permissions to set this role' }, { status: 403 });
        }
        data.role = roleUpper;
      }
    }

    if (isActive !== undefined) {
      // Allow deactivation within permission rules
      data.isActive = !!isActive;
    }

    if (newCompanyId !== undefined) {
      if (!(requesterRole === UserRole.OWNER || requesterRole === UserRole.DEVELOPER || requesterRole === UserRole.SUPER_ADMIN || requesterRole === UserRole.ADMIN_UNIQUE)) {
        return NextResponse.json({ success: false, message: 'Only global roles can reassign company' }, { status: 403 });
      }
      
      // Handle null/empty string - unassign from company
      if (newCompanyId === null || newCompanyId === "" || newCompanyId === undefined) {
        data.companyId = null;
      } else {
        // Validate company exists
        const company = await prisma.company.findUnique({ where: { id: Number(newCompanyId) } });
        if (!company) return NextResponse.json({ success: false, message: 'Target company not found' }, { status: 404 });
        data.companyId = Number(newCompanyId);
      }
    }

    const payrollErr = applyPayrollUserFields(data, body);
    if (payrollErr) {
      return NextResponse.json({ success: false, message: payrollErr }, { status: 400 });
    }

    // Get the user before update to compare changes
    const userBeforeUpdate = await prisma.user.findUnique({
      where: { id },
      select: { email: true, firstName: true, lastName: true, role: true, companyId: true, isActive: true },
    });

    // Plan seat limits when reactivating or moving into cleaner/manager seats
    if (userBeforeUpdate) {
      const { checkPlanLimit } = await import('@/lib/subscription');
      const targetCompanyId =
        data.companyId !== undefined ? data.companyId : userBeforeUpdate.companyId;
      const nextActive =
        data.isActive !== undefined ? !!data.isActive : !!userBeforeUpdate.isActive;
      const nextRole = (data.role !== undefined ? data.role : userBeforeUpdate.role) as UserRole;
      const wasCountedCleaner =
        !!userBeforeUpdate.isActive && userBeforeUpdate.role === UserRole.CLEANER;
      const wasCountedManager =
        !!userBeforeUpdate.isActive &&
        (userBeforeUpdate.role === UserRole.MANAGER ||
          userBeforeUpdate.role === UserRole.COMPANY_ADMIN);
      const willCountCleaner = nextActive && nextRole === UserRole.CLEANER;
      const willCountManager =
        nextActive &&
        (nextRole === UserRole.MANAGER || nextRole === UserRole.COMPANY_ADMIN);

      if (targetCompanyId && willCountCleaner && !wasCountedCleaner) {
        const limit = await checkPlanLimit(targetCompanyId, 'cleaners');
        if (!limit.allowed) {
          return NextResponse.json({ success: false, message: limit.message }, { status: 403 });
        }
      }
      if (targetCompanyId && willCountManager && !wasCountedManager) {
        const limit = await checkPlanLimit(targetCompanyId, 'managers');
        if (!limit.allowed) {
          return NextResponse.json({ success: false, message: limit.message }, { status: 403 });
        }
      }
    }

    const updated = await prisma.user.update({
      where: { id },
      data,
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        companyId: true,
        isActive: true,
        createdAt: true,
        ...PAYROLL_USER_SELECT,
      },
    });

    // Send update email if there were meaningful changes
    try {
      const changes: any = {};
      
      if (role !== undefined && userBeforeUpdate && userBeforeUpdate.role !== updated.role) {
        changes.role = updated.role;
      }
      
      if (isActive !== undefined && userBeforeUpdate && userBeforeUpdate.isActive !== updated.isActive) {
        changes.isActive = updated.isActive ? 'Active' : 'Inactive';
      }
      
      if (firstName !== undefined && userBeforeUpdate && userBeforeUpdate.firstName !== updated.firstName) {
        changes.firstName = updated.firstName;
      }
      
      if (lastName !== undefined && userBeforeUpdate && userBeforeUpdate.lastName !== updated.lastName) {
        changes.lastName = updated.lastName;
      }
      
      if (newCompanyId !== undefined && userBeforeUpdate && userBeforeUpdate.companyId !== updated.companyId) {
        if (updated.companyId) {
          const company = await prisma.company.findUnique({
            where: { id: updated.companyId },
            select: { name: true },
          });
          changes.companyName = company?.name || 'Unknown';
        } else {
          changes.companyName = 'Removed';
        }
      }

      // Only send email if there are actual changes
      if (Object.keys(changes).length > 0) {
        const userName = `${updated.firstName || ''} ${updated.lastName || ''}`.trim() || updated.email;
        await sendUserAccountUpdatedEmail(updated.email, userName, changes);
        console.log(`✅ Account update email sent to ${updated.email}`);
      }
    } catch (emailError) {
      console.error('Error sending account update email:', emailError);
      // Don't fail the update if email fails
    }

    return NextResponse.json({ success: true, data: { user: updated } });
  } catch (error) {
    console.error('User PATCH error:', error);
    return NextResponse.json({ success: false, message: 'Internal server error' }, { status: 500 });
  }
}

// DELETE /api/users/[id] - soft delete (archive) user
export async function DELETE(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = requireAuth(request);
  if (!auth) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  const { tokenUser } = auth;
  const requesterRole = tokenUser.role as UserRole;

  const id = Number(params.id);
  if (Number.isNaN(id)) return NextResponse.json({ success: false, message: 'Invalid id' }, { status: 400 });

  try {
    const target = await prisma.user.findUnique({
      where: { id },
      select: { id: true, role: true, companyId: true, isActive: true },
    });
    if (!target) return NextResponse.json({ success: false, message: 'User not found' }, { status: 404 });

    // If already inactive, nothing to do
    if (!target.isActive) {
      return NextResponse.json({ success: true, message: 'User already archived' });
    }

    // Permission rules:
    // - OWNER can archive MANAGER and CLEANER in their own company only
    // - SUPER_ADMIN and ADMIN_UNIQUE can archive any user
    // - DEVELOPER can archive any user (global maintenance role)
    const isGlobalAdmin =
      requesterRole === UserRole.SUPER_ADMIN ||
      requesterRole === UserRole.ADMIN_UNIQUE ||
      requesterRole === UserRole.DEVELOPER;

    if (!isGlobalAdmin) {
      if (requesterRole !== UserRole.OWNER) {
        return NextResponse.json({ success: false, message: 'Insufficient permissions to archive user' }, { status: 403 });
      }

      // OWNER: must be same company
      if (!tokenUser.companyId || !target.companyId || tokenUser.companyId !== target.companyId) {
        return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
      }

      // OWNER can only archive MANAGER or CLEANER
      if (target.role !== UserRole.MANAGER && target.role !== UserRole.CLEANER) {
        return NextResponse.json({ success: false, message: 'Owners can only archive managers and cleaners' }, { status: 403 });
      }
    }

    // Soft delete: mark user as inactive (archived)
    await prisma.user.update({
      where: { id },
      data: { isActive: false },
    });

    return NextResponse.json({ success: true, message: 'User archived successfully' });
  } catch (error) {
    console.error('User DELETE error:', error);
    return NextResponse.json({ success: false, message: 'Internal server error' }, { status: 500 });
  }
}

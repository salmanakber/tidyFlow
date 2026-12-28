import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth, requireRole, requireCompanyScope } from '@/lib/rbac';
import { hashPassword, isValidEmail, isValidPassword } from '@/lib/auth';
import { UserRole } from '@prisma/client';
import { sendUserAccountCreatedEmail } from '@/lib/email';
import { checkPlanLimit, requireActiveSubscription } from '@/lib/subscription';
import { applyPayrollUserFields, PAYROLL_USER_SELECT } from '@/lib/user-payroll-fields';

// GET /api/users
// List users - Owner/Developer see all; others see only their company
export async function GET(request: NextRequest) {
  const auth = requireAuth(request);
  if (!auth) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  const { tokenUser } = auth;
  const role = tokenUser.role as UserRole;

  try {
    const { searchParams } = new URL(request.url);
    const companyIdParam = searchParams.get('companyId');
    
 

    if (role === UserRole.OWNER || role === UserRole.DEVELOPER || role === UserRole.SUPER_ADMIN || role === UserRole.CLEANER || role === UserRole.MANAGER || role === UserRole.COMPANY_ADMIN || role === UserRole.ADMIN_UNIQUE) {
      // Platform admins can list all users; company-scoped roles stay on their company
      const where: any = {};
      const isPlatform =
        role === UserRole.SUPER_ADMIN ||
        role === UserRole.DEVELOPER ||
        role === UserRole.ADMIN_UNIQUE ||
        role === UserRole.OWNER;
      if (companyIdParam) {
        where.companyId = parseInt(companyIdParam, 10);
      } else if (!isPlatform) {
        where.companyId = tokenUser.companyId;
      }
      // else: no company filter → full directory for platform admins



      
      const users = await prisma.user.findMany({
        where,
        select: { 
          id: true, 
          email: true, 
          firstName: true, 
          lastName: true, 
          role: true, 
          companyId: true, 
          isActive: true, 
          createdAt: true,
          profileImage: true,
          salaryType: true,
          basicSalary: true,
          defaultHourlyRate: true,
          defaultPerVisitRate: true,
          company: {
            select: {
              id: true,
              name: true,
            },
              
          },
          leaveRequests: {
            select: {
              id: true,
              startDate: true,
              endDate: true,
              reason: true,
              status: true,
              approvedBy: true,
              createdAt: true,
            },
          },
          availability: {
            select: {
              id: true,
              dayOfWeek: true,
              startTime: true,
              endTime: true,
              isAvailable: true,
            },
          },
        },
        orderBy: { id: 'asc' },
      });
      
      const cleanersWithLeaveAvailability = users.map((user: any) => ({
        ...user,
        leaveRequests: user.leaveRequests.map(leave => ({
          ...leave,
          isAvailable: new Date(leave.endDate) < new Date(), // true if leave ended
        })),
      }));
      
      const cleaners = cleanersWithLeaveAvailability.filter((user: any) => user.role === UserRole.CLEANER);
  
      return NextResponse.json({ success: true, data: users, cleaners: cleaners });
    }

    const companyId = requireCompanyScope(tokenUser);
    if (!companyId) return NextResponse.json({ success: false, message: 'No company scope' }, { status: 403 });

    const users = await prisma.user.findMany({
      where: { companyId },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        companyId: true,
        isActive: true,
        createdAt: true,
        salaryType: true,
        basicSalary: true,
        defaultHourlyRate: true,
        defaultPerVisitRate: true,
      },
      orderBy: { id: 'asc' },
    });
    return NextResponse.json({ success: true, data: { users } });
  } catch (error) {
    console.error('Users GET error:', error);
    return NextResponse.json({ success: false, message: 'Internal server error' }, { status: 500 });
  }
}

// POST /api/users
// Create a user. Company Admin/Manager can create users within their company (Manager cannot create Admins). Owner/Developer can create any.
export async function POST(request: NextRequest) {
  const auth = requireAuth(request);
  if (!auth) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  const { tokenUser } = auth;
  const requesterRole = tokenUser.role as UserRole;

  const subscriptionCheck = await requireActiveSubscription(tokenUser);
  if (!subscriptionCheck.allowed) {
    return NextResponse.json({ success: false, message: subscriptionCheck.message }, { status: 403 });
  }

  try {
    const body = await request.json();
    const {
      email,
      password,
      firstName,
      lastName,
      role = 'CLEANER',
      companyId: bodyCompanyId,
      payrollWorkerType,
      hireDate,
      basicSalary,
      defaultHourlyRate,
      defaultPerVisitRate,
      salaryType,
      bankAccountNumber,
      bankSortCode,
      bankName,
      employeeId,
      taxId,
    } = body;

    if (!email || !password) {
      return NextResponse.json({ success: false, message: 'Email and password are required' }, { status: 400 });
    }
    if (!isValidEmail(email)) {
      return NextResponse.json({ success: false, message: 'Invalid email format' }, { status: 400 });
    }
    const pwdCheck = isValidPassword(password);
    if (!pwdCheck.valid) {
      return NextResponse.json({ success: false, message: pwdCheck.message || 'Weak password' }, { status: 400 });
    }

    const newUserRole = (role as string).toUpperCase() as UserRole;
    if (!Object.values(UserRole).includes(newUserRole)) {
      return NextResponse.json({ success: false, message: 'Invalid role' }, { status: 400 });
    }

    // Determine target company scope
    let targetCompanyId: number | null = null;
    const allowedGlobalRoles: UserRole[] = [UserRole.OWNER, UserRole.DEVELOPER, UserRole.SUPER_ADMIN, UserRole.ADMIN_UNIQUE , UserRole.MANAGER, UserRole.CLEANER];
    if (allowedGlobalRoles.includes(requesterRole)) {
      // Global roles can specify any companyId or create users without one
      targetCompanyId = bodyCompanyId ?? null;
    } else {
      const scopeCompanyId = requireCompanyScope(tokenUser);
      if (!scopeCompanyId) return NextResponse.json({ success: false, message: 'No company scope' }, { status: 403 });
      targetCompanyId = scopeCompanyId;

      // Managers cannot create admins/managers
      if (requesterRole === UserRole.MANAGER && (newUserRole === UserRole.COMPANY_ADMIN || newUserRole === UserRole.MANAGER || newUserRole === UserRole.DEVELOPER || newUserRole === UserRole.OWNER || newUserRole === UserRole.CLEANER)) {
        return NextResponse.json({ success: false, message: 'Insufficient permissions to create this role' }, { status: 403 });
      }

      // Company Admin cannot create higher roles or global roles
      if (requesterRole === UserRole.COMPANY_ADMIN && (newUserRole === UserRole.DEVELOPER || newUserRole === UserRole.OWNER || newUserRole === UserRole.SUPER_ADMIN || newUserRole === UserRole.CLEANER)) {
        return NextResponse.json({ success: false, message: 'Insufficient permissions to create this role' }, { status: 403 });
      }
    }

    // If targetCompanyId specified, ensure it exists
    if (targetCompanyId) {
      const company = await prisma.company.findUnique({ where: { id: targetCompanyId } });
      if (!company) return NextResponse.json({ success: false, message: 'Company not found' }, { status: 404 });

      if (newUserRole === UserRole.CLEANER) {
        const limit = await checkPlanLimit(targetCompanyId, 'cleaners');
        if (!limit.allowed) {
          return NextResponse.json({ success: false, message: limit.message }, { status: 403 });
        }
      }
      if (newUserRole === UserRole.MANAGER || newUserRole === UserRole.COMPANY_ADMIN) {
        const limit = await checkPlanLimit(targetCompanyId, 'managers');
        if (!limit.allowed) {
          return NextResponse.json({ success: false, message: limit.message }, { status: 403 });
        }
      }
    }

    const existing = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    if (existing) return NextResponse.json({ success: false, message: 'User already exists' }, { status: 409 });

    const passwordHash = await hashPassword(password);

    const createData: Record<string, unknown> = {
      email: email.toLowerCase(),
      passwordHash,
      firstName,
      lastName,
      role: newUserRole,
      companyId: targetCompanyId ?? undefined,
    };
    const payrollErr = applyPayrollUserFields(createData, {
      payrollWorkerType,
      hireDate,
      basicSalary,
      defaultHourlyRate,
      defaultPerVisitRate,
      salaryType,
      bankAccountNumber,
      bankSortCode,
      bankName,
      employeeId,
      taxId,
    });
    if (payrollErr) {
      return NextResponse.json({ success: false, message: payrollErr }, { status: 400 });
    }

    const user = await prisma.user.create({
      data: createData as any,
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

    // Send welcome email to the new user
    try {
      const company = targetCompanyId ? await prisma.company.findUnique({
        where: { id: targetCompanyId },
        select: { name: true },
      }) : null;

      const userName = `${firstName || ''} ${lastName || ''}`.trim() || email;
      await sendUserAccountCreatedEmail(
        email.toLowerCase(),
        userName,
        password, // Send the plain password for first login
        newUserRole,
        company?.name
      );
      console.log(`✅ Account creation email sent to ${email}`);
    } catch (emailError) {
      console.error('Error sending account creation email:', emailError);
      // Don't fail the user creation if email fails
    }

    return NextResponse.json({ success: true, data: { user } }, { status: 201 });
  } catch (error) {
    console.error('Users POST error:', error);
    return NextResponse.json({ success: false, message: 'Internal server error' }, { status: 500 });
  }
}

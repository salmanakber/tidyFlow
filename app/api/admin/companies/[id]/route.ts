import prisma from "@/lib/prisma"
import { requireAuth } from "@/lib/rbac"
import { UserRole } from "@prisma/client"
import { type NextRequest, NextResponse } from "next/server"

// GET /api/admin/companies/[id] - Get single company with billing and trial info
export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const auth = requireAuth(request)
    if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
    
    const { tokenUser } = auth
    const role = tokenUser.role as UserRole

    if (role !== UserRole.SUPER_ADMIN && role !== UserRole.OWNER && role !== UserRole.DEVELOPER) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 })
    }

    const companyId = parseInt(params.id)
    if (isNaN(companyId)) {
      return NextResponse.json({ success: false, error: "Invalid company ID" }, { status: 400 })
    }

    const company = await prisma.company.findUnique({
      where: { id: companyId },
      include: {
        billingRecords: {
          orderBy: { billingDate: 'desc' },
          take: 10,
        },
        users: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            phone: true,
            role: true,
            isActive: true,
            createdAt: true,
          },
          orderBy: [{ role: "asc" }, { createdAt: "asc" }],
        },
        properties: {
          select: {
            id: true,
            address: true,
            isActive: true,
          },
        },
        _count: {
          select: {
            users: true,
            properties: true,
            tasks: true,
            billingRecords: true,
          },
        },
      },
    })

    if (!company) {
      return NextResponse.json({ success: false, error: "Company not found" }, { status: 404 })
    }

    // Calculate trial status
    const now = new Date()
    const trialEndsAt = company.trialEndsAt
    const isTrialActive = company.isTrialActive && trialEndsAt && new Date(trialEndsAt) > now
    const daysRemaining = trialEndsAt && isTrialActive
      ? Math.ceil((new Date(trialEndsAt).getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
      : 0

    // Calculate total revenue
    const totalRevenue = company.billingRecords.reduce(
      (sum, record) => sum + Number(record.amountPaid || 0),
      0
    )

    const roleRank = (role: string) => {
      if (role === "OWNER") return 0
      if (role === "COMPANY_ADMIN") return 1
      if (role === "MANAGER") return 2
      if (role === "CLEANER") return 3
      return 9
    }
    const sortedUsers = [...company.users].sort((a, b) => {
      const diff = roleRank(a.role) - roleRank(b.role)
      if (diff !== 0) return diff
      return a.createdAt.getTime() - b.createdAt.getTime()
    })
    const owner = sortedUsers.find((u) => u.role === "OWNER") || null
    const managers = sortedUsers
      .filter((u) => u.role === "MANAGER" || u.role === "COMPANY_ADMIN")
      .slice(0, 3)

    const mapUser = (u: (typeof sortedUsers)[number]) => ({
      id: u.id,
      email: u.email,
      firstName: u.firstName,
      lastName: u.lastName,
      phone: u.phone,
      role: u.role,
      isActive: u.isActive,
      createdAt: u.createdAt.toISOString(),
    })

    // Format response
    const formattedCompany = {
      id: company.id,
      name: company.name,
      planTier: company.planTier,
      subscriptionStatus: company.subscriptionStatus,
      basePrice: Number(company.basePrice),
      propertyCount: company.propertyCount,
      isTrialActive,
      trialEndsAt: trialEndsAt?.toISOString(),
      daysRemaining,
      createdAt: company.createdAt.toISOString(),
      updatedAt: company.updatedAt.toISOString(),
      stats: {
        users: company._count.users,
        properties: company._count.properties,
        tasks: company._count.tasks,
        billingRecords: company._count.billingRecords,
      },
      totalRevenue,
      billingRecords: company.billingRecords.map(record => ({
        id: record.id,
        status: record.status,
        amountPaid: Number(record.amountPaid),
        amountDue: Number(record.amountDue),
        billingDate: record.billingDate?.toISOString(),
        nextBillingDate: record.nextBillingDate?.toISOString(),
        propertyCount: record.propertyCount,
        isTrialPeriod: record.isTrialPeriod,
        trialEndsAt: record.trialEndsAt?.toISOString(),
        createdAt: record.createdAt.toISOString(),
      })),
      owner: owner ? mapUser(owner) : null,
      managers: managers.map(mapUser),
      keyPeople: [
        ...(owner ? [mapUser(owner)] : []),
        ...managers.map(mapUser),
      ],
      users: sortedUsers.map(mapUser),
      properties: company.properties,
    }

    return NextResponse.json({
      success: true,
      data: formattedCompany,
    })
  } catch (error) {
    console.error("Error fetching company:", error)
    return NextResponse.json({ success: false, error: "Failed to fetch company" }, { status: 500 })
  }
}

// PATCH /api/admin/companies/[id] - Update company
export async function PATCH(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const auth = requireAuth(request)
    if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
    
    const { tokenUser } = auth
    const role = tokenUser.role as UserRole

    if (role !== UserRole.SUPER_ADMIN && role !== UserRole.OWNER && role !== UserRole.DEVELOPER) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 })
    }

    const companyId = parseInt(params.id)
    if (isNaN(companyId)) {
      return NextResponse.json({ success: false, error: "Invalid company ID" }, { status: 400 })
    }

    const body = await request.json()
    const {
      name,
      basePrice,
      subscriptionStatus,
      isTrialActive,
      trialEndsAt,
      planTier,
      bypassBilling,
      assignUser,
      billingRecordUpdates,
    } = body

    // Handle user assignment if provided
    if (assignUser) {
      const { userId, role: userRole } = assignUser
      
      if (!userId || !userRole) {
        return NextResponse.json({ success: false, error: "User ID and role are required for assignment" }, { status: 400 })
      }

      // Validate user exists
      const user = await prisma.user.findUnique({
        where: { id: parseInt(userId) },
        select: { id: true, companyId: true, email: true },
      })

      if (!user) {
        return NextResponse.json({ success: false, error: "User not found" }, { status: 404 })
      }

      // Check if user already belongs to another company
      if (user.companyId && user.companyId !== companyId) {
        return NextResponse.json({ 
          success: false, 
          error: `User already belongs to another company (Company ID: ${user.companyId})` 
        }, { status: 400 })
      }

      // Validate role
      if (!['OWNER', 'CLEANER', 'MANAGER'].includes(userRole.toUpperCase())) {
        return NextResponse.json({ success: false, error: "Invalid role. Allowed roles: OWNER, CLEANER, MANAGER" }, { status: 400 })
      }

      // Assign user to company with role
      await prisma.user.update({
        where: { id: parseInt(userId) },
        data: { 
          companyId: companyId,
          role: userRole.toUpperCase() as UserRole,
        },
      })

      return NextResponse.json({
        success: true,
        message: "User assigned to company successfully",
      })
    }

    // Handle billing record updates if provided
    if (billingRecordUpdates && Array.isArray(billingRecordUpdates)) {
      for (const update of billingRecordUpdates) {
        if (update.id) {
          const billingUpdateData: any = {};
          if (update.status !== undefined) billingUpdateData.status = update.status;
          if (update.amountPaid !== undefined) billingUpdateData.amountPaid = update.amountPaid;
          if (update.amountDue !== undefined) billingUpdateData.amountDue = update.amountDue;
          if (update.billingDate !== undefined) billingUpdateData.billingDate = update.billingDate ? new Date(update.billingDate) : null;
          if (update.nextBillingDate !== undefined) billingUpdateData.nextBillingDate = update.nextBillingDate ? new Date(update.nextBillingDate) : null;
          
          await prisma.billingRecord.update({
            where: { id: update.id },
            data: billingUpdateData,
          });
        }
      }
    }

    // Regular company update
    const updateData: any = {}
    if (name !== undefined) updateData.name = name
    if (basePrice !== undefined) updateData.basePrice = basePrice
    if (subscriptionStatus !== undefined) updateData.subscriptionStatus = subscriptionStatus
    if (isTrialActive !== undefined) updateData.isTrialActive = isTrialActive
    if (trialEndsAt !== undefined) updateData.trialEndsAt = trialEndsAt ? new Date(trialEndsAt) : null

    if (planTier !== undefined) {
      const tier = String(planTier).toUpperCase()
      if (!["STARTUP", "STANDARD", "PREMIUM"].includes(tier)) {
        return NextResponse.json({ success: false, error: "Invalid plan tier" }, { status: 400 })
      }
      updateData.planTier = tier
      updateData.pendingPlanTier = null
      updateData.pendingPlanEffectiveAt = null
    }

    // Complimentary / billing bypass — grant active access without Stripe
    if (bypassBilling === true) {
      updateData.subscriptionStatus = "active"
      updateData.isTrialActive = false
      updateData.trialEndsAt = null
      updateData.pendingPlanTier = null
      updateData.pendingPlanEffectiveAt = null
    }

    const company = await prisma.company.update({
      where: { id: companyId },
      data: updateData,
    })

    if (planTier !== undefined) {
      const { enableAiWorkforceForPlan } = await import("@/lib/coowner/plan-access")
      await enableAiWorkforceForPlan(company.id, company.planTier)
    }

    return NextResponse.json({
      success: true,
      data: company,
    })
  } catch (error) {
    console.error("Error updating company:", error)
    return NextResponse.json({ success: false, error: "Failed to update company" }, { status: 500 })
  }
}



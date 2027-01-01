import prisma from "@/lib/prisma"
import { requireAuth } from "@/lib/rbac"
import { UserRole } from "@prisma/client"
import { type NextRequest, NextResponse } from "next/server"

export async function GET(request: NextRequest) {
  try {
    const auth = requireAuth(request)
    if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
    const { tokenUser } = auth
    const role = tokenUser.role as UserRole

    if (
      role !== UserRole.SUPER_ADMIN &&
      role !== UserRole.ADMIN_UNIQUE &&
      role !== UserRole.DEVELOPER
    ) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 })
    }

    const companies = await prisma.company.findMany({
      include: {
        billingRecords: {
          orderBy: { createdAt: 'desc' },
          take: 1, // Get latest billing record
        },
        users: {
          where: { role: { in: [UserRole.OWNER, UserRole.MANAGER, UserRole.COMPANY_ADMIN] } },
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            role: true,
            isActive: true,
            phone: true,
          },
          orderBy: [{ role: "asc" }, { createdAt: "asc" }],
          take: 8,
        },
        _count: {
          select: {
            properties: true,
            users: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    })

    // Get pricePerUnit from SystemSetting
    let pricePerUnit = 1.00;
    try {
      const pricePerPropertySetting = await prisma.systemSetting.findUnique({
        where: { key: 'price_per_property' },
      });
      if (pricePerPropertySetting) {
        pricePerUnit = parseFloat(pricePerPropertySetting.value) || 1.00;
      } else {
        pricePerUnit = parseFloat(process.env.PRICE_PER_PROPERTY || '1');
      }
    } catch (error) {
      console.warn('Failed to fetch price_per_property from settings:', error);
    }

    // Format companies with billing info
    const formattedCompanies = companies.map(company => {
      const latestBilling = company.billingRecords[0];
      // Calculate monthly cost from basePrice + propertyCount * pricePerUnit
      const propertyCount = company._count.properties || 0;
      const monthlyCost = Number(company.basePrice || 0) + (propertyCount * pricePerUnit);
      const owner = company.users.find((u) => u.role === UserRole.OWNER) || null
      const managers = company.users.filter(
        (u) => u.role === UserRole.MANAGER || u.role === UserRole.COMPANY_ADMIN
      ).slice(0, 3)
      
      return {
        id: company.id,
        name: company.name,
        email: owner?.email || null,
        plan_tier: company.planTier || null,
        subscription_status: company.subscriptionStatus || 'inactive',
        is_trial_active: !!company.isTrialActive,
        trial_ends_at: company.trialEndsAt?.toISOString() || null,
        monthly_cost: monthlyCost,
        properties_count: propertyCount,
        users_count: company._count.users || 0,
        created_at: company.createdAt.toISOString(),
        owner: owner
          ? {
              id: owner.id,
              email: owner.email,
              firstName: owner.firstName,
              lastName: owner.lastName,
              phone: owner.phone,
              isActive: owner.isActive,
            }
          : null,
        managers: managers.map((m) => ({
          id: m.id,
          email: m.email,
          firstName: m.firstName,
          lastName: m.lastName,
          role: m.role,
          phone: m.phone,
          isActive: m.isActive,
        })),
      };
    });

    return NextResponse.json({
      success: true,
      data: formattedCompanies,
    })
  } catch (error) {
    console.error("Error fetching companies:", error)
    return NextResponse.json({ success: false, error: "Failed to fetch companies" }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = requireAuth(request)
    if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
    const { tokenUser } = auth
    const role = tokenUser.role as UserRole

    if (role !== UserRole.SUPER_ADMIN && role !== UserRole.OWNER && role !== UserRole.DEVELOPER) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 })
    }

    const { name, basePrice, subscriptionStatus, isTrialActive, trialEndsAt, userId } = await request.json()

    if (!name) {
      return NextResponse.json({ success: false, error: "Company name is required" }, { status: 400 })
    }

    // If userId is provided, verify the user exists
    if (userId) {
      const user = await prisma.user.findUnique({
        where: { id: Number(userId) },
        select: { id: true, companyId: true },
      });

      if (!user) {
        return NextResponse.json({ success: false, error: "User not found" }, { status: 404 });
      }

      // If user already has a company, don't override (or you could update if needed)
      if (user.companyId) {
        return NextResponse.json({ success: false, error: "User already belongs to a company" }, { status: 400 });
      }
    }

    // Create company
    const result = await prisma.company.create({
      data: {
        name,
        basePrice: basePrice ? parseFloat(basePrice) : 55.00,
        subscriptionStatus: subscriptionStatus || "active",
        isTrialActive: isTrialActive || false,
        trialEndsAt: trialEndsAt ? new Date(trialEndsAt) : null,
      },
    })

    // Assign user to company if userId provided
    if (userId) {
      await prisma.user.update({
        where: { id: Number(userId) },
        data: { companyId: result.id },
      });
    }

    return NextResponse.json({
      success: true,
      data: result,
    })
  } catch (error) {
    console.error("Error creating company:", error)
    return NextResponse.json({ success: false, error: "Failed to create company" }, { status: 500 })
  }
}

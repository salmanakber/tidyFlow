import { NextRequest, NextResponse } from "next/server"
import { randomUUID } from "crypto"
import jwt from "jsonwebtoken"
import prisma from "@/lib/prisma"
import { requireAuth } from "@/lib/rbac"
import { UserRole } from "@prisma/client"
import { getAppOrigin } from "@/lib/domains"
import { buildCompanySlug } from "@/lib/company-slug"
import { logAudit } from "@/lib/audit"

export const dynamic = "force-dynamic"

const PLATFORM_ROLES = new Set<UserRole>([
  UserRole.SUPER_ADMIN,
  UserRole.DEVELOPER,
  UserRole.ADMIN_UNIQUE,
])

const TARGET_ROLE_ORDER = ["OWNER", "COMPANY_ADMIN", "MANAGER"] as const
const EXCHANGE_TTL_SEC = 120

function jwtSecret() {
  return process.env.JWT_SECRET || "your-secret-key-change-in-production"
}

/**
 * Create a one-time "login as company" exchange link for platform admins.
 * Open the returned URL in a new Incognito/Private window so the admin session stays intact.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const auth = requireAuth(request)
    if (!auth) {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
    }

    const role = auth.tokenUser.role as UserRole
    if (!PLATFORM_ROLES.has(role)) {
      return NextResponse.json(
        { success: false, message: "Only platform admins can login as a company." },
        { status: 403 }
      )
    }

    const companyId = parseInt(params.id, 10)
    if (!Number.isFinite(companyId) || companyId <= 0) {
      return NextResponse.json({ success: false, message: "Invalid company ID" }, { status: 400 })
    }

    const company = await prisma.company.findUnique({
      where: { id: companyId },
      select: {
        id: true,
        name: true,
        users: {
          where: {
            isActive: true,
            role: { in: [UserRole.OWNER, UserRole.COMPANY_ADMIN, UserRole.MANAGER] },
          },
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            role: true,
            companyId: true,
            isActive: true,
          },
          orderBy: { createdAt: "asc" },
        },
      },
    })

    if (!company) {
      return NextResponse.json({ success: false, message: "Company not found" }, { status: 404 })
    }

    const target =
      TARGET_ROLE_ORDER.map((r) => company.users.find((u) => u.role === r)).find(Boolean) || null

    if (!target) {
      return NextResponse.json(
        {
          success: false,
          message:
            "This company has no active owner or manager to login as. Attach an owner first.",
        },
        { status: 400 }
      )
    }

    const jti = randomUUID()
    const expiresAt = new Date(Date.now() + EXCHANGE_TTL_SEC * 1000)

    const settingValue = JSON.stringify({
      jti,
      companyId: company.id,
      targetUserId: target.id,
      adminUserId: auth.tokenUser.userId,
      expiresAt: expiresAt.toISOString(),
    })

    await prisma.systemSetting.upsert({
      where: { key: `impersonate_ot_${jti}` },
      create: {
        key: `impersonate_ot_${jti}`,
        value: settingValue,
        category: "security",
        description: "One-time company impersonation exchange token",
        updatedBy: auth.tokenUser.userId,
      },
      update: {
        value: settingValue,
        category: "security",
        updatedBy: auth.tokenUser.userId,
      },
    })

    const exchangeToken = jwt.sign(
      {
        typ: "company_impersonate",
        jti,
        companyId: company.id,
        targetUserId: target.id,
        adminUserId: auth.tokenUser.userId,
      },
      jwtSecret(),
      { expiresIn: EXCHANGE_TTL_SEC }
    )

    const slug = buildCompanySlug({ id: company.id, name: company.name })
    const appOrigin = getAppOrigin()
    // Prefer same-origin relative path when the admin UI is already on app origin
    // Public route (not under /admin) so private windows are not bounced to /login
    const path = `/impersonate?t=${encodeURIComponent(exchangeToken)}`
    const url = `${appOrigin}${path}`

    await logAudit({
      companyId: company.id,
      userId: auth.tokenUser.userId,
      action: "impersonate_start",
      entityType: "company",
      entityId: company.id,
      newValues: {
        targetUserId: target.id,
        targetEmail: target.email,
        targetRole: target.role,
        jti,
        expiresAt: expiresAt.toISOString(),
      },
      ipAddress: request.headers.get("x-forwarded-for") || request.headers.get("x-real-ip") || undefined,
      userAgent: request.headers.get("user-agent") || undefined,
    })

    return NextResponse.json({
      success: true,
      data: {
        url,
        path,
        expiresInSeconds: EXCHANGE_TTL_SEC,
        expiresAt: expiresAt.toISOString(),
        company: { id: company.id, name: company.name, slug },
        asUser: {
          id: target.id,
          email: target.email,
          firstName: target.firstName,
          lastName: target.lastName,
          role: target.role,
        },
        note:
          "Open this link in an Incognito/Private window so your admin session is not replaced.",
      },
    })
  } catch (error) {
    console.error("Impersonate create error:", error)
    const detail = error instanceof Error ? error.message : "Unknown error"
    return NextResponse.json(
      {
        success: false,
        message:
          process.env.NODE_ENV === "production"
            ? "Could not create login-as-company link"
            : `Could not create login-as-company link: ${detail}`,
      },
      { status: 500 }
    )
  }
}

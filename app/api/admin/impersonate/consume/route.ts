import { NextRequest, NextResponse } from "next/server"
import jwt from "jsonwebtoken"
import prisma from "@/lib/prisma"
import { generateToken } from "@/lib/auth"
import { buildCompanySlug } from "@/lib/company-slug"
import { logAudit } from "@/lib/audit"

export const dynamic = "force-dynamic"

function jwtSecret() {
  return process.env.JWT_SECRET || "your-secret-key-change-in-production"
}

type ExchangePayload = {
  typ?: string
  jti?: string
  companyId?: number
  targetUserId?: number
  adminUserId?: number
}

/**
 * Exchange a one-time impersonation token for a real company workspace session.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}))
    const raw = String(body.token || "").trim()
    if (!raw) {
      return NextResponse.json({ success: false, message: "Missing token" }, { status: 400 })
    }

    let decoded: ExchangePayload
    try {
      decoded = jwt.verify(raw, jwtSecret()) as ExchangePayload
    } catch {
      return NextResponse.json(
        { success: false, message: "This login link is invalid or expired. Generate a new one." },
        { status: 400 }
      )
    }

    if (decoded.typ !== "company_impersonate" || !decoded.jti || !decoded.targetUserId || !decoded.companyId) {
      return NextResponse.json({ success: false, message: "Invalid impersonation token" }, { status: 400 })
    }

    const settingKey = `impersonate_ot_${decoded.jti}`
    const setting = await prisma.systemSetting.findUnique({ where: { key: settingKey } })
    if (!setting?.value) {
      return NextResponse.json(
        { success: false, message: "This login link was already used or revoked. Generate a new one." },
        { status: 400 }
      )
    }

    let stored: {
      companyId?: number
      targetUserId?: number
      adminUserId?: number
      expiresAt?: string
    } = {}
    try {
      stored = JSON.parse(setting.value)
    } catch {
      stored = {}
    }

    if (
      stored.companyId !== decoded.companyId ||
      stored.targetUserId !== decoded.targetUserId ||
      (stored.expiresAt && new Date(stored.expiresAt).getTime() < Date.now())
    ) {
      await prisma.systemSetting.delete({ where: { key: settingKey } }).catch(() => null)
      return NextResponse.json(
        { success: false, message: "This login link is no longer valid." },
        { status: 400 }
      )
    }

    // One-time use
    await prisma.systemSetting.delete({ where: { key: settingKey } }).catch(() => null)

    const user = await prisma.user.findUnique({
      where: { id: decoded.targetUserId },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        companyId: true,
        isActive: true,
        company: {
          select: {
            id: true,
            name: true,
            subscriptionStatus: true,
            planTier: true,
            isTrialActive: true,
            trialEndsAt: true,
          },
        },
      },
    })

    if (!user || !user.isActive || user.companyId !== decoded.companyId) {
      return NextResponse.json(
        { success: false, message: "Target user is unavailable for this company." },
        { status: 400 }
      )
    }

    const sessionToken = generateToken({
      userId: user.id,
      email: user.email,
      role: user.role,
      companyId: user.companyId || undefined,
      portal: "admin",
      impersonatedBy: decoded.adminUserId,
      impersonation: true,
    } as any)

    const slug = buildCompanySlug({
      id: user.companyId!,
      name: user.company?.name || `company-${user.companyId}`,
    })

    const status = String(user.company?.subscriptionStatus || "").toLowerCase()
    const trialOk =
      !!user.company?.isTrialActive &&
      !!user.company?.trialEndsAt &&
      new Date(user.company.trialEndsAt).getTime() > Date.now()
    const hasPlan = ["STARTUP", "STANDARD", "PREMIUM"].includes(
      String(user.company?.planTier || "").toUpperCase()
    )
    const entitled =
      trialOk ||
      (["active", "trialing", "past_due", "canceling"].includes(status) && hasPlan)

    let path = `/${slug}/dashboard`
    if (!entitled) {
      path = "/account/billing?tab=plans&from=impersonate"
    }

    await logAudit({
      companyId: decoded.companyId,
      userId: decoded.adminUserId || user.id,
      action: "impersonate_consume",
      entityType: "company",
      entityId: decoded.companyId,
      newValues: {
        targetUserId: user.id,
        targetEmail: user.email,
        targetRole: user.role,
        path,
      },
      ipAddress: request.headers.get("x-forwarded-for") || request.headers.get("x-real-ip") || undefined,
      userAgent: request.headers.get("user-agent") || undefined,
    })

    const response = NextResponse.json({
      success: true,
      data: {
        token: sessionToken,
        path,
        user: {
          id: user.id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          role: user.role,
          companyId: user.companyId,
          impersonation: true,
          impersonatedBy: decoded.adminUserId,
        },
        company: {
          id: user.companyId,
          name: user.company?.name,
          slug,
          subscriptionStatus: user.company?.subscriptionStatus,
          planTier: user.company?.planTier,
          isTrialActive: user.company?.isTrialActive,
          trialEndsAt: user.company?.trialEndsAt,
        },
      },
    })

    response.cookies.set("authToken", sessionToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 8,
    })

    return response
  } catch (error) {
    console.error("Impersonate consume error:", error)
    return NextResponse.json(
      { success: false, message: "Could not complete login-as-company" },
      { status: 500 }
    )
  }
}

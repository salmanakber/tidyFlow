import { type NextRequest, NextResponse } from "next/server"
import { UserRole } from "@prisma/client"
import prisma from "@/lib/prisma"
import { requireAuth } from "@/lib/rbac"
import { hashPassword } from "@/lib/auth"
import { sendUserAccountCreatedEmail } from "@/lib/email"
import { getTrialDays } from "@/lib/trial-settings"
import { upsertCompanyInvoiceSettings } from "@/lib/invoice-settings"
import { uploadCompanyLogoToCloudinary } from "@/lib/cloudinary"
import { buildCompanySlug } from "@/lib/company-slug"
import { logAudit } from "@/lib/audit"
import crypto from "crypto"

function canProvision(role: UserRole) {
  return (
    role === UserRole.SUPER_ADMIN ||
    role === UserRole.DEVELOPER ||
    role === UserRole.ADMIN_UNIQUE ||
    role === UserRole.OWNER
  )
}

function str(v: FormDataEntryValue | null | undefined): string {
  if (v == null) return ""
  return String(v).trim()
}

function bool(v: FormDataEntryValue | null | undefined, fallback = false): boolean {
  if (v == null || v === "") return fallback
  const s = String(v).toLowerCase()
  return s === "1" || s === "true" || s === "yes" || s === "on"
}

function generateTempPassword() {
  const raw = crypto.randomBytes(9).toString("base64url")
  return `Tf-${raw.slice(0, 10)}!`
}

/**
 * POST /api/admin/provision-account
 * One-shot: create company (trial + plan) + owner user + profile/invoice settings + optional logo.
 * Accepts multipart/form-data (logo) or JSON.
 */
export async function POST(request: NextRequest) {
  const auth = requireAuth(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })

  const role = auth.tokenUser.role as UserRole
  if (!canProvision(role)) {
    return NextResponse.json(
      { success: false, message: "Only platform admins can provision accounts" },
      { status: 403 }
    )
  }

  try {
    const contentType = request.headers.get("content-type") || ""
    let body: Record<string, any> = {}
    let logoFile: File | null = null

    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData()
      for (const [key, value] of form.entries()) {
        if (key === "logo" && value instanceof File && value.size > 0) {
          logoFile = value
        } else if (!(value instanceof File)) {
          body[key] = value
        }
      }
    } else {
      body = await request.json()
    }

    const companyName = str(body.companyName || body.name)
    const ownerEmail = str(body.ownerEmail || body.email).toLowerCase()
    const ownerFirstName = str(body.ownerFirstName || body.firstName)
    const ownerLastName = str(body.ownerLastName || body.lastName)

    if (!companyName) {
      return NextResponse.json({ success: false, message: "Company name is required" }, { status: 400 })
    }
    if (!ownerEmail || !ownerEmail.includes("@")) {
      return NextResponse.json({ success: false, message: "Valid owner email is required" }, { status: 400 })
    }
    if (!ownerFirstName || !ownerLastName) {
      return NextResponse.json(
        { success: false, message: "Owner first and last name are required" },
        { status: 400 }
      )
    }

    const existing = await prisma.user.findUnique({ where: { email: ownerEmail } })
    if (existing) {
      return NextResponse.json(
        { success: false, message: "A user with this email already exists" },
        { status: 409 }
      )
    }

    let password = str(body.ownerPassword || body.password)
    const passwordGenerated = !password
    if (!password) password = generateTempPassword()
    if (password.length < 8) {
      return NextResponse.json(
        { success: false, message: "Password must be at least 8 characters" },
        { status: 400 }
      )
    }

    const planTierRaw = str(body.planTier || "STANDARD").toUpperCase()
    const planTier =
      planTierRaw === "STARTUP" || planTierRaw === "PREMIUM" || planTierRaw === "STANDARD"
        ? planTierRaw
        : "STANDARD"

    const defaultTrialDays = await getTrialDays()
    const trialDays = Math.min(
      365,
      Math.max(0, Number(body.trialDays ?? defaultTrialDays) || defaultTrialDays)
    )
    const isTrialActive = bool(body.isTrialActive, true)
    const trialEndsAt = isTrialActive
      ? new Date(Date.now() + trialDays * 24 * 60 * 60 * 1000)
      : null

    const subscriptionStatus = str(body.subscriptionStatus) || (isTrialActive ? "trialing" : "active")
    const basePrice = Number(body.basePrice)
    const timezone = str(body.timezone) || "UTC"
    const currency = str(body.currency) || "USD"
    const addressCountry = str(body.addressCountry) || "GB"
    const companyDisplayName = str(body.companyDisplayName) || companyName
    const address = str(body.address)
    const companyPhone = str(body.companyPhone || body.phone)
    const companyEmail = str(body.companyEmail) || ownerEmail
    const website = str(body.website)
    const taxRegistrationNumber = str(body.taxRegistrationNumber)
    const ownerPhone = str(body.ownerPhone)
    const sendWelcomeEmail = bool(body.sendWelcomeEmail, true)
    const notes = str(body.notes)

    const passwordHash = await hashPassword(password)

    const result = await prisma.$transaction(async (tx) => {
      const company = await tx.company.create({
        data: {
          name: companyName,
          planTier,
          basePrice: Number.isFinite(basePrice) && basePrice > 0 ? basePrice : 55,
          subscriptionStatus,
          isTrialActive,
          trialEndsAt,
        },
      })

      const user = await tx.user.create({
        data: {
          email: ownerEmail,
          passwordHash,
          firstName: ownerFirstName,
          lastName: ownerLastName,
          phone: ownerPhone || null,
          role: UserRole.OWNER,
          companyId: company.id,
          isActive: true,
        },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          role: true,
          companyId: true,
        },
      })

      await tx.adminConfiguration.upsert({
        where: { companyId: company.id },
        create: {
          companyId: company.id,
          timezone,
          currency,
          addressCountry,
        },
        update: {
          timezone,
          currency,
          addressCountry,
        },
      })

      return { company, user }
    })

    await upsertCompanyInvoiceSettings(result.company.id, {
      companyDisplayName,
      address: address || null,
      phone: companyPhone || null,
      email: companyEmail || null,
      website: website || null,
      taxRegistrationNumber: taxRegistrationNumber || null,
    })

    let logoUrl: string | null = null
    if (logoFile) {
      try {
        const buffer = Buffer.from(await logoFile.arrayBuffer())
        const upload = await uploadCompanyLogoToCloudinary(buffer, result.company.id)
        if (upload.success && upload.secureUrl) {
          logoUrl = upload.secureUrl
          await upsertCompanyInvoiceSettings(result.company.id, { logoUrl })
        }
      } catch (err) {
        console.warn("Provision logo upload failed:", err)
      }
    }

    if (sendWelcomeEmail) {
      try {
        await sendUserAccountCreatedEmail(
          ownerEmail,
          [ownerFirstName, ownerLastName].filter(Boolean).join(" "),
          password,
          "OWNER",
          companyName
        )
      } catch (err) {
        console.warn("Welcome email failed:", err)
      }
    }

    await logAudit({
      companyId: result.company.id,
      userId: auth.tokenUser.userId,
      action: "create",
      entityType: "company",
      entityId: result.company.id,
      newValues: {
        provisioned: true,
        planTier,
        isTrialActive,
        trialDays,
        ownerUserId: result.user.id,
        notes: notes || undefined,
      },
    })

    const slug = buildCompanySlug(result.company)

    return NextResponse.json({
      success: true,
      data: {
        company: {
          id: result.company.id,
          name: result.company.name,
          planTier: result.company.planTier,
          subscriptionStatus: result.company.subscriptionStatus,
          isTrialActive: result.company.isTrialActive,
          trialEndsAt: result.company.trialEndsAt,
          slug,
          workspaceUrl: `/${slug}/dashboard`,
        },
        owner: result.user,
        logoUrl,
        passwordGenerated,
        temporaryPassword: passwordGenerated ? password : undefined,
        profile: {
          companyDisplayName,
          address,
          phone: companyPhone,
          email: companyEmail,
          website,
          timezone,
          currency,
          addressCountry,
        },
      },
    })
  } catch (error) {
    console.error("Provision account error:", error)
    return NextResponse.json(
      { success: false, message: "Failed to provision account" },
      { status: 500 }
    )
  }
}

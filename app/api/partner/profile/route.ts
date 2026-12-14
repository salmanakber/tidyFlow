import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { isValidPassword } from "@/lib/auth"
import {
  hashPartnerPassword,
  requirePartnerAuth,
  serializePartner,
  verifyPartnerPassword,
} from "@/lib/partners"
import { sanitizePartnerPasswordInput } from "@/lib/partner-emails"

export const dynamic = "force-dynamic"

/** GET /api/partner/profile */
export async function GET(request: NextRequest) {
  const auth = requirePartnerAuth(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })

  const partner = await (prisma as any).partner.findUnique({ where: { id: auth.partnerId } })
  if (!partner) return NextResponse.json({ success: false, message: "Not found" }, { status: 404 })

  return NextResponse.json({ success: true, data: serializePartner(partner) })
}

/** PATCH /api/partner/profile — update profile fields and/or password */
export async function PATCH(request: NextRequest) {
  const auth = requirePartnerAuth(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })

  try {
    const body = await request.json()
    const partner = await (prisma as any).partner.findUnique({ where: { id: auth.partnerId } })
    if (!partner) return NextResponse.json({ success: false, message: "Not found" }, { status: 404 })

    const data: Record<string, unknown> = {}

    if (body.firstName !== undefined) {
      data.firstName = String(body.firstName || "").trim() || null
    }
    if (body.lastName !== undefined) {
      data.lastName = String(body.lastName || "").trim() || null
    }
    if (body.companyName !== undefined) {
      data.companyName = String(body.companyName || "").trim() || null
    }
    if (body.phone !== undefined) {
      data.phone = String(body.phone || "").trim() || null
    }
    if (body.payoutDetails !== undefined) {
      data.payoutDetails = String(body.payoutDetails || "").trim() || null
    }
    if (body.profileImage !== undefined) {
      const url = body.profileImage == null ? null : String(body.profileImage).trim()
      if (url && !/^https?:\/\//i.test(url)) {
        return NextResponse.json(
          { success: false, message: "Invalid profile image URL" },
          { status: 400 }
        )
      }
      data.profileImage = url || null
    }

    const newPasswordRaw = body.newPassword != null ? String(body.newPassword) : ""
    const newPassword = sanitizePartnerPasswordInput(newPasswordRaw)
    if (newPassword) {
      const currentPassword = sanitizePartnerPasswordInput(String(body.currentPassword || ""))
      if (!currentPassword) {
        return NextResponse.json(
          { success: false, message: "Current password is required to set a new password" },
          { status: 400 }
        )
      }
      const ok = await verifyPartnerPassword(currentPassword, partner.passwordHash)
      if (!ok) {
        return NextResponse.json(
          { success: false, message: "Current password is incorrect" },
          { status: 400 }
        )
      }
      const strength = isValidPassword(newPassword)
      if (!strength.valid) {
        return NextResponse.json(
          { success: false, message: strength.message || "Password is too weak" },
          { status: 400 }
        )
      }
      data.passwordHash = await hashPartnerPassword(newPassword)
    }

    if (Object.keys(data).length === 0) {
      return NextResponse.json({ success: false, message: "No changes provided" }, { status: 400 })
    }

    const updated = await (prisma as any).partner.update({
      where: { id: auth.partnerId },
      data,
    })

    return NextResponse.json({
      success: true,
      data: serializePartner(updated),
      message: newPassword ? "Profile and password updated" : "Profile updated",
    })
  } catch (e: any) {
    return NextResponse.json(
      { success: false, message: e?.message || "Failed to update profile" },
      { status: 500 }
    )
  }
}

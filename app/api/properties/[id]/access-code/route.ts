import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requireAuth, requireCompanyScope, isManagerPlusRole } from "@/lib/rbac"
import { requireActiveSubscription } from "@/lib/subscription"
import { UserRole } from "@prisma/client"
import {
  applyPropertyAccessFromBody,
  parseAccessCodeInput,
  parseAccessNoteInput,
  revealPropertyAccessForManager,
} from "@/lib/property-access"

export const dynamic = "force-dynamic"

type Ctx = { params: { id: string } }

function requestMeta(request: NextRequest) {
  return {
    ipAddress: request.headers.get("x-forwarded-for") || undefined,
    userAgent: request.headers.get("user-agent") || undefined,
  }
}

async function scopedProperty(id: number, role: string, companyId?: number | null) {
  return prisma.property.findFirst({
    where: {
      id,
      ...(role !== "SUPER_ADMIN" && role !== "DEVELOPER" && companyId ? { companyId } : {}),
    },
    select: { id: true, companyId: true },
  })
}

export async function GET(request: NextRequest, { params }: Ctx) {
  const auth = requireAuth(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })

  const subscriptionCheck = await requireActiveSubscription(auth.tokenUser)
  if (!subscriptionCheck.allowed) {
    return NextResponse.json({ success: false, message: subscriptionCheck.message }, { status: 403 })
  }

  const id = Number(params.id)
  if (!id) return NextResponse.json({ success: false, message: "Invalid id" }, { status: 400 })

  const role = auth.tokenUser.role as UserRole
  const companyId = requireCompanyScope(auth.tokenUser) || auth.tokenUser.companyId
  const result = await revealPropertyAccessForManager({
    propertyId: id,
    userId: auth.tokenUser.userId,
    role,
    companyId,
    ...requestMeta(request),
  })
  if (result.ok === false) {
    return NextResponse.json({ success: false, message: result.message }, { status: result.status })
  }
  return NextResponse.json({ success: true, data: result.data })
}

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const auth = requireAuth(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })

  const role = auth.tokenUser.role as UserRole
  if (!isManagerPlusRole(role)) {
    return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 })
  }

  const subscriptionCheck = await requireActiveSubscription(auth.tokenUser)
  if (!subscriptionCheck.allowed) {
    return NextResponse.json({ success: false, message: subscriptionCheck.message }, { status: 403 })
  }

  const id = Number(params.id)
  if (!id) return NextResponse.json({ success: false, message: "Invalid id" }, { status: 400 })

  const companyId = requireCompanyScope(auth.tokenUser) || auth.tokenUser.companyId
  const property = await scopedProperty(id, role, companyId)
  if (!property) {
    return NextResponse.json({ success: false, message: "Property not found" }, { status: 404 })
  }

  try {
    const body = await request.json().catch(() => ({}))
    parseAccessCodeInput(body.accessCode !== undefined ? body.accessCode : body.code)
    parseAccessNoteInput(body.accessNote !== undefined ? body.accessNote : body.note)
    await applyPropertyAccessFromBody(
      id,
      {
        accessCode: body.accessCode !== undefined ? body.accessCode : body.code,
        accessNote: body.accessNote !== undefined ? body.accessNote : body.note,
      },
      { userId: auth.tokenUser.userId, companyId: property.companyId, role }
    )
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error?.message || "Could not save access code" },
      { status: 400 }
    )
  }

  const saved = await revealPropertyAccessForManager({
    propertyId: id,
    userId: auth.tokenUser.userId,
    role,
    companyId,
    ...requestMeta(request),
  })
  if (saved.ok === false) {
    return NextResponse.json({ success: false, message: saved.message }, { status: saved.status })
  }
  return NextResponse.json({ success: true, data: saved.data })
}

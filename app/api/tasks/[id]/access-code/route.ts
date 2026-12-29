import { NextRequest, NextResponse } from "next/server"
import { requireAuth, requireCompanyScope } from "@/lib/rbac"
import { revealPropertyAccessForTask } from "@/lib/property-access"

export const dynamic = "force-dynamic"

type Ctx = { params: { id: string } }

function requestMeta(request: NextRequest) {
  return {
    ipAddress: request.headers.get("x-forwarded-for") || undefined,
    userAgent: request.headers.get("user-agent") || undefined,
  }
}

/**
 * GET — reveal the property's manual access code.
 * Cleaners must be assigned to an active or upcoming job. Each reveal is logged.
 */
export async function GET(request: NextRequest, { params }: Ctx) {
  const auth = requireAuth(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })

  const id = Number(params.id)
  if (!id) return NextResponse.json({ success: false, message: "Invalid id" }, { status: 400 })

  const companyId = requireCompanyScope(auth.tokenUser) || auth.tokenUser.companyId
  const result = await revealPropertyAccessForTask({
    taskId: id,
    userId: auth.tokenUser.userId,
    role: auth.tokenUser.role,
    companyId,
    ...requestMeta(request),
  })

  if (result.ok === false) {
    return NextResponse.json(
      { success: false, message: result.message, code: result.code },
      { status: result.status }
    )
  }

  return NextResponse.json({ success: true, data: result.data })
}

export async function POST() {
  return NextResponse.json(
    {
      success: false,
      message: "Change or remove the access code on the property.",
    },
    { status: 405 }
  )
}

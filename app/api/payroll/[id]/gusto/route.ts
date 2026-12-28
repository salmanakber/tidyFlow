import { NextRequest, NextResponse } from "next/server"
import { requireAuth, requireCompanyScope } from "@/lib/rbac"
import { UserRole } from "@prisma/client"
import { syncPayrollRecordToGusto } from "@/lib/gusto-payroll"

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = requireAuth(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })

  const role = auth.tokenUser.role as UserRole
  if (!["OWNER", "MANAGER", "COMPANY_ADMIN", "DEVELOPER", "SUPER_ADMIN"].includes(role)) {
    return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 })
  }

  const companyId = requireCompanyScope(auth.tokenUser)
  if (!companyId) {
    return NextResponse.json({ success: false, message: "No company scope" }, { status: 403 })
  }

  try {
    const { id } = await params
    const payrollId = Number(id)
    if (!Number.isFinite(payrollId)) {
      return NextResponse.json({ success: false, message: "Invalid payroll id" }, { status: 400 })
    }
    const result = await syncPayrollRecordToGusto(companyId, payrollId)
    return NextResponse.json({ success: true, data: result, message: result.message })
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error.message || "Could not send payroll to Gusto" },
      { status: 400 }
    )
  }
}

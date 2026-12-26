import { NextRequest, NextResponse } from "next/server"
import { requireAuth, resolveCompanyIdAsync, isManagerPlusRole } from "@/lib/rbac"
import { UserRole } from "@prisma/client"
import { getCompanyGoogleReviewUrl, setCompanyGoogleReviewUrl } from "@/lib/google-review-auto"

export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const auth = requireAuth(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  const companyId = await resolveCompanyIdAsync(request, auth.tokenUser)
  if (!companyId) return NextResponse.json({ success: false, message: "Company required" }, { status: 400 })
  const url = await getCompanyGoogleReviewUrl(companyId)
  return NextResponse.json({ success: true, data: { url } })
}

export async function POST(request: NextRequest) {
  const auth = requireAuth(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  if (!isManagerPlusRole(auth.tokenUser.role as UserRole)) {
    return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 })
  }
  const companyId = await resolveCompanyIdAsync(request, auth.tokenUser)
  if (!companyId) return NextResponse.json({ success: false, message: "Company required" }, { status: 400 })
  const body = await request.json().catch(() => ({}))
  const url = String(body.url || "").trim()
  if (url && !/^https?:\/\//i.test(url)) {
    return NextResponse.json({ success: false, message: "Enter a valid Google review link" }, { status: 400 })
  }
  const saved = await setCompanyGoogleReviewUrl(companyId, url, auth.tokenUser.userId)
  return NextResponse.json({ success: true, data: { url: saved } })
}

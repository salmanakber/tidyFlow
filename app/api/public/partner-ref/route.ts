import { NextRequest, NextResponse } from "next/server"
import { trackPartnerReferralClick } from "@/lib/partner-crm"

export const dynamic = "force-dynamic"

/** Track referral link clicks for marketer funnel metrics. */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}))
    const code = body.ref || body.referralCode || request.nextUrl.searchParams.get("ref")
    const partner = await trackPartnerReferralClick(code)
    return NextResponse.json({
      success: true,
      data: { tracked: !!partner },
    })
  } catch {
    return NextResponse.json({ success: true, data: { tracked: false } })
  }
}

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("ref")
  const partner = await trackPartnerReferralClick(code)
  return NextResponse.json({ success: true, data: { tracked: !!partner } })
}

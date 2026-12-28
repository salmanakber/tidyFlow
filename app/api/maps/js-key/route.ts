import { NextRequest, NextResponse } from "next/server"
import { requireAuth, isManagerPlusRole } from "@/lib/rbac"
import { getGoogleMapsApiKey } from "@/lib/google-maps-key"

/**
 * GET /api/maps/js-key
 * Returns the Google Maps JavaScript key from Admin → Settings → Google Maps.
 * Managers and above only. The key is already a browser Maps key when configured.
 */
export async function GET(request: NextRequest) {
  const auth = requireAuth(request)
  if (!auth) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  }
  if (!isManagerPlusRole(auth.tokenUser.role)) {
    return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 })
  }

  try {
    const apiKey = await getGoogleMapsApiKey()
    return NextResponse.json({
      success: true,
      data: {
        apiKey: apiKey || null,
        provider: apiKey ? "google" : "fallback",
      },
    })
  } catch (error) {
    console.error("[maps/js-key]", error)
    return NextResponse.json({ success: false, message: "Could not load map settings" }, { status: 500 })
  }
}

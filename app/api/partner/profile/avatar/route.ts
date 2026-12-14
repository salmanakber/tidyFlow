import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requirePartnerAuth, serializePartner } from "@/lib/partners"
import { uploadPartnerAvatarToCloudinary } from "@/lib/cloudinary"

export const dynamic = "force-dynamic"

const MAX_BYTES = 5 * 1024 * 1024 // 5MB

/** POST /api/partner/profile/avatar — upload profile photo via Cloudinary */
export async function POST(request: NextRequest) {
  const auth = requirePartnerAuth(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })

  try {
    const formData = await request.formData()
    const file = formData.get("image") as File | null
    if (!file) {
      return NextResponse.json({ success: false, message: "Image file is required" }, { status: 400 })
    }
    if (!file.type?.startsWith("image/")) {
      return NextResponse.json({ success: false, message: "File must be an image" }, { status: 400 })
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json(
        { success: false, message: "Image must be 5MB or smaller" },
        { status: 400 }
      )
    }

    const buffer = Buffer.from(await file.arrayBuffer())
    const uploadResult = await uploadPartnerAvatarToCloudinary(
      buffer,
      auth.partnerId,
      new Date()
    )

    if (!uploadResult.success || !uploadResult.url) {
      return NextResponse.json(
        { success: false, message: uploadResult.error || "Failed to upload image" },
        { status: 500 }
      )
    }

    const updated = await (prisma as any).partner.update({
      where: { id: auth.partnerId },
      data: { profileImage: uploadResult.secureUrl || uploadResult.url },
    })

    return NextResponse.json({
      success: true,
      data: {
        partner: serializePartner(updated),
        url: uploadResult.url,
        secureUrl: uploadResult.secureUrl,
        publicId: uploadResult.publicId,
      },
      message: "Profile photo updated",
    })
  } catch (e: any) {
    console.error("Partner avatar upload error", e)
    return NextResponse.json(
      { success: false, message: e?.message || "Upload failed" },
      { status: 500 }
    )
  }
}

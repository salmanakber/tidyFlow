import { type NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requireAuth, resolveAuthenticatedUser } from "@/lib/rbac"
import { createPhotoUploadSignature } from "@/lib/cloudinary"

/**
 * POST /api/photos/sign
 * Returns Cloudinary signed-upload params (via cloudinary.ts) for direct browser upload.
 */
export async function POST(request: NextRequest) {
  const auth = requireAuth(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })

  try {
    const actor = await resolveAuthenticatedUser(auth.tokenUser)
    if (!actor) {
      return NextResponse.json(
        {
          success: false,
          message: "Your session is out of date. Please sign out and sign in again.",
        },
        { status: 401 }
      )
    }

    const body = await request.json().catch(() => ({}))
    const taskId = Number(body.taskId)
    const photoType = String(body.photoType || "").toLowerCase()

    if (!taskId || (photoType !== "before" && photoType !== "after")) {
      return NextResponse.json(
        { success: false, message: "taskId and photoType (before|after) are required" },
        { status: 400 }
      )
    }

    const task = await prisma.task.findUnique({
      where: { id: taskId },
      select: { id: true, companyId: true },
    })
    if (!task) {
      return NextResponse.json({ success: false, message: "Task not found" }, { status: 404 })
    }

    const adminConfig = await prisma.adminConfiguration.findUnique({
      where: { companyId: task.companyId },
      select: { photoCountRequirement: true },
    })
    const maxPerType = adminConfig?.photoCountRequirement ?? 20
    const existingCount = await prisma.photo.count({
      where: { taskId, photoType },
    })
    if (existingCount >= maxPerType) {
      return NextResponse.json(
        {
          success: false,
          message: `Maximum ${maxPerType} ${photoType} photos allowed for this task`,
        },
        { status: 400 }
      )
    }

    const signed = createPhotoUploadSignature(taskId, actor.id, photoType)
    if ("error" in signed) {
      return NextResponse.json({ success: false, message: signed.error }, { status: 500 })
    }

    return NextResponse.json({ success: true, data: signed })
  } catch (error) {
    console.error("Photo sign error:", error)
    return NextResponse.json({ success: false, message: "Internal server error" }, { status: 500 })
  }
}

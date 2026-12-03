import { type NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requireAuth, resolveAuthenticatedUser } from "@/lib/rbac"

/**
 * POST /api/photos/register
 * Persist a photo after a successful direct Cloudinary upload (primary path).
 * Body: { taskId, photoType, url, publicId? }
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
    const url = String(body.url || "").trim()

    if (!taskId || (photoType !== "before" && photoType !== "after") || !url) {
      return NextResponse.json(
        { success: false, message: "taskId, photoType, and url are required" },
        { status: 400 }
      )
    }

    // Only accept Cloudinary URLs from our cloud
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME
    if (!cloudName || !url.includes(`res.cloudinary.com/${cloudName}/`)) {
      return NextResponse.json(
        { success: false, message: "Invalid photo URL" },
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

    const timestamp = new Date()
    const photo = await prisma.photo.create({
      data: {
        taskId,
        userId: actor.id,
        url,
        photoType,
        takenAt: timestamp,
      },
    })

    try {
      const { emitTaskEvent } = await import("@/lib/realtime")
      await emitTaskEvent("task:photo", task.companyId, taskId, {
        photoId: photo.id,
        url: photo.url,
        photoType: photo.photoType,
      })
    } catch {
      /* non-blocking */
    }

    return NextResponse.json({ success: true, data: { photo } }, { status: 201 })
  } catch (error) {
    console.error("Photo register error:", error)
    return NextResponse.json({ success: false, message: "Internal server error" }, { status: 500 })
  }
}

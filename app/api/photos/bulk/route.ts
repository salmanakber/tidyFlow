import { type NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requireAuth, resolveAuthenticatedUser } from "@/lib/rbac"
import { uploadPhotoToCloudinary } from "@/lib/cloudinary"

type BulkItemResult = {
  index: number
  success: boolean
  photoType?: string
  fileName?: string
  photo?: unknown
  message?: string
}

/**
 * POST /api/photos/bulk
 * Multipart: taskId + repeated "file" fields + matching "photoType" fields (same order).
 * Uploads each image via cloudinary.ts sequentially with unique public IDs.
 */
export async function POST(request: NextRequest) {
  const auth = requireAuth(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })

  const { tokenUser } = auth

  try {
    const actor = await resolveAuthenticatedUser(tokenUser)
    if (!actor) {
      return NextResponse.json(
        {
          success: false,
          message: "Your session is out of date. Please sign out and sign in again.",
        },
        { status: 401 }
      )
    }

    const formData = await request.formData()
    const taskId = Number(formData.get("taskId"))
    const files = formData.getAll("file").filter((f): f is File => f instanceof File && f.size > 0)
    const photoTypes = formData.getAll("photoType").map((v) => String(v || "").toLowerCase())

    if (!taskId || files.length === 0) {
      return NextResponse.json(
        { success: false, message: "taskId and at least one file are required" },
        { status: 400 }
      )
    }

    if (photoTypes.length !== files.length) {
      return NextResponse.json(
        {
          success: false,
          message: "Each file needs a matching photoType (before | after)",
        },
        { status: 400 }
      )
    }

    const task = await prisma.task.findUnique({
      where: { id: taskId },
      select: {
        id: true,
        companyId: true,
        company: { select: { name: true } },
      },
    })

    if (!task) {
      return NextResponse.json({ success: false, message: "Task not found" }, { status: 404 })
    }

    const adminConfig = await prisma.adminConfiguration.findUnique({
      where: { companyId: task.companyId },
      select: { photoCountRequirement: true, watermarkEnabled: true },
    })
    const maxPerType = adminConfig?.photoCountRequirement ?? 20
    const watermarkText =
      adminConfig?.watermarkEnabled && task.company?.name ? task.company.name : null

    const results: BulkItemResult[] = []
    let ok = 0

    for (let i = 0; i < files.length; i++) {
      const file = files[i]
      const photoType = photoTypes[i]
      const fileName = file.name || `photo-${i + 1}`

      if (photoType !== "before" && photoType !== "after") {
        results.push({
          index: i,
          success: false,
          fileName,
          photoType,
          message: `Invalid photoType "${photoType}"`,
        })
        continue
      }

      const existingCount = await prisma.photo.count({
        where: { taskId, photoType },
      })
      if (existingCount >= maxPerType) {
        results.push({
          index: i,
          success: false,
          fileName,
          photoType,
          message: `Maximum ${maxPerType} ${photoType} photos allowed for this task`,
        })
        continue
      }

      try {
        const buffer = Buffer.from(await file.arrayBuffer())
        // Unique per item — never reuse Date.now() alone across the batch
        const timestamp = new Date(Date.now() + i)

        let exifTimestamp: Date | null = null
        try {
          const { extractExifTimestamp } = await import("@/lib/exif")
          exifTimestamp = await extractExifTimestamp(buffer)
        } catch {
          /* optional */
        }

        const uploadResult = await uploadPhotoToCloudinary(
          buffer,
          taskId,
          actor.id,
          photoType,
          timestamp,
          { watermarkText }
        )

        if (!uploadResult.success || !uploadResult.url) {
          results.push({
            index: i,
            success: false,
            fileName,
            photoType,
            message: uploadResult.error || "Cloudinary upload failed",
          })
          continue
        }

        const photo = await prisma.photo.create({
          data: {
            taskId,
            userId: actor.id,
            url: uploadResult.url,
            photoType,
            takenAt: exifTimestamp || timestamp,
            exifTimestamp,
          },
        })

        ok += 1
        results.push({
          index: i,
          success: true,
          fileName,
          photoType,
          photo,
        })

        import("@/lib/realtime")
          .then(({ emitTaskEvent }) =>
            emitTaskEvent("task:photo", task.companyId, taskId, {
              photoId: photo.id,
              url: photo.url,
              photoType: photo.photoType,
            })
          )
          .catch(() => {})
      } catch (err) {
        console.error(`Bulk photo upload item ${i} failed:`, err)
        results.push({
          index: i,
          success: false,
          fileName,
          photoType,
          message: err instanceof Error ? err.message : "Upload failed",
        })
      }
    }

    return NextResponse.json(
      {
        success: ok > 0,
        message:
          ok === files.length
            ? `${ok} photos uploaded`
            : `${ok} of ${files.length} photos uploaded`,
        data: {
          uploaded: ok,
          failed: files.length - ok,
          total: files.length,
          results,
        },
      },
      { status: ok > 0 ? 201 : 500 }
    )
  } catch (error) {
    console.error("Bulk photo upload error:", error)
    return NextResponse.json({ success: false, message: "Internal server error" }, { status: 500 })
  }
}

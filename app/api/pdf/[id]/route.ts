import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requireAuth, resolveAuthenticatedUser } from "@/lib/rbac"
import { UserRole } from "@prisma/client"
import { deleteFromCloudinary, extractPublicIdFromUrl } from "@/lib/cloudinary"

// DELETE /api/pdf/[id] - Delete a PDF record (+ Cloudinary asset when possible)
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = requireAuth(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })

  const { tokenUser } = auth

  try {
    const { id: rawId } = await params
    const id = parseInt(rawId, 10)
    if (isNaN(id)) {
      return NextResponse.json({ success: false, message: "Invalid PDF ID" }, { status: 400 })
    }

    const actor = await resolveAuthenticatedUser(tokenUser)
    const role = (actor?.role || tokenUser.role) as UserRole

    const pdfRecord = await prisma.pDFRecord.findUnique({
      where: { id },
      include: {
        task: {
          select: {
            id: true,
            companyId: true,
            assignedUserId: true,
            taskAssignments: {
              select: { userId: true },
            },
          },
        },
      },
    })

    if (!pdfRecord) {
      return NextResponse.json({ success: false, message: "PDF record not found" }, { status: 404 })
    }

    const userId = actor?.id ?? tokenUser.userId
    const companyId = actor?.companyId ?? tokenUser.companyId
    const isOwnTask = pdfRecord.task.assignedUserId === userId
    const isCompanyTask = companyId != null && pdfRecord.task.companyId === companyId
    const isAssignedCleaner = pdfRecord.task.taskAssignments?.some(
      (ta: { userId: number }) => ta.userId === userId
    )
    const isAuthorized =
      isOwnTask ||
      isCompanyTask ||
      isAssignedCleaner ||
      ["OWNER", "MANAGER", "COMPANY_ADMIN", "DEVELOPER", "SUPER_ADMIN"].includes(role)

    if (!isAuthorized) {
      return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 })
    }

    const publicId =
      extractPublicIdFromUrl(pdfRecord.url, { keepExtension: true }) ||
      extractPublicIdFromUrl(pdfRecord.url)
    if (publicId) {
      try {
        await deleteFromCloudinary(publicId, "raw")
      } catch (err) {
        console.warn("Cloudinary PDF delete skipped:", err)
      }
    }

    await prisma.pDFRecord.delete({
      where: { id },
    })

    return NextResponse.json({ success: true, message: "PDF deleted successfully" })
  } catch (error: any) {
    console.error("PDF DELETE error:", error)
    return NextResponse.json(
      { success: false, message: error.message || "Failed to delete PDF" },
      { status: 500 }
    )
  }
}

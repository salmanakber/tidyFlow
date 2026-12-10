import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requireAuth, requireCompanyScope } from "@/lib/rbac"
import { UserRole } from "@prisma/client"

export const dynamic = "force-dynamic"

/**
 * Lightweight sidebar badge counts for company workspace nav.
 * GET /api/ops/nav-badges
 */
export async function GET(request: NextRequest) {
  const auth = requireAuth(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })

  const role = auth.tokenUser.role as UserRole
  if (role === UserRole.CLEANER) {
    return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 })
  }

  const companyId = requireCompanyScope(auth.tokenUser)
  if (!companyId) {
    return NextResponse.json({ success: false, message: "No company scope" }, { status: 403 })
  }

  const userId = Number((auth.tokenUser as any).userId || (auth.tokenUser as any).id || 0)
  const now = new Date()

  try {
    const [
      bookingsPending,
      bookingsUpcoming,
      leavePending,
      issuesOpen,
      issuesInProgress,
      workingHoursPending,
      hoursEditPending,
      chatUnread,
      notificationsUnread,
      unassignedJobs,
    ] = await Promise.all([
      prisma.bookingRequest.count({ where: { companyId, status: "pending" } }),
      prisma.bookingRequest.count({
        where: {
          companyId,
          status: { in: ["pending", "approved", "converted"] },
          requestedStart: { gte: now },
        },
      }),
      prisma.leaveRequest.count({
        where: { status: "pending", user: { companyId } },
      }),
      prisma.note.count({
        where: { noteType: "issue", status: "OPEN", task: { companyId } },
      }),
      prisma.note.count({
        where: { noteType: "issue", status: "IN_PROGRESS", task: { companyId } },
      }),
      prisma.workingHoursSubmission.count({
        where: { companyId, status: "pending" },
      }),
      prisma.hoursEditRequest.count({
        where: { companyId, status: "pending" },
      }),
      userId
        ? prisma.chatMessage.count({
            where: { receiverId: userId, isRead: false, task: { companyId } },
          })
        : Promise.resolve(0),
      userId
        ? prisma.notification.count({
            where: {
              userId,
              OR: [{ readAt: null }, { status: "unread" }],
            },
          })
        : Promise.resolve(0),
      prisma.task.count({
        where: {
          companyId,
          assignedUserId: null,
          status: { in: ["PLANNED", "DRAFT"] },
          taskAssignments: { none: {} },
        },
      }),
    ])

    return NextResponse.json({
      success: true,
      data: {
        bookingsPending,
        bookingsUpcoming,
        leavePending,
        issuesOpen: issuesOpen + issuesInProgress,
        workingHoursPending: workingHoursPending + hoursEditPending,
        chatUnread,
        notificationsUnread,
        unassignedJobs,
      },
    })
  } catch (error) {
    console.error("[nav-badges GET]", error)
    return NextResponse.json({ success: false, message: "Internal server error" }, { status: 500 })
  }
}

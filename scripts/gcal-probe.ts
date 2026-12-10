/**
 * One-off prod probe: npx tsx scripts/gcal-probe.ts [companyId] [taskId?]
 */
import {
  refreshGoogleCalendarAccessToken,
  syncTaskToGoogleCalendar,
  verifyGoogleCalendarConnection,
} from "../lib/google-calendar-sync"
import prisma from "../lib/prisma"
import { listCompanyIntegrations } from "../lib/company-integrations"

async function main() {
  const companyId = Number(process.argv[2] || 2)
  const taskIdArg = process.argv[3] ? Number(process.argv[3]) : null

  console.log("=== GCal probe company", companyId, "===")

  try {
    const token = await refreshGoogleCalendarAccessToken(companyId, { force: true })
    console.log(
      "token:",
      token ? { calendarId: token.calendarId, accessTokenLen: token.accessToken.length } : null
    )
  } catch (e: any) {
    console.log("token_error:", e?.message || e)
  }

  try {
    const verify = await verifyGoogleCalendarConnection(companyId)
    console.log("verify:", verify)
  } catch (e: any) {
    console.log("verify_error:", e?.message || e)
  }

  const conn = (await listCompanyIntegrations(companyId)).find((c) => c.provider === "google_calendar")
  console.log("connection:", {
    status: conn?.status,
    lastError: conn?.lastError,
    lastSyncAt: conn?.lastSyncAt,
  })

  const task =
    taskIdArg != null
      ? await prisma.task.findUnique({
          where: { id: taskIdArg },
          select: { id: true, title: true, scheduledDate: true, googleCalendarEventId: true, status: true },
        })
      : await prisma.task.findFirst({
          where: {
            companyId,
            scheduledDate: { not: null },
            googleCalendarEventId: null,
            status: { notIn: ["REJECTED", "ARCHIVED"] as any },
          },
          orderBy: { scheduledDate: "desc" },
          select: { id: true, title: true, scheduledDate: true, googleCalendarEventId: true, status: true },
        })

  console.log("task_before:", task)
  if (task) {
    await syncTaskToGoogleCalendar(task.id)
    const after = await prisma.task.findUnique({
      where: { id: task.id },
      select: { id: true, googleCalendarEventId: true },
    })
    console.log("task_after:", after)
  }

  const conn2 = (await listCompanyIntegrations(companyId)).find((c) => c.provider === "google_calendar")
  console.log("connection_after:", {
    status: conn2?.status,
    lastError: conn2?.lastError,
    lastSyncAt: conn2?.lastSyncAt,
  })
}

main()
  .catch((e) => {
    console.error("fatal:", e)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => null)
  })

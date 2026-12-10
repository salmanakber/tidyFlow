/**
 * Dev diagnostic for Google Calendar sync.
 * GET  → connection + env + last error (no secrets)
 * POST → same + force token refresh + push recent unsynced jobs; returns the real error
 *
 * Auth: company manager+ (or DEVELOPER / SUPER_ADMIN).
 * Soft gate: ALLOW_INTEGRATION_DEBUG=true OR NODE_ENV=development OR role DEVELOPER/SUPER_ADMIN.
 */
import { NextRequest, NextResponse } from "next/server"
import { UserRole } from "@prisma/client"
import { requireAuth, resolveCompanyIdAsync, isManagerPlusRole } from "@/lib/rbac"
import {
  getIntegrationSecrets,
  isIntegrationConnected,
  listCompanyIntegrations,
} from "@/lib/company-integrations"
import {
  getGoogleCalendarClientId,
  getGoogleCalendarRedirectUri,
  isGoogleCalendarOAuthConfigured,
} from "@/lib/integration-oauth"
import {
  refreshGoogleCalendarAccessToken,
  syncTaskToGoogleCalendar,
  verifyGoogleCalendarConnection,
} from "@/lib/google-calendar-sync"
import prisma from "@/lib/prisma"

export const dynamic = "force-dynamic"

function debugAllowed(role: UserRole): boolean {
  // Explicit kill switch
  if (process.env.ALLOW_INTEGRATION_DEBUG === "false") return false
  if (process.env.ALLOW_INTEGRATION_DEBUG === "true") return true
  if (process.env.NODE_ENV === "development") return true
  // Company operators (OWNER / MANAGER / …) + platform roles — still auth + company scoped
  return (
    isManagerPlusRole(role) ||
    role === UserRole.DEVELOPER ||
    role === UserRole.SUPER_ADMIN
  )
}

async function authorize(request: NextRequest) {
  const auth = requireAuth(request)
  if (!auth) {
    return { error: NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 }) }
  }
  const role = auth.tokenUser.role as UserRole
  if (!isManagerPlusRole(role) && role !== UserRole.DEVELOPER && role !== UserRole.SUPER_ADMIN) {
    return { error: NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 }) }
  }
  if (!debugAllowed(role)) {
    return {
      error: NextResponse.json(
        {
          success: false,
          message:
            "Debug endpoint disabled. Set ALLOW_INTEGRATION_DEBUG=true on the server, or call as DEVELOPER.",
        },
        { status: 403 }
      ),
    }
  }
  const companyId = await resolveCompanyIdAsync(request, auth.tokenUser)
  if (!companyId) {
    return {
      error: NextResponse.json({ success: false, message: "Company required" }, { status: 400 }),
    }
  }
  return { auth, companyId, role }
}

async function buildSnapshot(companyId: number) {
  const connected = await isIntegrationConnected(companyId, "google_calendar")
  const secrets = await getIntegrationSecrets(companyId, "google_calendar")
  const row = (await listCompanyIntegrations(companyId)).find((c) => c.provider === "google_calendar")
  const clientId = getGoogleCalendarClientId()
  const redirectUri = getGoogleCalendarRedirectUri()

  const pending = await prisma.task.count({
    where: {
      companyId,
      scheduledDate: { not: null },
      googleCalendarEventId: null,
      status: { notIn: ["REJECTED", "ARCHIVED"] as any },
    },
  })
  const recentScheduled = await prisma.task.findMany({
    where: {
      companyId,
      scheduledDate: { not: null },
      status: { notIn: ["REJECTED", "ARCHIVED"] as any },
    },
    orderBy: { scheduledDate: "desc" },
    take: 5,
    select: {
      id: true,
      title: true,
      scheduledDate: true,
      status: true,
      googleCalendarEventId: true,
    },
  })

  return {
    companyId,
    env: {
      oauthConfigured: isGoogleCalendarOAuthConfigured(),
      hasClientId: !!clientId,
      clientIdSuffix: clientId ? clientId.slice(-12) : null,
      // Redirect must be added under this OAuth client in Google Cloud Console
      redirectUri,
      hasCalendarClientSecretEnv: !!(
        process.env.GOOGLE_CALENDAR_CLIENT_SECRET ||
        process.env.GOOGLE_CALENDAR_OAUTH_CLIENT_SECRET ||
        process.env.GOOGLE_OAUTH_CLIENT_SECRET ||
        process.env.GOOGLE_CLIENT_SECRET
      ),
    },
    connection: {
      connected,
      status: row?.status || "disconnected",
      lastSyncAt: row?.lastSyncAt || null,
      lastError: row?.lastError || null,
      calendarId: secrets?.calendarId || row?.publicConfig?.calendarId || null,
      hasRefreshToken: !!secrets?.refreshToken,
      hasAccessToken: !!secrets?.accessToken,
      accessTokenExpiresAt: secrets?.accessTokenExpiresAt || null,
      storedClientIdSuffix: secrets?.clientId ? String(secrets.clientId).slice(-12) : null,
    },
    tasks: {
      pendingWithoutEvent: pending,
      recentScheduled: recentScheduled.map((t) => ({
        id: t.id,
        title: t.title,
        scheduledDate: t.scheduledDate,
        status: t.status,
        hasGoogleEvent: !!t.googleCalendarEventId,
        googleCalendarEventId: t.googleCalendarEventId,
      })),
    },
  }
}

export async function GET(request: NextRequest) {
  const gate = await authorize(request)
  if ("error" in gate && gate.error) return gate.error
  const { companyId } = gate as { companyId: number }

  const snapshot = await buildSnapshot(companyId)
  return NextResponse.json({
    success: true,
    message: "Google Calendar debug snapshot (no secrets). POST with {\"probe\":true} to refresh + sync.",
    data: snapshot,
  })
}

export async function POST(request: NextRequest) {
  const gate = await authorize(request)
  if ("error" in gate && gate.error) return gate.error
  const { companyId } = gate as { companyId: number }

  let body: { probe?: boolean; sync?: boolean; taskId?: number } = {}
  try {
    body = await request.json()
  } catch {
    body = {}
  }

  const steps: Array<{ step: string; ok: boolean; detail?: string }> = []
  const snapshotBefore = await buildSnapshot(companyId)

  // 1) Token refresh
  try {
    const authBundle = await refreshGoogleCalendarAccessToken(companyId, { force: true })
    if (!authBundle) {
      steps.push({
        step: "token_refresh",
        ok: false,
        detail: "Not connected or missing refresh/access token — reconnect Google Calendar for this company.",
      })
    } else {
      steps.push({
        step: "token_refresh",
        ok: true,
        detail: `OK · calendarId=${authBundle.calendarId}`,
      })
    }
  } catch (e: any) {
    steps.push({
      step: "token_refresh",
      ok: false,
      detail: e?.message || String(e),
    })
  }

  // 2) Single-task sync (if asked), else full verify (lists calendar + pushes pending jobs)
  if (body.taskId) {
    try {
      await syncTaskToGoogleCalendar(Number(body.taskId))
      const after = await prisma.task.findUnique({
        where: { id: Number(body.taskId) },
        select: { id: true, googleCalendarEventId: true, scheduledDate: true },
      })
      steps.push({
        step: "sync_task",
        ok: !!after?.googleCalendarEventId,
        detail: after?.googleCalendarEventId
          ? `Event ${after.googleCalendarEventId}`
          : after?.scheduledDate
            ? "No event id after sync — see connection.lastError"
            : "Task has no scheduledDate (skipped)",
      })
    } catch (e: any) {
      steps.push({ step: "sync_task", ok: false, detail: e?.message || String(e) })
    }
  } else {
    try {
      const verify = await verifyGoogleCalendarConnection(companyId)
      steps.push({ step: "verify_and_sync", ok: verify.ok, detail: verify.message })
    } catch (e: any) {
      steps.push({ step: "verify_and_sync", ok: false, detail: e?.message || String(e) })
    }
  }

  const snapshotAfter = await buildSnapshot(companyId)
  const ok = steps.every((s) => s.ok)

  return NextResponse.json(
    {
      success: ok,
      message: ok
        ? "Probe finished — calendar reachable and sync attempted."
        : "Probe found errors — see data.steps and data.after.connection.lastError",
      data: {
        steps,
        before: snapshotBefore,
        after: snapshotAfter,
      },
    },
    { status: ok ? 200 : 400 }
  )
}

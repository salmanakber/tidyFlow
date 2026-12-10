/**
 * Push scheduled tasks to the company's Google Calendar (provider google_calendar).
 * Refresh tokens live in the encrypted integration secrets written by the OAuth callback.
 * Task sync soft-fails: create/update/cancel still succeed when Calendar is down.
 */
import prisma from "@/lib/prisma"
import {
  connectCompanyIntegration,
  getIntegrationSecrets,
  isIntegrationConnected,
  markIntegrationSync,
} from "@/lib/company-integrations"
import {
  getGoogleCalendarClientId,
  getGoogleCalendarClientSecret,
} from "@/lib/integration-oauth"

const TOKEN_URL = "https://oauth2.googleapis.com/token"
const CALENDAR_API = "https://www.googleapis.com/calendar/v3/calendars"
const DEFAULT_DURATION_MINUTES = 120
/** Cancelled / removed jobs leave the calendar. Completed jobs stay as history. */
const REMOVE_STATUSES = new Set(["REJECTED", "ARCHIVED"])

type TokenBundle = { accessToken: string; calendarId: string }

function calendarPath(calendarId: string, eventId?: string) {
  const cal = encodeURIComponent(calendarId || "primary")
  if (!eventId) return `${CALENDAR_API}/${cal}/events`
  return `${CALENDAR_API}/${cal}/events/${encodeURIComponent(eventId)}`
}

async function persistTokens(
  companyId: number,
  secrets: Record<string, string>,
  accessToken: string,
  refreshToken: string,
  expiresInSec: number
) {
  const accessTokenExpiresAt = new Date(Date.now() + Math.max(60, expiresInSec) * 1000).toISOString()
  await connectCompanyIntegration({
    companyId,
    provider: "google_calendar",
    secrets: {
      ...secrets,
      calendarId: secrets.calendarId || "primary",
      accessToken,
      refreshToken,
      accessTokenExpiresAt,
      clientId: secrets.clientId || getGoogleCalendarClientId(),
      clientSecret: secrets.clientSecret || getGoogleCalendarClientSecret(),
    },
    publicConfig: {
      oauth: true,
      calendarId: secrets.calendarId || "primary",
      connectedVia: "oauth",
    },
  })
}

/** Exchange the stored refresh token. Returns null when Calendar is not connected. */
export async function refreshGoogleCalendarAccessToken(
  companyId: number,
  opts?: { force?: boolean }
): Promise<TokenBundle | null> {
  const connected = await isIntegrationConnected(companyId, "google_calendar")
  if (!connected) return null

  const secrets = await getIntegrationSecrets(companyId, "google_calendar")
  if (!secrets) return null

  const calendarId = secrets.calendarId || "primary"
  const expMs = Date.parse(secrets.accessTokenExpiresAt || "")
  const stillValid =
    !opts?.force &&
    !!secrets.accessToken &&
    Number.isFinite(expMs) &&
    expMs - Date.now() > 60_000
  if (stillValid && secrets.accessToken) {
    return { accessToken: secrets.accessToken, calendarId }
  }

  if (!secrets.refreshToken) {
    if (secrets.accessToken) return { accessToken: secrets.accessToken, calendarId }
    return null
  }

  const clientId = secrets.clientId || getGoogleCalendarClientId()
  const clientSecret = secrets.clientSecret || getGoogleCalendarClientSecret()
  if (!clientId || !clientSecret) {
    throw new Error("Google Calendar OAuth client is not configured")
  }

  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: secrets.refreshToken,
      grant_type: "refresh_token",
    }),
    signal: AbortSignal.timeout(8000),
  })

  if (!res.ok) {
    const body = await res.text().catch(() => "")
    const message = `Google Calendar token refresh failed (${res.status})`
    await markIntegrationSync(companyId, "google_calendar", {
      ok: false,
      error: message,
    }).catch(() => null)
    throw new Error(`${message}: ${body.slice(0, 180)}`)
  }

  const json = (await res.json()) as {
    access_token?: string
    expires_in?: number
    refresh_token?: string
  }
  const accessToken = String(json.access_token || "")
  if (!accessToken) throw new Error("Google Calendar token refresh returned no access token")

  const refreshToken = json.refresh_token || secrets.refreshToken
  await persistTokens(companyId, secrets, accessToken, refreshToken, Number(json.expires_in || 3600))
  return { accessToken, calendarId }
}

async function calendarFetch(
  companyId: number,
  url: string,
  init: RequestInit,
  bundle?: TokenBundle
): Promise<Response> {
  const auth = bundle || (await refreshGoogleCalendarAccessToken(companyId))
  if (!auth) {
    throw new Error("Google Calendar is not connected")
  }
  const headers = new Headers(init.headers)
  headers.set("Authorization", `Bearer ${auth.accessToken}`)
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json")
  }
  const signal = init.signal || AbortSignal.timeout(8000)
  let res = await fetch(url, { ...init, headers, signal })
  if (res.status === 401 && !bundle) {
    const refreshed = await refreshGoogleCalendarAccessToken(companyId, { force: true })
    if (!refreshed) return res
    headers.set("Authorization", `Bearer ${refreshed.accessToken}`)
    res = await fetch(url, { ...init, headers, signal: AbortSignal.timeout(8000) })
  }
  return res
}

async function loadTask(taskId: number) {
  return prisma.task.findUnique({
    where: { id: taskId },
    select: {
      id: true,
      companyId: true,
      title: true,
      description: true,
      status: true,
      scheduledDate: true,
      estimatedDurationMinutes: true,
      googleCalendarEventId: true,
      property: { select: { address: true, postcode: true } },
      assignedUser: { select: { firstName: true, lastName: true, email: true } },
      company: {
        select: {
          adminConfiguration: { select: { timezone: true } },
        },
      },
    },
  })
}

type LoadedTask = NonNullable<Awaited<ReturnType<typeof loadTask>>>

/** True when the job was saved as a date-only midnight stamp (common from Calendar UI). */
function isDateOnlySchedule(d: Date) {
  return (
    d.getUTCHours() === 0 &&
    d.getUTCMinutes() === 0 &&
    d.getUTCSeconds() === 0 &&
    d.getUTCMilliseconds() === 0
  )
}

function ymdUtc(d: Date) {
  return d.toISOString().slice(0, 10)
}

/** Format an instant as wall-clock `YYYY-MM-DDTHH:mm:ss` in a timezone (no Z). */
function localDateTimeInZone(d: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(d)
  const get = (type: string) => parts.find((p) => p.type === type)?.value || "00"
  const hour = get("hour") === "24" ? "00" : get("hour")
  return `${get("year")}-${get("month")}-${get("day")}T${hour}:${get("minute")}:${get("second")}`
}

function eventBody(task: LoadedTask) {
  const start = task.scheduledDate as Date
  const minutes =
    task.estimatedDurationMinutes && task.estimatedDurationMinutes > 0
      ? task.estimatedDurationMinutes
      : DEFAULT_DURATION_MINUTES
  const timeZone = task.company?.adminConfiguration?.timezone || "UTC"
  const assignee =
    [task.assignedUser?.firstName, task.assignedUser?.lastName].filter(Boolean).join(" ") ||
    task.assignedUser?.email ||
    ""
  const location = [task.property?.address, task.property?.postcode].filter(Boolean).join(", ")
  const description = [
    task.description || "",
    assignee ? `Assigned: ${assignee}` : "",
    `Status: ${String(task.status).replace(/_/g, " ")}`,
    `TidyFlow task #${task.id}`,
  ]
    .filter(Boolean)
    .join("\n")

  const base = {
    summary: task.title || `Task #${task.id}`,
    description,
    location: location || undefined,
    extendedProperties: { private: { tidyflowTaskId: String(task.id) } },
  }

  // Date-only jobs → all-day Google event (shows clearly on Dec 12, not as midnight UTC).
  if (isDateOnlySchedule(start)) {
    const day = ymdUtc(start)
    const next = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() + 1))
    return {
      ...base,
      start: { date: day },
      end: { date: ymdUtc(next) },
    }
  }

  const end = new Date(start.getTime() + minutes * 60_000)
  return {
    ...base,
    // Local wall time + timeZone (do not mix ISO-Z with a non-UTC timeZone).
    start: { dateTime: localDateTimeInZone(start, timeZone), timeZone },
    end: { dateTime: localDateTimeInZone(end, timeZone), timeZone },
  }
}

async function clearEventId(taskId: number) {
  await prisma.task.update({
    where: { id: taskId },
    data: { googleCalendarEventId: null },
  })
}

async function deleteEvent(companyId: number, eventId: string, calendarId: string) {
  const res = await calendarFetch(companyId, `${calendarPath(calendarId, eventId)}?sendUpdates=none`, {
    method: "DELETE",
  })
  if (res.status === 204 || res.status === 404 || res.status === 410) return
  const body = await res.text().catch(() => "")
  throw new Error(`Google Calendar delete ${res.status}: ${body.slice(0, 180)}`)
}

async function upsertEvent(task: LoadedTask, calendarId: string): Promise<string | null> {
  const body = JSON.stringify(eventBody(task))
  if (task.googleCalendarEventId) {
    const patch = await calendarFetch(
      task.companyId,
      `${calendarPath(calendarId, task.googleCalendarEventId)}?sendUpdates=none`,
      { method: "PATCH", body }
    )
    if (patch.ok) {
      const json = (await patch.json()) as { id?: string }
      return json.id || task.googleCalendarEventId
    }
    if (patch.status !== 404 && patch.status !== 410) {
      const text = await patch.text().catch(() => "")
      throw new Error(`Google Calendar update ${patch.status}: ${text.slice(0, 180)}`)
    }
  }

  const created = await calendarFetch(task.companyId, `${calendarPath(calendarId)}?sendUpdates=none`, {
    method: "POST",
    body,
  })
  if (!created.ok) {
    const text = await created.text().catch(() => "")
    throw new Error(`Google Calendar insert ${created.status}: ${text.slice(0, 180)}`)
  }
  const json = (await created.json()) as { id?: string }
  return json.id || null
}

/**
 * Create, update, or delete the Calendar event for one task.
 * No-ops when the company has not connected Google Calendar.
 */
export async function syncTaskToGoogleCalendar(taskId: number): Promise<void> {
  let companyId: number | null = null
  try {
    if (!taskId || Number.isNaN(taskId)) return
    const task = await loadTask(taskId)
    if (!task) return
    companyId = task.companyId

    const auth = await refreshGoogleCalendarAccessToken(task.companyId)
    if (!auth) {
      console.warn("[google-calendar] skip task sync — not connected", taskId, task.companyId)
      return
    }

    const shouldRemove = !task.scheduledDate || REMOVE_STATUSES.has(String(task.status))
    if (shouldRemove) {
      if (task.googleCalendarEventId) {
        await deleteEvent(task.companyId, task.googleCalendarEventId, auth.calendarId)
        await clearEventId(task.id)
      }
      return
    }

    const eventId = await upsertEvent(task, auth.calendarId)
    if (eventId && eventId !== task.googleCalendarEventId) {
      await prisma.task.update({
        where: { id: task.id },
        data: { googleCalendarEventId: eventId },
      })
    }
    await markIntegrationSync(task.companyId, "google_calendar", { ok: true }).catch(() => null)
  } catch (error) {
    console.error("[google-calendar] task sync failed", taskId, error)
    if (companyId) {
      await markIntegrationSync(companyId, "google_calendar", {
        ok: false,
        error: error instanceof Error ? error.message : "Google Calendar sync failed",
      }).catch(() => null)
    }
  }
}

/** Push recent scheduled jobs that are missing a Google event (used by Integrations → Test). */
export async function syncRecentTasksToGoogleCalendar(
  companyId: number,
  limit = 25
): Promise<{ synced: number; failed: number }> {
  const tasks = await prisma.task.findMany({
    where: {
      companyId,
      scheduledDate: { not: null },
      googleCalendarEventId: null,
      status: { notIn: ["REJECTED", "ARCHIVED"] as any },
    },
    orderBy: { scheduledDate: "desc" },
    take: limit,
    select: { id: true },
  })
  let synced = 0
  let failed = 0
  for (const t of tasks) {
    const before = await prisma.task.findUnique({
      where: { id: t.id },
      select: { googleCalendarEventId: true },
    })
    await syncTaskToGoogleCalendar(t.id)
    const after = await prisma.task.findUnique({
      where: { id: t.id },
      select: { googleCalendarEventId: true },
    })
    if (after?.googleCalendarEventId && after.googleCalendarEventId !== before?.googleCalendarEventId) {
      synced += 1
    } else if (!after?.googleCalendarEventId) {
      failed += 1
    }
  }
  return { synced, failed }
}

/** Used by the integrations Test action — confirms the refresh token can read the calendar. */
export async function verifyGoogleCalendarConnection(companyId: number): Promise<{
  ok: boolean
  message: string
}> {
  try {
    const auth = await refreshGoogleCalendarAccessToken(companyId, { force: true })
    if (!auth) {
      return { ok: false, message: "Google Calendar is not connected" }
    }
    // events.list is covered by the calendar.events scope used at connect time.
    const res = await calendarFetch(
      companyId,
      `${CALENDAR_API}/${encodeURIComponent(auth.calendarId)}/events?maxResults=1`,
      { method: "GET" },
      auth
    )
    if (!res.ok) {
      const text = await res.text().catch(() => "")
      const message = `Google Calendar ${res.status}: ${text.slice(0, 160) || res.statusText}`
      await markIntegrationSync(companyId, "google_calendar", { ok: false, error: message }).catch(() => null)
      return { ok: false, message }
    }
    const json = (await res.json()) as { summary?: string }
    await markIntegrationSync(companyId, "google_calendar", {
      ok: true,
      publicConfig: {
        calendarId: auth.calendarId,
        calendarSummary: json.summary || auth.calendarId,
      },
    })
    const push = await syncRecentTasksToGoogleCalendar(companyId, 25)
    const label = json.summary ? ` (${json.summary})` : ""
    const pushMsg =
      push.synced > 0
        ? ` Synced ${push.synced} job(s) that were missing events.`
        : push.failed > 0
          ? ` Connection OK, but ${push.failed} job(s) still failed to sync — check server logs / reconnect.`
          : " No pending jobs needed syncing."
    return {
      ok: push.failed === 0,
      message: `Google Calendar connected${label}.${pushMsg}`,
    }
  } catch (error: any) {
    return { ok: false, message: error?.message || "Google Calendar check failed" }
  }
}

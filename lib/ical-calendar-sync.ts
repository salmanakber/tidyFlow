import prisma from "@/lib/prisma"
import { getIntegrationSecrets, markIntegrationSync, type IntegrationProvider } from "@/lib/company-integrations"

type SyncResult = { ok: boolean; message: string; imported?: number; updated?: number }

export type IcalEvent = {
  uid: string
  summary: string
  start: Date
  end: Date | null
  allDay: boolean
}

function unfoldIcs(text: string) {
  return text.replace(/\r\n[ \t]/g, "").replace(/\n[ \t]/g, "")
}

function parseIcsDate(raw: string): { date: Date; allDay: boolean } | null {
  const value = raw.trim()
  if (/^\d{8}$/.test(value)) {
    const date = new Date(`${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}T10:00:00`)
    return Number.isNaN(date.getTime()) ? null : { date, allDay: true }
  }
  const stamp = value.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z?$/, "$1-$2-$3T$4:$5:$6Z")
  const date = new Date(stamp)
  return Number.isNaN(date.getTime()) ? null : { date, allDay: false }
}

function isBlockedStay(summary: string) {
  const text = summary.toLowerCase()
  const blocked = /not available|unavailable|blocked|closed|owner stay|maintenance/.test(text)
  const reserved = /reserved|booking|stay|guest|confirmed/.test(text)
  return blocked && !reserved
}

function isPublicHttpsUrl(raw: string) {
  try {
    const url = new URL(raw)
    if (url.protocol !== "https:") return false
    const host = url.hostname.toLowerCase()
    if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return false
    if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host)) return false
    if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) return false
    return true
  } catch {
    return false
  }
}

export function parseIcalEvents(ics: string): IcalEvent[] {
  const body = unfoldIcs(ics)
  const events: IcalEvent[] = []
  for (const block of body.split("BEGIN:VEVENT").slice(1)) {
    const uid = /(?:^|\n)UID:([^\n]+)/.exec(block)?.[1]?.trim()
    const summary = /(?:^|\n)SUMMARY:([^\n]+)/.exec(block)?.[1]?.replace(/\\,/g, ",").trim() || "Calendar stay"
    const startMatch = /(?:^|\n)DTSTART(?:;[^:\n]*)?:([^\n]+)/.exec(block)
    const endMatch = /(?:^|\n)DTEND(?:;[^:\n]*)?:([^\n]+)/.exec(block)
    const start = startMatch?.[1] ? parseIcsDate(startMatch[1]) : null
    const end = endMatch?.[1] ? parseIcsDate(endMatch[1]) : null
    if (uid && start) {
      events.push({
        uid,
        summary,
        start: start.date,
        end: end?.date || null,
        allDay: start.allDay,
      })
    }
  }
  return events
}

/** Turnover happens at checkout. All-day DTEND is exclusive, so it is the checkout morning. */
export function turnoverDate(event: IcalEvent) {
  return event.end || event.start
}

export async function syncIcalCalendar(companyId: number, provider: IntegrationProvider, prefix: string): Promise<SyncResult> {
  const secrets = await getIntegrationSecrets(companyId, provider)
  const url = String(secrets?.icalUrl || "").trim()
  if (!isPublicHttpsUrl(url)) return { ok: false, message: "A public https calendar URL is required" }
  if (provider === "airbnb" && !new URL(url).hostname.toLowerCase().includes("airbnb.")) {
    return { ok: false, message: "Paste the Airbnb iCal export link for this listing" }
  }

  const res = await fetch(url, {
    headers: {
      Accept: "text/calendar, text/plain, */*",
      "User-Agent": "Mozilla/5.0 (compatible; TidyFlowCalendar/1.0; +https://app.tidyflowapp.com)",
    },
    redirect: "follow",
    signal: AbortSignal.timeout(20000),
  })
  if (!res.ok) {
    await markIntegrationSync(companyId, provider, { ok: false, error: `Calendar feed failed (${res.status})` })
    return { ok: false, message: `Calendar feed failed (${res.status})` }
  }

  const ics = await res.text()
  if (!/BEGIN:VCALENDAR/i.test(ics)) {
    await markIntegrationSync(companyId, provider, { ok: false, error: "Calendar URL did not return an iCal feed" })
    return { ok: false, message: "Calendar URL did not return an iCal feed" }
  }

  const events = parseIcalEvents(ics)
  const property = await prisma.property.findFirst({
    where: { companyId, isActive: true },
    orderBy: { id: "asc" },
    select: { id: true },
  })
  if (!property) return { ok: false, message: "Add a property before importing calendar jobs" }

  const horizon = Date.now() - 2 * 24 * 60 * 60 * 1000
  const label = provider === "airbnb" ? "Airbnb turnover" : "Vacation rental turnover"
  let imported = 0
  let updated = 0
  let skipped = 0
  for (const event of events) {
    if (isBlockedStay(event.summary)) {
      skipped += 1
      continue
    }
    const scheduled = turnoverDate(event)
    if (scheduled.getTime() < horizon) continue
    const uniqueIdentifier = `${prefix}${event.uid}`.slice(0, 180)
    const title = (event.summary && event.summary !== "Reserved" ? event.summary : label).slice(0, 180)
    const existing = await prisma.task.findFirst({
      where: { companyId, uniqueIdentifier },
      select: { id: true, scheduledDate: true, title: true },
    })
    if (existing) {
      if (existing.title !== title || existing.scheduledDate?.getTime() !== scheduled.getTime()) {
        await prisma.task.update({
          where: { id: existing.id },
          data: { title, scheduledDate: scheduled },
        })
        updated += 1
      }
      continue
    }
    await prisma.task.create({
      data: {
        companyId,
        propertyId: property.id,
        title,
        description: `Imported from ${provider.replace(/_/g, " ")} calendar. Checkout turnover for ${event.summary}.`,
        status: "PLANNED",
        scheduledDate: scheduled,
        uniqueIdentifier,
      },
    })
    imported += 1
  }
  await markIntegrationSync(companyId, provider, {
    ok: true,
    publicConfig: { lastImported: imported, lastUpdated: updated, lastSkipped: skipped },
  })
  return {
    ok: true,
    message: `Calendar synced. ${imported} new jobs, ${updated} updated.`,
    imported,
    updated,
  }
}

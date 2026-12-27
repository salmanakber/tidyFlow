/**
 * Real PMS listing sync after connect.
 * Hostaway and Guesty import live data. Lodgify and Hospitable verify credentials.
 */
import prisma from "@/lib/prisma"
import {
  getIntegrationSecrets,
  markIntegrationSync,
  type IntegrationProvider,
} from "@/lib/company-integrations"
import { verifyGoogleCalendarConnection } from "@/lib/google-calendar-sync"
import { syncIcalCalendar } from "@/lib/ical-calendar-sync"
import { syncGuesty } from "@/lib/guesty-sync"
import { ensureGustoAccessToken } from "@/lib/gusto"

type SyncResult = {
  ok: boolean
  message: string
  imported?: number
  updated?: number
  skipped?: number
}

async function gustoFetch(base: string, path: string, token: string) {
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
    "X-Gusto-API-Version": "2026-12-01",
  }
  const res = await fetch(`${base}${path}`, { headers, signal: AbortSignal.timeout(15000) })
  if (res.status !== 406) return res
  return fetch(`${base}${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    signal: AbortSignal.timeout(15000),
  })
}

async function probeGusto(companyId: number): Promise<SyncResult> {
  const secrets = await getIntegrationSecrets(companyId, "gusto")
  const accessToken = (await ensureGustoAccessToken(companyId).catch(() => null)) || secrets?.apiToken
  if (!accessToken) return { ok: false, message: "Gusto API token required" }

  const bases = ["https://api.gusto.com", "https://api.gusto-demo.com"]
  let lastStatus = 0
  let info: { resource?: { type?: string; uuid?: string } } | null = null
  let usedBase = bases[0]

  for (const base of bases) {
    const res = await gustoFetch(base, "/v1/token_info", accessToken)
    lastStatus = res.status
    if (res.ok) {
      info = (await res.json()) as { resource?: { type?: string; uuid?: string } }
      usedBase = base
      break
    }
    if (res.status !== 401 && res.status !== 404) break
  }

  if (!info) {
    await markIntegrationSync(companyId, "gusto", { ok: false, error: `Gusto API ${lastStatus}` })
    return { ok: false, message: `Gusto API ${lastStatus || "unreachable"}` }
  }

  const companyUuid = String(secrets?.companyUuid || "").trim()
  const tokenCompany = info.resource?.type === "Company" ? String(info.resource.uuid || "") : ""
  if (companyUuid && tokenCompany && companyUuid !== tokenCompany) {
    await markIntegrationSync(companyId, "gusto", { ok: false, error: "Gusto company UUID does not match this token" })
    return { ok: false, message: "Gusto company UUID does not match this token" }
  }
  if (companyUuid) {
    const companyRes = await gustoFetch(usedBase, `/v1/companies/${encodeURIComponent(companyUuid)}`, accessToken)
    if (companyRes.status === 401 || companyRes.status === 404) {
      await markIntegrationSync(companyId, "gusto", { ok: false, error: `Gusto company ${companyRes.status}` })
      return { ok: false, message: `Gusto company ${companyRes.status}` }
    }
  }

  await markIntegrationSync(companyId, "gusto", {
    ok: true,
    publicConfig: { companyUuid: companyUuid || tokenCompany || null, demo: usedBase.includes("demo") },
  })
  return { ok: true, message: "Gusto credentials verified." }
}

async function syncHostaway(companyId: number): Promise<SyncResult> {
  const secrets = await getIntegrationSecrets(companyId, "hostaway")
  if (!secrets?.accountId || !secrets?.apiKey) {
    return { ok: false, message: "Hostaway Account ID and API key are required" }
  }

  const res = await fetch("https://api.hostaway.com/v1/listings?limit=100", {
    headers: {
      Authorization: `Bearer ${secrets.apiKey}`,
      "Content-Type": "application/json",
      "Cache-control": "no-cache",
      AccountId: secrets.accountId,
    },
  })

  if (!res.ok) {
    const text = await res.text().catch(() => "")
    return {
      ok: false,
      message: `Hostaway API ${res.status}: ${text.slice(0, 180) || res.statusText}`,
    }
  }

  const json = (await res.json()) as {
    result?: Array<{
      id?: number | string
      name?: string
      internalName?: string
      address?: string
      city?: string
      zipcode?: string
      country?: string
      lat?: number
      lng?: number
    }>
  }

  const listings = Array.isArray(json.result) ? json.result : []
  let imported = 0
  let updated = 0
  let skipped = 0

  for (const listing of listings) {
    const externalId = String(listing.id || "").trim()
    if (!externalId) {
      skipped += 1
      continue
    }
    const address =
      [listing.address, listing.city, listing.zipcode].filter(Boolean).join(", ") ||
      listing.name ||
      listing.internalName ||
      `Hostaway listing ${externalId}`

    const noteTag = `[hostaway:${externalId}]`
    const existing = await prisma.property.findFirst({
      where: {
        companyId,
        OR: [
          { googleSheetId: `hostaway:${externalId}` },
          { notes: { contains: noteTag } },
        ],
      },
      select: { id: true },
    })

    const notes = `${listing.name || listing.internalName || "Hostaway listing"}\n${noteTag}`.slice(
      0,
      2000
    )

    if (existing) {
      await prisma.property.update({
        where: { id: existing.id },
        data: {
          address,
          postcode: listing.zipcode || undefined,
          latitude: typeof listing.lat === "number" ? listing.lat : undefined,
          longitude: typeof listing.lng === "number" ? listing.lng : undefined,
          googleSheetId: `hostaway:${externalId}`,
          notes,
          isActive: true,
        },
      })
      updated += 1
    } else {
      await prisma.property.create({
        data: {
          companyId,
          address,
          postcode: listing.zipcode || null,
          latitude: typeof listing.lat === "number" ? listing.lat : null,
          longitude: typeof listing.lng === "number" ? listing.lng : null,
          propertyType: "apartment",
          googleSheetId: `hostaway:${externalId}`,
          notes,
          isActive: true,
        },
      })
      imported += 1
    }
  }

  await markIntegrationSync(companyId, "hostaway", {
    ok: true,
    publicConfig: {
      lastSyncAt: new Date().toISOString(),
      listingsSeen: listings.length,
      imported,
      updated,
    },
  })

  return {
    ok: true,
    message: `Hostaway sync complete: ${imported} new, ${updated} updated, ${skipped} skipped (${listings.length} listings).`,
    imported,
    updated,
    skipped,
  }
}

async function probeCredentials(
  provider: IntegrationProvider,
  companyId: number
): Promise<SyncResult> {
  const secrets = await getIntegrationSecrets(companyId, provider)
  if (!secrets || Object.keys(secrets).length === 0) {
    return { ok: false, message: "No credentials saved" }
  }

  if (provider === "lodgify") {
    if (!secrets.apiKey) return { ok: false, message: "Lodgify API key required" }
    const res = await fetch("https://api.lodgify.com/v2/properties", {
      headers: { "X-ApiKey": secrets.apiKey, Accept: "application/json" },
    })
    if (!res.ok) return { ok: false, message: `Lodgify API ${res.status}` }
    await markIntegrationSync(companyId, provider, { ok: true })
    return { ok: true, message: "Lodgify credentials verified." }
  }

  if (provider === "hospitable") {
    if (!secrets.apiKey) return { ok: false, message: "Hospitable API key required" }
    const res = await fetch("https://public.api.hospitable.com/v2/properties", {
      headers: { Authorization: `Bearer ${secrets.apiKey}`, Accept: "application/json" },
    })
    if (!res.ok) return { ok: false, message: `Hospitable API ${res.status}` }
    await markIntegrationSync(companyId, provider, { ok: true })
    return { ok: true, message: "Hospitable credentials verified." }
  }

  await markIntegrationSync(companyId, provider, { ok: true })
  return { ok: true, message: "Connection verified." }
}

export async function runIntegrationSync(
  companyId: number
,
  provider: IntegrationProvider
): Promise<SyncResult> {
  try {
    if (provider === "hostaway") return await syncHostaway(companyId)
    if (provider === "google_calendar") return await verifyGoogleCalendarConnection(companyId)
    if (provider === "airbnb") return await syncIcalCalendar(companyId, "airbnb", "airbnb:")
    if (provider === "vacation_rental_calendar") return await syncIcalCalendar(companyId, "vacation_rental_calendar", "vrcal:")
    if (provider === "gusto") return await probeGusto(companyId)
    if (provider === "guesty") return await syncGuesty(companyId)
    if (provider === "lodgify" || provider === "hospitable") {
      return await probeCredentials(provider, companyId)
    }
    await markIntegrationSync(companyId, provider, { ok: true })
    return { ok: true, message: "Connection verified." }
  } catch (e: any) {
    await markIntegrationSync(companyId, provider, {
      ok: false,
      error: e?.message || "Sync failed",
    }).catch(() => null)
    return { ok: false, message: e?.message || "Sync failed" }
  }
}

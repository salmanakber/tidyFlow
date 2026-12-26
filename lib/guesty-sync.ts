import prisma from "@/lib/prisma"
import {
  getIntegrationSecrets,
  markIntegrationSync,
  mergeIntegrationSecrets,
} from "@/lib/company-integrations"

type SyncResult = { ok: boolean; message: string; imported?: number; updated?: number; skipped?: number }

const TOKEN_URL = "https://open-api.guesty.com/oauth2/token"
const API = "https://open-api.guesty.com/v1"
const ACTIVE_STATUSES = new Set(["confirmed", "reserved", "checked_in", "awaiting_payment", "checked_out"])

function ymd(date: Date) {
  return date.toISOString().slice(0, 10)
}

function listingIdOf(row: Record<string, unknown>) {
  return String(row._id || row.id || "").trim()
}

function listingAddress(row: Record<string, any>) {
  const address = row.address || {}
  return (
    address.full ||
    [address.street, address.city, address.zipcode || address.zip, address.country].filter(Boolean).join(", ") ||
    row.nickname ||
    row.title ||
    ""
  )
}

async function guestyToken(companyId: number, secrets: Record<string, string>, force = false) {
  const expiresAt = Date.parse(secrets.accessTokenExpiresAt || "")
  if (!force && secrets.accessToken && Number.isFinite(expiresAt) && expiresAt - Date.now() > 60_000) {
    return secrets.accessToken
  }
  const tokenRes = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      scope: "open-api",
      client_id: secrets.clientId,
      client_secret: secrets.clientSecret,
    }),
    signal: AbortSignal.timeout(15000),
  })
  if (!tokenRes.ok) {
    throw new Error(`Guesty auth failed (${tokenRes.status})`)
  }
  const json = (await tokenRes.json()) as { access_token?: string; expires_in?: number }
  const accessToken = String(json.access_token || "")
  if (!accessToken) throw new Error("Guesty auth returned no access token")
  const accessTokenExpiresAt = new Date(Date.now() + Math.max(300, Number(json.expires_in || 86400)) * 1000).toISOString()
  await mergeIntegrationSecrets({
    companyId,
    provider: "guesty",
    secrets: { accessToken, accessTokenExpiresAt },
  })
  secrets.accessToken = accessToken
  secrets.accessTokenExpiresAt = accessTokenExpiresAt
  return accessToken
}

async function guestyGet(companyId: number, secrets: Record<string, string>, path: string) {
  let token = await guestyToken(companyId, secrets)
  let res = await fetch(`${API}${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    signal: AbortSignal.timeout(20000),
  })
  if (res.status === 401) {
    token = await guestyToken(companyId, secrets, true)
    res = await fetch(`${API}${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: AbortSignal.timeout(20000),
    })
  }
  return res
}

async function guestyPages(companyId: number, secrets: Record<string, string>, path: string) {
  const rows: Record<string, any>[] = []
  for (let page = 0; page < 10; page += 1) {
    const skip = page * 100
    const join = path.includes("?") ? "&" : "?"
    const res = await guestyGet(companyId, secrets, `${path}${join}limit=100&skip=${skip}`)
    if (!res.ok) {
      const text = await res.text().catch(() => "")
      throw new Error(`Guesty API ${res.status}: ${text.slice(0, 160) || res.statusText}`)
    }
    const json = (await res.json()) as { results?: Record<string, any>[]; data?: Record<string, any>[] }
    const batch = Array.isArray(json.results) ? json.results : Array.isArray(json.data) ? json.data : []
    rows.push(...batch)
    if (batch.length < 100) break
  }
  return rows
}

async function upsertListingProperty(companyId: number, listing: Record<string, any>) {
  const externalId = listingIdOf(listing)
  if (!externalId) return null
  const address = listingAddress(listing) || `Guesty listing ${externalId}`
  const noteTag = `[guesty:${externalId}]`
  const existing = await prisma.property.findFirst({
    where: {
      companyId,
      OR: [{ googleSheetId: `guesty:${externalId}` }, { notes: { contains: noteTag } }],
    },
    select: { id: true },
  })
  const notes = `${listing.nickname || listing.title || "Guesty listing"}\n${noteTag}`.slice(0, 2000)
  const data = {
    address,
    postcode: listing.address?.zipcode || listing.address?.zip || undefined,
    googleSheetId: `guesty:${externalId}`,
    notes,
    isActive: listing.active === false ? false : true,
  }
  if (existing) {
    await prisma.property.update({ where: { id: existing.id }, data })
    return existing.id
  }
  const created = await prisma.property.create({
    data: {
      companyId,
      address,
      postcode: listing.address?.zipcode || listing.address?.zip || null,
      propertyType: "apartment",
      googleSheetId: `guesty:${externalId}`,
      notes,
      isActive: true,
    },
    select: { id: true },
  })
  return created.id
}

function checkoutDate(reservation: Record<string, any>) {
  const localized = String(reservation.checkOutDateLocalized || reservation.stay?.[0]?.checkOutDateLocalized || "").trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(localized)) return new Date(`${localized}T10:00:00`)
  const raw = reservation.checkOut || reservation.stay?.[0]?.checkOut
  if (!raw) return null
  const date = new Date(raw)
  return Number.isNaN(date.getTime()) ? null : date
}

export async function syncGuesty(companyId: number): Promise<SyncResult> {
  const secrets = await getIntegrationSecrets(companyId, "guesty")
  if (!secrets?.clientId || !secrets?.clientSecret) {
    return { ok: false, message: "Guesty client id/secret required" }
  }

  const listings = await guestyPages(companyId, secrets, "/listings")
  const propertyByListing = new Map<string, number>()
  let listingsImported = 0
  let listingsUpdated = 0
  for (const listing of listings) {
    const id = listingIdOf(listing)
    const before = id
      ? await prisma.property.findFirst({
          where: { companyId, OR: [{ googleSheetId: `guesty:${id}` }, { notes: { contains: `[guesty:${id}]` } }] },
          select: { id: true },
        })
      : null
    const propertyId = await upsertListingProperty(companyId, listing)
    if (!propertyId || !id) continue
    propertyByListing.set(id, propertyId)
    if (before) listingsUpdated += 1
    else listingsImported += 1
  }

  const fallback = await prisma.property.findFirst({
    where: { companyId, isActive: true },
    orderBy: { id: "asc" },
    select: { id: true },
  })
  if (!fallback && propertyByListing.size === 0) {
    return { ok: false, message: "Guesty connected, but no listings or properties were available to import" }
  }

  const from = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000)
  const to = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000)
  let reservations: Record<string, any>[] = []
  try {
    reservations = await guestyPages(
      companyId,
      secrets,
      `/reservations-v3/search?filter[checkOut][gte]=${ymd(from)}&filter[checkOut][lt]=${ymd(to)}&filter[status]=confirmed,reserved,checked_in,awaiting_payment,checked_out&sort=checkOut`
    )
  } catch {
    const filters = encodeURIComponent(
      JSON.stringify([
        { field: "checkOutDateLocalized", operator: "$gte", value: ymd(from) },
        { field: "checkOutDateLocalized", operator: "$lt", value: ymd(to) },
        { field: "status", operator: "$in", value: ["confirmed", "reserved", "checked_in", "awaiting_payment", "checked_out"] },
      ])
    )
    reservations = await guestyPages(
      companyId,
      secrets,
      `/reservations?fields=status source confirmationCode listingId checkOut checkOutDateLocalized&filters=${filters}&sort=checkOut`
    )
  }

  let imported = 0
  let updated = 0
  let skipped = 0
  for (const reservation of reservations) {
    const reservationId = String(reservation._id || reservation.reservationId || reservation.id || "").trim()
    const status = String(reservation.status || "").toLowerCase()
    const scheduled = checkoutDate(reservation)
    if (!reservationId || !scheduled || (status && !ACTIVE_STATUSES.has(status))) {
      skipped += 1
      continue
    }
    const listingId = String(reservation.listingId || reservation.stay?.[0]?.listingId || "").trim()
    const propertyId = (listingId && propertyByListing.get(listingId)) || fallback?.id
    if (!propertyId) {
      skipped += 1
      continue
    }
    const uniqueIdentifier = `guesty:${reservationId}`.slice(0, 180)
    const code = String(reservation.confirmationCode || reservationId).slice(0, 40)
    const title = `Guesty turnover · ${code}`.slice(0, 180)
    const existing = await prisma.task.findFirst({
      where: { companyId, uniqueIdentifier },
      select: { id: true, scheduledDate: true, title: true, propertyId: true },
    })
    if (existing) {
      if (
        existing.title !== title ||
        existing.propertyId !== propertyId ||
        existing.scheduledDate?.getTime() !== scheduled.getTime()
      ) {
        await prisma.task.update({
          where: { id: existing.id },
          data: { title, propertyId, scheduledDate: scheduled },
        })
        updated += 1
      }
      continue
    }
    await prisma.task.create({
      data: {
        companyId,
        propertyId,
        title,
        description: `Imported from Guesty. Checkout turnover${reservation.source ? ` · ${reservation.source}` : ""}.`,
        status: "PLANNED",
        scheduledDate: scheduled,
        uniqueIdentifier,
      },
    })
    imported += 1
  }

  await markIntegrationSync(companyId, "guesty", {
    ok: true,
    publicConfig: {
      lastSyncAt: new Date().toISOString(),
      listingsSeen: listings.length,
      listingsImported,
      listingsUpdated,
      jobsImported: imported,
      jobsUpdated: updated,
    },
  })
  return {
    ok: true,
    message: `Guesty sync complete: ${listingsImported} new listings, ${imported} new jobs, ${updated} updated.`,
    imported,
    updated,
    skipped,
  }
}

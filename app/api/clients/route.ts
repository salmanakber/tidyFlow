import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requireAuth, resolveCompanyIdAsync, isManagerPlusRole } from "@/lib/rbac"

const DONE_STATUSES = ["APPROVED", "COMPLETED"] as const

async function completedJobsForClients(companyId: number, clientIds: number[]) {
  if (!clientIds.length) return new Map<number, number>()

  const links = await prisma.property.findMany({
    where: { companyId, clientId: { in: clientIds } },
    select: { id: true, clientId: true },
  })

  const propertyToClient = new Map<number, number>()
  for (const p of links) {
    if (p.clientId != null) propertyToClient.set(p.id, p.clientId)
  }

  const fromTasks = new Map<number, number>()
  const propertyIds = [...propertyToClient.keys()]
  if (propertyIds.length > 0) {
    const approvedByProperty = await prisma.task.groupBy({
      by: ["propertyId"],
      where: {
        companyId,
        propertyId: { in: propertyIds },
        status: { in: [...DONE_STATUSES] },
      },
      _count: { _all: true },
    })

    for (const row of approvedByProperty) {
      const clientId = propertyToClient.get(row.propertyId)
      if (!clientId) continue
      fromTasks.set(clientId, (fromTasks.get(clientId) || 0) + row._count._all)
    }
  }

  const convertedByClient = await prisma.bookingRequest.groupBy({
    by: ["clientId"],
    where: {
      companyId,
      clientId: { in: clientIds },
      status: "converted",
    },
    _count: { _all: true },
  })

  const convertedMap = new Map<number, number>()
  for (const row of convertedByClient) {
    if (row.clientId != null) convertedMap.set(row.clientId, row._count._all)
  }

  const result = new Map<number, number>()
  for (const id of clientIds) {
    const taskCount = fromTasks.get(id) || 0
    const propCount = links.filter((p) => p.clientId === id).length
    const converted = convertedMap.get(id) || 0
    result.set(id, propCount > 0 ? taskCount : taskCount || converted)
  }
  return result
}

export async function GET(request: NextRequest) {
  const auth = requireAuth(request)
  if (!auth) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  }
  const companyId = await resolveCompanyIdAsync(request, auth.tokenUser)
  if (!companyId) {
    return NextResponse.json({ success: false, message: "Company required" }, { status: 400 })
  }

  const { searchParams } = new URL(request.url)
  const q = (searchParams.get("q") || "").trim()
  const id = searchParams.get("id")

  if (id) {
    const client = await prisma.client.findFirst({
      where: { id: Number(id), companyId },
      include: {
        properties: {
          orderBy: { updatedAt: "desc" },
          take: 50,
        },
        bookingRequests: {
          orderBy: { createdAt: "desc" },
          take: 20,
        },
        _count: { select: { properties: true, bookingRequests: true } },
      },
    })
    if (!client) {
      return NextResponse.json({ success: false, message: "Not found" }, { status: 404 })
    }

    const propertyIds = client.properties.map((p) => p.id)
    const tasks = propertyIds.length
      ? await prisma.task.findMany({
          where: { companyId, propertyId: { in: propertyIds } },
          orderBy: { scheduledDate: "desc" },
          take: 40,
          select: {
            id: true,
            title: true,
            status: true,
            scheduledDate: true,
            budget: true,
            propertyId: true,
          },
        })
      : []

    const completedJobs =
      (await completedJobsForClients(companyId, [client.id])).get(client.id) ?? 0

    const invoices = await prisma.clientInvoice.findMany({
      where: {
        companyId,
        OR: [
          ...(client.email
            ? [{ clientEmail: { equals: client.email, mode: "insensitive" as const } }]
            : []),
          { clientName: { equals: client.name, mode: "insensitive" } },
          ...(propertyIds.length ? [{ propertyId: { in: propertyIds } }] : []),
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 20,
    })

    return NextResponse.json({
      success: true,
      data: { ...client, tasks, invoices, completedJobs },
    })
  }

  const where: any = { companyId }
  if (q) {
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { email: { contains: q, mode: "insensitive" } },
      { phone: { contains: q, mode: "insensitive" } },
    ]
  }

  const [clients, total, pendingBookings, thisMonthBookings] = await Promise.all([
    prisma.client.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      take: 100,
      include: {
        _count: { select: { properties: true, bookingRequests: true } },
      },
    }),
    prisma.client.count({ where: { companyId } }),
    prisma.bookingRequest.count({
      where: { companyId, status: "pending" },
    }),
    prisma.bookingRequest.count({
      where: {
        companyId,
        createdAt: {
          gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
        },
      },
    }),
  ])

  // Fallback: seed list from properties that have client info but no Client row yet
  let legacy = 0
  if (clients.length === 0 && !q) {
    const props = await prisma.property.findMany({
      where: {
        companyId,
        OR: [{ clientName: { not: null } }, { clientEmail: { not: null } }],
      },
      select: { clientName: true, clientEmail: true, clientPhone: true },
      take: 200,
    })
    legacy = new Set(
      props.map(
        (p) =>
          (p.clientEmail || "").toLowerCase() ||
          (p.clientName || "").toLowerCase()
      )
    ).size
  }

  const completedMap = await completedJobsForClients(
    companyId,
    clients.map((c) => c.id)
  )

  const clientsWithJobs = clients.map((c) => ({
    ...c,
    completedJobs: completedMap.get(c.id) ?? 0,
  }))

  return NextResponse.json({
    success: true,
    data: {
      clients: clientsWithJobs,
      summary: {
        totalClients: total,
        pendingBookings,
        bookingsThisMonth: thisMonthBookings,
        legacyPropertyClients: legacy,
      },
    },
  })
}

export async function POST(request: NextRequest) {
  const auth = requireAuth(request)
  if (!auth) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  }
  if (!isManagerPlusRole(auth.tokenUser.role)) {
    return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 })
  }
  const companyId = await resolveCompanyIdAsync(request, auth.tokenUser)
  if (!companyId) {
    return NextResponse.json({ success: false, message: "Company required" }, { status: 400 })
  }

  const body = await request.json().catch(() => ({}))
  const name = String(body.name || "").trim()
  if (!name) {
    return NextResponse.json({ success: false, message: "Name required" }, { status: 400 })
  }

  const client = await prisma.client.create({
    data: {
      companyId,
      name,
      email: body.email ? String(body.email).trim() : null,
      phone: body.phone ? String(body.phone).trim() : null,
      notes: body.notes ? String(body.notes).trim() : null,
      source: "manual",
    },
  })

  const { fireZapierEvent } = await import("@/lib/zapier")
  void fireZapierEvent(companyId, "client.created", {
    id: client.id,
    name: client.name,
    email: client.email,
    phone: client.phone,
  })

  return NextResponse.json({ success: true, data: client })
}

export async function PATCH(request: NextRequest) {
  const auth = requireAuth(request)
  if (!auth) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  }
  if (!isManagerPlusRole(auth.tokenUser.role)) {
    return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 })
  }
  const companyId = await resolveCompanyIdAsync(request, auth.tokenUser)
  if (!companyId) {
    return NextResponse.json({ success: false, message: "Company required" }, { status: 400 })
  }

  const body = await request.json().catch(() => ({}))
  const id = Number(body.id)
  if (!id) {
    return NextResponse.json({ success: false, message: "id required" }, { status: 400 })
  }

  const existing = await prisma.client.findFirst({ where: { id, companyId } })
  if (!existing) {
    return NextResponse.json({ success: false, message: "Not found" }, { status: 404 })
  }

  const updated = await prisma.client.update({
    where: { id },
    data: {
      ...(body.name != null ? { name: String(body.name).trim() } : {}),
      ...(body.email !== undefined
        ? { email: body.email ? String(body.email).trim() : null }
        : {}),
      ...(body.phone !== undefined
        ? { phone: body.phone ? String(body.phone).trim() : null }
        : {}),
      ...(body.notes !== undefined
        ? { notes: body.notes ? String(body.notes).trim() : null }
        : {}),
      ...(typeof body.isActive === "boolean" ? { isActive: body.isActive } : {}),
    },
  })

  return NextResponse.json({ success: true, data: updated })
}

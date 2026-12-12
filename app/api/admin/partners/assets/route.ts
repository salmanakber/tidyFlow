import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requirePartnersAdmin } from "@/lib/partners"

export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const auth = requirePartnersAdmin(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  const assets = await (prisma as any).partnerMarketingAsset.findMany({
    orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
  })
  return NextResponse.json({ success: true, data: assets })
}

export async function POST(request: NextRequest) {
  const auth = requirePartnersAdmin(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  try {
    const body = await request.json()
    const title = String(body.title || "").trim()
    const url = String(body.url || "").trim()
    if (!title || !url) {
      return NextResponse.json({ success: false, message: "Title and URL required" }, { status: 400 })
    }
    const asset = await (prisma as any).partnerMarketingAsset.create({
      data: {
        title,
        url,
        description: body.description ? String(body.description) : null,
        category: String(body.category || "pitch"),
        sortOrder: Number(body.sortOrder || 0),
        isActive: body.isActive !== false,
      },
    })
    return NextResponse.json({ success: true, data: asset }, { status: 201 })
  } catch (e: any) {
    return NextResponse.json({ success: false, message: e?.message || "Failed" }, { status: 500 })
  }
}

export async function PATCH(request: NextRequest) {
  const auth = requirePartnersAdmin(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  try {
    const body = await request.json()
    const id = Number(body.id)
    if (!id) return NextResponse.json({ success: false, message: "id required" }, { status: 400 })
    const data: any = {}
    if (body.title != null) data.title = String(body.title)
    if (body.url != null) data.url = String(body.url)
    if (body.description != null) data.description = String(body.description)
    if (body.category != null) data.category = String(body.category)
    if (body.sortOrder != null) data.sortOrder = Number(body.sortOrder)
    if (body.isActive != null) data.isActive = Boolean(body.isActive)
    const asset = await (prisma as any).partnerMarketingAsset.update({ where: { id }, data })
    return NextResponse.json({ success: true, data: asset })
  } catch (e: any) {
    return NextResponse.json({ success: false, message: e?.message || "Failed" }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  const auth = requirePartnersAdmin(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  const id = Number(request.nextUrl.searchParams.get("id"))
  if (!id) return NextResponse.json({ success: false, message: "id required" }, { status: 400 })
  await (prisma as any).partnerMarketingAsset.delete({ where: { id } })
  return NextResponse.json({ success: true })
}

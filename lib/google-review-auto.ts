import crypto from "crypto"
import prisma from "@/lib/prisma"
import { buildReviewLink } from "@/lib/reviews"
import { sendCompanySMS } from "@/lib/platform-messaging"

function reviewKey(companyId: number) {
  return `company_${companyId}_google_review_url`
}

export async function getCompanyGoogleReviewUrl(companyId: number): Promise<string> {
  const row = await prisma.systemSetting.findUnique({ where: { key: reviewKey(companyId) } })
  return String(row?.value || "").trim()
}

export async function setCompanyGoogleReviewUrl(companyId: number, url: string, userId?: number) {
  const value = String(url || "").trim()
  await prisma.systemSetting.upsert({
    where: { key: reviewKey(companyId) },
    create: {
      key: reviewKey(companyId),
      value,
      category: "reviews",
      description: `Company ${companyId} Google review URL`,
      updatedBy: userId || null,
    },
    update: { value, updatedBy: userId || null },
  })
  return value
}

export async function sendGoogleReviewAfterVerifiedJob(taskId: number) {
  const task = await prisma.task.findUnique({
    where: { id: taskId },
    select: {
      id: true,
      companyId: true,
      status: true,
      title: true,
      property: {
        select: {
          clientPhone: true,
          client: { select: { phone: true, name: true } },
        },
      },
      bookingRequests: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { guestPhone: true },
      },
      reviewRequests: { orderBy: { createdAt: "desc" }, take: 3 },
    },
  })
  if (!task) return { sent: false, reason: "missing" }
  if (task.status !== "APPROVED" && task.status !== "COMPLETED") return { sent: false, reason: "not_verified" }

  const googleUrl = await getCompanyGoogleReviewUrl(task.companyId)
  if (!googleUrl) return { sent: false, reason: "no_google_url" }

  const existing = task.reviewRequests.find((row) => !row.submittedAt && (!row.expiresAt || row.expiresAt > new Date()))
  let token = existing?.token
  if (!existing) {
    token = crypto.randomBytes(24).toString("hex")
    const expiresAt = new Date()
    expiresAt.setDate(expiresAt.getDate() + 14)
    await prisma.reviewRequest.create({
      data: { taskId: task.id, token, redirectUrl: googleUrl, expiresAt },
    })
  } else if (!existing.redirectUrl) {
    await prisma.reviewRequest.update({
      where: { id: existing.id },
      data: { redirectUrl: googleUrl },
    })
  }

  const phone =
    task.property.clientPhone ||
    task.property.client?.phone ||
    task.bookingRequests[0]?.guestPhone ||
    ""
  if (!phone || !token) return { sent: false, reason: "no_phone" }

  const reviewLink = buildReviewLink(token)
  const sms = await sendCompanySMS({
    companyId: task.companyId,
    to: phone,
    message: `Thanks for choosing us. After your completed job, please leave a Google review: ${googleUrl} You can also share private feedback here: ${reviewLink}`,
  })
  return { sent: sms.sent, reason: sms.sent ? "sent" : "sms_unavailable" }
}

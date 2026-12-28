import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requireAuth, resolveCompanyIdAsync, isManagerPlusRole } from "@/lib/rbac"
import { UserRole } from "@prisma/client"
import { getAIConfig, isAIEnabled, hasAIProviderKeys, aiChat, parseJSONResponse } from "@/lib/ai"
import { requireAIFeature, logAIUsage } from "@/lib/subscription"
import { logAudit } from "@/lib/audit"

export const dynamic = "force-dynamic"

type Proposal =
  | {
      type: "assign_task"
      taskId: number
      cleanerId: number
      cleanerName?: string
      reason: string
    }
  | {
      type: "message"
      text: string
    }

/**
 * Copilot: propose actionable rota/job changes. Apply is a separate POST action.
 */
export async function POST(request: NextRequest) {
  const auth = requireAuth(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  if (!isManagerPlusRole(auth.tokenUser.role as UserRole)) {
    return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 })
  }

  const companyId = await resolveCompanyIdAsync(request, auth.tokenUser)
  if (!companyId) {
    return NextResponse.json({ success: false, message: "Company required" }, { status: 400 })
  }

  const body = await request.json().catch(() => ({}))
  const action = String(body.action || "propose")

  if (action === "apply") {
    const proposals = Array.isArray(body.proposals) ? (body.proposals as Proposal[]) : []
    const applied: any[] = []
    for (const p of proposals) {
      if (p.type !== "assign_task") continue
      const taskId = Number(p.taskId)
      const cleanerId = Number(p.cleanerId)
      if (!taskId || !cleanerId) continue

      const task = await prisma.task.findFirst({
        where: { id: taskId, companyId },
        select: { id: true },
      })
      const cleaner = await prisma.user.findFirst({
        where: { id: cleanerId, companyId, role: "CLEANER", isActive: true },
        select: { id: true, firstName: true, lastName: true, email: true },
      })
      if (!task || !cleaner) continue

      const { reconcileTaskAssignments, notifyRetainedTaskAssignments } = await import("@/lib/task-assignments")
      const reconciled = await prisma.$transaction(async (tx) => {
        const result = await reconcileTaskAssignments({
          taskId,
          companyId,
          cleanerIds: [cleaner.id],
          reason: "copilot_assign",
          tx,
        })
        await tx.task.update({
          where: { id: taskId },
          data: { status: "ASSIGNED" as any, assignedUserId: cleaner.id },
        })
        return result
      }, { timeout: 20000 })
      if (reconciled.retainedUserIds.length) {
        await notifyRetainedTaskAssignments({
          companyId,
          taskId,
          retainedUserIds: reconciled.retainedUserIds,
          reason: "copilot_assign",
        })
      }
      applied.push({ taskId, cleanerId: cleaner.id })
    }

    await logAudit({
      companyId,
      userId: auth.tokenUser.userId,
      action: "copilot_apply",
      entityType: "task",
      entityId: applied[0]?.taskId || companyId,
      newValues: { applied },
    })

    return NextResponse.json({
      success: true,
      message: applied.length ? `Applied ${applied.length} assignment(s)` : "Nothing to apply",
      data: { applied },
    })
  }

  // propose
  const aiCheck = await requireAIFeature(companyId, "assignment")
  if (!aiCheck.allowed) {
    return NextResponse.json({ success: false, message: aiCheck.message }, { status: 403 })
  }

  const config = await getAIConfig(companyId)
  if (!isAIEnabled(config) || !hasAIProviderKeys(config)) {
    return NextResponse.json(
      { success: false, message: "Configure company AI keys to use Copilot." },
      { status: 503 }
    )
  }

  const prompt = String(body.prompt || "Fill unassigned jobs for the next 3 days").slice(0, 300)
  const from = new Date()
  const to = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)

  const [tasks, cleaners] = await Promise.all([
    prisma.task.findMany({
      where: {
        companyId,
        scheduledDate: { gte: from, lte: to },
        status: { in: ["DRAFT", "PLANNED", "ASSIGNED", "IN_PROGRESS", "RESERVED", "AWAITING"] },
      },
      select: {
        id: true,
        title: true,
        scheduledDate: true,
        status: true,
        property: { select: { address: true } },
        taskAssignments: { select: { userId: true } },
        assignedUserId: true,
      },
      take: 40,
      orderBy: { scheduledDate: "asc" },
    }),
    prisma.user.findMany({
      where: { companyId, role: "CLEANER", isActive: true },
      select: { id: true, firstName: true, lastName: true, email: true },
      take: 40,
    }),
  ])

  const unassigned = tasks.filter((t) => !(t.taskAssignments?.length || 0) && !t.assignedUserId)
  if (unassigned.length === 0) {
    return NextResponse.json({
      success: true,
      data: {
        summary: "No unassigned jobs in the next 3 days.",
        proposals: [] as Proposal[],
      },
    })
  }

  const result = await aiChat(
    [
      {
        role: "system",
        content: `You are TidyFlow scheduling copilot. Propose cleaner assignments.
Return ONLY JSON:
{"summary":"one sentence","proposals":[{"type":"assign_task","taskId":number,"cleanerId":number,"reason":"short"}]}
Rules:
- Only use taskIds and cleanerIds from the provided lists.
- Prefer spreading load; max 6 proposals.
- Never invent ids.`,
      },
      {
        role: "user",
        content: JSON.stringify({
          prompt,
          unassigned: unassigned.map((t) => ({
            taskId: t.id,
            title: t.title,
            when: t.scheduledDate,
            address: t.property?.address,
          })),
          cleaners: cleaners.map((c) => ({
            cleanerId: c.id,
            name: [c.firstName, c.lastName].filter(Boolean).join(" ") || c.email,
          })),
        }),
      },
    ],
    { companyId, jsonMode: true, temperature: 0.15, maxTokens: 700 }
  )

  const parsed = parseJSONResponse<{ summary?: string; proposals?: Proposal[] }>(result.text)
  const cleanerMap = new Map(
    cleaners.map((c) => [
      c.id,
      [c.firstName, c.lastName].filter(Boolean).join(" ") || c.email,
    ])
  )
  const validTaskIds = new Set(unassigned.map((t) => t.id))
  const validCleanerIds = new Set(cleaners.map((c) => c.id))

  const proposals = (Array.isArray(parsed?.proposals) ? parsed!.proposals : [])
    .filter(
      (p): p is Extract<Proposal, { type: "assign_task" }> =>
        p?.type === "assign_task" &&
        validTaskIds.has(Number(p.taskId)) &&
        validCleanerIds.has(Number(p.cleanerId))
    )
    .slice(0, 6)
    .map((p) => ({
      ...p,
      taskId: Number(p.taskId),
      cleanerId: Number(p.cleanerId),
      cleanerName: cleanerMap.get(Number(p.cleanerId)),
      reason: String(p.reason || "Suggested match").slice(0, 160),
    }))

  await logAIUsage(companyId, "assignment").catch(() => null)

  return NextResponse.json({
    success: true,
    data: {
      summary: parsed?.summary || `Proposed ${proposals.length} assignment(s).`,
      proposals,
      provider: result.provider,
    },
  })
}

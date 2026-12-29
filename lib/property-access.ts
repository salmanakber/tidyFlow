/**
 * Manual property access codes. Stored encrypted; never returned on general
 * property/task payloads, sheets, or notifications.
 */
import prisma from "@/lib/prisma"
import { decryptSecret, encryptSecret } from "@/lib/integration-crypto"
import { isManagerPlusRole } from "@/lib/rbac"
import { logAudit } from "@/lib/audit"

export const ACCESS_CODE_MAX = 64
export const ACCESS_NOTE_MAX = 500

export const CLEANER_REVEAL_STATUSES = [
  "ASSIGNED",
  "PLANNED",
  "RESERVED",
  "AWAITING",
  "IN_PROGRESS",
] as const

export type PropertyAccessSecrets = {
  code: string | null
  note: string | null
  hasAccessCode: boolean
}

function httpError(message: string, status: number, code?: string) {
  return { ok: false as const, message, status, code }
}

export function parseAccessCodeInput(value: unknown): string | null | undefined {
  if (value === undefined) return undefined
  if (value === null) return null
  const trimmed = String(value).trim()
  if (!trimmed) return null
  if (trimmed.length > ACCESS_CODE_MAX) {
    throw new Error(`Access code must be ${ACCESS_CODE_MAX} characters or fewer`)
  }
  return trimmed
}

export function parseAccessNoteInput(value: unknown): string | null | undefined {
  if (value === undefined) return undefined
  if (value === null) return null
  const trimmed = String(value).trim()
  if (!trimmed) return null
  if (trimmed.length > ACCESS_NOTE_MAX) {
    throw new Error(`Access note must be ${ACCESS_NOTE_MAX} characters or fewer`)
  }
  return trimmed
}

export async function readPropertyAccessSecrets(propertyId: number): Promise<PropertyAccessSecrets> {
  // Aliases must not match stripped secret column names.
  const rows = await prisma.$queryRaw<Array<{ codeEnc: string | null; noteText: string | null }>>`
    SELECT access_code_enc AS "codeEnc", access_note AS "noteText"
    FROM properties
    WHERE id = ${propertyId}
  `
  const row = rows[0]
  if (!row?.codeEnc) {
    return { code: null, note: row?.noteText || null, hasAccessCode: false }
  }
  try {
    return {
      code: decryptSecret(row.codeEnc),
      note: row.noteText || null,
      hasAccessCode: true,
    }
  } catch {
    return { code: null, note: row.noteText || null, hasAccessCode: true }
  }
}

export async function writePropertyAccessSecrets(
  propertyId: number,
  patch: { code?: string | null; note?: string | null }
) {
  const current = await prisma.$queryRaw<Array<{ codeEnc: string | null; noteText: string | null }>>`
    SELECT access_code_enc AS "codeEnc", access_note AS "noteText"
    FROM properties
    WHERE id = ${propertyId}
  `
  const existing = current[0] || { codeEnc: null, noteText: null }
  const nextEnc =
    patch.code === undefined
      ? existing.codeEnc
      : patch.code
        ? encryptSecret(patch.code)
        : null
  const nextNote = patch.note === undefined ? existing.noteText : patch.note

  await prisma.$executeRaw`
    UPDATE properties
    SET access_code_enc = ${nextEnc},
        access_note = ${nextNote},
        updated_at = NOW()
    WHERE id = ${propertyId}
  `
}

export async function applyPropertyAccessFromBody(
  propertyId: number,
  body: Record<string, unknown>,
  actor: { userId: number; companyId: number; role: string }
) {
  if (!isManagerPlusRole(actor.role)) return
  const code = parseAccessCodeInput(
    body.accessCode !== undefined ? body.accessCode : body.access_code
  )
  const note = parseAccessNoteInput(
    body.accessNote !== undefined ? body.accessNote : body.access_note
  )
  if (code === undefined && note === undefined) return

  await writePropertyAccessSecrets(propertyId, { code, note })
  await logAudit({
    companyId: actor.companyId,
    userId: actor.userId,
    action: "property_access_update",
    entityType: "property",
    entityId: propertyId,
    newValues: {
      hasAccessCode: code === undefined ? undefined : Boolean(code),
      hasAccessNote: note === undefined ? undefined : Boolean(note),
      removedCode: code === null,
      removedNote: note === null,
    },
  })
}

export async function revealPropertyAccessForManager(opts: {
  propertyId: number
  userId: number
  role: string
  companyId?: number | null
  ipAddress?: string
  userAgent?: string
}) {
  if (!isManagerPlusRole(opts.role)) {
    return httpError("Forbidden", 403)
  }

  const property = await prisma.property.findFirst({
    where: {
      id: opts.propertyId,
      ...(opts.role !== "SUPER_ADMIN" && opts.role !== "DEVELOPER" && opts.companyId
        ? { companyId: opts.companyId }
        : {}),
    },
    select: { id: true, companyId: true },
  })
  if (!property) return httpError("Property not found", 404)

  const secrets = await readPropertyAccessSecrets(property.id)
  await logAudit({
    companyId: property.companyId,
    userId: opts.userId,
    action: "property_access_reveal",
    entityType: "property",
    entityId: property.id,
    newValues: { source: "property_edit", hasAccessCode: secrets.hasAccessCode },
    ipAddress: opts.ipAddress,
    userAgent: opts.userAgent,
  })

  return {
    ok: true as const,
    data: {
      hasAccessCode: secrets.hasAccessCode,
      code: secrets.code,
      note: secrets.note,
    },
  }
}

export async function revealPropertyAccessForTask(opts: {
  taskId: number
  userId: number
  role: string
  companyId?: number | null
  ipAddress?: string
  userAgent?: string
}) {
  const task = await prisma.task.findUnique({
    where: { id: opts.taskId },
    select: {
      id: true,
      companyId: true,
      propertyId: true,
      status: true,
      assignedUserId: true,
      taskAssignments: { select: { userId: true } },
    },
  })
  if (!task) return httpError("Not found", 404, "NOT_FOUND")

  const manager = isManagerPlusRole(opts.role)
  if (!(opts.role === "OWNER" || opts.role === "DEVELOPER" || opts.role === "SUPER_ADMIN")) {
    if (!opts.companyId || task.companyId !== opts.companyId) {
      return httpError("Forbidden", 403)
    }
  }

  if (!manager) {
    if (opts.role !== "CLEANER") return httpError("Forbidden", 403)
    const assigned =
      task.assignedUserId === opts.userId ||
      task.taskAssignments.some((a) => a.userId === opts.userId)
    if (!assigned) return httpError("Forbidden", 403)
    if (!CLEANER_REVEAL_STATUSES.includes(task.status as (typeof CLEANER_REVEAL_STATUSES)[number])) {
      return httpError("Access code is only available for an active or upcoming job", 403, "NOT_ACTIVE")
    }
  }

  const secrets = await readPropertyAccessSecrets(task.propertyId)
  if (!secrets.hasAccessCode || !secrets.code) {
    return httpError("No access code is set for this property", 404, "NO_CODE")
  }

  await logAudit({
    companyId: task.companyId,
    userId: opts.userId,
    action: "property_access_reveal",
    entityType: "property",
    entityId: task.propertyId,
    newValues: { taskId: task.id, source: "task_reveal" },
    ipAddress: opts.ipAddress,
    userAgent: opts.userAgent,
  })

  return {
    ok: true as const,
    data: {
      code: secrets.code,
      note: secrets.note,
      provider: "property",
      label: "Property access code",
      instructions: secrets.note,
      source: "property",
    },
  }
}

/**
 * Job access codes.
 * Manual property codes are the live path. RemoteLock / Igloohome helpers stay
 * in this file for later; Igloohome is gated by IGLOOHOME_ENABLED.
 */
import crypto from "crypto"
import prisma from "@/lib/prisma"
import {
  getIntegrationSecrets,
  isIntegrationConnected,
  IGLOOHOME_ENABLED,
  type IntegrationProvider,
} from "@/lib/company-integrations"
import { decryptSecret, encryptSecret } from "@/lib/integration-crypto"
import { revealPropertyAccessForTask } from "@/lib/property-access"

export type TaskAccessCode = {
  code: string
  provider: "remotelock" | "igloohome" | "local_pin" | "property_notes" | "property"
  label: string
  validFrom: string
  validUntil: string
  issuedAt: string
  deviceId?: string | null
  instructions?: string | null
  source: "live" | "cached" | "generated" | "notes" | "property"
  note?: string | null
}

function settingKey(taskId: number) {
  return `task_access_code_${taskId}`
}

function randomPin(digits = 6): string {
  const max = 10 ** digits
  const n = crypto.randomInt(0, max)
  return String(n).padStart(digits, "0")
}

function windowForTask(scheduledDate: Date | null | undefined) {
  const start = scheduledDate ? new Date(scheduledDate) : new Date()
  start.setHours(start.getHours() - 1)
  const end = new Date(start)
  end.setHours(end.getHours() + 6)
  return { validFrom: start.toISOString(), validUntil: end.toISOString() }
}

async function readCached(taskId: number): Promise<TaskAccessCode | null> {
  const row = await prisma.systemSetting.findUnique({ where: { key: settingKey(taskId) } })
  if (!row?.value) return null
  try {
    const raw = JSON.parse(row.value) as { enc?: string; meta?: Omit<TaskAccessCode, "code"> }
    if (!raw.enc || !raw.meta) return null
    if (raw.meta.validUntil && new Date(raw.meta.validUntil).getTime() < Date.now()) {
      return null
    }
    const code = decryptSecret(raw.enc)
    return { ...raw.meta, code, source: "cached" }
  } catch {
    return null
  }
}

async function writeCached(taskId: number, payload: TaskAccessCode, userId?: number) {
  const { code, ...meta } = payload
  const value = JSON.stringify({
    enc: encryptSecret(code),
    meta: { ...meta, source: undefined },
  })
  await prisma.systemSetting.upsert({
    where: { key: settingKey(taskId) },
    create: {
      key: settingKey(taskId),
      value,
      category: "access",
      description: `Access code for task ${taskId}`,
      updatedBy: userId || null,
    },
    update: {
      value,
      category: "access",
      updatedBy: userId || null,
    },
  })
}

async function tryRemoteLock(
  secrets: Record<string, string>,
  opts: { validFrom: string; validUntil: string; guestName: string }
): Promise<{ code: string; deviceId?: string } | null> {
  const deviceId = secrets.defaultDeviceId
  if (!secrets.clientId || !secrets.clientSecret || !deviceId) return null
  try {
    const tokenRes = await fetch("https://api.remotelock.com/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: secrets.clientId,
        client_secret: secrets.clientSecret,
        grant_type: "client_credentials",
      }),
    })
    if (!tokenRes.ok) return null
    const tokenJson = (await tokenRes.json()) as { access_token?: string }
    if (!tokenJson.access_token) return null

    const pin = randomPin(6)
    const guestRes = await fetch("https://api.remotelock.com/access_persons", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokenJson.access_token}`,
        "Content-Type": "application/json",
        Accept: "application/vnd.remotelock.v1+json",
      },
      body: JSON.stringify({
        type: "access_guest",
        attributes: {
          name: opts.guestName,
          pin,
          starts_at: opts.validFrom,
          ends_at: opts.validUntil,
        },
      }),
    })
    if (!guestRes.ok) return null
    return { code: pin, deviceId }
  } catch {
    return null
  }
}

async function tryIgloohome(
  secrets: Record<string, string>
): Promise<{ code: string; deviceId?: string } | null> {
  if (!IGLOOHOME_ENABLED) return null
  const lockId = secrets.defaultLockId
  if (!secrets.apiKey || !lockId) return null
  try {
    const res = await fetch(
      `https://api.igloohome.co/v1/locks/${encodeURIComponent(lockId)}/pin`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${secrets.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ durationHours: 6 }),
      }
    )
    if (!res.ok) return null
    const json = (await res.json()) as { pin?: string; code?: string }
    const code = json.pin || json.code
    if (!code) return null
    return { code: String(code), deviceId: lockId }
  } catch {
    return null
  }
}

/** Kept so a later flag can re-enable lock vendors without restoring deleted code. */
export async function issueVendorTaskAccessCode(opts: {
  companyId: number
  taskId: number
  userId?: number
  forceNew?: boolean
}): Promise<{ ok: true; data: TaskAccessCode } | { ok: false; message: string; code?: string }> {
  const task = await prisma.task.findFirst({
    where: { id: opts.taskId, companyId: opts.companyId },
    select: {
      id: true,
      title: true,
      scheduledDate: true,
      property: {
        select: { id: true, address: true },
      },
    },
  })
  if (!task) return { ok: false, message: "Task not found", code: "NOT_FOUND" }

  if (!opts.forceNew) {
    const cached = await readCached(task.id)
    if (cached) return { ok: true, data: cached }
  }

  const [remoteOn, iglooConnected] = await Promise.all([
    isIntegrationConnected(opts.companyId, "remotelock"),
    isIntegrationConnected(opts.companyId, "igloohome"),
  ])
  const iglooOn = IGLOOHOME_ENABLED && iglooConnected

  if (!remoteOn && !iglooOn) {
    return {
      ok: false,
      message: "No lock integration connected.",
      code: "LOCK_OFF",
    }
  }

  const { validFrom, validUntil } = windowForTask(task.scheduledDate)
  const guestName = `TidyFlow #${task.id}`

  let issued: TaskAccessCode | null = null

  if (remoteOn) {
    const secrets = await getIntegrationSecrets(opts.companyId, "remotelock" as IntegrationProvider)
    const live = secrets
      ? await tryRemoteLock(secrets, { validFrom, validUntil, guestName })
      : null
    if (live) {
      issued = {
        code: live.code,
        provider: "remotelock",
        label: "RemoteLock guest PIN",
        validFrom,
        validUntil,
        issuedAt: new Date().toISOString(),
        deviceId: live.deviceId || secrets?.defaultDeviceId || null,
        instructions: "Enter this PIN on the lock keypad. It expires after the job window.",
        source: "live",
      }
    }
  } else if (iglooOn) {
    const secrets = await getIntegrationSecrets(opts.companyId, "igloohome" as IntegrationProvider)
    const live = secrets ? await tryIgloohome(secrets) : null
    if (live) {
      issued = {
        code: live.code,
        provider: "igloohome",
        label: "Igloohome PIN",
        validFrom,
        validUntil,
        issuedAt: new Date().toISOString(),
        deviceId: live.deviceId || secrets?.defaultLockId || null,
        instructions: "Use this PIN on the Igloohome lock for this assignment.",
        source: "live",
      }
    }
  }

  if (!issued) {
    return { ok: false, message: "Could not issue access code", code: "ISSUE_FAILED" }
  }

  await writeCached(task.id, issued, opts.userId)
  return { ok: true, data: issued }
}

export async function getOrIssueTaskAccessCode(opts: {
  companyId: number
  taskId: number
  userId?: number
  forceNew?: boolean
  role?: string
}): Promise<{ ok: true; data: TaskAccessCode } | { ok: false; message: string; code?: string }> {
  const revealed = await revealPropertyAccessForTask({
    taskId: opts.taskId,
    userId: opts.userId || 0,
    role: opts.role || "MANAGER",
    companyId: opts.companyId,
  })
  if (revealed.ok === false) {
    return { ok: false, message: revealed.message, code: revealed.code }
  }
  const now = new Date().toISOString()
  return {
    ok: true,
    data: {
      code: revealed.data.code,
      provider: "property",
      label: revealed.data.label,
      validFrom: now,
      validUntil: now,
      issuedAt: now,
      instructions: revealed.data.instructions,
      source: "property",
      note: revealed.data.note,
    },
  }
}

/**
 * Temporary door / lock codes per job.
 * Uses RemoteLock or Igloohome credentials when connected; otherwise issues a
 * cryptographically random PIN stored encrypted for the assigned team.
 */
import crypto from "crypto"
import prisma from "@/lib/prisma"
import {
  getIntegrationSecrets,
  isIntegrationConnected,
  type IntegrationProvider,
} from "@/lib/company-integrations"
import { decryptSecret, encryptSecret } from "@/lib/integration-crypto"

export type TaskAccessCode = {
  code: string
  provider: "remotelock" | "igloohome" | "local_pin" | "property_notes"
  label: string
  validFrom: string
  validUntil: string
  issuedAt: string
  deviceId?: string | null
  instructions?: string | null
  source: "live" | "cached" | "generated" | "notes"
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
    // RemoteLock OAuth client-credentials → access guest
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
  const lockId = secrets.defaultLockId
  if (!secrets.apiKey || !lockId) return null
  try {
    // Igloohome algo PIN via cloud when API key present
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

export async function getOrIssueTaskAccessCode(opts: {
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
        select: { id: true, address: true, notes: true },
      },
    },
  })
  if (!task) return { ok: false, message: "Task not found", code: "NOT_FOUND" }

  if (!opts.forceNew) {
    const cached = await readCached(task.id)
    if (cached) return { ok: true, data: cached }
  }

  const [remoteOn, iglooOn] = await Promise.all([
    isIntegrationConnected(opts.companyId, "remotelock"),
    isIntegrationConnected(opts.companyId, "igloohome"),
  ])

  if (!remoteOn && !iglooOn) {
    // Fall back to property notes if they look like access instructions
    const notes = (task.property?.notes || "").trim()
    if (notes && /(code|pin|gate|key|lock|access)/i.test(notes)) {
      return {
        ok: true,
        data: {
          code: notes.slice(0, 120),
          provider: "property_notes",
          label: "Property access notes",
          validFrom: new Date().toISOString(),
          validUntil: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
          issuedAt: new Date().toISOString(),
          instructions: "From property notes — confirm with your manager if unclear.",
          source: "notes",
        },
      }
    }
    return {
      ok: false,
      message:
        "No lock integration connected. Connect RemoteLock or Igloohome under Integrations, or add access notes on the property.",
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
    issued = {
      code: live?.code || randomPin(6),
      provider: "remotelock",
      label: live ? "RemoteLock guest PIN" : "Job access PIN",
      validFrom,
      validUntil,
      issuedAt: new Date().toISOString(),
      deviceId: live?.deviceId || secrets?.defaultDeviceId || null,
      instructions: live
        ? "Enter this PIN on the lock keypad. It expires after the job window."
        : "PIN issued for this job window. Pair your RemoteLock device ID under Integrations for live sync.",
      source: live ? "live" : "generated",
    }
  } else if (iglooOn) {
    const secrets = await getIntegrationSecrets(opts.companyId, "igloohome" as IntegrationProvider)
    const live = secrets ? await tryIgloohome(secrets) : null
    issued = {
      code: live?.code || randomPin(6),
      provider: "igloohome",
      label: live ? "Igloohome PIN" : "Job access PIN",
      validFrom,
      validUntil,
      issuedAt: new Date().toISOString(),
      deviceId: live?.deviceId || secrets?.defaultLockId || null,
      instructions: live
        ? "Use this PIN on the Igloohome lock for this assignment."
        : "PIN issued for this job. Add a default lock ID under Integrations for live PIN sync.",
      source: live ? "live" : "generated",
    }
  }

  if (!issued) {
    return { ok: false, message: "Could not issue access code", code: "ISSUE_FAILED" }
  }

  if (issued.provider !== "property_notes") {
    await writeCached(task.id, issued, opts.userId)
  }

  return { ok: true, data: issued }
}

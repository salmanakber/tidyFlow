/**
 * Platform-level Twilio / WhatsApp credentials (Admin → Settings).
 * Companies only enable/disable features — they never enter API keys.
 */
import prisma from "@/lib/prisma"
import { sendSMS } from "@/lib/sms"
import { isIntegrationConnected } from "@/lib/company-integrations"

async function readSettingMap(category: string, keys: string[]) {
  const rows = await prisma.systemSetting
    .findMany({
      where: { category, key: { in: keys } },
    })
    .catch(() => [])

  const map: Record<string, string> = {}
  for (const setting of rows) {
    let value = setting.value
    if (setting.isEncrypted) {
      try {
        const crypto = require("crypto")
        const ENCRYPTION_KEY =
          process.env.SETTINGS_ENCRYPTION_KEY || "default-key-change-in-production"
        const parts = value.split(":")
        const iv = Buffer.from(parts[0], "hex")
        const encrypted = parts[1]
        const decipher = crypto.createDecipheriv(
          "aes-256-cbc",
          Buffer.from(ENCRYPTION_KEY.substring(0, 32).padEnd(32, "0")),
          iv
        )
        let decrypted = decipher.update(encrypted, "hex", "utf8")
        decrypted += decipher.final("utf8")
        value = decrypted
      } catch {
        value = ""
      }
    }
    map[setting.key] = value
  }
  return map
}

export async function isPlatformTwilioConfigured(): Promise<boolean> {
  const map = await readSettingMap("sms", [
    "twilio_account_sid",
    "twilio_auth_token",
    "twilio_phone_number",
  ])
  const sid = String(map.twilio_account_sid || process.env.TWILIO_ACCOUNT_SID || "").trim()
  const token = String(map.twilio_auth_token || process.env.TWILIO_AUTH_TOKEN || "").trim()
  const from = String(map.twilio_phone_number || process.env.TWILIO_PHONE_NUMBER || "").trim()
  return !!(sid && token && from && /^AC[a-zA-Z0-9]{32}$/.test(sid) && token.length >= 16)
}

export async function isPlatformWhatsAppConfigured(): Promise<boolean> {
  const map = await readSettingMap("whatsapp", [
    "whatsapp_phone_number_id",
    "whatsapp_business_account_id",
    "whatsapp_access_token",
  ])
  return !!(
    map.whatsapp_phone_number_id &&
    map.whatsapp_access_token &&
    (map.whatsapp_business_account_id || true)
  )
}

export async function getPlatformWhatsAppConfig() {
  const map = await readSettingMap("whatsapp", [
    "whatsapp_phone_number_id",
    "whatsapp_business_account_id",
    "whatsapp_access_token",
  ])
  return {
    phoneNumberId: map.whatsapp_phone_number_id || "",
    businessAccountId: map.whatsapp_business_account_id || "",
    accessToken: map.whatsapp_access_token || "",
  }
}

/** Send SMS only if company enabled the Twilio feature; uses platform Twilio keys. */
export async function sendCompanySMS(opts: {
  companyId: number
  to: string
  message: string
}): Promise<{ sent: boolean; via: "platform" | "log" }> {
  const to = String(opts.to || "").trim()
  const message = String(opts.message || "").trim()
  if (!to || !message) return { sent: false, via: "log" }

  const enabled = await isIntegrationConnected(opts.companyId, "twilio_sms")
  if (!enabled) return { sent: false, via: "log" }

  if (!(await isPlatformTwilioConfigured())) return { sent: false, via: "log" }

  const ok = await sendSMS({ to, message: message.slice(0, 1500) })
  return { sent: ok, via: ok ? "platform" : "log" }
}

export async function sendCompanyWhatsApp(opts: {
  companyId: number
  to: string
  message: string
}): Promise<{ sent: boolean }> {
  const enabled = await isIntegrationConnected(opts.companyId, "whatsapp")
  if (!enabled) return { sent: false }
  const cfg = await getPlatformWhatsAppConfig()
  if (!cfg.phoneNumberId || !cfg.accessToken) return { sent: false }

  const to = String(opts.to || "").replace(/\D/g, "")
  if (!to) return { sent: false }

  try {
    const res = await fetch(
      `https://graph.facebook.com/v19.0/${encodeURIComponent(cfg.phoneNumberId)}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfg.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to,
          type: "text",
          text: { body: String(opts.message || "").slice(0, 1000) },
        }),
      }
    )
    return { sent: res.ok }
  } catch {
    return { sent: false }
  }
}

/** Resolve company from inbound client phone (platform Twilio has one To number). */
export async function findCompanyIdByClientPhone(fromNumber: string): Promise<number | null> {
  const digits = String(fromNumber || "").replace(/\D/g, "").slice(-10)
  if (digits.length < 7) return null

  const property = await prisma.property.findFirst({
    where: {
      OR: [
        { clientPhone: { contains: digits } },
        { client: { phone: { contains: digits } } },
      ],
      isActive: true,
    },
    select: { companyId: true },
    orderBy: { updatedAt: "desc" },
  })
  return property?.companyId || null
}

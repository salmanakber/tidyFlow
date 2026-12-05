/**
 * Send SMS using company Twilio integration credentials, with platform fallback.
 */
import prisma from "@/lib/prisma"
import { getIntegrationSecrets, isIntegrationConnected } from "@/lib/company-integrations"
import { sendSMS } from "@/lib/sms"

export async function sendCompanySMS(opts: {
  companyId: number
  to: string
  message: string
}): Promise<{ sent: boolean; via: "company_twilio" | "platform" | "log" }> {
  const to = String(opts.to || "").trim()
  const message = String(opts.message || "").trim()
  if (!to || !message) return { sent: false, via: "log" }

  const twilioOn = await isIntegrationConnected(opts.companyId, "twilio_sms")
  if (twilioOn) {
    const secrets = await getIntegrationSecrets(opts.companyId, "twilio_sms")
    if (secrets?.accountSid && secrets?.authToken && secrets?.fromNumber) {
      try {
        const twilio = require("twilio")
        const client = twilio(secrets.accountSid, secrets.authToken)
        await client.messages.create({
          body: message.slice(0, 1500),
          from: secrets.fromNumber,
          to,
        })
        return { sent: true, via: "company_twilio" }
      } catch (e) {
        console.error("Company Twilio SMS failed:", e)
      }
    }
  }

  const ok = await sendSMS({ to, message: message.slice(0, 1500) })
  return { sent: ok, via: ok ? "platform" : "log" }
}

function normalizePhone(value: string) {
  return String(value || "").replace(/\s+/g, "")
}

export async function findCompanyIdByTwilioTo(toNumber: string): Promise<number | null> {
  const normalized = normalizePhone(toNumber)
  if (!normalized) return null

  const candidates = await prisma.systemSetting.findMany({
    where: {
      category: "integrations",
      key: { endsWith: "_twilio_sms" },
    },
    take: 500,
  })

  for (const row of candidates) {
    const m = row.key.match(/^company_integration_(\d+)_twilio_sms$/)
    if (!m) continue
    const companyId = Number(m[1])
    try {
      const secrets = await getIntegrationSecrets(companyId, "twilio_sms")
      const from = normalizePhone(secrets?.fromNumber || "")
      if (from && (from === normalized || from.endsWith(normalized.slice(-10)))) {
        return companyId
      }
    } catch {
      /* continue */
    }
  }

  return null
}

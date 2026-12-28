import prisma from "@/lib/prisma"

const SETTING_KEY = "zapier_enabled"

function truthy(value: string | null | undefined) {
  return ["1", "true", "yes", "on", "enabled"].includes(String(value || "").trim().toLowerCase())
}

/** Platform switch. Zapier stays off until an admin turns it on. */
export async function isZapierEnabled(): Promise<boolean> {
  try {
    const row = await prisma.systemSetting.findUnique({ where: { key: SETTING_KEY } })
    if (!row) return false
    return truthy(row.value)
  } catch {
    return false
  }
}

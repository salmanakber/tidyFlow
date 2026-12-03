import prisma from "@/lib/prisma"
import { UserRole } from "@prisma/client"

export type RotaWeekStatus = "DRAFT" | "PUBLISHED" | "LOCKED"

/** Monday 00:00 UTC-ish date key for weekStart (YYYY-MM-DD). */
export function mondayDateFromIso(iso: string): Date {
  const d = new Date(iso.includes("T") ? iso : `${iso}T12:00:00`)
  const day = d.getDay()
  const diff = day === 0 ? -6 : 1 - day
  d.setDate(d.getDate() + diff)
  d.setHours(0, 0, 0, 0)
  return d
}

export function weekStartFromDate(date: Date): Date {
  const d = new Date(date)
  const day = d.getDay()
  const diff = day === 0 ? -6 : 1 - day
  d.setDate(d.getDate() + diff)
  d.setHours(0, 0, 0, 0)
  return d
}

export async function getRotaWeekPublication(companyId: number, weekStart: Date) {
  const row = await prisma.rotaWeekPublication.findUnique({
    where: {
      companyId_weekStartDate: {
        companyId,
        weekStartDate: weekStart,
      },
    },
  })
  return (
    row || {
      id: null as number | null,
      companyId,
      weekStartDate: weekStart,
      status: "DRAFT" as RotaWeekStatus,
      publishedAt: null as Date | null,
      publishedByUserId: null as number | null,
      note: null as string | null,
    }
  )
}

export async function assertRotaWeekWritable(opts: {
  companyId: number
  scheduledDate: Date | null | undefined
  role: UserRole
  force?: boolean
}): Promise<{ ok: true } | { ok: false; message: string; status: number }> {
  const when = opts.scheduledDate ? new Date(opts.scheduledDate) : new Date()
  const weekStart = weekStartFromDate(when)
  const pub = await getRotaWeekPublication(opts.companyId, weekStart)
  if (pub.status !== "LOCKED") return { ok: true }

  const canForce =
    opts.force === true &&
    (opts.role === UserRole.OWNER ||
      opts.role === UserRole.SUPER_ADMIN ||
      opts.role === UserRole.DEVELOPER)
  if (canForce) return { ok: true }

  return {
    ok: false,
    message: "This rota week is locked. Unlock it before making changes.",
    status: 403,
  }
}

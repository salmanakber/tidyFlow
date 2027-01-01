"use client"

import { ExternalLink } from "lucide-react"
import { ConnectedToolsStack, IntegrationLogo } from "@/components/ops/IntegrationMarks"
import { tx } from "@/i18n/useTx"

export function GoogleSheetsLogo({ size = 14 }: { size?: number }) {
  return <IntegrationLogo provider="sheets" size={size} />
}

export function AirbnbLogo({ size = 14 }: { size?: number }) {
  return <IntegrationLogo provider="airbnb" size={size} />
}

type TaskLike = {
  googleCalendarEventId?: string | null
  sheetLinked?: boolean
  sheetUrl?: string | null
  airbnbLinked?: boolean
  vacationCalendarLinked?: boolean
  guestyLinked?: boolean
}

export function JobSourceBadges({ task, compact = false }: { task: TaskLike; compact?: boolean }) {
  const providers = [
    task.googleCalendarEventId ? "google_calendar" : null,
    task.sheetLinked ? "sheets" : null,
    task.airbnbLinked ? "airbnb" : null,
    task.vacationCalendarLinked ? "vacation_rental_calendar" : null,
    task.guestyLinked ? "guesty" : null,
  ].filter(Boolean) as string[]
  if (!providers.length) return null
  return (
    <span className="inline-flex items-center gap-1.5">
      <ConnectedToolsStack providers={providers} connected={providers} size="xs" showDisconnected={false} />
      {compact ? null : (
        <span className="text-[10px] font-bold text-slate-500">
          {providers.length === 1 ? tx("Synced") : tx("Connected tools")}
        </span>
      )}
      {task.sheetLinked && task.sheetUrl ? (
        <a
          href={task.sheetUrl}
          target="_blank"
          rel="noreferrer"
          onClick={(event) => event.stopPropagation()}
          title={tx("Updated from Google Sheet")}
          className="text-slate-400 hover:text-emerald-700"
        >
          <ExternalLink size={10} />
        </a>
      ) : null}
    </span>
  )
}

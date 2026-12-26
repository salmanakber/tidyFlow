"use client"

import { ExternalLink } from "lucide-react"
import { GoogleCalendarBadge } from "@/components/ops/GoogleCalendarBadge"
import { tx } from "@/i18n/useTx"

export function GoogleSheetsLogo({ size = 14 }: { size?: number }) {
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden>
      <rect x="8" y="4" width="26" height="40" rx="3" fill="#0F9D58" />
      <path d="M34 4h6a4 4 0 0 1 4 4v6L34 4z" fill="#87CEAC" />
      <rect x="14" y="16" width="14" height="3" rx="1" fill="#fff" />
      <rect x="14" y="22" width="14" height="3" rx="1" fill="#fff" />
      <rect x="14" y="28" width="14" height="3" rx="1" fill="#fff" />
    </svg>
  )
}

export function AirbnbLogo({ size = 14 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden>
      <path
        fill="#FF5A5F"
        d="M12 2.4c.7 0 1.3.4 1.6 1l6.7 12.4c.7 1.3.5 2.8-.5 3.8-.9 1-2.4 1.3-3.7.8L12 18.6l-4.1 1.8c-1.3.5-2.8.2-3.7-.8-1-1-1.2-2.5-.5-3.8L10.4 3.4c.3-.6.9-1 1.6-1zm0 4.3-4.4 8.2c-.2.4-.1.8.2 1.1.3.3.7.4 1.1.2L12 14.6l3.1 1.6c.4.2.8.1 1.1-.2.3-.3.4-.7.2-1.1L12 6.7z"
      />
    </svg>
  )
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
  const show =
    task.googleCalendarEventId ||
    task.sheetLinked ||
    task.airbnbLinked ||
    task.vacationCalendarLinked ||
    task.guestyLinked
  if (!show) return null
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {task.googleCalendarEventId ? <GoogleCalendarBadge size="xs" /> : null}
      {task.sheetLinked ? (
        <a
          href={task.sheetUrl || "#"}
          target="_blank"
          rel="noreferrer"
          onClick={(event) => event.stopPropagation()}
          title={tx("Updated from Google Sheet")}
          className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800"
        >
          <GoogleSheetsLogo size={12} />
          {compact ? null : tx("Sheet")}
          {task.sheetUrl ? <ExternalLink size={10} /> : null}
        </a>
      ) : null}
      {task.airbnbLinked ? (
        <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-700" title={tx("Added from Airbnb calendar")}>
          <AirbnbLogo size={12} />
          {compact ? null : "Airbnb"}
        </span>
      ) : null}
      {task.vacationCalendarLinked ? (
        <span className="inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold text-sky-800">
          {tx("Rental calendar")}
        </span>
      ) : null}
      {task.guestyLinked ? (
        <span className="inline-flex items-center rounded-full border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800">
          Guesty
        </span>
      ) : null}
    </span>
  )
}

"use client"

import { useState } from "react"
import { coownerSend } from "@/lib/coowner/client"

export type LiveMinuteView = {
  includedMinutes: number
  usedMinutes: number
  remainingMinutes: number
  remainingSeconds: number
  extraSeconds: number
  exceeded: boolean
  packs?: Array<{ id: string; minutes: number; amountCents: number; label: string }>
}

export function formatLiveMinutes(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds || 0))
  const minutes = Math.floor(safe / 60)
  const rest = safe % 60
  return `${minutes}:${String(rest).padStart(2, "0")}`
}

export function formatMeetingRemaining(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds || 0))
  const hours = Math.floor(safe / 3600)
  const minutes = Math.floor((safe % 3600) / 60)
  if (hours > 0) return `${hours}h ${minutes}m left`
  return `${minutes}m left`
}

export default function LiveMinuteMeter({
  quota,
  compact,
  meeting,
  onBought,
}: {
  quota?: LiveMinuteView | null
  compact?: boolean
  meeting?: boolean
  onBought?: () => void
}) {
  const [packsOpen, setPacksOpen] = useState(false)
  if (!quota) return null
  const extraMinutes = Math.floor((quota.extraSeconds || 0) / 60)
  const showPacks = !meeting || packsOpen
  return (
    <div className={`${compact ? "tfw-livequota compact" : "tfw-livequota"}${meeting ? " meeting" : ""}`}>
      <div>
        <b>{quota.exceeded ? "Live minutes used up" : meeting ? formatMeetingRemaining(quota.remainingSeconds) : `${formatLiveMinutes(quota.remainingSeconds)} left`}</b>
        <span>
          {quota.usedMinutes} of {quota.includedMinutes} plan minutes used this month
          {extraMinutes > 0 ? ` · ${extraMinutes} extra minutes left` : ""}
        </span>
      </div>
      {meeting ? (
        <button type="button" className="tfw-livequota-add" onClick={() => setPacksOpen((value) => !value)}>
          {packsOpen ? "Hide packs" : "Add time"}
        </button>
      ) : null}
      {showPacks ? (
      <div className="tfw-livequota-packs">
        {(quota.packs || []).map((pack) => (
          <button
            key={pack.id}
            type="button"
            onClick={async () => {
              const checkout = await coownerSend<{ url: string }>("/api/coowner/live-minutes/checkout", "POST", { packId: pack.id })
              if (checkout.url) window.location.href = checkout.url
              else onBought?.()
            }}
          >
            Buy {pack.minutes} min · ${(pack.amountCents / 100).toFixed(0)}
          </button>
        ))}
      </div>
      ) : null}
    </div>
  )
}

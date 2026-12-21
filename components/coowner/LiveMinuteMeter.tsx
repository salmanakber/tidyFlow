"use client"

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

export default function LiveMinuteMeter({
  quota,
  compact,
  onBought,
}: {
  quota?: LiveMinuteView | null
  compact?: boolean
  onBought?: () => void
}) {
  if (!quota) return null
  const extraMinutes = Math.floor((quota.extraSeconds || 0) / 60)
  return (
    <div className={compact ? "tfw-livequota compact" : "tfw-livequota"}>
      <div>
        <b>{quota.exceeded ? "Live minutes used up" : `${formatLiveMinutes(quota.remainingSeconds)} left`}</b>
        <span>
          {quota.usedMinutes} of {quota.includedMinutes} plan minutes used this month
          {extraMinutes > 0 ? ` · ${extraMinutes} extra minutes left` : ""}
        </span>
      </div>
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
    </div>
  )
}

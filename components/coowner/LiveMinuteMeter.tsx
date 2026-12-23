"use client"

import { useState } from "react"
import { coownerSend } from "@/lib/coowner/client"
import { tx, useTx } from "@/i18n/useTx"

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

export function formatQuotaRemaining(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds || 0))
  const hours = Math.floor(safe / 3600)
  const minutes = Math.floor((safe % 3600) / 60)
  const rest = safe % 60
  if (hours > 0) return `${hours}h ${minutes}m left`
  if (minutes > 0) return rest > 0 ? `${minutes} min ${rest}s left` : `${minutes} min left`
  return `${rest}s left`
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
  const tx = useTx()
  const [packsOpen, setPacksOpen] = useState(false)
  const [buyingId, setBuyingId] = useState<string | null>(null)
  if (!quota) return null
  const extraMinutes = Math.floor((quota.extraSeconds || 0) / 60)
  const included = Math.max(0, quota.includedMinutes || 0)
  const usedPct = included > 0 ? Math.min(100, Math.round((quota.usedMinutes / included) * 100)) : quota.exceeded ? 100 : 0
  const showPacks = !meeting || packsOpen
  const remainingLabel = quota.exceeded
    ? "Live minutes used up"
    : meeting
      ? formatMeetingRemaining(quota.remainingSeconds)
      : formatQuotaRemaining(quota.remainingSeconds)
  return (
    <div className={`${compact ? "tfw-livequota compact" : "tfw-livequota"}${meeting ? " meeting" : ""}${quota.exceeded ? " empty" : ""}`}>
      <div className="tfw-livequota-head">
        <div>
          {meeting ? null : <em>{tx("Live minutes")}</em>}
          <b>{remainingLabel}</b>
        </div>
        {meeting ? null : (
          <strong>
            {quota.usedMinutes}/{quota.includedMinutes}
          </strong>
        )}
      </div>
      {meeting ? null : (
        <>
          <p>
            {quota.usedMinutes} of {quota.includedMinutes} plan minutes used this month
            {extraMinutes > 0 ? ` · ${extraMinutes} extra minutes left` : ""}
          </p>
          <div className="tfw-livequota-bar" aria-hidden>
            <i style={{ width: `${usedPct}%` }} />
          </div>
        </>
      )}
      {meeting ? (
        <button type="button" className="tfw-livequota-add" onClick={() => setPacksOpen((value) => !value)}>
          {packsOpen ? tx("Hide packs") : tx("Add time")}
        </button>
      ) : null}
      {showPacks ? (
        <div className="tfw-livequota-packs">
          {(quota.packs || []).map((pack) => (
            <button
              key={pack.id}
              type="button"
              disabled={buyingId === pack.id}
              aria-label={`Buy ${pack.minutes} min for $${(pack.amountCents / 100).toFixed(0)}`}
              onClick={async () => {
                setBuyingId(pack.id)
                try {
                  const checkout = await coownerSend<{ url: string }>("/api/coowner/live-minutes/checkout", "POST", { packId: pack.id })
                  if (checkout.url) window.location.href = checkout.url
                  else onBought?.()
                } finally {
                  setBuyingId(null)
                }
              }}
            >
              <b>{pack.minutes} min</b>
              <span>Buy · ${(pack.amountCents / 100).toFixed(0)}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

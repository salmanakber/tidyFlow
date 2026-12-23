"use client"

/**
 * Premium client avatar: initials + reputation badge overlay
 * (Newcomer / Regular / Loyal partner).
 */
import { Award, Sparkles, Star } from "lucide-react"
import {
  clientInitials,
  loyaltyFromCompleted,
  type LoyaltyMeta,
} from "@/lib/client-loyalty"
import { tx } from "@/i18n/useTx"

const SIZE = {
  sm: { box: "h-9 w-9 text-xs", badge: "h-4 w-4 -right-0.5 -bottom-0.5", icon: 8 },
  md: { box: "h-12 w-12 text-sm", badge: "h-5 w-5 -right-0.5 -bottom-0.5", icon: 10 },
  lg: { box: "h-16 w-16 text-lg", badge: "h-6 w-6 right-0 bottom-0", icon: 12 },
} as const

function BadgeIcon({
  tier,
  size,
}: {
  tier: LoyaltyMeta["tier"]
  size: number
}) {
  if (tier === "partner") return <Award size={size} strokeWidth={2.5} />
  if (tier === "regular") return <Star size={size} strokeWidth={2.5} />
  return <Sparkles size={size} strokeWidth={2.5} />
}

export function ClientAvatarBadge({
  name,
  completedJobs = 0,
  size = "md",
  showLabel,
  className = "",
}: {
  name?: string | null
  completedJobs?: number
  size?: keyof typeof SIZE
  /** Show loyalty chip next to avatar */
  showLabel?: boolean
  className?: string
}) {
  const loyalty = loyaltyFromCompleted(completedJobs)
  const dims = SIZE[size]
  const initials = clientInitials(name)

  return (
    <div className={`inline-flex items-center gap-2.5 ${className}`}>
      <div className="relative shrink-0">
        <div
          className={`flex items-center justify-center rounded-full font-semibold tracking-tight shadow-sm ${dims.box} ${loyalty.avatarBg} ${loyalty.avatarText} ${loyalty.avatarRing}`}
          title={`${loyalty.label} · ${loyalty.hint}`}
          aria-label={`${name || tx("Client")} — ${loyalty.label}`}
        >
          {initials}
        </div>
        <span
          className={`absolute flex items-center justify-center rounded-full border-2 shadow-md ${dims.badge} ${loyalty.badgeBg} ${loyalty.badgeText} ${loyalty.badgeBorder}`}
          title={loyalty.hint}
        >
          <BadgeIcon tier={loyalty.tier} size={dims.icon} />
        </span>
      </div>
      {showLabel ? (
        <span
          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-wide ${loyalty.chipClass}`}
          title={loyalty.hint}
        >
          <BadgeIcon tier={loyalty.tier} size={10} />
          {loyalty.label}
        </span>
      ) : null}
    </div>
  )
}

export function ClientLoyaltyChip({
  completedJobs = 0,
  compact,
}: {
  completedJobs?: number
  compact?: boolean
}) {
  const loyalty = loyaltyFromCompleted(completedJobs)
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-wide shadow-sm ${loyalty.chipClass}`}
      title={loyalty.hint}
    >
      <BadgeIcon tier={loyalty.tier} size={10} />
      {compact ? loyalty.shortLabel : loyalty.label}
    </span>
  )
}

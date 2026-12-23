import { tx } from "@/i18n/useTx"

/**
 * Google Calendar product mark + sync badge for job chips / lists / drawer.
 */
type Size = "xs" | "sm" | "md"

const SIZE_PX: Record<Size, number> = { xs: 12, sm: 14, md: 16 }

/** Official-style Google Calendar icon (calendar page + Google colors). */
export function GoogleCalendarLogo({
  size = 16,
  className = "",
}: {
  size?: number
  className?: string
}) {
  return (
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      className={className}
      aria-hidden
    >
      {/* Soft page shadow */}
      <rect x="6" y="8" width="36" height="34" rx="6" fill="#E8EAED" />
      {/* Calendar body */}
      <rect x="5" y="6" width="36" height="34" rx="6" fill="#FFFFFF" />
      {/* Blue header */}
      <path
        fill="#1A73E8"
        d="M5 12c0-3.314 2.686-6 6-6h24c3.314 0 6 2.686 6 6v6H5v-6z"
      />
      {/* Binding rings */}
      <rect x="14" y="3" width="3.5" height="8" rx="1.75" fill="#EA4335" />
      <rect x="30.5" y="3" width="3.5" height="8" rx="1.75" fill="#EA4335" />
      {/* Date grid — Google brand colors */}
      <circle cx="15" cy="24" r="2.2" fill="#EA4335" />
      <circle cx="24" cy="24" r="2.2" fill="#FBBC05" />
      <circle cx="33" cy="24" r="2.2" fill="#34A853" />
      <circle cx="15" cy="33" r="2.2" fill="#4285F4" />
      <circle cx="24" cy="33" r="2.2" fill="#EA4335" />
      <circle cx="33" cy="33" r="2.2" fill="#FBBC04" />
    </svg>
  )
}

type Props = {
  size?: Size
  /** Show text label next to the logo */
  label?: boolean | string
  className?: string
  title?: string
}

/**
 * Compact sync indicator — logo on a soft white chip.
 * Use without label on dense month cells; with label on lists / drawer.
 */
export function GoogleCalendarBadge({
  size = "sm",
  label = false,
  className = "",
  title = tx("Synced to Google Calendar"),
}: Props) {
  const px = SIZE_PX[size]
  const text =
    label === true ? tx("Google Calendar") : typeof label === "string" ? label : null

  return (
    <span
      title={title}
      aria-label={title}
      className={`inline-flex max-w-full items-center gap-1 rounded-full border border-slate-200/90 bg-white/95 shadow-[0_1px_2px_rgba(15,23,42,0.06)] dark:border-navy-700 dark:bg-navy-900/90 ${
        text ? "pl-1 pr-2 py-0.5" : "p-0.5"
      } ${className}`}
    >
      <span className="inline-flex shrink-0 items-center justify-center rounded-[5px] bg-white p-[1px] ring-1 ring-slate-100 dark:ring-navy-700">
        <GoogleCalendarLogo size={px} />
      </span>
      {text ? (
        <span className="truncate text-[10px] font-bold tracking-tight text-slate-600 dark:text-slate-300">
          {text}
        </span>
      ) : null}
    </span>
  )
}

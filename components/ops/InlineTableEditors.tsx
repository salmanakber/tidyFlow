"use client"

/**
 * Compact inline editors for ops tables (status / schedule / assignee).
 */
import { useState } from "react"
import { Check, Loader2, ChevronDown } from "lucide-react"
import { JOB_STATUS_CONFIG } from "@/components/ops/JobInspectorDrawer"
import { tx, useTx } from "@/i18n/useTx"

const STATUS_OPTIONS = Object.entries(JOB_STATUS_CONFIG).map(([value, cfg]) => ({
  value,
  label: cfg.label,
}))

export function InlineStatusSelect({
  value,
  onSave,
  disabled,
}: {
  value: string
  onSave: (next: string) => Promise<void> | void
  disabled?: boolean
}) {
  const tx = useTx()
  const [busy, setBusy] = useState(false)
  const cfg = JOB_STATUS_CONFIG[value] || JOB_STATUS_CONFIG.DRAFT

  return (
    <div className="relative inline-flex min-w-[8.5rem]" onClick={(e) => e.stopPropagation()}>
      <select
        disabled={disabled || busy}
        value={value}
        onChange={async (e) => {
          const next = e.target.value
          if (next === value) return
          try {
            setBusy(true)
            await onSave(next)
          } finally {
            setBusy(false)
          }
        }}
        className={`appearance-none rounded-lg border border-transparent bg-transparent py-1 pl-2 pr-7 text-[11px] font-bold uppercase tracking-wide outline-none transition hover:border-slate-200 hover:bg-white focus:border-amber-400 focus:bg-white focus:ring-2 focus:ring-amber-400/20 disabled:opacity-50 dark:hover:border-navy-700 dark:hover:bg-navy-900 dark:focus:bg-navy-900 ${cfg.color}`}
        title={tx("Change status")}
      >
        {STATUS_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {tx(o.label)}
          </option>
        ))}
      </select>
      {busy ? (
        <Loader2 size={12} className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 animate-spin text-amber-600" />
      ) : (
        <ChevronDown size={12} className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400" />
      )}
    </div>
  )
}

export function InlineScheduleInput({
  value,
  onSave,
  disabled,
}: {
  value?: string | null
  onSave: (iso: string | null) => Promise<void> | void
  disabled?: boolean
}) {
  const tx = useTx()
  const [busy, setBusy] = useState(false)
  const local = value
    ? (() => {
        const d = new Date(value)
        if (Number.isNaN(d.getTime())) return ""
        const pad = (n: number) => String(n).padStart(2, "0")
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
      })()
    : ""

  return (
    <div className="relative" onClick={(e) => e.stopPropagation()}>
      <input
        type="datetime-local"
        disabled={disabled || busy}
        value={local}
        onChange={async (e) => {
          const v = e.target.value
          try {
            setBusy(true)
            await onSave(v ? new Date(v).toISOString() : null)
          } finally {
            setBusy(false)
          }
        }}
        className="w-[11.5rem] rounded-lg border border-transparent bg-transparent px-1.5 py-1 text-xs text-slate-700 outline-none transition hover:border-slate-200 hover:bg-white focus:border-amber-400 focus:bg-white focus:ring-2 focus:ring-amber-400/20 disabled:opacity-50 dark:text-slate-200 dark:hover:border-navy-700 dark:hover:bg-navy-900 dark:focus:bg-navy-900"
        title={tx("Change schedule")}
      />
      {busy ? (
        <Loader2 size={11} className="absolute -right-4 top-1/2 -translate-y-1/2 animate-spin text-amber-600" />
      ) : null}
    </div>
  )
}

export function InlineAssigneeSelect({
  value,
  options,
  onSave,
  disabled,
}: {
  value: string
  options: { value: string; label: string }[]
  onSave: (userId: string) => Promise<void> | void
  disabled?: boolean
}) {
  const tx = useTx()
  const [busy, setBusy] = useState(false)

  return (
    <div className="relative inline-flex min-w-[9rem] max-w-[12rem]" onClick={(e) => e.stopPropagation()}>
      <select
        disabled={disabled || busy}
        value={value}
        onChange={async (e) => {
          const next = e.target.value
          if (next === value) return
          try {
            setBusy(true)
            await onSave(next)
          } finally {
            setBusy(false)
          }
        }}
        className="w-full appearance-none truncate rounded-lg border border-transparent bg-transparent py-1 pl-2 pr-7 text-xs font-medium text-slate-700 outline-none transition hover:border-slate-200 hover:bg-white focus:border-amber-400 focus:bg-white focus:ring-2 focus:ring-amber-400/20 disabled:opacity-50 dark:text-slate-200 dark:hover:border-navy-700 dark:hover:bg-navy-900 dark:focus:bg-navy-900"
        title={tx("Change assignee")}
      >
        <option value="">{tx("Unassigned")}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {tx(o.label)}
          </option>
        ))}
      </select>
      {busy ? (
        <Loader2 size={12} className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 animate-spin text-amber-600" />
      ) : (
        <ChevronDown size={12} className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400" />
      )}
    </div>
  )
}

export function InlineTextSave({
  value,
  onSave,
  placeholder,
  disabled,
}: {
  value: string
  onSave: (next: string) => Promise<void> | void
  placeholder?: string
  disabled?: boolean
}) {
  const [draft, setDraft] = useState(value)
  const [busy, setBusy] = useState(false)
  const dirty = draft !== value

  return (
    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
      <input
        disabled={disabled || busy}
        value={draft}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={async () => {
          if (!dirty) return
          try {
            setBusy(true)
            await onSave(draft.trim())
          } finally {
            setBusy(false)
          }
        }}
        onKeyDown={async (e) => {
          if (e.key === "Enter") {
            e.currentTarget.blur()
          } else if (e.key === "Escape") {
            setDraft(value)
          }
        }}
        className="w-full min-w-[6rem] rounded-lg border border-transparent bg-transparent px-1.5 py-1 text-sm font-semibold text-navy-900 outline-none transition hover:border-slate-200 hover:bg-white focus:border-amber-400 focus:bg-white focus:ring-2 focus:ring-amber-400/20 dark:text-white dark:hover:border-navy-700 dark:hover:bg-navy-900 dark:focus:bg-navy-900"
      />
      {busy ? (
        <Loader2 size={12} className="shrink-0 animate-spin text-amber-600" />
      ) : dirty ? (
        <Check size={12} className="shrink-0 text-amber-600" />
      ) : null}
    </div>
  )
}

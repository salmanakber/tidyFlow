"use client"

import type { ReactNode } from "react"
import axios from "axios"

export function getToken() {
  if (typeof window === "undefined") return null
  return localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
}

export function saHeaders() {
  return { Authorization: `Bearer ${getToken()}` }
}

export async function saGet<T = any>(
  path: string,
  params?: Record<string, any>,
  opts?: { timeout?: number }
): Promise<T> {
  try {
    const res = await axios.get(`/api/admin/sales-agent${path}`, {
      headers: saHeaders(),
      params,
      timeout: opts?.timeout ?? 30000,
    })
    if (!res.data.success) throw new Error(res.data.message || "Request failed")
    return res.data.data
  } catch (e: any) {
    if (e?.code === "ECONNABORTED" || e?.message?.includes("timeout")) {
      throw new Error("Request timed out — try again")
    }
    throw new Error(e?.response?.data?.message || e?.message || "Request failed")
  }
}

export async function saPost<T = any>(path: string, body?: any, opts?: { timeout?: number }): Promise<T> {
  const res = await axios.post(`/api/admin/sales-agent${path}`, body, {
    headers: saHeaders(),
    timeout: opts?.timeout ?? 120000,
  })
  if (!res.data.success) throw new Error(res.data.message || "Request failed")
  return res.data.data
}

export async function saPut<T = any>(path: string, body?: any): Promise<T> {
  const res = await axios.put(`/api/admin/sales-agent${path}`, body, {
    headers: saHeaders(),
  })
  if (!res.data.success) throw new Error(res.data.message || "Request failed")
  return res.data.data
}

export async function saPatch<T = any>(path: string, body?: any): Promise<T> {
  const res = await axios.patch(`/api/admin/sales-agent${path}`, body, {
    headers: saHeaders(),
  })
  if (!res.data.success) throw new Error(res.data.message || "Request failed")
  return res.data.data
}

export async function saDelete<T = any>(path: string, params?: Record<string, any>): Promise<T> {
  const res = await axios.delete(`/api/admin/sales-agent${path}`, {
    headers: saHeaders(),
    params,
  })
  if (!res.data.success) throw new Error(res.data.message || "Request failed")
  return res.data.data
}

/** Metric card. Amber top-edge appears on hover — a quiet "this number moves" cue, not decoration on every card at once. */
export function StatCard({
  label,
  value,
  sub,
}: {
  label: string
  value: string | number
  sub?: string
}) {
  return (
    <div className="group relative overflow-hidden bg-white rounded-xl border border-[#E3E7F0] shadow-[0_1px_2px_rgba(11,27,59,0.04)] p-4 transition-shadow hover:shadow-[0_4px_16px_rgba(11,27,59,0.08)]">
      <span className="absolute top-0 left-0 right-0 h-[2px] bg-[#D98E04] scale-x-0 group-hover:scale-x-100 origin-left transition-transform duration-300" />
      <p className="text-[11px] font-semibold text-[#8890A0] uppercase tracking-wider">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-[#0B1B3B] tabular-nums tracking-tight">{value}</p>
      {sub ? <p className="mt-0.5 text-xs text-[#A6ADBD]">{sub}</p> : null}
    </div>
  )
}

export function EmptyState({ title, description }: { title: string; description?: string }) {
  return (
    <div className="text-center py-12 px-4">
      <p className="text-sm font-medium text-[#0B1B3B]">{title}</p>
      {description ? <p className="mt-1 text-sm text-[#8890A0]">{description}</p> : null}
    </div>
  )
}

export function LoadingBlock() {
  return <SaPremiumLoader label="Loading sales agent…" />
}

/** Premium multi-layer loader used across the sales agent */
export function SaPremiumLoader({
  label = "Working…",
  compact = false,
}: {
  label?: string
  compact?: boolean
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center ${compact ? "py-8" : "py-20"}`}
      role="status"
      aria-live="polite"
    >
      <div className="relative h-14 w-14">
        <span className="absolute inset-0 rounded-full border-2 border-[#E8EBF2]" />
        <span className="absolute inset-0 animate-spin rounded-full border-2 border-transparent border-t-[#D98E04] border-r-[#0B1B3B]/30" />
        <span className="absolute inset-2 animate-[spin_1.4s_linear_infinite_reverse] rounded-full border-2 border-transparent border-b-[#0B1B3B]" />
        <span className="absolute inset-[18px] rounded-full bg-gradient-to-br from-[#D98E04] to-[#F0C15A] shadow-[0_0_20px_rgba(217,142,4,0.45)]" />
      </div>
      <p className="mt-4 text-xs font-semibold tracking-wide text-[#5B6478]">{label}</p>
      <div className="mt-3 flex gap-1">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="h-1.5 w-1.5 rounded-full bg-[#D98E04] animate-pulse"
            style={{ animationDelay: `${i * 160}ms` }}
          />
        ))}
      </div>
    </div>
  )
}

export function SaSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3 animate-pulse">
      <div className="h-8 w-48 rounded-lg bg-[#E8EBF2]" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-24 rounded-2xl bg-[#E8EBF2]" />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-14 rounded-xl bg-[#EEF0F5]" />
      ))}
    </div>
  )
}

export function SaPanel({
  title,
  subtitle,
  actions,
  children,
  className = "",
}: {
  title?: string
  subtitle?: string
  actions?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section
      className={`overflow-hidden rounded-2xl border border-[#E4E7EE] bg-white/95 shadow-[0_1px_2px_rgba(11,27,59,0.04)] ${className}`}
    >
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF0F5] px-4 py-3 md:px-5">
          <div className="min-w-0">
            {title ? (
              <h3 className="text-sm font-semibold text-[#0B1B3B]">{title}</h3>
            ) : null}
            {subtitle ? <p className="mt-0.5 text-xs text-[#8890A0]">{subtitle}</p> : null}
          </div>
          {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
      )}
      <div className="p-4 md:p-5">{children}</div>
    </section>
  )
}

export function MessageBanner({
  message,
}: {
  message: { type: "success" | "error"; text: string } | null
}) {
  if (!message) return null
  return (
    <div
      className={`rounded-lg px-4 py-3 text-sm mb-4 border ${
        message.type === "success"
          ? "bg-[#EFFAF3] text-[#166534] border-[#CDEBD8]"
          : "bg-[#FDF0EE] text-[#9A2A1E] border-[#F4D4CE]"
      }`}
    >
      {message.text}
    </div>
  )
}

export const inputCls =
  "w-full rounded-lg border border-[#D8DCE6] px-3 py-2 text-sm text-[#0B1B3B] placeholder:text-[#A6ADBD] focus:outline-none focus:ring-2 focus:ring-[#D98E04]/40 focus:border-[#D98E04] transition-colors"

export const btnPrimary =
  "inline-flex items-center justify-center gap-2 rounded-lg bg-[#0B1B3B] px-4 py-2 text-sm font-medium text-white hover:bg-[#16294F] disabled:opacity-50 transition-colors"

export const btnSecondary =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-[#D8DCE6] bg-white px-4 py-2 text-sm font-medium text-[#0B1B3B] hover:bg-[#F6F7FB] disabled:opacity-50 transition-colors"

/** Secret field: when already saved, show badge + disabled until Change. */
export function SavedSecretField({
  label,
  hasSaved,
  editing,
  onEdit,
  onCancel,
  value,
  onChange,
  placeholder = "Enter new value",
  hintReplace = "Key already saved — enter a new value to replace it, then save.",
}: {
  label: string
  hasSaved: boolean
  editing: boolean
  onEdit: () => void
  onCancel: () => void
  value: string
  onChange: (v: string) => void
  placeholder?: string
  hintReplace?: string
}) {
  const locked = hasSaved && !editing
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <label className="block text-[10px] font-bold text-[#0D1E36] uppercase tracking-wider">{label}</label>
        {hasSaved && (
          <span className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider text-green-800 bg-green-50 border border-green-200 px-1.5 py-0.5 rounded-full">
            Already saved
          </span>
        )}
      </div>
      {locked ? (
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="password"
            disabled
            readOnly
            className={`${inputCls} opacity-60 cursor-not-allowed bg-slate-50`}
            value="••••••••••••••••"
          />
          <button
            type="button"
            className={`${btnSecondary} text-xs py-2 shrink-0 whitespace-nowrap`}
            onClick={onEdit}
          >
            Change
          </button>
        </div>
      ) : (
        <div className="space-y-1.5">
          {hasSaved && (
            <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
              {hintReplace}
            </p>
          )}
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="password"
              className={`${inputCls} focus:border-[#D97706]`}
              placeholder={placeholder}
              value={value}
              onChange={(e) => onChange(e.target.value)}
              autoComplete="new-password"
            />
            {hasSaved && (
              <button type="button" className={`${btnSecondary} text-xs py-2 shrink-0`} onClick={onCancel}>
                Cancel
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

/** Determinate or indeterminate waiting bar for background actions */
export function ProgressBar({
  label,
  pct,
  indeterminate,
  tone = "navy",
}: {
  label?: string
  pct?: number
  indeterminate?: boolean
  tone?: "navy" | "green" | "amber"
}) {
  const bar =
    tone === "green" ? "bg-[#1E9A5A]" : tone === "amber" ? "bg-[#D98E04]" : "bg-[#0B1B3B]"
  const track =
    tone === "green" ? "bg-[#E1F5E9]" : tone === "amber" ? "bg-[#FCEACB]" : "bg-[#E3E7F0]"
  const workingText = tone === "amber" ? "text-[#B57703]" : "text-[#5B6478]"
  const value = Math.max(0, Math.min(100, pct ?? 0))

  return (
    <div className="w-full space-y-1.5">
      {label && (
        <div className="flex justify-between text-xs text-[#5B6478]">
          <span className="font-medium text-[#0B1B3B]">{label}</span>
          {!indeterminate && <span className="tabular-nums">{value}%</span>}
          {indeterminate && <span className={`${workingText} animate-pulse`}>Working…</span>}
        </div>
      )}
      <div className={`h-2.5 w-full rounded-full overflow-hidden ${track}`}>
        {indeterminate ? (
          <div className={`h-full w-2/5 rounded-full ${bar} animate-pulse`} />
        ) : (
          <div
            className={`h-full rounded-full transition-all duration-500 ease-out ${bar}`}
            style={{ width: `${value}%` }}
          />
        )}
      </div>
    </div>
  )
}
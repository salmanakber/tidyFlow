"use client"

import { useState } from "react"
import axios from "axios"
import { Copy, ExternalLink, LogIn, X } from "lucide-react"

type Props = {
  companyId: number
  companyName?: string
  compact?: boolean
  className?: string
}

type ImpersonatePayload = {
  url: string
  path: string
  expiresInSeconds: number
  company: { id: number; name: string; slug: string }
  asUser: {
    id: number
    email: string
    firstName?: string | null
    lastName?: string | null
    role: string
  }
  note?: string
}

/**
 * Platform admin: create a one-time login-as-company link.
 * Browsers cannot force Incognito — we open a new tab and guide the admin to use Private mode.
 */
export default function LoginAsCompanyButton({
  companyId,
  companyName,
  compact,
  className = "",
}: Props) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [payload, setPayload] = useState<ImpersonatePayload | null>(null)
  const [copied, setCopied] = useState(false)
  const [popupBlocked, setPopupBlocked] = useState(false)

  const createLink = async () => {
    setLoading(true)
    setError("")
    setCopied(false)
    setPopupBlocked(false)
    try {
      const token = localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
      const res = await axios.post(
        `/api/admin/companies/${companyId}/impersonate`,
        {},
        { headers: { Authorization: `Bearer ${token}` } }
      )
      if (!res.data?.success || !res.data?.data?.url) {
        throw new Error(res.data?.message || "Could not create login link")
      }
      const data = res.data.data as ImpersonatePayload
      // Prefer same-origin so local/dev doesn't jump to production APP_URL
      const sameOriginUrl = data.path
        ? `${window.location.origin}${data.path}`
        : data.url
      const normalized = { ...data, url: sameOriginUrl }
      setPayload(normalized)

      // Attempt new window (cannot force Incognito via web APIs)
      const win = window.open(sameOriginUrl, "_blank", "noopener,noreferrer")
      if (!win) setPopupBlocked(true)
    } catch (e: any) {
      setError(e.response?.data?.message || e.message || "Failed to create login link")
    } finally {
      setLoading(false)
    }
  }

  const copyLink = async () => {
    if (!payload?.url) return
    try {
      await navigator.clipboard.writeText(payload.url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setError("Could not copy — select the link manually.")
    }
  }

  const asName = payload
    ? [payload.asUser.firstName, payload.asUser.lastName].filter(Boolean).join(" ").trim() ||
      payload.asUser.email
    : ""

  return (
    <>
      <button
        type="button"
        onClick={() => void createLink()}
        disabled={loading}
        title="Login as this company (open in Incognito)"
        className={
          className ||
          (compact
            ? "inline-flex items-center gap-1 text-xs font-bold text-amber-700 hover:underline disabled:opacity-50"
            : "inline-flex h-9 items-center gap-1.5 rounded-lg border border-amber-600/40 bg-amber-50 px-3 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-300")
        }
      >
        <LogIn size={compact ? 13 : 14} />
        {loading ? "Preparing…" : compact ? "Login as" : "Login as company"}
      </button>

      {(payload || error) && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-navy-950/55 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg overflow-hidden rounded-xl border border-control-border bg-white shadow-2xl dark:border-amber-900/40 dark:bg-control-darkCard">
            <div className="flex items-start justify-between border-b border-control-border px-5 py-4 dark:border-navy-800">
              <div>
                <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-700">
                  Secure access
                </p>
                <h2 className="text-lg font-extrabold text-navy-900 dark:text-white">
                  Login as {companyName || payload?.company?.name || "company"}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPayload(null)
                  setError("")
                }}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-4 p-5">
              {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  {error}
                </div>
              )}

              {payload && (
                <>
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    You will enter the workspace as{" "}
                    <strong className="text-navy-900 dark:text-white">{asName}</strong> (
                    {payload.asUser.role}) — no password needed.
                  </p>

                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900/50 dark:bg-amber-950/30">
                    <p className="text-sm font-bold text-amber-950 dark:text-amber-200">
                      Open this in an Incognito / Private window
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-amber-900/80 dark:text-amber-200/80">
                      Browsers do not allow websites to force Incognito. Use a private window so your
                      admin session is not replaced in this profile.
                    </p>
                    <ol className="mt-3 list-decimal space-y-1 pl-4 text-xs text-amber-950 dark:text-amber-100">
                      <li>
                        Open Incognito: <kbd className="rounded bg-white/70 px-1.5 py-0.5 font-mono text-[10px]">Ctrl+Shift+N</kbd>{" "}
                        (Chrome) or <kbd className="rounded bg-white/70 px-1.5 py-0.5 font-mono text-[10px]">Cmd+Shift+N</kbd>{" "}
                        (Mac) / Safari Private
                      </li>
                      <li>Paste the copied link into that window</li>
                      <li>You land in the company dashboard automatically</li>
                    </ol>
                  </div>

                  {popupBlocked && (
                    <p className="text-xs font-medium text-amber-800">
                      Pop-up was blocked — copy the link and open it in Incognito instead.
                    </p>
                  )}

                  <div className="rounded-lg border border-control-border bg-slate-50 p-3 dark:border-navy-800 dark:bg-navy-950">
                    <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      One-time link · expires in {payload.expiresInSeconds}s
                    </p>
                    <p className="break-all font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      {payload.url}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void copyLink()}
                      className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-3 text-xs font-bold text-white hover:bg-amber-700"
                    >
                      <Copy size={14} />
                      {copied ? "Copied" : "Copy link for Incognito"}
                    </button>
                    <button
                      type="button"
                      onClick={() => window.open(payload.url, "_blank", "noopener,noreferrer")}
                      className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-control-border px-3 text-xs font-bold text-navy-900 hover:border-amber-500 dark:border-navy-700 dark:text-white"
                    >
                      <ExternalLink size={14} />
                      Open in new tab
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  )
}

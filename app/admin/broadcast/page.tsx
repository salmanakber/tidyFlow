"use client"

/**
 * Super-admin promotional / system push broadcast.
 * Uses existing /api/admin/notifications/send — creates in-app + Expo push for matching users.
 */
import { useMemo, useState } from "react"
import axios from "axios"
import AdminLayout from "@/components/AdminLayout"
import {
  Megaphone,
  Send,
  Sparkles,
  AlertTriangle,
  CheckCircle2,
  Users,
  Wrench,
  Gift,
  Info,
} from "lucide-react"

type Audience = "all" | "OWNER" | "MANAGER" | "CLEANER" | "COMPANY_ADMIN"
type Tone = "promo" | "system" | "upgrade" | "info"

const TEMPLATES: Record<
  Tone,
  { title: string; message: string; label: string; icon: typeof Megaphone }
> = {
  upgrade: {
    label: "System upgrade",
    icon: Wrench,
    title: "Scheduled system upgrade",
    message:
      "We’re upgrading TidyFlow shortly. You may see a brief interruption — everything will be back quickly. Thanks for your patience.",
  },
  promo: {
    label: "Promotion",
    icon: Gift,
    title: "New TidyFlow feature",
    message: "We’ve shipped something new to help your team move faster. Open the app to explore it.",
  },
  system: {
    label: "Important notice",
    icon: AlertTriangle,
    title: "Important notice",
    message: "Please review this update from the TidyFlow team.",
  },
  info: {
    label: "General update",
    icon: Info,
    title: "Update from TidyFlow",
    message: "Here’s a quick update for all teams.",
  },
}

function authHeaders() {
  const token =
    typeof window !== "undefined"
      ? localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
      : null
  return token ? { Authorization: `Bearer ${token}` } : {}
}

export default function AdminBroadcastPage() {
  const [tone, setTone] = useState<Tone>("upgrade")
  const [title, setTitle] = useState(TEMPLATES.upgrade.title)
  const [message, setMessage] = useState(TEMPLATES.upgrade.message)
  const [audience, setAudience] = useState<Audience>("all")
  const [companyId, setCompanyId] = useState("")
  const [sending, setSending] = useState(false)
  const [error, setError] = useState("")
  const [result, setResult] = useState<{ sent: number; total: number } | null>(null)
  const [confirm, setConfirm] = useState(false)

  const previewTitle = title.trim() || "Notification title"
  const previewBody = message.trim() || "Message preview…"

  const audienceLabel = useMemo(() => {
    if (audience === "all") return "All active users"
    return audience.replace("_", " ")
  }, [audience])

  const applyTone = (next: Tone) => {
    setTone(next)
    setTitle(TEMPLATES[next].title)
    setMessage(TEMPLATES[next].message)
    setConfirm(false)
    setResult(null)
  }

  const send = async () => {
    if (!title.trim() || !message.trim()) {
      setError("Title and message are required.")
      return
    }
    if (!confirm) {
      setConfirm(true)
      return
    }

    setSending(true)
    setError("")
    setResult(null)
    try {
      const res = await axios.post(
        "/api/admin/notifications/send",
        {
          title: title.trim(),
          message: message.trim(),
          targetRole: audience === "all" ? "ALL" : audience,
          companyId: companyId.trim() ? Number(companyId.trim()) : null,
          broadcastKind: tone,
        },
        { headers: authHeaders() }
      )
      if (!res.data?.success) {
        setError(res.data?.error || res.data?.message || "Send failed")
        return
      }
      setResult({
        sent: Number(res.data.data?.sent || 0),
        total: Number(res.data.data?.total || 0),
      })
      setConfirm(false)
    } catch (e: any) {
      setError(e?.response?.data?.error || e?.response?.data?.message || "Failed to send broadcast")
    } finally {
      setSending(false)
    }
  }

  return (
    <AdminLayout>
      <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
        <div className="overflow-hidden rounded-2xl border border-amber-900/25 bg-gradient-to-br from-navy-950 via-navy-900 to-[#132a45] text-white shadow-xl">
          <div className="flex flex-wrap items-start justify-between gap-4 px-6 py-6">
            <div>
              <p className="text-[11px] font-extrabold tracking-[0.16em] text-amber-400">
                SUPER ADMIN
              </p>
              <h1 className="mt-1 flex items-center gap-2 text-2xl font-extrabold tracking-tight">
                <Megaphone className="text-amber-400" size={22} />
                Broadcast notifications
              </h1>
              <p className="mt-2 max-w-xl text-sm text-slate-300">
                Send a promotional or system push to all users (or a filtered audience). Creates
                in-app notifications and Expo push where devices are registered.
              </p>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-xs text-slate-300">
              <div className="flex items-center gap-2 font-bold text-amber-300">
                <Users size={14} /> Audience
              </div>
              <p className="mt-1">{audienceLabel}</p>
              {companyId.trim() ? (
                <p className="mt-1 text-slate-400">Company ID {companyId.trim()}</p>
              ) : (
                <p className="mt-1 text-slate-400">All companies</p>
              )}
            </div>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-[1.15fr_0.85fr]">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-navy-800 dark:bg-control-darkCard">
            <p className="mb-3 text-xs font-extrabold uppercase tracking-wider text-slate-500">
              Templates
            </p>
            <div className="mb-5 grid gap-2 sm:grid-cols-2">
              {(Object.keys(TEMPLATES) as Tone[]).map((key) => {
                const t = TEMPLATES[key]
                const Icon = t.icon
                const active = tone === key
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => applyTone(key)}
                    className={`flex items-start gap-3 rounded-xl border px-3 py-3 text-left transition ${
                      active
                        ? "border-amber-500 bg-amber-50 dark:border-amber-500/50 dark:bg-amber-500/10"
                        : "border-slate-200 hover:border-amber-300 dark:border-navy-800"
                    }`}
                  >
                    <span
                      className={`mt-0.5 grid h-8 w-8 place-items-center rounded-lg ${
                        active ? "bg-amber-500 text-navy-950" : "bg-slate-100 text-slate-500 dark:bg-navy-900"
                      }`}
                    >
                      <Icon size={15} />
                    </span>
                    <span>
                      <span className="block text-sm font-bold text-slate-900 dark:text-slate-100">
                        {t.label}
                      </span>
                      <span className="mt-0.5 block text-xs text-slate-500 line-clamp-2">
                        {t.message}
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>

            <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
              Title
            </label>
            <input
              value={title}
              onChange={(e) => {
                setTitle(e.target.value)
                setConfirm(false)
              }}
              className="mb-4 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold outline-none focus:border-amber-500 dark:border-navy-800 dark:bg-navy-950"
              maxLength={120}
            />

            <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
              Message
            </label>
            <textarea
              value={message}
              onChange={(e) => {
                setMessage(e.target.value)
                setConfirm(false)
              }}
              rows={5}
              className="mb-4 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-amber-500 dark:border-navy-800 dark:bg-navy-950"
              maxLength={500}
            />

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                  Audience
                </label>
                <select
                  value={audience}
                  onChange={(e) => {
                    setAudience(e.target.value as Audience)
                    setConfirm(false)
                  }}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm dark:border-navy-800 dark:bg-navy-950"
                >
                  <option value="all">Everyone (all roles)</option>
                  <option value="OWNER">Owners</option>
                  <option value="MANAGER">Managers</option>
                  <option value="CLEANER">Cleaners</option>
                  <option value="COMPANY_ADMIN">Company admins</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                  Company ID (optional)
                </label>
                <input
                  value={companyId}
                  onChange={(e) => {
                    setCompanyId(e.target.value.replace(/[^\d]/g, ""))
                    setConfirm(false)
                  }}
                  placeholder="Leave empty for all companies"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm dark:border-navy-800 dark:bg-navy-950"
                />
              </div>
            </div>

            {error ? (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-950/40 dark:text-red-300">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                {error}
              </div>
            ) : null}

            {result ? (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-300">
                <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
                Sent to {result.sent} of {result.total} users.
              </div>
            ) : null}

            {confirm && !result ? (
              <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 px-3 py-3 text-sm text-amber-950 dark:border-amber-700/50 dark:bg-amber-950/30 dark:text-amber-100">
                Confirm send to <strong>{audienceLabel}</strong>
                {companyId.trim() ? ` in company ${companyId}` : " across all companies"}?
                This cannot be undone.
              </div>
            ) : null}

            <div className="mt-5 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={sending}
                onClick={() => void send()}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-amber-400 to-amber-600 px-4 py-2.5 text-sm font-extrabold text-navy-950 shadow-md disabled:opacity-60"
              >
                <Send size={15} />
                {sending ? "Sending…" : confirm ? "Confirm & send push" : "Send notification"}
              </button>
              {confirm ? (
                <button
                  type="button"
                  onClick={() => setConfirm(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-600 dark:border-navy-700"
                >
                  Cancel
                </button>
              ) : null}
            </div>
          </section>

          <aside className="space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-navy-800 dark:bg-control-darkCard">
              <p className="mb-3 flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-500">
                <Sparkles size={13} className="text-amber-500" /> Live preview
              </p>
              <div className="mx-auto w-full max-w-[280px] rounded-[28px] border border-slate-800 bg-[#0b1220] p-3 shadow-2xl">
                <div className="mb-3 flex items-center justify-between px-1 text-[10px] font-bold text-slate-400">
                  <span>9:41</span>
                  <span>TidyFlow</span>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/95 p-3 text-slate-900 shadow-lg">
                  <div className="flex items-start gap-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src="/assets/logot-transparent.png"
                      alt=""
                      className="h-8 w-8 rounded-lg bg-navy-950 object-contain"
                    />
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold text-slate-500">TIDYFLOW · now</p>
                      <p className="mt-0.5 text-sm font-extrabold leading-snug">{previewTitle}</p>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600">{previewBody}</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-amber-200/60 bg-amber-50/80 p-4 text-sm text-amber-950 dark:border-amber-900/40 dark:bg-amber-950/20 dark:text-amber-100">
              <p className="font-extrabold">Tips</p>
              <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-relaxed opacity-90">
                <li>Keep titles under ~60 characters for clean push banners.</li>
                <li>Leave Company ID empty to notify every matching active user.</li>
                <li>Desktop apps also surface these via the native notification bridge.</li>
              </ul>
            </div>
          </aside>
        </div>
      </div>
    </AdminLayout>
  )
}

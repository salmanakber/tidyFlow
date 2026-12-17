"use client"

/**
 * Super-admin promotional / system push broadcast.
 * Expo + FCM so Android/iOS mobile devices receive the push.
 */
import { useMemo, useState } from "react"
import axios from "axios"
import AdminLayout from "@/components/AdminLayout"
import {
  Megaphone,
  Send,
  AlertTriangle,
  CheckCircle2,
  Wrench,
  Gift,
  Info,
} from "lucide-react"

type Audience = "all" | "OWNER" | "MANAGER" | "CLEANER" | "COMPANY_ADMIN"
type Tone = "promo" | "system" | "upgrade" | "info"

const TEMPLATES: Record<Tone, { title: string; message: string; label: string; icon: typeof Megaphone }> = {
  upgrade: {
    label: "System upgrade",
    icon: Wrench,
    title: "Scheduled system upgrade",
    message:
      "We’re upgrading TidyFlow shortly. You may see a brief interruption — everything will be back quickly.",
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
  const [result, setResult] = useState<{
    sent: number
    total: number
    expoDeliveries?: number
    fcmDeliveries?: number
  } | null>(null)
  const [confirm, setConfirm] = useState(false)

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
        expoDeliveries: Number(res.data.data?.expoDeliveries || 0),
        fcmDeliveries: Number(res.data.data?.fcmDeliveries || 0),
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
      <div className="mx-auto max-w-4xl space-y-4 p-3 sm:p-4">
        <div className="rounded-xl border border-amber-900/30 bg-gradient-to-r from-navy-950 to-[#132a45] px-4 py-3 text-white">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[10px] font-extrabold tracking-[0.14em] text-amber-400">SUPER ADMIN</p>
              <h1 className="mt-0.5 flex items-center gap-2 text-xl font-extrabold tracking-tight">
                <Megaphone className="text-amber-400" size={18} />
                Broadcast push
              </h1>
              <p className="mt-1 text-xs text-slate-300">
                In-app + Expo + FCM (Android/iOS). Desktop apps also pick these up when open.
              </p>
            </div>
            <div className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-[11px] text-slate-300">
              <span className="font-bold text-amber-300">{audienceLabel}</span>
              <span className="mx-1 text-slate-500">·</span>
              {companyId.trim() ? `Company ${companyId}` : "All companies"}
            </div>
          </div>
        </div>

        <div className="grid gap-3 lg:grid-cols-[1.2fr_0.8fr]">
          <section className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-navy-800 dark:bg-control-darkCard">
            <div className="mb-3 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {(Object.keys(TEMPLATES) as Tone[]).map((key) => {
                const t = TEMPLATES[key]
                const Icon = t.icon
                const active = tone === key
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => applyTone(key)}
                    className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs font-bold ${
                      active
                        ? "border-amber-500 bg-amber-50 text-amber-950 dark:bg-amber-500/15 dark:text-amber-100"
                        : "border-slate-200 text-slate-600 dark:border-navy-800 dark:text-slate-300"
                    }`}
                  >
                    <Icon size={14} />
                    {t.label}
                  </button>
                )
              })}
            </div>

            <label className="mb-1 block text-[11px] font-bold text-slate-500">Title</label>
            <input
              value={title}
              onChange={(e) => {
                setTitle(e.target.value)
                setConfirm(false)
              }}
              className="mb-2.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold outline-none focus:border-amber-500 dark:border-navy-800 dark:bg-navy-950"
              maxLength={120}
            />

            <label className="mb-1 block text-[11px] font-bold text-slate-500">Message</label>
            <textarea
              value={message}
              onChange={(e) => {
                setMessage(e.target.value)
                setConfirm(false)
              }}
              rows={3}
              className="mb-2.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-amber-500 dark:border-navy-800 dark:bg-navy-950"
              maxLength={500}
            />

            <div className="mb-3 grid gap-2 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-500">Audience</label>
                <select
                  value={audience}
                  onChange={(e) => {
                    setAudience(e.target.value as Audience)
                    setConfirm(false)
                  }}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                >
                  <option value="all">Everyone</option>
                  <option value="OWNER">Owners</option>
                  <option value="MANAGER">Managers</option>
                  <option value="CLEANER">Cleaners</option>
                  <option value="COMPANY_ADMIN">Company admins</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-500">
                  Company ID (optional)
                </label>
                <input
                  value={companyId}
                  onChange={(e) => {
                    setCompanyId(e.target.value.replace(/[^\d]/g, ""))
                    setConfirm(false)
                  }}
                  placeholder="All companies"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                />
              </div>
            </div>

            {error ? (
              <div className="mb-2 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/40 dark:text-red-300">
                <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                {error}
              </div>
            ) : null}

            {result ? (
              <div className="mb-2 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-xs text-emerald-800 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-300">
                <div className="flex items-center gap-2 font-bold">
                  <CheckCircle2 size={14} />
                  Sent to {result.sent}/{result.total} users
                </div>
                <p className="mt-1 opacity-90">
                  Expo devices: {result.expoDeliveries ?? 0} · FCM devices: {result.fcmDeliveries ?? 0}
                </p>
              </div>
            ) : null}

            {confirm && !result ? (
              <div className="mb-2 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-2 text-xs text-amber-950 dark:border-amber-700/50 dark:bg-amber-950/30 dark:text-amber-100">
                Confirm send to <strong>{audienceLabel}</strong>
                {companyId.trim() ? ` in company ${companyId}` : " (all companies)"}?
              </div>
            ) : null}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={sending}
                onClick={() => void send()}
                className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-amber-400 to-amber-600 px-3.5 py-2 text-sm font-extrabold text-navy-950 disabled:opacity-60"
              >
                <Send size={14} />
                {sending ? "Sending…" : confirm ? "Confirm & send" : "Send push"}
              </button>
              {confirm ? (
                <button
                  type="button"
                  onClick={() => setConfirm(false)}
                  className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold text-slate-600 dark:border-navy-700"
                >
                  Cancel
                </button>
              ) : null}
            </div>
          </section>

          <aside className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-navy-800 dark:bg-control-darkCard">
            <p className="mb-2 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
              Phone preview
            </p>
            <div className="mx-auto w-full max-w-[240px] rounded-[22px] border border-slate-800 bg-[#0b1220] p-2.5">
              <div className="rounded-xl border border-white/10 bg-white p-2.5 text-slate-900">
                <div className="flex items-start gap-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/assets/logot-transparent.png"
                    alt=""
                    className="h-7 w-7 rounded-md bg-navy-950 object-contain"
                  />
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold text-slate-500">TIDYFLOW · now</p>
                    <p className="text-sm font-extrabold leading-snug">
                      {title.trim() || "Notification title"}
                    </p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600">
                      {message.trim() || "Message preview…"}
                    </p>
                  </div>
                </div>
              </div>
            </div>
            <ul className="mt-3 space-y-1 text-[11px] leading-snug text-slate-500">
              <li>· Expo covers most Android/iOS Expo builds</li>
              <li>· FCM covers native Android tokens when configured</li>
              <li>· Keep titles short for clean banners</li>
            </ul>
          </aside>
        </div>
      </div>
    </AdminLayout>
  )
}

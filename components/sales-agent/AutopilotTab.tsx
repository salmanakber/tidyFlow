"use client"

import { useCallback, useEffect, useState } from "react"
import {
  saGet,
  saPut,
  saPost,
  LoadingBlock,
  MessageBanner,
  StatCard,
  inputCls,
  btnSecondary,
} from "./shared"
import QueuePanel from "./QueuePanel"
import {
  Bot,
  Mail,
  Search,
  Sparkles,
  RefreshCw,
  Play,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Zap,
} from "lucide-react"

type Health = {
  redis?: boolean
  pendingEmails?: number
  failedEmails?: number
  smtpReady?: boolean
  aiReady?: boolean
  placesReady?: boolean
}

export default function AutopilotTab() {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [flushing, setFlushing] = useState(false)
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null)
  const [campaigns, setCampaigns] = useState<any[]>([])
  const [form, setForm] = useState({
    autoAnalyze: true,
    autoEmailGeneration: false,
    autoFollowUp: false,
    autopilotCampaignId: "" as string | number,
  })
  const [health, setHealth] = useState<Health>({})
  const [schedule, setSchedule] = useState({
    name: "Nightly lead find",
    cronExpression: "0 7 * * *",
    timezone: "UTC",
    keywords: "cleaning company, commercial cleaning",
    countries: "United Kingdom",
    cities: "London",
    method: "search_engine" as "search_engine" | "google_places",
  })
  const [scheduling, setScheduling] = useState(false)

  const load = useCallback(async () => {
    const [cfg, camps, jobs, smtpDash] = await Promise.all([
      saGet("/config"),
      saGet("/campaigns").catch(() => ({ items: [] })),
      saGet("/jobs").catch(() => null),
      saGet("/settings").catch(() => null),
    ])

    setForm({
      autoAnalyze: !!cfg.config.autoAnalyze,
      autoEmailGeneration: !!cfg.config.autoEmailGeneration,
      autoFollowUp: !!cfg.config.autoFollowUp,
      autopilotCampaignId: cfg.config.autopilotCampaignId || "",
    })

    const list = Array.isArray(camps) ? camps : camps?.items || camps?.campaigns || []
    setCampaigns(list)

    const pending = await saGet("/sent-emails", { status: "QUEUED", pageSize: 1 }).catch(() => null)
    const failed = await saGet("/sent-emails", { status: "FAILED", pageSize: 1 }).catch(() => null)

    const smtp = smtpDash?.smtp || smtpDash?.config || {}
    setHealth({
      redis: !!jobs?.redis,
      pendingEmails: pending?.total ?? 0,
      failedEmails: failed?.total ?? 0,
      smtpReady: !!(cfg.config?.hasGroqKey || cfg.config?.hasGeminiKey),
      aiReady: !!(cfg.config?.hasGroqKey || cfg.config?.hasGeminiKey),
      placesReady: true,
      ...((smtp as any).hasSmtpPassword || (smtp as any).smtpConfigured
        ? { smtpReady: true }
        : {}),
    })

    // Prefer AI readiness from config flags we already have
    setHealth((h) => ({
      ...h,
      aiReady: !!(cfg.config?.hasGroqKey || cfg.config?.hasGeminiKey),
      redis: !!jobs?.redis,
      pendingEmails: pending?.total ?? h.pendingEmails ?? 0,
      failedEmails: failed?.total ?? h.failedEmails ?? 0,
    }))
  }, [])

  useEffect(() => {
    load()
      .catch((e) => setMessage({ type: "error", text: e.message }))
      .finally(() => setLoading(false))
  }, [load])

  const save = async () => {
    setSaving(true)
    try {
      await saPut("/config", {
        autoAnalyze: form.autoAnalyze,
        autoEmailGeneration: form.autoEmailGeneration,
        autoFollowUp: form.autoFollowUp,
        autopilotCampaignId: form.autopilotCampaignId || "",
      })
      setMessage({
        type: "success",
        text: "Autopilot saved — it will run when discovery finishes or on your schedule",
      })
      await load()
    } catch (e: any) {
      setMessage({ type: "error", text: e.message })
    } finally {
      setSaving(false)
    }
  }

  const flushStuck = async () => {
    setFlushing(true)
    try {
      const result = await saPost("/sent-emails", { action: "flush_stuck", limit: 80 })
      setMessage({
        type: "success",
        text: `Flushed ${result.swept || 0} due email(s)${result.errors ? ` · ${result.errors} error(s)` : ""}`,
      })
      await load()
    } catch (e: any) {
      setMessage({ type: "error", text: e.message })
    } finally {
      setFlushing(false)
    }
  }

  const createNightlySchedule = async () => {
    setScheduling(true)
    try {
      const keywords = schedule.keywords
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
      const countries = schedule.countries
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
      const cities = schedule.cities
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)

      await saPost("/scheduler", {
        name: schedule.name,
        jobType: "lead_discovery",
        cronExpression: schedule.cronExpression,
        timezone: schedule.timezone || "UTC",
        enabled: true,
        config: {
          method: schedule.method,
          methods: [schedule.method],
          keywords,
          countries,
          cities,
          maxResults: 15,
          campaignId: form.autopilotCampaignId || undefined,
        },
      })
      setMessage({
        type: "success",
        text: "Schedule saved — worker will find leads on that cron even when you are offline",
      })
    } catch (e: any) {
      setMessage({ type: "error", text: e.message })
    } finally {
      setScheduling(false)
    }
  }

  if (loading) return <LoadingBlock />

  const stuck = (health.pendingEmails || 0) > 0

  return (
    <div className="space-y-6">
      <MessageBanner message={message} />

      {/* Hero */}
      <div className="rounded-2xl border border-[#E3E7F0] bg-white p-5 md:p-6 shadow-[0_1px_2px_rgba(11,27,59,0.04)]">
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
          <div className="flex gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#0B1B3B] text-[#D98E04]">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-[#0B1B3B]">Autopilot</h2>
              <p className="mt-1 text-sm text-[#5B6478] max-w-xl">
                Find leads, score them, and send emails while you are offline — using your own SMTP and
                AI keys. No extra sales tools.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={flushStuck}
            disabled={flushing}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#0B1B3B] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#16294F] disabled:opacity-60"
          >
            {flushing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4 text-[#D98E04]" />}
            Flush stuck emails
          </button>
        </div>

        <div className="mt-5 grid grid-cols-2 md:grid-cols-4 gap-3">
          <StatCard label="Queued emails" value={health.pendingEmails ?? "—"} sub={stuck ? "May need flush" : "OK"} />
          <StatCard label="Failed emails" value={health.failedEmails ?? "—"} />
          <StatCard label="Redis / worker" value={health.redis ? "Online" : "Offline"} sub={health.redis ? "Background jobs OK" : "Direct / stuck risk"} />
          <StatCard label="AI keys" value={health.aiReady ? "Ready" : "Missing"} sub="Groq or Gemini" />
        </div>

        {stuck && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              Emails are sitting in <strong>QUEUED</strong>. Click <strong>Flush stuck emails</strong> to
              send due ones now. The worker also sweeps every 2 minutes once Redis is online.
            </p>
          </div>
        )}
      </div>

      {/* Behaviour */}
      <div className="rounded-2xl border border-[#E3E7F0] bg-white p-5 md:p-6 space-y-5">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[#D98E04]" />
          <h3 className="text-sm font-semibold text-[#0B1B3B]">When a lead search finishes</h3>
        </div>

        <div className="grid gap-3">
          {[
            {
              key: "autoAnalyze" as const,
              title: "Auto-analyze new leads",
              desc: "Crawl websites and score companies with your AI keys",
              icon: Search,
            },
            {
              key: "autoEmailGeneration" as const,
              title: "Auto-queue emails",
              desc: "Add email-ready leads into your campaign and schedule sends",
              icon: Mail,
            },
            {
              key: "autoFollowUp" as const,
              title: "Auto follow-up steps",
              desc: "Keep multi-step campaign sequences running (skip if they replied)",
              icon: RefreshCw,
            },
          ].map((row) => {
            const Icon = row.icon
            const on = !!form[row.key]
            return (
              <button
                key={row.key}
                type="button"
                onClick={() => setForm((f) => ({ ...f, [row.key]: !f[row.key] }))}
                className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-left transition ${
                  on
                    ? "border-[#0B1B3B] bg-[#0B1B3B]/[0.03]"
                    : "border-[#E3E7F0] hover:border-[#C9CFDB]"
                }`}
              >
                <span
                  className={`mt-0.5 flex h-8 w-8 items-center justify-center rounded-lg ${
                    on ? "bg-[#0B1B3B] text-[#D98E04]" : "bg-slate-100 text-slate-500"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#0B1B3B]">{row.title}</span>
                    {on ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    ) : (
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                        Off
                      </span>
                    )}
                  </span>
                  <span className="mt-0.5 block text-xs text-[#5B6478]">{row.desc}</span>
                </span>
              </button>
            )
          })}
        </div>

        <div>
          <label className="text-[11px] font-semibold uppercase tracking-wider text-[#8890A0]">
            Autopilot campaign
          </label>
          <select
            className={`${inputCls} mt-1.5`}
            value={form.autopilotCampaignId || ""}
            onChange={(e) => setForm((f) => ({ ...f, autopilotCampaignId: e.target.value }))}
          >
            <option value="">Select a campaign…</option>
            {campaigns.map((c: any) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.status})
              </option>
            ))}
          </select>
          <p className="mt-1.5 text-xs text-[#8890A0]">
            Required for auto-email. Create a campaign under Outreach with templates first.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-[#D98E04] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#c47f03] disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            Save autopilot
          </button>
          <button type="button" className={btnSecondary} onClick={() => load()}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>
      </div>

      {/* Offline schedule */}
      <div className="rounded-2xl border border-[#E3E7F0] bg-white p-5 md:p-6 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-[#0B1B3B]">Find leads while you sleep</h3>
          <p className="mt-1 text-xs text-[#5B6478]">
            Creates a cron job on your worker. Uses DuckDuckGo or Google Places — no Apollo/Hunter.
          </p>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <label className="text-[11px] font-semibold uppercase tracking-wider text-[#8890A0]">
              Schedule name
            </label>
            <input
              className={`${inputCls} mt-1`}
              value={schedule.name}
              onChange={(e) => setSchedule((s) => ({ ...s, name: e.target.value }))}
            />
          </div>
          <div>
            <label className="text-[11px] font-semibold uppercase tracking-wider text-[#8890A0]">
              Cron (UTC)
            </label>
            <input
              className={`${inputCls} mt-1`}
              value={schedule.cronExpression}
              onChange={(e) => setSchedule((s) => ({ ...s, cronExpression: e.target.value }))}
              placeholder="0 7 * * *"
            />
          </div>
          <div>
            <label className="text-[11px] font-semibold uppercase tracking-wider text-[#8890A0]">
              Keywords
            </label>
            <input
              className={`${inputCls} mt-1`}
              value={schedule.keywords}
              onChange={(e) => setSchedule((s) => ({ ...s, keywords: e.target.value }))}
            />
          </div>
          <div>
            <label className="text-[11px] font-semibold uppercase tracking-wider text-[#8890A0]">
              Countries
            </label>
            <input
              className={`${inputCls} mt-1`}
              value={schedule.countries}
              onChange={(e) => setSchedule((s) => ({ ...s, countries: e.target.value }))}
            />
          </div>
          <div>
            <label className="text-[11px] font-semibold uppercase tracking-wider text-[#8890A0]">
              Cities
            </label>
            <input
              className={`${inputCls} mt-1`}
              value={schedule.cities}
              onChange={(e) => setSchedule((s) => ({ ...s, cities: e.target.value }))}
            />
          </div>
          <div>
            <label className="text-[11px] font-semibold uppercase tracking-wider text-[#8890A0]">
              Source
            </label>
            <select
              className={`${inputCls} mt-1`}
              value={schedule.method}
              onChange={(e) =>
                setSchedule((s) => ({
                  ...s,
                  method: e.target.value as "search_engine" | "google_places",
                }))
              }
            >
              <option value="search_engine">Web search (free)</option>
              <option value="google_places">Google Places (API key)</option>
            </select>
          </div>
        </div>

        <button
          type="button"
          onClick={createNightlySchedule}
          disabled={scheduling}
          className="inline-flex items-center gap-2 rounded-xl border border-[#0B1B3B] bg-white px-4 py-2.5 text-sm font-semibold text-[#0B1B3B] hover:bg-[#F6F7FB] disabled:opacity-60"
        >
          {scheduling ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bot className="h-4 w-4" />}
          Enable offline lead find
        </button>
      </div>

      <QueuePanel />
    </div>
  )
}

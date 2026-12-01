"use client"

import { useCallback, useEffect, useState } from "react"
import {
  saGet,
  saPut,
  saPost,
  MessageBanner,
  StatCard,
  inputCls,
  btnSecondary,
  SaPanel,
  SaSkeleton,
} from "./shared"
import { SaSubTabs } from "./SalesAgentShell"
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
  Trash2,
  Clock3,
  X,
  MapPin,
  Globe2,
} from "lucide-react"

type Section = "setup" | "tonight" | "jobs" | "reset"
type NavigateTarget = "autopilot" | "leads" | "campaigns" | "templates" | "sent" | "unibox" | "analytics" | "setup"

function parseCsvTags(raw: string): string[] {
  return String(raw || "")
    .split(/[,;\n]/)
    .map((s) => s.trim())
    .filter(Boolean)
}

function joinTags(tags: string[]): string {
  return tags.map((t) => t.trim()).filter(Boolean).join(", ")
}

type ChipTone = "navy" | "slate" | "amber"

/** Single-box tag field — chips + typed input share one control */
function TagField({
  label,
  tags,
  onChange,
  placeholder,
  tone = "navy",
  optional,
}: {
  label: string
  tags: string[]
  onChange: (tags: string[]) => void
  placeholder?: string
  tone?: ChipTone
  optional?: boolean
}) {
  const [draft, setDraft] = useState("")

  const chipCls =
    tone === "amber"
      ? "border-[#F5E6C8] bg-[#FFF8EB] text-[#8A5A00]"
      : tone === "slate"
        ? "border-[#E3E7F0] bg-[#F4F6FA] text-[#3D4659]"
        : "border-[#D6DCE8] bg-[#EEF2F8] text-[#0B1B3B]"

  const commit = () => {
    const next = parseCsvTags(draft)
    if (!next.length) return
    onChange(Array.from(new Set([...tags, ...next])))
    setDraft("")
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <label className="text-[11px] font-semibold tracking-wide text-[#0B1B3B]">{label}</label>
        {optional ? (
          <span className="text-[10px] font-medium uppercase tracking-wider text-[#A6ADBD]">Optional</span>
        ) : null}
      </div>
      <div
        className="flex min-h-[44px] flex-wrap items-center gap-1.5 rounded-xl border border-[#E3E7F0] bg-white px-2.5 py-2 shadow-[inset_0_1px_2px_rgba(15,23,42,0.03)] focus-within:border-[#0B1B3B]/40 focus-within:ring-2 focus-within:ring-[#0B1B3B]/10"
        onClick={(e) => {
          const input = (e.currentTarget.querySelector("input") as HTMLInputElement | null)
          input?.focus()
        }}
      >
        {tags.map((t) => (
          <span
            key={t}
            className={`inline-flex max-w-full items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium ${chipCls}`}
          >
            <span className="truncate">{t}</span>
            <button
              type="button"
              className="shrink-0 rounded text-current/50 hover:text-[#9A2A1E]"
              aria-label={`Remove ${t}`}
              onClick={(e) => {
                e.stopPropagation()
                onChange(tags.filter((x) => x !== t))
              }}
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <input
          className="min-w-[140px] flex-1 border-0 bg-transparent px-1 py-1 text-sm text-[#0B1B3B] outline-none placeholder:text-[#A6ADBD]"
          value={draft}
          placeholder={tags.length ? "Add another…" : placeholder || "Type and press Enter"}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault()
              commit()
            }
            if (e.key === "Backspace" && !draft && tags.length) {
              onChange(tags.slice(0, -1))
            }
          }}
          onBlur={commit}
        />
      </div>
    </div>
  )
}

const SECTIONS = [
  { id: "setup" as const, label: "Setup & run" },
  { id: "tonight" as const, label: "Nightly (optional)" },
  { id: "jobs" as const, label: "Live jobs" },
  { id: "reset" as const, label: "Reset" },
]

export default function AutopilotTab({
  onNavigate,
}: {
  onNavigate?: (id: NavigateTarget) => void
} = {}) {
  const [section, setSection] = useState<Section>("setup")
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [flushing, setFlushing] = useState(false)
  const [wiping, setWiping] = useState(false)
  const [wipeConfirm, setWipeConfirm] = useState("")
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null)
  const [campaigns, setCampaigns] = useState<any[]>([])
  const [form, setForm] = useState({
    autoAnalyze: true,
    autoEmailGeneration: false,
    autoFollowUp: false,
    autopilotCampaignId: "" as string | number,
    autopilotContinuous: false,
    autopilotPaused: false,
    autopilotKeywords: "cleaning company, commercial cleaning",
    autopilotCountries: "United Kingdom",
    autopilotCities: "",
    autopilotMethod: "search_engine" as "search_engine" | "google_places",
    autopilotMaxResults: 12,
  })
  const [health, setHealth] = useState<{
    redis?: boolean
    pendingEmails?: number
    failedEmails?: number
    aiReady?: boolean
  }>({})
  const [schedule, setSchedule] = useState({
    name: "Nightly lead find",
    cronExpression: "0 7 * * *",
    timezone: "UTC",
  })
  const [scheduling, setScheduling] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [suggestingKeywords, setSuggestingKeywords] = useState(false)

  const load = useCallback(async () => {
    const [cfg, camps, jobs] = await Promise.all([
      saGet("/config"),
      saGet("/campaigns").catch(() => []),
      saGet("/jobs").catch(() => null),
    ])

    setForm({
      autoAnalyze: !!cfg.config.autoAnalyze,
      autoEmailGeneration: !!cfg.config.autoEmailGeneration,
      autoFollowUp: !!cfg.config.autoFollowUp,
      autopilotCampaignId: cfg.config.autopilotCampaignId || "",
      autopilotContinuous: !!cfg.config.autopilotContinuous,
      autopilotPaused: !!cfg.config.autopilotPaused,
      autopilotKeywords: cfg.config.autopilotKeywords || "cleaning company, commercial cleaning",
      autopilotCountries: cfg.config.autopilotCountries || "United Kingdom",
      autopilotCities: cfg.config.autopilotCities || "",
      autopilotMethod:
        cfg.config.autopilotMethod === "google_places" ? "google_places" : "search_engine",
      autopilotMaxResults: Number(cfg.config.autopilotMaxResults) || 12,
    })

    setCampaigns(Array.isArray(camps) ? camps : camps?.items || [])

    const [pending, failed] = await Promise.all([
      saGet("/sent-emails", { status: "QUEUED", pageSize: 1 }).catch(() => null),
      saGet("/sent-emails", { status: "FAILED", pageSize: 1 }).catch(() => null),
    ])

    setHealth({
      redis: !!jobs?.redis,
      pendingEmails: pending?.total ?? 0,
      failedEmails: failed?.total ?? 0,
      aiReady: !!(cfg.config?.hasGroqKey || cfg.config?.hasGeminiKey),
    })
  }, [])

  useEffect(() => {
    load()
      .catch((e) => setMessage({ type: "error", text: e.message }))
      .finally(() => setLoading(false))
  }, [load])

  const suggestAutopilotKeywords = async () => {
    const countries = parseCsvTags(form.autopilotCountries)
    if (!countries.length) {
      setMessage({ type: "error", text: "Add at least one country, then run AI suggest" })
      return
    }
    setSuggestingKeywords(true)
    setMessage(null)
    try {
      const data = await saPost("/leads/discover", {
        action: "suggest_keywords",
        countries,
        cities: parseCsvTags(form.autopilotCities),
        notes:
          "Cover EVERY listed country equally with cities. Return keywords + citiesByCountry for all countries.",
      })
      const suggestedKeywords = Array.isArray(data?.keywords)
        ? data.keywords.map(String).map((k: string) => k.trim()).filter(Boolean).slice(0, 16)
        : []

      // Prefer balanced citiesByCountry (covers all countries) over a flat list that may skew to #1
      let suggestedCities: string[] = []
      const byCountry = data?.citiesByCountry
      if (byCountry && typeof byCountry === "object") {
        const maxPer = Math.max(4, Math.min(8, Math.ceil(24 / countries.length)))
        const buckets = countries.map((c) => {
          const list = Array.isArray(byCountry[c])
            ? byCountry[c]
            : Array.isArray(
                  byCountry[
                    Object.keys(byCountry).find(
                      (k) => k.toLowerCase() === c.toLowerCase()
                    ) || ""
                  ]
                )
              ? byCountry[
                  Object.keys(byCountry).find((k) => k.toLowerCase() === c.toLowerCase()) || ""
                ]
              : []
          return (list as string[]).map(String).map((x) => x.trim()).filter(Boolean).slice(0, maxPer)
        })
        const maxLen = Math.max(...buckets.map((b) => b.length), 0)
        for (let i = 0; i < maxLen; i++) {
          for (const bucket of buckets) {
            if (bucket[i] && !suggestedCities.includes(bucket[i])) suggestedCities.push(bucket[i])
          }
        }
      }
      if (!suggestedCities.length && Array.isArray(data?.cities)) {
        suggestedCities = data.cities.map(String).map((c: string) => c.trim()).filter(Boolean)
      }
      // Cap after interleave so we don't drop country #2
      suggestedCities = suggestedCities.slice(0, Math.max(12, countries.length * 6))

      if (!suggestedKeywords.length && !suggestedCities.length) {
        setMessage({ type: "error", text: "AI returned nothing — try again" })
        return
      }
      const nextKeywords = Array.from(
        new Set([...parseCsvTags(form.autopilotKeywords), ...suggestedKeywords])
      )
      const nextCities = Array.from(
        new Set([...parseCsvTags(form.autopilotCities), ...suggestedCities])
      )
      setForm((f) => ({
        ...f,
        autopilotKeywords: joinTags(nextKeywords),
        autopilotCities: joinTags(nextCities),
      }))
      const perCountryNote =
        byCountry && typeof byCountry === "object"
          ? countries
              .map((c) => {
                const list = byCountry[c] || byCountry[Object.keys(byCountry).find((k) => k.toLowerCase() === c.toLowerCase()) || ""] || []
                return `${c}: ${Array.isArray(list) ? list.length : 0}`
              })
              .join(" · ")
          : ""
      setMessage({
        type: "success",
        text: `AI added ${suggestedKeywords.length} keyword(s) and ${suggestedCities.length} cities${
          perCountryNote ? ` (${perCountryNote})` : ` for ${countries.join(", ")}`
        }`,
      })
    } catch (e: any) {
      setMessage({ type: "error", text: e.message || "Could not run AI suggest" })
    } finally {
      setSuggestingKeywords(false)
    }
  }

  const save = async () => {
    setSaving(true)
    try {
      await saPut("/config", {
        autoAnalyze: form.autoAnalyze,
        autoEmailGeneration: form.autoEmailGeneration,
        autoFollowUp: form.autoFollowUp,
        autopilotCampaignId: form.autopilotCampaignId || "",
        autopilotContinuous: form.autopilotContinuous,
        autopilotPaused: form.autopilotPaused,
        autopilotKeywords: form.autopilotKeywords,
        autopilotCountries: form.autopilotCountries,
        autopilotCities: form.autopilotCities,
        autopilotMethod: form.autopilotMethod,
        autopilotMaxResults: form.autopilotMaxResults,
      })
      setMessage({
        type: "success",
        text: form.autopilotContinuous
          ? "Saved — continuous mode will find → email → find again when the outbox is quiet"
          : "Autopilot rules saved",
      })
      await load()
    } catch (e: any) {
      setMessage({ type: "error", text: e.message })
    } finally {
      setSaving(false)
    }
  }

  const stopEverything = async () => {
    if (!window.confirm("Stop find queue and pause Autopilot?")) return
    setStopping(true)
    try {
      const r = await saPost("/jobs", { action: "stop_queue" })
      setMessage({
        type: "success",
        text: `Stopped — ${r.removedWaiting || 0} waiting jobs cleared, ${r.groupsStopped || 0} groups stopped`,
      })
      setForm((f) => ({ ...f, autopilotPaused: true }))
      await load()
      setSection("jobs")
    } catch (e: any) {
      setMessage({ type: "error", text: e.message })
    } finally {
      setStopping(false)
    }
  }

  const resumeContinuous = async () => {
    try {
      await saPost("/jobs", { action: "resume_autopilot" })
      await saPut("/config", { autopilotPaused: false, autopilotContinuous: true })
      setForm((f) => ({ ...f, autopilotPaused: false, autopilotContinuous: true }))
      const tick = await saPost("/jobs", { action: "run_autopilot_tick" })
      setMessage({
        type: "success",
        text: tick.startedFind
          ? "Resumed — started a fresh small find batch"
          : `Resumed — ${tick.skipped || "waiting for quiet outbox"}`,
      })
      await load()
    } catch (e: any) {
      setMessage({ type: "error", text: e.message })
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
    const keywords = parseCsvTags(form.autopilotKeywords)
    const countries = parseCsvTags(form.autopilotCountries)
    const cities = parseCsvTags(form.autopilotCities)
    if (!countries.length || !keywords.length) {
      setMessage({
        type: "error",
        text: "Set countries + keywords under Setup & run first, then come back here",
      })
      setSection("setup")
      return
    }
    if (!form.autopilotCampaignId) {
      setMessage({
        type: "error",
        text: "Pick an Autopilot campaign under Setup & run first",
      })
      setSection("setup")
      return
    }
    setScheduling(true)
    try {
      await saPost("/scheduler", {
        name: schedule.name || "Nightly lead find",
        jobType: "lead_discovery",
        cronExpression: schedule.cronExpression,
        timezone: schedule.timezone || "UTC",
        enabled: true,
        config: {
          method: form.autopilotMethod,
          methods: [form.autopilotMethod],
          keywords,
          countries,
          cities,
          maxResults: form.autopilotMaxResults || 12,
          campaignId: form.autopilotCampaignId || undefined,
          groupLabel: `Scheduled · ${schedule.name || "Nightly"}`,
        },
      })
      setMessage({
        type: "success",
        text: "Nightly find enabled — runs on your automation worker using Behaviour keywords/countries",
      })
      setSection("setup")
    } catch (e: any) {
      setMessage({ type: "error", text: e.message })
    } finally {
      setScheduling(false)
    }
  }

  const wipeAll = async () => {
    if (wipeConfirm !== "WIPE") {
      setMessage({ type: "error", text: 'Type WIPE in the box to confirm' })
      return
    }
    setWiping(true)
    try {
      const r = await saPost("/reset", { confirm: "WIPE", keepSettings: true })
      setMessage({
        type: "success",
        text: `Clean slate ready — removed ${r.leads || 0} leads, ${r.campaigns || 0} campaigns, ${r.sentEmails || 0} emails`,
      })
      setWipeConfirm("")
      await load()
      setSection("setup")
    } catch (e: any) {
      setMessage({ type: "error", text: e.message })
    } finally {
      setWiping(false)
    }
  }

  if (loading) return <SaSkeleton rows={5} />

  const stuck = (health.pendingEmails || 0) > 0
  const hasCampaign = !!form.autopilotCampaignId
  const hasCountries = parseCsvTags(form.autopilotCountries).length > 0
  const hasKeywords = parseCsvTags(form.autopilotKeywords).length > 0
  const continuousOn = !!form.autopilotContinuous && !form.autopilotPaused
  const checklist = [
    {
      ok: hasCampaign,
      title: "Campaign selected",
      detail: hasCampaign
        ? campaigns.find((c: any) => String(c.id) === String(form.autopilotCampaignId))?.name ||
          `Campaign #${form.autopilotCampaignId}`
        : "Create a blank campaign (template only), then pick it below",
      action: !hasCampaign
        ? { label: "Open Campaigns", run: () => onNavigate?.("campaigns") }
        : undefined,
    },
    {
      ok: continuousOn,
      title: "Continuous find is on",
      detail: form.autopilotPaused
        ? "Paused — click Resume"
        : form.autopilotContinuous
          ? "Will find → email → find again"
          : "Turn on Continuous below, then Save",
    },
    {
      ok: hasCountries && hasKeywords,
      title: "Countries + keywords ready",
      detail:
        hasCountries && hasKeywords
          ? `${parseCsvTags(form.autopilotCountries).join(", ")} · ${parseCsvTags(form.autopilotKeywords).length} keywords`
          : "Add countries, then AI: keywords + cities",
    },
    {
      ok: !!health.redis,
      title: "Worker online",
      detail: health.redis ? "Redis / automation worker connected" : "Start the automation worker or fix Redis",
      action: !health.aiReady
        ? { label: "Keys & SMTP", run: () => onNavigate?.("setup") }
        : undefined,
    },
  ]
  const readyCount = checklist.filter((c) => c.ok).length
  const nextStep = checklist.find((c) => !c.ok)

  return (
    <div className="space-y-4">
      <MessageBanner message={message} />

      <SaSubTabs
        sections={SECTIONS}
        active={section}
        onSelect={(id) => setSection(id as Section)}
      >
        {section === "setup" && (
          <div className="space-y-4">
            <div className="overflow-hidden rounded-2xl border border-[#E3E7F0] bg-white shadow-sm">
              <div className="flex flex-col gap-3 border-b border-[#EEF0F5] bg-[#0B1B3B] px-4 py-3.5 text-white sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-semibold">Do these {checklist.length} things — then leave it running</p>
                  <p className="mt-0.5 text-[11px] text-white/70">
                    {readyCount}/{checklist.length} ready
                    {nextStep ? ` · Next: ${nextStep.title}` : " · You’re good — Save if you changed anything"}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {form.autopilotPaused ? (
                    <button
                      type="button"
                      onClick={resumeContinuous}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-600"
                    >
                      <Play className="h-3.5 w-3.5" /> Resume
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={stopEverything}
                    disabled={stopping}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20 disabled:opacity-60"
                  >
                    {stopping ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                    Stop
                  </button>
                </div>
              </div>
              <ul className="divide-y divide-[#EEF0F5]">
                {checklist.map((item, idx) => (
                  <li key={item.title} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                        item.ok ? "bg-emerald-100 text-emerald-700" : "bg-[#F3F5F9] text-[#8890A0]"
                      }`}
                    >
                      {item.ok ? <CheckCircle2 className="h-4 w-4" /> : idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-[#0B1B3B]">{item.title}</p>
                      <p className="text-[11px] text-[#6B7388]">{item.detail}</p>
                    </div>
                    {item.action ? (
                      <button
                        type="button"
                        onClick={item.action.run}
                        className="rounded-lg border border-[#E3E7F0] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#0B1B3B] hover:bg-[#F8F9FC]"
                      >
                        {item.action.label}
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
              <div className="grid grid-cols-2 gap-2 border-t border-[#EEF0F5] bg-[#F8F9FC] p-3 sm:grid-cols-4">
                <StatCard label="Queued" value={health.pendingEmails ?? 0} sub={stuck ? "Flush?" : "OK"} />
                <StatCard label="Failed" value={health.failedEmails ?? 0} />
                <StatCard label="Worker" value={health.redis ? "Online" : "Offline"} />
                <StatCard label="AI keys" value={health.aiReady ? "Ready" : "Missing"} />
              </div>
              {stuck ? (
                <div className="flex items-start gap-2 border-t border-amber-100 bg-amber-50 px-4 py-2.5 text-[12px] text-amber-950">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div className="flex flex-1 flex-wrap items-center justify-between gap-2">
                    <p>Outbox has queued mail waiting.</p>
                    <button
                      type="button"
                      onClick={flushStuck}
                      disabled={flushing}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#0B1B3B] px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-60"
                    >
                      {flushing ? <Loader2 className="h-3 w-3 animate-spin" /> : <Zap className="h-3 w-3 text-[#F0C15A]" />}
                      Flush stuck
                    </button>
                  </div>
                </div>
              ) : null}
            </div>

          <SaPanel title="Configure Autopilot" subtitle="Pick campaign · turn Continuous on · set where to find · Save">
            <div className="space-y-2.5">
              {(
                [
                  ["autoAnalyze", "Auto-analyze", "Crawl + score with Groq/Gemini", Search],
                  ["autoEmailGeneration", "Auto-queue emails", "Push email-ready leads into campaign", Mail],
                  ["autoFollowUp", "Follow-up steps", "Keep multi-day sequence running", RefreshCw],
                ] as const
              ).map(([key, title, desc, Icon]) => {
                const on = !!form[key]
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, [key]: !f[key] }))}
                    className={`flex w-full items-start gap-3 rounded-xl border px-3.5 py-3 text-left transition ${
                      on ? "border-[#0B1B3B] bg-[#0B1B3B]/[0.03]" : "border-[#E8EBF2] hover:border-[#C9CFDB]"
                    }`}
                  >
                    <span className={`mt-0.5 flex h-9 w-9 items-center justify-center rounded-lg ${on ? "bg-[#0B1B3B] text-[#F0C15A]" : "bg-[#F3F5F9] text-[#8890A0]"}`}>
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[#0B1B3B]">{title}</span>
                        {on ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <span className="text-[10px] font-bold uppercase text-[#A6ADBD]">Off</span>}
                      </span>
                      <span className="mt-0.5 block text-xs text-[#6B7388]">{desc}</span>
                    </span>
                  </button>
                )
              })}
            </div>

            <div className="mt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-[11px] font-bold uppercase tracking-wider text-[#8890A0]">
                  Autopilot campaign
                </label>
                <button
                  type="button"
                  className="text-[11px] font-semibold text-[#D98E04] hover:underline"
                  onClick={() => onNavigate?.("campaigns")}
                >
                  Create campaign →
                </button>
              </div>
              <select
                className={`${inputCls} mt-1.5`}
                value={form.autopilotCampaignId || ""}
                onChange={(e) => setForm((f) => ({ ...f, autopilotCampaignId: e.target.value }))}
              >
                <option value="">Select campaign…</option>
                {campaigns.map((c: any) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.status})
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[11px] text-[#6B7388]">
                Draft with 0 leads is fine — Autopilot fills leads later.
              </p>
            </div>

            <div className="mt-5 space-y-3">
              <button
                type="button"
                onClick={() =>
                  setForm((f) => ({ ...f, autopilotContinuous: !f.autopilotContinuous }))
                }
                className={`flex w-full items-start gap-3 rounded-xl border px-3.5 py-3 text-left transition ${
                  form.autopilotContinuous
                    ? "border-[#0B1B3B] bg-[#0B1B3B]/[0.03]"
                    : "border-[#E8EBF2] hover:border-[#C9CFDB]"
                }`}
              >
                <span
                  className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                    form.autopilotContinuous ? "bg-[#0B1B3B] text-[#F0C15A]" : "bg-[#F3F5F9] text-[#8890A0]"
                  }`}
                >
                  <Bot className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#0B1B3B]">
                      Continuous find → email loop
                    </span>
                    {form.autopilotContinuous ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    ) : (
                      <span className="text-[10px] font-bold uppercase text-[#A6ADBD]">Off</span>
                    )}
                  </span>
                  <span className="mt-0.5 block text-xs text-[#6B7388]">
                    When the list is mostly emailed, Autopilot finds a small new batch and queues it into
                    the same campaign.
                  </span>
                </span>
              </button>

              <div
                className={`overflow-hidden rounded-2xl border bg-white shadow-sm ${
                  form.autopilotContinuous ? "border-[#E3E7F0]" : "border-dashed border-[#D8DCE6] opacity-90"
                }`}
              >
                  <div className="flex flex-col gap-3 border-b border-[#EEF0F5] bg-gradient-to-r from-[#F8F9FC] to-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#0B1B3B]">Where to find leads</p>
                      <p className="text-[11px] text-[#6B7388]">
                        {form.autopilotContinuous
                          ? "Countries first → AI keywords + cities → Save"
                          : "Turn Continuous on above, then set countries here"}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={suggestAutopilotKeywords}
                      disabled={suggestingKeywords}
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#0B1B3B] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#16294F] disabled:opacity-60"
                    >
                      {suggestingKeywords ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5 text-[#F0C15A]" />
                      )}
                      {suggestingKeywords ? "Generating…" : "AI: keywords + cities"}
                    </button>
                  </div>

                  <div className="space-y-4 p-4">
                    <div className="grid gap-4 md:grid-cols-2">
                      <div className="space-y-4">
                        <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[#8890A0]">
                          <Globe2 className="h-3.5 w-3.5" /> Location
                        </div>
                        <TagField
                          label="Countries"
                          tags={parseCsvTags(form.autopilotCountries)}
                          onChange={(tags) =>
                            setForm((f) => ({ ...f, autopilotCountries: joinTags(tags) }))
                          }
                          placeholder="United Kingdom, United States…"
                          tone="navy"
                        />
                        <TagField
                          label="Cities"
                          optional
                          tags={parseCsvTags(form.autopilotCities)}
                          onChange={(tags) =>
                            setForm((f) => ({ ...f, autopilotCities: joinTags(tags) }))
                          }
                          placeholder="London, Manchester… (or use AI)"
                          tone="slate"
                        />
                      </div>

                      <div className="space-y-4">
                        <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[#8890A0]">
                          <Search className="h-3.5 w-3.5" /> Search
                        </div>
                        <TagField
                          label="Keywords"
                          tags={parseCsvTags(form.autopilotKeywords)}
                          onChange={(tags) =>
                            setForm((f) => ({ ...f, autopilotKeywords: joinTags(tags) }))
                          }
                          placeholder="commercial cleaning, office cleaning…"
                          tone="amber"
                        />
                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1.5">
                            <label className="text-[11px] font-semibold tracking-wide text-[#0B1B3B]">
                              Source
                            </label>
                            <select
                              className={`${inputCls}`}
                              value={form.autopilotMethod}
                              onChange={(e) =>
                                setForm((f) => ({
                                  ...f,
                                  autopilotMethod: e.target.value as
                                    | "search_engine"
                                    | "google_places",
                                }))
                              }
                            >
                              <option value="search_engine">Web search</option>
                              <option value="google_places">Google Places</option>
                            </select>
                          </div>
                          <div className="space-y-1.5">
                            <label className="text-[11px] font-semibold tracking-wide text-[#0B1B3B]">
                              Max / chunk
                            </label>
                            <input
                              type="number"
                              min={5}
                              max={40}
                              className={inputCls}
                              value={form.autopilotMaxResults}
                              onChange={(e) =>
                                setForm((f) => ({
                                  ...f,
                                  autopilotMaxResults: Math.max(
                                    5,
                                    Math.min(40, Number(e.target.value) || 12)
                                  ),
                                }))
                              }
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    <p className="flex items-start gap-2 rounded-xl border border-[#EEF0F5] bg-[#F8F9FC] px-3 py-2 text-[11px] leading-relaxed text-[#6B7388]">
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#D98E04]" />
                      Add countries, click <strong className="font-semibold text-[#0B1B3B]">AI: keywords + cities</strong>,
                      then tweak chips. Press Enter after typing to add a tag.
                    </p>
                  </div>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={save}
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-xl bg-[#D98E04] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#c47f03] disabled:opacity-60"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                Save & keep running
              </button>
              <button type="button" className={btnSecondary} onClick={() => load()}>
                <RefreshCw className="h-3.5 w-3.5" /> Refresh
              </button>
              <button
                type="button"
                className={btnSecondary}
                onClick={() => onNavigate?.("leads")}
              >
                View Lead list →
              </button>
            </div>
          </SaPanel>
          </div>
        )}

        {section === "tonight" && (
          <SaPanel
            title="Nightly find (optional)"
            subtitle="Only the clock lives here — keywords & countries come from Setup & run"
            actions={<Clock3 className="h-4 w-4 text-[#D98E04]" />}
          >
            <div className="mb-4 rounded-xl border border-[#E3E7F0] bg-[#F8F9FC] p-3.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-[#0B1B3B]">Using Setup find profile</p>
                  <p className="mt-1 text-[11px] text-[#6B7388]">
                    {parseCsvTags(form.autopilotCountries).length
                      ? parseCsvTags(form.autopilotCountries).join(", ")
                      : "No countries yet"}
                    {" · "}
                    {parseCsvTags(form.autopilotKeywords).length} keyword(s)
                    {" · "}
                    {parseCsvTags(form.autopilotCities).length} cit
                    {parseCsvTags(form.autopilotCities).length === 1 ? "y" : "ies"}
                    {" · "}
                    {form.autopilotMethod === "google_places" ? "Google Places" : "Web search"}
                  </p>
                </div>
                <button
                  type="button"
                  className="text-[11px] font-semibold text-[#D98E04] hover:underline"
                  onClick={() => setSection("setup")}
                >
                  Edit in Setup →
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-amber-100 bg-amber-50/80 px-3.5 py-3 text-[11px] leading-relaxed text-amber-950">
              <strong className="font-semibold">Cron + worker:</strong> use a Cron expression (UTC is fine).
              It is registered on your <strong>automation worker</strong> (BullMQ). Cron alone does nothing —
              keep the worker process running. Example <code className="rounded bg-white/80 px-1">0 7 * * *</code>{" "}
              = every day 07:00 UTC.
            </div>

            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <div>
                <label className="text-[11px] font-semibold tracking-wide text-[#0B1B3B]">Schedule name</label>
                <input
                  className={`${inputCls} mt-1.5`}
                  value={schedule.name}
                  onChange={(e) => setSchedule((s) => ({ ...s, name: e.target.value }))}
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold tracking-wide text-[#0B1B3B]">
                  Cron (UTC)
                </label>
                <input
                  className={`${inputCls} mt-1.5 font-mono text-sm`}
                  value={schedule.cronExpression}
                  onChange={(e) => setSchedule((s) => ({ ...s, cronExpression: e.target.value }))}
                  placeholder="0 7 * * *"
                />
                <p className="mt-1 text-[10px] text-[#8890A0]">min hour day month weekday</p>
              </div>
            </div>

            <button
              type="button"
              onClick={createNightlySchedule}
              disabled={scheduling}
              className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#0B1B3B] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#16294F] disabled:opacity-60"
            >
              {scheduling ? <Loader2 className="h-4 w-4 animate-spin" /> : <Clock3 className="h-4 w-4 text-[#F0C15A]" />}
              Enable nightly find on worker
            </button>
          </SaPanel>
        )}

        {section === "jobs" && (
          <div className="space-y-3">
            <p className="text-xs text-[#6B7388]">
              Live find / analyze / send jobs. Most days you only need Setup & run.
            </p>
            <QueuePanel />
          </div>
        )}

        {section === "reset" && (
          <SaPanel title="Clean slate" subtitle="Remove all leads, campaigns, emails, replies, schedules & logs. SMTP/AI keys kept.">
            <div className="rounded-xl border border-rose-200 bg-rose-50/80 p-4">
              <div className="flex items-start gap-2 text-sm text-rose-900">
                <Trash2 className="mt-0.5 h-4 w-4 shrink-0" />
                <p>
                  This cannot be undone. Type <strong>WIPE</strong> then confirm to regenerate with the new agent.
                </p>
              </div>
              <input
                className={`${inputCls} mt-3 border-rose-200 bg-white`}
                placeholder='Type WIPE'
                value={wipeConfirm}
                onChange={(e) => setWipeConfirm(e.target.value)}
              />
              <button
                type="button"
                disabled={wiping || wipeConfirm !== "WIPE"}
                onClick={wipeAll}
                className="mt-3 inline-flex items-center gap-2 rounded-xl bg-rose-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-rose-800 disabled:opacity-50"
              >
                {wiping ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                {wiping ? "Wiping…" : "Wipe all sales-agent data"}
              </button>
            </div>
          </SaPanel>
        )}
      </SaSubTabs>
    </div>
  )
}

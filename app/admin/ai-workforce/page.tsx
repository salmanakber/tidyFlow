"use client"

import { useCallback, useEffect, useState } from "react"
import axios from "axios"
import AdminLayout from "@/components/AdminLayout"
import {
  OpsPageHeader,
  OpsCard,
  OpsFlash,
  OpsPrimaryButton,
  OpsEmpty,
  OpsFilterChips,
  OpsPagination,
  useOpsPageSlice,
} from "@/components/ops/OpsChrome"

type Settings = {
  platformEnabled: boolean
  provider: "auto" | "groq" | "google" | "openai"
  liteModel: string
  proModel: string
  maxToolIterations: number
  maxTokensPerTurn: number
  historyMessages: number
  rateLimitPerHour: number
  defaultCreditLimit: number
  defaultBudgetCents: number
  briefingEnabled: boolean
  alertsEnabled: boolean
  defaultBriefingHour: number
  defaultQuietHoursStart: string
  defaultQuietHoursEnd: string
  defaultClockInGraceMinutes: number
  defaultFollowupWaitMinutes: number
}

type CompanyRow = {
  id: number
  name: string
  planTier: string
  aiCoownerEnabled: boolean
}

function authHeaders() {
  return {
    Authorization: `Bearer ${localStorage.getItem("authToken") || sessionStorage.getItem("authToken")}`,
  }
}

export default function AdminAiWorkforcePage() {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [companies, setCompanies] = useState<CompanyRow[]>([])
  const [envKillSwitch, setEnvKillSwitch] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState("")
  const [error, setError] = useState("")
  const [query, setQuery] = useState("")
  const [planFilter, setPlanFilter] = useState("all")
  const [runningJob, setRunningJob] = useState("")

  const load = useCallback(async () => {
    setLoading(true)
    setError("")
    try {
      const res = await axios.get("/api/admin/ai-workforce", { headers: authHeaders() })
      if (!res.data?.success) throw new Error(res.data?.message || "Could not load settings")
      setSettings(res.data.data.settings)
      setCompanies(res.data.data.companies || [])
      setEnvKillSwitch(!!res.data.data.envKillSwitch)
    } catch (e: any) {
      setError(e.response?.data?.message || e.message || "Could not load settings")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const save = async () => {
    if (!settings) return
    setSaving(true)
    setError("")
    try {
      const res = await axios.patch("/api/admin/ai-workforce", settings, { headers: authHeaders() })
      if (!res.data?.success) throw new Error(res.data?.message || "Save failed")
      setSettings(res.data.data.settings)
      setEnvKillSwitch(!!res.data.data.envKillSwitch)
      setToast("AI Workforce settings saved")
    } catch (e: any) {
      setError(e.response?.data?.message || e.message || "Save failed")
    } finally {
      setSaving(false)
    }
  }

  const runJob = async (job: "briefing" | "alerts") => {
    setRunningJob(job)
    setError("")
    try {
      const res = await axios.post("/api/admin/ai-workforce/jobs", { job }, { headers: authHeaders() })
      if (!res.data?.success) throw new Error(res.data?.message || "Job failed")
      const created = res.data.data?.created ?? 0
      setToast(`${job === "briefing" ? "Briefing" : "Alert"} job finished · ${created} created`)
    } catch (e: any) {
      setError(e.response?.data?.message || e.message || "Job failed")
    } finally {
      setRunningJob("")
    }
  }

  const toggleCompany = async (company: CompanyRow) => {
    try {
      const res = await axios.patch(
        `/api/admin/ai-workforce/companies/${company.id}`,
        { enabled: !company.aiCoownerEnabled },
        { headers: authHeaders() }
      )
      if (!res.data?.success) throw new Error(res.data?.message || "Update failed")
      setCompanies((rows) =>
        rows.map((row) => (row.id === company.id ? { ...row, ...res.data.data } : row))
      )
    } catch (e: any) {
      setError(e.response?.data?.message || "Could not update company")
    }
  }

  const filtered = companies.filter((c) => {
    const matchesQuery = c.name.toLowerCase().includes(query.trim().toLowerCase())
    const matchesPlan =
      planFilter === "all" ||
      (planFilter === "enabled" && c.aiCoownerEnabled) ||
      (planFilter === "off" && !c.aiCoownerEnabled) ||
      c.planTier === planFilter
    return matchesQuery && matchesPlan
  })
  const { page, setPage, pageSize, total, slice } = useOpsPageSlice(filtered, 8)

  return (
    <AdminLayout>
      <OpsPageHeader
        eyebrow="Platform"
        title="AI Workforce"
        subtitle="System-owner settings for models, limits, and which companies can use AI Workforce."
      />
      {toast ? <OpsFlash ok text={toast} onClose={() => setToast("")} /> : null}
      {error ? <OpsFlash ok={false} text={error} onClose={() => setError("")} /> : null}

      {loading || !settings ? (
        <OpsEmpty message="Loading settings" hint="Fetching platform AI Workforce configuration." />
      ) : (
        <div className="mt-4 space-y-4">
          <OpsCard>
            <div className="mb-3 flex flex-wrap items-center gap-2 text-xs font-bold">
              <span className={`rounded-full px-2 py-1 ${envKillSwitch ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                Env kill switch: {envKillSwitch ? "on" : "off"}
              </span>
              <span className={`rounded-full px-2 py-1 ${settings.platformEnabled ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-700"}`}>
                Platform setting: {settings.platformEnabled ? "on" : "off"}
              </span>
            </div>
            <p className="mb-4 text-sm text-slate-600 dark:text-slate-300">
              Standard and Premium companies see AI Workforce when the platform toggle and the
              company toggle are on. Set AI_COOWNER_ENABLED=false to hide it everywhere. Voice uses
              the Groq or Gemini keys from TidyFlow AI settings.
            </p>
            <label className="mb-4 flex items-center gap-2 text-sm font-semibold">
              <input
                type="checkbox"
                checked={settings.platformEnabled}
                onChange={(e) => setSettings({ ...settings, platformEnabled: e.target.checked })}
              />
              Enable AI Workforce platform-wide
            </label>
            <div className="grid gap-3 md:grid-cols-2">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Provider
                <select
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                  value={settings.provider}
                  onChange={(e) =>
                    setSettings({ ...settings, provider: e.target.value as Settings["provider"] })
                  }
                >
                  <option value="auto">Auto (TidyFlow AI priority)</option>
                  <option value="groq">Groq</option>
                  <option value="google">Google Gemini</option>
                  <option value="openai">OpenAI</option>
                </select>
              </label>
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Lite model
                <input
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                  value={settings.liteModel}
                  placeholder="Leave blank to use TidyFlow AI default"
                  onChange={(e) => setSettings({ ...settings, liteModel: e.target.value })}
                />
              </label>
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Pro model
                <input
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                  value={settings.proModel}
                  placeholder="Leave blank to use TidyFlow AI default"
                  onChange={(e) => setSettings({ ...settings, proModel: e.target.value })}
                />
              </label>
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Max tool iterations
                <input
                  type="number"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                  value={settings.maxToolIterations}
                  onChange={(e) =>
                    setSettings({ ...settings, maxToolIterations: Number(e.target.value) })
                  }
                />
              </label>
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Max tokens per turn
                <input
                  type="number"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                  value={settings.maxTokensPerTurn}
                  onChange={(e) =>
                    setSettings({ ...settings, maxTokensPerTurn: Number(e.target.value) })
                  }
                />
              </label>
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                History messages
                <input
                  type="number"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                  value={settings.historyMessages}
                  onChange={(e) =>
                    setSettings({ ...settings, historyMessages: Number(e.target.value) })
                  }
                />
              </label>
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Rate limit per user / hour
                <input
                  type="number"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                  value={settings.rateLimitPerHour}
                  onChange={(e) =>
                    setSettings({ ...settings, rateLimitPerHour: Number(e.target.value) })
                  }
                />
              </label>
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Default monthly AI credits
                <input
                  type="number"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                  value={settings.defaultCreditLimit}
                  onChange={(e) =>
                    setSettings({ ...settings, defaultCreditLimit: Number(e.target.value) })
                  }
                />
              </label>
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Default monthly budget (cents)
                <input
                  type="number"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                  value={settings.defaultBudgetCents}
                  onChange={(e) =>
                    setSettings({ ...settings, defaultBudgetCents: Number(e.target.value) })
                  }
                />
              </label>
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Default briefing hour (0-23, company local)
                <input
                  type="number"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                  value={settings.defaultBriefingHour}
                  onChange={(e) =>
                    setSettings({ ...settings, defaultBriefingHour: Number(e.target.value) })
                  }
                />
              </label>
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Default quiet hours start
                <input
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                  value={settings.defaultQuietHoursStart}
                  onChange={(e) => setSettings({ ...settings, defaultQuietHoursStart: e.target.value })}
                />
              </label>
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Default quiet hours end
                <input
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                  value={settings.defaultQuietHoursEnd}
                  onChange={(e) => setSettings({ ...settings, defaultQuietHoursEnd: e.target.value })}
                />
              </label>
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Clock-in grace (minutes)
                <input
                  type="number"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                  value={settings.defaultClockInGraceMinutes}
                  onChange={(e) =>
                    setSettings({ ...settings, defaultClockInGraceMinutes: Number(e.target.value) })
                  }
                />
              </label>
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Photo follow-up wait (minutes)
                <input
                  type="number"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                  value={settings.defaultFollowupWaitMinutes}
                  onChange={(e) =>
                    setSettings({ ...settings, defaultFollowupWaitMinutes: Number(e.target.value) })
                  }
                />
              </label>
            </div>
            <label className="mt-4 flex items-center gap-2 text-sm font-semibold">
              <input
                type="checkbox"
                checked={settings.briefingEnabled}
                onChange={(e) => setSettings({ ...settings, briefingEnabled: e.target.checked })}
              />
              Enable daily briefings
            </label>
            <label className="mt-2 flex items-center gap-2 text-sm font-semibold">
              <input
                type="checkbox"
                checked={settings.alertsEnabled}
                onChange={(e) => setSettings({ ...settings, alertsEnabled: e.target.checked })}
              />
              Enable proactive alerts
            </label>
            <div className="mt-4 flex flex-wrap gap-2">
              <OpsPrimaryButton onClick={() => void save()} disabled={saving}>
                {saving ? "Saving…" : "Save settings"}
              </OpsPrimaryButton>
              <OpsPrimaryButton onClick={() => void runJob("briefing")} disabled={!!runningJob}>
                {runningJob === "briefing" ? "Running…" : "Run briefing job"}
              </OpsPrimaryButton>
              <OpsPrimaryButton onClick={() => void runJob("alerts")} disabled={!!runningJob}>
                {runningJob === "alerts" ? "Running…" : "Run alert scan"}
              </OpsPrimaryButton>
            </div>
          </OpsCard>

          <OpsCard padding={false}>
            <div className="flex flex-col gap-3 border-b border-control-border px-5 py-4 dark:border-navy-800">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
                <div>
                  <h2 className="text-sm font-bold">Company access</h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Standard and Premium include AI Workforce by default. Agent counts and credits come from Subscription Plans. You can still turn a company off here.
                  </p>
                </div>
                <input
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm lg:w-64 dark:border-navy-800 dark:bg-navy-950"
                  placeholder="Search companies"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value)
                    setPage(1)
                  }}
                />
              </div>
              <OpsFilterChips
                value={planFilter}
                onChange={(value) => {
                  setPlanFilter(value)
                  setPage(1)
                }}
                options={[
                  { id: "all", label: "All" },
                  { id: "PREMIUM", label: "Premium" },
                  { id: "STANDARD", label: "Standard" },
                  { id: "STARTUP", label: "Startup" },
                  { id: "enabled", label: "Enabled" },
                  { id: "off", label: "Off" },
                ]}
              />
            </div>
            {slice.length === 0 ? (
              <div className="px-5 py-8">
                <OpsEmpty message="No companies match" hint="Try another search or plan filter." />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:bg-navy-950">
                    <tr>
                      <th className="px-5 py-2.5">Company</th>
                      <th className="px-5 py-2.5">Plan</th>
                      <th className="px-5 py-2.5 text-right">AI Workforce</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-navy-800">
                    {slice.map((company) => (
                      <tr key={company.id}>
                        <td className="px-5 py-3">
                          <div className="font-semibold text-navy-900 dark:text-white">{company.name}</div>
                          <div className="font-mono text-[10px] uppercase tracking-wider text-slate-400">#{company.id}</div>
                        </td>
                        <td className="px-5 py-3">
                          <span className="rounded-full bg-slate-100 px-2 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:bg-navy-800 dark:text-slate-200">
                            {company.planTier}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => void toggleCompany(company)}
                            className={`rounded-full px-3 py-1 text-xs font-bold ${
                              company.aiCoownerEnabled
                                ? "bg-emerald-600 text-white"
                                : "bg-slate-200 text-slate-700 dark:bg-navy-800 dark:text-slate-200"
                            }`}
                          >
                            {company.aiCoownerEnabled ? "Enabled" : "Off"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <OpsPagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} />
          </OpsCard>
        </div>
      )}
    </AdminLayout>
  )
}

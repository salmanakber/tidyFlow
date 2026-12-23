"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import axios from "axios"
import AdminLayout from "@/components/AdminLayout"
import {
  OpsPageHeader,
  OpsCard,
  OpsRefreshButton,
  OpsFlash,
  OpsPrimaryButton,
  OpsBadge,
  OpsEmpty,
  OpsFilterChips,
} from "@/components/ops/OpsChrome"
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Lightbulb,
  Sparkles,
  TrendingUp,
  Users,
  X,
  Zap,
} from "lucide-react"

type AIProviderId = "openai" | "groq" | "google"

const PROVIDER_OPTIONS: { id: AIProviderId; label: string; hint: string }[] = [
  { id: "openai", label: "OpenAI", hint: "sk-…" },
  { id: "groq", label: "Groq", hint: "gsk_…" },
  { id: "google", label: "Google Gemini", hint: "AIza…" },
]

const DEFAULT_PRIORITY: AIProviderId[] = ["groq", "google", "openai"]

interface AIConfig {
  enabled: boolean
  provider: string
  model: string
  visionModel: string
  photoVerification: boolean
  assignmentRecommend: boolean
  insightsEnabled: boolean
  minPhotoScore: number
  googleModel?: string
  googleVisionModel?: string
  openaiModel?: string
  openaiVisionModel?: string
  providerPriority?: AIProviderId[]
  hasGroqKey?: boolean
  hasGoogleKey?: boolean
  hasOpenaiKey?: boolean
  groqKeySource?: "database" | "environment" | null
  googleKeySource?: "database" | "environment" | null
  openaiKeySource?: "database" | "environment" | null
}

interface AIInsight {
  id: number
  type: string
  severity: string
  title: string
  message: string
  createdAt: string
}

type KeyTestState = {
  status: "idle" | "testing" | "ok" | "fail"
  message?: string
  latencyMs?: number
}

function normalizePriority(raw?: AIProviderId[] | null): AIProviderId[] {
  const base = Array.isArray(raw) && raw.length ? raw : DEFAULT_PRIORITY
  const seen = new Set<AIProviderId>()
  const ordered: AIProviderId[] = []
  for (const p of base) {
    if (PROVIDER_OPTIONS.some((o) => o.id === p) && !seen.has(p)) {
      seen.add(p)
      ordered.push(p)
    }
  }
  for (const o of PROVIDER_OPTIONS) {
    if (!seen.has(o.id)) ordered.push(o.id)
  }
  return ordered
}

function authHeaders() {
  return {
    Authorization: `Bearer ${localStorage.getItem("authToken") || sessionStorage.getItem("authToken")}`,
  }
}

function companyQuery() {
  const stored = localStorage.getItem("selectedCompanyId")
  const id = stored ? parseInt(stored, 10) : null
  return id ? `?companyId=${id}` : ""
}

function sourceLabel(source?: string | null) {
  if (source === "database") return "Saved in admin"
  if (source === "environment") return "Server env"
  return "Not set"
}

export default function TidyFlowAIPage() {
  const [config, setConfig] = useState<AIConfig | null>(null)
  const [insights, setInsights] = useState<AIInsight[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [toast, setToast] = useState("")
  const [error, setError] = useState("")
  const [tab, setTab] = useState("settings")
  const [groqApiKeyInput, setGroqApiKeyInput] = useState("")
  const [googleApiKeyInput, setGoogleApiKeyInput] = useState("")
  const [openaiApiKeyInput, setOpenaiApiKeyInput] = useState("")
  const [tests, setTests] = useState<Record<AIProviderId, KeyTestState>>({
    openai: { status: "idle" },
    groq: { status: "idle" },
    google: { status: "idle" },
  })

  const loadAll = useCallback(async () => {
    setLoading(true)
    setError("")
    try {
      const cq = companyQuery()
      const [configRes, insightsRes] = await Promise.all([
        axios.get(`/api/ai/config`, { headers: authHeaders() }),
        axios.get(`/api/ai/insights${cq}`, { headers: authHeaders() }).catch(() => null),
      ])
      if (configRes.data?.success) {
        const data = configRes.data.data
        setConfig({
          ...data,
          providerPriority: normalizePriority(data.providerPriority),
        })
        setGroqApiKeyInput("")
        setGoogleApiKeyInput("")
        setOpenaiApiKeyInput("")
      } else {
        setError(configRes.data?.message || "Could not load AI config")
      }
      if (insightsRes?.data?.success) setInsights(insightsRes.data.data || [])
    } catch (e: any) {
      setError(e.response?.data?.message || "Could not load AI config")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  const priority = useMemo(
    () => (config ? normalizePriority(config.providerPriority) : DEFAULT_PRIORITY),
    [config]
  )

  const priorityLabel = priority
    .map((p) => PROVIDER_OPTIONS.find((o) => o.id === p)?.label || p)
    .join(" → ")

  const setPrioritySlot = (slotIndex: number, provider: AIProviderId) => {
    if (!config) return
    const current = normalizePriority(config.providerPriority)
    const next = [...current]
    const swapWith = next.indexOf(provider)
    if (swapWith === slotIndex) return
    const displaced = next[slotIndex]
    next[slotIndex] = provider
    if (swapWith >= 0) next[swapWith] = displaced
    setConfig({ ...config, providerPriority: next })
  }

  const saveConfig = async () => {
    if (!config) return
    setSaving(true)
    setError("")
    try {
      const payload: Record<string, unknown> = {
        enabled: config.enabled,
        model: config.model,
        visionModel: config.visionModel,
        photoVerification: config.photoVerification,
        assignmentRecommend: config.assignmentRecommend,
        insightsEnabled: config.insightsEnabled,
        minPhotoScore: config.minPhotoScore,
        googleModel: config.googleModel,
        googleVisionModel: config.googleVisionModel,
        openaiModel: config.openaiModel,
        openaiVisionModel: config.openaiVisionModel,
        providerPriority: normalizePriority(config.providerPriority),
      }
      if (groqApiKeyInput.trim()) payload.groqApiKey = groqApiKeyInput.trim()
      if (googleApiKeyInput.trim()) payload.googleApiKey = googleApiKeyInput.trim()
      if (openaiApiKeyInput.trim()) payload.openaiApiKey = openaiApiKeyInput.trim()

      const res = await axios.patch(`/api/ai/config`, payload, { headers: authHeaders() })
      if (!res.data?.success) throw new Error(res.data?.message || "Save failed")
      setToast("AI configuration saved")
      await loadAll()
    } catch (e: any) {
      setError(e.response?.data?.message || e.message || "Failed to save")
    } finally {
      setSaving(false)
    }
  }

  const clearKey = async (provider: AIProviderId) => {
    const clearField =
      provider === "openai"
        ? { clearOpenaiApiKey: true }
        : provider === "groq"
          ? { clearGroqApiKey: true }
          : { clearGoogleApiKey: true }
    try {
      await axios.patch(`/api/ai/config`, clearField, { headers: authHeaders() })
      if (provider === "openai") setOpenaiApiKeyInput("")
      if (provider === "groq") setGroqApiKeyInput("")
      if (provider === "google") setGoogleApiKeyInput("")
      setToast(`${PROVIDER_OPTIONS.find((p) => p.id === provider)?.label} key removed`)
      await loadAll()
    } catch (e: any) {
      setError(e.response?.data?.message || "Could not remove key")
    }
  }

  const testKey = async (provider: AIProviderId) => {
    setTests((t) => ({ ...t, [provider]: { status: "testing" } }))
    try {
      const draft =
        provider === "openai"
          ? openaiApiKeyInput.trim()
          : provider === "groq"
            ? groqApiKeyInput.trim()
            : googleApiKeyInput.trim()
      const model =
        provider === "openai"
          ? config?.openaiModel
          : provider === "groq"
            ? config?.model
            : config?.googleModel

      const res = await axios.post(
        `/api/ai/config/test`,
        {
          provider,
          ...(draft ? { apiKey: draft } : {}),
          ...(model ? { model } : {}),
        },
        { headers: authHeaders(), validateStatus: () => true }
      )
      const data = res.data?.data
      const ok = !!res.data?.success && data?.ok !== false
      setTests((t) => ({
        ...t,
        [provider]: {
          status: ok ? "ok" : "fail",
          message: data?.message || res.data?.message || (ok ? "OK" : "Failed"),
          latencyMs: data?.latencyMs,
        },
      }))
    } catch (e: any) {
      setTests((t) => ({
        ...t,
        [provider]: {
          status: "fail",
          message: e.response?.data?.message || e.message || "Test failed",
        },
      }))
    }
  }

  const generateInsights = async () => {
    setGenerating(true)
    setError("")
    try {
      await axios.post(`/api/ai/insights${companyQuery()}`, {}, { headers: authHeaders() })
      const res = await axios.get(`/api/ai/insights${companyQuery()}`, {
        headers: authHeaders(),
      })
      if (res.data?.success) setInsights(res.data.data || [])
      setToast("Insights generated")
    } catch (e: any) {
      setError(e.response?.data?.message || "Generation failed")
    } finally {
      setGenerating(false)
    }
  }

  const dismissInsight = async (id: number) => {
    try {
      await axios.patch(`/api/ai/insights/${id}${companyQuery()}`, {}, { headers: authHeaders() })
      setInsights((prev) => prev.filter((i) => i.id !== id))
    } catch {
      /* ignore */
    }
  }

  const severityIcon = (severity: string) => {
    if (severity === "critical" || severity === "high")
      return <AlertTriangle className="text-rose-500" size={16} />
    if (severity === "medium") return <Users className="text-amber-500" size={16} />
    return <TrendingUp className="text-emerald-500" size={16} />
  }

  const keyMeta = (provider: AIProviderId) => {
    if (!config) return { has: false, source: null as string | null, input: "", setInput: (_: string) => {} }
    if (provider === "openai") {
      return {
        has: !!config.hasOpenaiKey,
        source: config.openaiKeySource || null,
        input: openaiApiKeyInput,
        setInput: setOpenaiApiKeyInput,
      }
    }
    if (provider === "groq") {
      return {
        has: !!config.hasGroqKey,
        source: config.groqKeySource || null,
        input: groqApiKeyInput,
        setInput: setGroqApiKeyInput,
      }
    }
    return {
      has: !!config.hasGoogleKey,
      source: config.googleKeySource || null,
      input: googleApiKeyInput,
      setInput: setGoogleApiKeyInput,
    }
  }

  return (
    <AdminLayout>
      <div className="space-y-6 pb-12">
        <OpsPageHeader
          eyebrow="Platform"
          title="TidyFlow AI"
          subtitle="Platform keys for booking, support, copilot, and insights — used by every company on AI-enabled plans."
          actions={<OpsRefreshButton onClick={loadAll} loading={loading} />}
        />

        {toast && <OpsFlash ok text={toast} onClose={() => setToast("")} />}
        {error && <OpsFlash ok={false} text={error} onClose={() => setError("")} />}

        {config ? (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <OpsCard>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Status</p>
              <p className="mt-1 text-sm font-bold text-navy-900 dark:text-white">
                {config.enabled ? "Enabled" : "Disabled"}
              </p>
            </OpsCard>
            <OpsCard>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">OpenAI</p>
              <p className="mt-1 text-sm font-bold text-navy-900 dark:text-white">
                {config.hasOpenaiKey ? "Ready" : "Missing"}
              </p>
            </OpsCard>
            <OpsCard>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Groq</p>
              <p className="mt-1 text-sm font-bold text-navy-900 dark:text-white">
                {config.hasGroqKey ? "Ready" : "Missing"}
              </p>
            </OpsCard>
            <OpsCard>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Google</p>
              <p className="mt-1 text-sm font-bold text-navy-900 dark:text-white">
                {config.hasGoogleKey ? "Ready" : "Missing"}
              </p>
            </OpsCard>
          </div>
        ) : null}

        <OpsCard>
          <OpsFilterChips
            value={tab}
            onChange={setTab}
            options={[
              { id: "settings", label: "Keys & settings" },
              { id: "insights", label: `Insights (${insights.length})` },
            ]}
          />
        </OpsCard>

        {loading && !config ? (
          <div className="py-16 text-center text-sm text-slate-400">Loading…</div>
        ) : null}

        {tab === "settings" && config ? (
          <div className="space-y-6">
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <Zap size={16} className="text-amber-600" />
                <h2 className="text-sm font-bold text-navy-900 dark:text-white">API keys</h2>
              </div>
              <p className="text-xs text-slate-500">
                Save keys here (encrypted) or rely on server env fallbacks. Use Test on each provider
                after saving — or paste a draft key and test before save.
              </p>
              <div className="grid gap-4 lg:grid-cols-3">
                {PROVIDER_OPTIONS.map((opt) => {
                  const meta = keyMeta(opt.id)
                  const test = tests[opt.id]
                  return (
                    <OpsCard key={opt.id}>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="font-bold text-navy-900 dark:text-white">{opt.label}</h3>
                          <p className="mt-1 text-[11px] text-slate-400">
                            {sourceLabel(meta.source)}
                          </p>
                        </div>
                        <OpsBadge status={meta.has ? "active" : "inactive"} />
                      </div>

                      <label className="mt-4 block space-y-1.5">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          API key
                        </span>
                        <input
                          type="password"
                          value={meta.input}
                          onChange={(e) => meta.setInput(e.target.value)}
                          placeholder={meta.has ? "•••• saved — enter to replace" : opt.hint}
                          className="h-11 w-full rounded-xl border border-control-border px-3 text-sm outline-none ring-amber-500/30 focus:ring-2 dark:border-navy-700 dark:bg-navy-950"
                          autoComplete="off"
                        />
                      </label>

                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={test.status === "testing"}
                          onClick={() => void testKey(opt.id)}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-control-border px-3 text-xs font-bold text-navy-900 hover:border-amber-500 dark:border-navy-700 dark:text-white"
                        >
                          {test.status === "testing" ? (
                            <Loader2 size={13} className="animate-spin" />
                          ) : (
                            <Sparkles size={13} className="text-amber-600" />
                          )}
                          Test
                        </button>
                        {meta.source === "database" ? (
                          <button
                            type="button"
                            onClick={() => void clearKey(opt.id)}
                            className="inline-flex h-9 items-center rounded-lg px-2 text-xs font-bold text-rose-600 hover:underline"
                          >
                            Remove saved
                          </button>
                        ) : null}
                      </div>

                      {test.status === "ok" ? (
                        <p className="mt-3 flex items-start gap-1.5 text-xs font-semibold text-emerald-700">
                          <CheckCircle2 size={14} className="mt-0.5 shrink-0" />
                          {test.message}
                          {typeof test.latencyMs === "number" ? ` · ${test.latencyMs}ms` : ""}
                        </p>
                      ) : null}
                      {test.status === "fail" ? (
                        <p className="mt-3 flex items-start gap-1.5 text-xs font-semibold text-rose-600">
                          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                          {test.message}
                        </p>
                      ) : null}
                    </OpsCard>
                  )
                })}
              </div>
            </section>

            <OpsCard>
              <h2 className="text-sm font-bold text-navy-900 dark:text-white">Provider priority</h2>
              <p className="mt-1 text-xs text-slate-500">
                Chat and vision try providers in this order, skipping any without a key.
              </p>
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                {(["1st", "2nd", "3rd"] as const).map((label, index) => (
                  <label key={label} className="block space-y-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      {label}
                    </span>
                    <select
                      value={priority[index]}
                      onChange={(e) => setPrioritySlot(index, e.target.value as AIProviderId)}
                      className="h-11 w-full rounded-xl border border-control-border bg-white px-3 text-sm dark:border-navy-700 dark:bg-navy-950"
                    >
                      {PROVIDER_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
              <p className="mt-3 font-mono text-[10px] text-slate-400">ORDER {priorityLabel}</p>
            </OpsCard>

            <OpsCard>
              <h2 className="text-sm font-bold text-navy-900 dark:text-white">Features</h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {(
                  [
                    ["enabled", "AI enabled"],
                    ["photoVerification", "Photo verification"],
                    ["assignmentRecommend", "Assignment recommendations"],
                    ["insightsEnabled", "Business insights"],
                  ] as const
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex items-center gap-3 rounded-xl border border-control-border px-3 py-3 dark:border-navy-800"
                  >
                    <input
                      type="checkbox"
                      checked={!!config[key]}
                      onChange={(e) => setConfig({ ...config, [key]: e.target.checked })}
                      className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                    />
                    <span className="text-sm font-semibold text-navy-900 dark:text-white">
                      {label}
                    </span>
                  </label>
                ))}
              </div>
            </OpsCard>

            <OpsCard>
              <h2 className="text-sm font-bold text-navy-900 dark:text-white">Models</h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {(
                  [
                    ["openaiModel", "OpenAI chat", "gpt-4o-mini"],
                    ["openaiVisionModel", "OpenAI vision", "gpt-4o"],
                    ["model", "Groq chat", "llama-3.3-70b-versatile"],
                    ["visionModel", "Groq vision", "meta-llama/llama-4-scout-17b-16e-instruct"],
                    ["googleModel", "Google chat", "gemini-3.5-flash-lite"],
                    ["googleVisionModel", "Google vision", "gemini-3.8-flash"],
                  ] as const
                ).map(([key, label, placeholder]) => (
                  <label key={key} className="block space-y-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      {label}
                    </span>
                    <input
                      type="text"
                      value={String((config as any)[key] || "")}
                      placeholder={placeholder}
                      onChange={(e) => setConfig({ ...config, [key]: e.target.value })}
                      className="h-11 w-full rounded-xl border border-control-border px-3 text-sm dark:border-navy-700 dark:bg-navy-950"
                    />
                  </label>
                ))}
                <label className="block space-y-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Min photo score
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={config.minPhotoScore}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        minPhotoScore: parseInt(e.target.value, 10) || 60,
                      })
                    }
                    className="h-11 w-full rounded-xl border border-control-border px-3 text-sm dark:border-navy-700 dark:bg-navy-950"
                  />
                </label>
              </div>
            </OpsCard>

            <div className="flex justify-end">
              <OpsPrimaryButton onClick={() => void saveConfig()} disabled={saving}>
                {saving ? <Loader2 size={14} className="animate-spin" /> : null}
                {saving ? "Saving…" : "Save configuration"}
              </OpsPrimaryButton>
            </div>
          </div>
        ) : null}

        {tab === "insights" ? (
          <div className="space-y-4">
            <div className="flex justify-end">
              <OpsPrimaryButton onClick={() => void generateInsights()} disabled={generating}>
                {generating ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Lightbulb size={14} />
                )}
                Generate insights
              </OpsPrimaryButton>
            </div>
            {insights.length === 0 ? (
              <OpsEmpty message="No active insights yet. Generate to analyze operations." />
            ) : (
              insights.map((insight) => (
                <OpsCard key={insight.id}>
                  <div className="flex gap-3">
                    <div className="mt-0.5">{severityIcon(insight.severity)}</div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            {insight.type.replace("_", " ")}
                          </p>
                          <h3 className="font-bold text-navy-900 dark:text-white">{insight.title}</h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => void dismissInsight(insight.id)}
                          className="rounded-md p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-navy-900"
                        >
                          <X size={16} />
                        </button>
                      </div>
                      <p className="mt-1 text-sm text-slate-500">{insight.message}</p>
                    </div>
                  </div>
                </OpsCard>
              ))
            )}
          </div>
        ) : null}
      </div>
    </AdminLayout>
  )
}

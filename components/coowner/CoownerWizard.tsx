"use client"

import { useMemo, useState } from "react"
import { coownerSend, coownerUpload } from "@/lib/coowner/client"
import AgentAvatar from "./AgentAvatar"
import LanguagePicker from "./LanguagePicker"
import { CAPABILITY_CATALOG, PALETTE_CHOICES, PRESET_COPY, ROLE_LABELS, ROLE_PURPOSES } from "@/lib/coowner/capabilities"
import { capabilitiesForPreset } from "@/lib/coowner/roles"
import CapabilityMatrix, { type MatrixRow } from "./CapabilityMatrix"
import type { CoownerAgentView } from "./types"
import { tx, useTx } from "@/i18n/useTx"

const STEPS = ["Identity", "Authority", "Guardrails", "Budget", "Review"]

export default function CoownerWizard({
  onHired,
  onCancel,
  planCredits,
  layout = "page",
}: {
  onHired: (agent: CoownerAgentView) => void
  onCancel?: () => void
  planCredits?: number
  layout?: "page" | "drawer"
}) {
  const tx = useTx()
  const [step, setStep] = useState(0)
  const [name, setName] = useState("Aria")
  const [photo, setPhoto] = useState<File | null>(null); const [photoPreview, setPhotoPreview] = useState<string | null>(null); const [role, setRole] = useState("operations"); const [tone, setTone] = useState("friendly"); const [gender, setGender] = useState<"male" | "female">("female"); const [language, setLanguage] = useState("en"); const [palette, setPalette] = useState<[string, string, string]>(PALETTE_CHOICES[0])
  const [preset, setPreset] = useState("balanced")
  const [rows, setRows] = useState(() => {
    const modes = capabilitiesForPreset("operations", "balanced")
    return CAPABILITY_CATALOG.map((meta) => ({ ...meta, mode: modes[meta.key] }))
  })
  const [quietStart, setQuietStart] = useState("21:00")
  const [quietEnd, setQuietEnd] = useState("07:00")
  const [contactCleaners, setContactCleaners] = useState(true)
  const [contactClients, setContactClients] = useState(false)
  const [contactManagers, setContactManagers] = useState(true)
  const [dailyCap, setDailyCap] = useState(40)
  const [invoiceLimit, setInvoiceLimit] = useState("")
  const planAllowance = planCredits && planCredits > 0 ? planCredits : 10000
  const [credits, setCredits] = useState(planAllowance)
  const [briefingHour, setBriefingHour] = useState(7)
  const [notifyInApp, setNotifyInApp] = useState(true)
  const [notifyPush, setNotifyPush] = useState(true)
  const [notifyEmail, setNotifyEmail] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  const sample = useMemo(() => {
    if (tone === "direct") return tx("{{name}} here. I’ll tell you what slipped, what I handled, and what still needs you.", { name })
    if (tone === "professional") return tx("Good morning. I’m {{name}}. I’ll review today’s work and ask before anything that needs your approval.", { name })
    return tx("Hey, {{name}} here! I’ll keep a bright eye on today’s jobs and jump in as soon as something needs you.", { name })
  }, [name, tone, tx])

  const rowsFor = (nextRole: string, nextPreset: string) => {
    const modes = capabilitiesForPreset(nextRole, nextPreset)
    return CAPABILITY_CATALOG.map((meta) => ({ ...meta, mode: modes[meta.key] }))
  }

  const applyPreset = (next: string) => {
    setPreset(next)
    setRows(rowsFor(role, next))
  }

  const summary = tx("{{name}} can {{auto}} on its own, will ask before {{ask}}, and will never send invoices without you.", {
    name,
    auto: rows.filter((r) => r.mode === "auto" && !r.highRisk).map((r) => tx(r.label).toLowerCase()).slice(0, 3).join(", ") || tx("read reports"),
    ask: rows.filter((r) => r.mode === "ask" && !r.highRisk).map((r) => tx(r.label).toLowerCase())[0] || tx("client messages"),
  })

  const activate = async () => {
    setBusy(true)
    setError("")
    try {
      await coownerSend("/api/coowner/settings", "PATCH", {
        quietHoursStart: quietStart,
        quietHoursEnd: quietEnd,
        briefingHour,
        notifyInApp,
        notifyPush,
        notifyEmail,
      })
      const agent = await coownerSend<CoownerAgentView>("/api/coowner/agents", "POST", {
        name,
        role,
        tone,
        gender,
        language,
        avatarType: "photo",
        authorityPreset: preset,
        colorPalette: palette,
        monthlyCreditLimit: credits,
        guardrailLimits: {
          contactCleaners,
          contactClients,
          contactManagers,
          dailyActionCap: dailyCap,
          maxInvoiceAmount: invoiceLimit ? Number(invoiceLimit) : undefined,
        },
      })
      await coownerSend(`/api/coowner/agents/${agent.id}/permissions`, "PATCH", {
        items: rows.map((row) => ({ capability: row.key, mode: row.mode })),
      })
      if (preset !== "custom") {
        await coownerSend(`/api/coowner/agents/${agent.id}`, "PATCH", { authorityPreset: preset })
      }
      if (photo) {
        await coownerUpload(`/api/coowner/agents/${agent.id}/avatar`, photo)
      }
      onHired(agent)
    } catch (err: any) {
      setError(err.message || tx("Could not hire this agent"))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={`tfw mx-auto rounded-2xl border border-control-border bg-white p-6 shadow-sm dark:border-amber-900/30 dark:bg-control-darkCard ${layout === "drawer" ? "tfw-drawer-panel" : "max-w-3xl"}`}>
      <p className="font-mono text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">{tx("Meet your new teammate")}</p>
      <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-navy-900 dark:text-white">{tx("Give them a name, a photo, and a job.")}</h1>
      <p className="mt-2 text-sm text-slate-500">{tx("They start with your plan’s monthly credits and will ask before anything sensitive.")}</p>
      <div className="mt-4 flex gap-2">
        {STEPS.map((label, index) => (
          <div key={label} className={`h-1.5 flex-1 rounded-full ${index <= step ? "bg-amber-600" : "bg-slate-200 dark:bg-navy-800"}`} title={tx(label)} />
        ))}
      </div>
      <p className="mt-2 font-mono text-[10px] uppercase tracking-wider text-amber-700">{tx(STEPS[step])}</p>

      {step === 0 && (
        <div className={`mt-5 ${layout === "drawer" ? "tfw-drawer-grid" : "space-y-4"}`}>
          <label className="block text-sm font-semibold">{tx("Name")}
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-navy-800 dark:bg-navy-950" />
          </label>
          <label className="flex items-center gap-3 text-sm font-semibold">
            <AgentAvatar agent={{ name, avatarUrl: photoPreview, colorPalette: palette }} />
            <span>
              {tx("Profile photo")}
              <input
                type="file"
                accept="image/*"
                className="mt-1 block text-xs font-normal"
                onChange={(e) => {
                  const file = e.target.files?.[0] || null
                  setPhoto(file)
                  setPhotoPreview(file ? URL.createObjectURL(file) : null)
                }}
              />
            </span>
          </label>
          <div className="flex flex-wrap gap-2">
            {Object.entries(ROLE_LABELS).map(([key, label]) => (
              <button key={key} type="button" onClick={() => { setRole(key); setRows(rowsFor(key, preset)) }} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${role === key ? "border-amber-600 text-amber-700" : "border-slate-200 text-slate-500"}`}>{tx(label)}</button>
            ))}
          </div>
          <p className="text-xs text-slate-500">{tx(ROLE_PURPOSES[role])}</p>
          <div className="flex gap-2">
            {PALETTE_CHOICES.map((choice) => (
              <button key={choice[0]} type="button" onClick={() => setPalette(choice)} className="h-8 w-8 rounded-full border-2" style={{ background: `linear-gradient(135deg, ${choice[2]}, ${choice[0]})`, borderColor: palette[0] === choice[0] ? "#0D1F2D" : "transparent" }} />
            ))}
          </div>
          <div className="flex gap-2">
            {(["professional", "friendly", "direct"] as const).map((item) => (
              <button key={item} type="button" onClick={() => setTone(item)} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${tone === item ? "border-amber-600 text-amber-700" : "border-slate-200 text-slate-500"}`}>{tx(item === "professional" ? "Professional" : item === "friendly" ? tx("Friendly") : tx("Direct"))}</button>
            ))}
          </div>
          <div>
            <p className="text-sm font-semibold">{tx("Voice")}</p>
            <div className="mt-2 flex gap-2">
              {(["female", "male"] as const).map((item) => (
                <button key={item} type="button" onClick={() => setGender(item)} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${gender === item ? "border-amber-600 text-amber-700" : "border-slate-200 text-slate-500"}`}>{tx(item === "female" ? tx("Female") : tx("Male"))}</button>
              ))}
            </div>
            <p className="mt-1 text-xs text-slate-500">{tx("A female agent speaks with a female voice. A male agent speaks with a male voice.")}</p>
          </div>
          <LanguagePicker value={language} onChange={setLanguage} />
          <p className="text-xs text-slate-500">{tx("If you skip the photo, the agent shows their first letter.")}</p>
          <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600 dark:bg-navy-950 dark:text-slate-300">{sample}</p>
        </div>
      )}

      {step === 1 && (
        <div className="mt-5 space-y-3">
          {(["cautious", "balanced", "trusted"] as const).map((key) => (
            <button key={key} type="button" onClick={() => applyPreset(key)} className={`w-full rounded-2xl border p-4 text-left ${preset === key ? "border-amber-600" : "border-slate-200 dark:border-navy-800"}`}>
              <p className="font-bold">{tx(PRESET_COPY[key].title)}</p>
              <p className="text-xs text-slate-500">{tx(PRESET_COPY[key].body)}</p>
            </button>
          ))}
          <details className="rounded-2xl border border-slate-200 p-4 dark:border-navy-800">
            <summary className="cursor-pointer text-sm font-semibold">{tx("Permission matrix")}</summary>
            <CapabilityMatrix rows={rows} onChange={(key, mode) => { setPreset("custom"); setRows((prev) => prev.map((row) => row.key === key ? { ...row, mode } : row)) }} />
          </details>
        </div>
      )}

      {step === 2 && (
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-semibold">{tx("Quiet hours start")}<input type="time" value={quietStart} onChange={(e) => setQuietStart(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 dark:border-navy-800 dark:bg-navy-950" /></label>
          <label className="text-sm font-semibold">{tx("Quiet hours end")}<input type="time" value={quietEnd} onChange={(e) => setQuietEnd(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 dark:border-navy-800 dark:bg-navy-950" /></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={contactCleaners} onChange={(e) => setContactCleaners(e.target.checked)} /> {tx("May contact cleaners")}</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={contactClients} onChange={(e) => setContactClients(e.target.checked)} /> {tx("May contact clients")}</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={contactManagers} onChange={(e) => setContactManagers(e.target.checked)} /> {tx("May contact managers")}</label>
          <label className="text-sm font-semibold">{tx("Daily action cap")}<input type="number" value={dailyCap} onChange={(e) => setDailyCap(Number(e.target.value))} className="mt-1 w-full rounded-xl border px-3 py-2 dark:border-navy-800 dark:bg-navy-950" /></label>
          <label className="text-sm font-semibold sm:col-span-2">{tx("Auto invoice limit (optional)")}<input value={invoiceLimit} onChange={(e) => setInvoiceLimit(e.target.value)} placeholder="e.g. 250" className="mt-1 w-full rounded-xl border px-3 py-2 dark:border-navy-800 dark:bg-navy-950" /></label>
        </div>
      )}

      {step === 3 && (
        <div className="mt-5 space-y-3">
          <label className="block text-sm font-semibold">{tx("Monthly AI allowance (credits)")}
            <input type="number" min={1} max={planAllowance} value={credits} onChange={(e) => setCredits(Math.min(planAllowance, Math.max(1, Number(e.target.value) || 1)))} className="mt-1 w-full rounded-xl border px-3 py-2 dark:border-navy-800 dark:bg-navy-950" />
          </label>
          <p className="text-xs text-slate-500">{tx("Your plan includes {{count}} credits for each agent. Chat and background work spend credits. Reading the cached briefing does not. At 80% you’ll see a warning; at 100% the agent becomes read-only.", { count: planAllowance.toLocaleString() })}</p>
          <label className="block text-sm font-semibold">{tx("Daily briefing hour")}
            <input type="number" min={0} max={23} value={briefingHour} onChange={(e) => setBriefingHour(Number(e.target.value))} className="mt-1 w-full rounded-xl border px-3 py-2 dark:border-navy-800 dark:bg-navy-950" />
          </label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={notifyInApp} onChange={(e) => setNotifyInApp(e.target.checked)} /> {tx("In-app")}</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={notifyPush} onChange={(e) => setNotifyPush(e.target.checked)} /> {tx("Push")}</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={notifyEmail} onChange={(e) => setNotifyEmail(e.target.checked)} /> {tx("Email")}</label>
        </div>
      )}

      {step === 4 && (
        <div className="mt-5 rounded-2xl bg-[#102839] p-4 text-sm leading-6 text-[#DCE7EE]">
          {summary}
        </div>
      )}

      {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}
      <div className="mt-6 flex gap-2">
        {onCancel ? <button type="button" onClick={onCancel} className="rounded-xl border px-4 py-2 text-sm font-bold">{tx("Cancel")}</button> : null}
        {step > 0 ? <button type="button" onClick={() => setStep(step - 1)} className="rounded-xl border px-4 py-2 text-sm font-bold">{tx("Back")}</button> : null}
        {step < 4 ? (
          <button type="button" onClick={() => setStep(step + 1)} className="ml-auto rounded-xl bg-amber-600 px-4 py-2 text-sm font-bold text-white">{tx("Continue")}</button>
        ) : (
          <button type="button" disabled={busy} onClick={() => void activate()} className="ml-auto rounded-xl bg-amber-600 px-4 py-2 text-sm font-bold text-white">{busy ? tx("Activating…") : tx("Activate")}</button>
        )}
      </div>
    </div>
  )
}

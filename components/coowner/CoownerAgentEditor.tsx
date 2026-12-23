"use client"

import { useState } from "react"
import { coownerSend, coownerUpload } from "@/lib/coowner/client"
import { PALETTE_CHOICES, ROLE_LABELS, ROLE_PURPOSES } from "@/lib/coowner/capabilities"
import AgentAvatar from "./AgentAvatar"
import LanguagePicker from "./LanguagePicker"
import type { CoownerAgentView } from "./types"
import { tx, useTx } from "@/i18n/useTx"

export default function CoownerAgentEditor({
  agent,
  planCredits,
  onSaved,
  onCancel,
  onDeleted,
  onPatched,
}: {
  agent: CoownerAgentView
  planCredits?: number
  onSaved: (agent: CoownerAgentView) => void
  onCancel: () => void
  onDeleted?: (id: number, name: string) => void
  onPatched?: (agent: CoownerAgentView) => void
}) {
  const tx = useTx()
  const [name, setName] = useState(agent.name)
  const [role, setRole] = useState(agent.role)
  const [tone, setTone] = useState(agent.tone)
  const [gender, setGender] = useState<"male" | "female">(agent.gender === "male" ? "male" : "female")
  const [language, setLanguage] = useState(agent.language || "en")
  const [palette, setPalette] = useState(agent.colorPalette)
  const [credits, setCredits] = useState(agent.monthlyCreditLimit)
  const [instructions, setInstructions] = useState(agent.rolePrompt || "")
  const [status, setStatus] = useState(agent.status)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const allowance = planCredits && planCredits > 0 ? planCredits : agent.monthlyCreditLimit

  const save = async () => {
    setBusy(true)
    setError("")
    try {
      const next = await coownerSend<CoownerAgentView>(`/api/coowner/agents/${agent.id}`, "PATCH", {
        name,
        role,
        tone,
        gender,
        language,
        colorPalette: palette,
        monthlyCreditLimit: credits,
        rolePrompt: instructions,
        status,
      })
      onSaved(next)
    } catch (err: any) {
      setError(err.message || tx("Could not save this agent"))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="tfw-drawer-scrim" onClick={onCancel}>
      <aside className="tfw-drawer" onClick={(event) => event.stopPropagation()}>
      <div className="tfw-drawer-panel bg-white p-7 dark:bg-control-darkCard">
        <p className="font-mono text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">{tx("Edit agent")}</p>
        <h2 className="mt-1 text-xl font-extrabold">{agent.name}</h2>
        <div className="tfw-drawer-grid mt-5">
        <div>
        <div className="flex items-center gap-3">
          <label className="relative cursor-pointer" title={tx("Upload profile photo")}>
            <AgentAvatar agent={{ ...agent, name, colorPalette: palette }} />
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={async (e) => {
                const file = e.target.files?.[0]
                e.target.value = ""
                if (!file) return
                try {
                  const next = await coownerUpload<CoownerAgentView>(`/api/coowner/agents/${agent.id}/avatar`, file)
                  onSaved({ ...agent, ...next })
                } catch (err: any) {
                  setError(err.message || tx("Could not upload photo"))
                }
              }}
            />
          </label>
          <label className="flex-1 text-sm font-semibold">
            {tx("Name")}
            <input value={name} maxLength={24} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 dark:border-navy-800 dark:bg-navy-950" />
          </label>
        </div>
        <label className="mt-4 block text-sm font-semibold">
          {tx("Monthly credits")}
          <input type="number" min={1} max={allowance} value={credits} onChange={(e) => setCredits(Math.min(allowance, Math.max(1, Number(e.target.value) || 1)))} className="mt-1 w-full rounded-xl border px-3 py-2 dark:border-navy-800 dark:bg-navy-950" />
        </label>
        <label className="mt-3 block text-sm font-semibold">
          {tx("Standing instructions")}
          <textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} rows={4} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950" placeholder={tx("Optional. Keep this agent focused on the work you assigned.")} />
        </label>
        <label className="mt-3 block text-sm font-semibold">
          {tx("Status")}
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 dark:border-navy-800 dark:bg-navy-950">
            <option value="active">{tx("Active")}</option>
            <option value="paused">{tx("Paused")}</option>
            <option value="archived">{tx("Archived")}</option>
          </select>
        </label>
        </div>
        <div>
        <div className="flex flex-wrap gap-2">
          {Object.entries(ROLE_LABELS).map(([key, label]) => (
            <button key={key} type="button" onClick={() => setRole(key)} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${role === key ? "border-amber-600 text-amber-700" : "border-slate-200 text-slate-500"}`}>
              {tx(label)}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-slate-500">{tx(ROLE_PURPOSES[role])}</p>
        <div className="mt-3 flex gap-2">
          {(["professional", "friendly", "direct"] as const).map((item) => (
            <button key={item} type="button" onClick={() => setTone(item)} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${tone === item ? "border-amber-600 text-amber-700" : "border-slate-200 text-slate-500"}`}>
              {tx(item === "professional" ? "Professional" : item === "friendly" ? tx("Friendly") : tx("Direct"))}
            </button>
          ))}
        </div>
        <div className="mt-3">
          <p className="text-sm font-semibold">{tx("Voice")}</p>
          <div className="mt-2 flex gap-2">
            {(["female", "male"] as const).map((item) => (
              <button key={item} type="button" onClick={() => setGender(item)} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${gender === item ? "border-amber-600 text-amber-700" : "border-slate-200 text-slate-500"}`}>
                {tx(item === "female" ? tx("Female") : tx("Male"))}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-3">
          <LanguagePicker value={language} onChange={setLanguage} />
        </div>
        <div className="mt-3 flex gap-2">
          {PALETTE_CHOICES.map((choice) => (
            <button key={choice[0]} type="button" onClick={() => setPalette(choice)} className="h-8 w-8 rounded-full border-2" style={{ background: `linear-gradient(135deg, ${choice[2]}, ${choice[0]})`, borderColor: palette[0] === choice[0] ? "#0D1F2D" : "transparent" }} />
          ))}
        </div>
        <label className="mt-4 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={Boolean(agent.readAloudDefault)}
            onChange={async (e) => {
              const saved = await coownerSend<CoownerAgentView>(`/api/coowner/agents/${agent.id}`, "PATCH", { readAloudDefault: e.target.checked })
              onPatched?.(saved)
            }}
          />
          {tx("Read replies aloud")}
        </label>
        <p className="mt-1 text-xs text-slate-500">{tx("The agent shows the uploaded photo, or the first letter if no photo is set.")}</p>
        {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}
        <div className="mt-5 flex flex-wrap gap-2">
          <button type="button" onClick={onCancel} className="rounded-xl border px-4 py-2 text-sm font-bold">{tx("Cancel")}</button>
          <button
            type="button"
            className="rounded-xl border px-4 py-2 text-sm font-bold"
            onClick={() => setStatus(status === "paused" ? "active" : "paused")}
          >
            {status === "paused" ? tx("Activate") : tx("Deactivate")}
          </button>
          <button
            type="button"
            className="rounded-xl border border-rose-200 px-4 py-2 text-sm font-bold text-rose-700"
            onClick={async () => {
              if (!window.confirm(tx("Delete {{name}}? This removes the agent and its chat history.", { name: agent.name }))) return
              setBusy(true)
              try {
                await coownerSend(`/api/coowner/agents/${agent.id}`, "DELETE")
                onDeleted?.(agent.id, agent.name)
              } catch (err: any) {
                setError(err.message || tx("Could not delete this agent"))
                setBusy(false)
              }
            }}
          >
            {tx("Delete")}
          </button>
          <button type="button" disabled={busy || !name.trim()} onClick={() => void save()} className="ml-auto rounded-xl bg-amber-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
            {busy ? tx("Saving…") : tx("Save changes")}
          </button>
        </div>
        </div>
        </div>
      </div>
      </aside>
    </div>
  )
}

"use client"

import { useState } from "react"
import axios from "axios"
import { OpsCard, OpsFlash, OpsPrimaryButton } from "@/components/ops/OpsChrome"
import { Check, Sparkles, Wand2 } from "lucide-react"
import { tx, useTx } from "@/i18n/useTx"

function headers() {
  return {
    Authorization: `Bearer ${localStorage.getItem("authToken") || sessionStorage.getItem("authToken")}`,
  }
}

type Proposal = {
  type: "assign_task"
  taskId: number
  cleanerId: number
  cleanerName?: string
  reason: string
}

export default function CopilotProposePanel({ onApplied }: { onApplied?: () => void }) {
  const tx = useTx()
  const [prompt, setPrompt] = useState("Assign unassigned jobs for the next 3 days fairly")
  const [summary, setSummary] = useState("")
  const [proposals, setProposals] = useState<Proposal[]>([]); const [selected, setSelected] = useState<Record<string, boolean>>({})
  const [loading, setLoading] = useState(false)
  const [applying, setApplying] = useState(false)
  const [error, setError] = useState("")
  const [toast, setToast] = useState("")

  const propose = async () => {
    setLoading(true)
    setError("")
    setToast("")
    try {
      const res = await axios.post(
        "/api/ai/copilot-propose",
        { action: "propose", prompt },
        { headers: headers() }
      )
      if (!res.data?.success) throw new Error(res.data?.message || tx("Failed"))
      const list = (res.data.data.proposals || []) as Proposal[]
      setSummary(res.data.data.summary || "")
      setProposals(list)
      const sel: Record<string, boolean> = {}
      list.forEach((p) => {
        sel[`${p.taskId}:${p.cleanerId}`] = true
      })
      setSelected(sel)
    } catch (e: any) {
      setError(e.response?.data?.message || e.message || tx("Could not propose"))
    } finally {
      setLoading(false)
    }
  }

  const apply = async () => {
    const chosen = proposals.filter((p) => selected[`${p.taskId}:${p.cleanerId}`])
    if (!chosen.length) {
      setError(tx("Select at least one proposal to apply"))
      return
    }
    setApplying(true)
    setError("")
    try {
      const res = await axios.post(
        "/api/ai/copilot-propose",
        { action: "apply", proposals: chosen },
        { headers: headers() }
      )
      if (!res.data?.success) throw new Error(res.data?.message || tx("Apply failed"))
      setToast(res.data.message || tx("Applied"))
      setProposals([])
      setSummary("")
      onApplied?.()
    } catch (e: any) {
      setError(e.response?.data?.message || e.message || tx("Could not apply"))
    } finally {
      setApplying(false)
    }
  }

  return (
    <OpsCard>
      <div className="mb-3 flex items-center gap-2">
        <Wand2 size={16} className="text-amber-600" />
        <div>
          <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-700">{tx("Copilot")}</p>
          <h2 className="text-sm font-bold text-navy-900 dark:text-white">{tx("Propose & apply")}</h2>
        </div>
      </div>

      {error && <div className="mb-3"><OpsFlash ok={false} text={error} onClose={() => setError("")} /></div>}
      {toast && <div className="mb-3"><OpsFlash ok text={toast} onClose={() => setToast("")} /></div>}

      <label className="block space-y-1.5">
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{tx("Instruction")}</span>
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          rows={2}
          className="w-full rounded-lg border border-control-border bg-white px-3 py-2 text-sm dark:border-navy-700 dark:bg-navy-950"
        />
      </label>

      <div className="mt-3 flex flex-wrap gap-2">
        <OpsPrimaryButton onClick={() => void propose()} disabled={loading}>
          <Sparkles size={14} />
          {loading ? tx("Thinking…") : tx("Propose assignments")}
        </OpsPrimaryButton>
        {proposals.length > 0 && (
          <button
            type="button"
            disabled={applying}
            onClick={() => void apply()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
          >
            <Check size={14} />
            {applying ? tx("Applying…") : tx("Apply selected")}
          </button>
        )}
      </div>

      {summary ? <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">{summary}</p> : null}

      {proposals.length > 0 && (
        <ul className="mt-3 space-y-2">
          {proposals.map((p) => {
            const key = `${p.taskId}:${p.cleanerId}`
            return (
              <li
                key={key}
                className="flex items-start gap-3 rounded-lg border border-control-border bg-slate-50/80 px-3 py-2.5 dark:border-navy-800 dark:bg-navy-950/50"
              >
                <input
                  type="checkbox"
                  checked={!!selected[key]}
                  onChange={(e) => setSelected((s) => ({ ...s, [key]: e.target.checked }))}
                  className="mt-1 h-4 w-4 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                />
                <div>
                  <p className="text-sm font-semibold text-navy-900 dark:text-white">
                    Job #{p.taskId} → {p.cleanerName || `Cleaner #${p.cleanerId}`}
                  </p>
                  <p className="text-xs text-slate-500">{p.reason}</p>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </OpsCard>
  )
}

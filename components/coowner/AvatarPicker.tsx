"use client"

import { useMemo, useState } from "react"
import { coownerSend, getCoownerAuthHeaders } from "@/lib/coowner/client"
import { cloudTtsProvider, readAloudAllowed } from "@/lib/coowner/tts"
import AgentStage, { speakAvatarClip } from "./AgentStage"
import type { CoownerAgentView } from "./types"

export type AvatarChoice = "orb" | "3d_builtin_female" | "3d_builtin_male" | "3d_custom" | "realistic"

const CHOICES: Array<{ id: AvatarChoice; label: string; hint: string; locked?: boolean }> = [
  { id: "orb", label: "Orb", hint: "Default" },
  { id: "3d_builtin_female", label: "3D Female", hint: "Built in" },
  { id: "3d_builtin_male", label: "3D Male", hint: "Built in" },
  { id: "3d_custom", label: "Upload .glb", hint: "Your model" },
  { id: "realistic", label: "Realistic (hosted)", hint: "Pro, coming soon", locked: true },
]

export function choiceFromAgent(agent?: Partial<CoownerAgentView> | null): AvatarChoice {
  if (agent?.avatarType === "3d_custom") return "3d_custom"
  if (agent?.avatarRef === "male") return "3d_builtin_male"
  if (agent?.avatarType === "3d_builtin") return "3d_builtin_female"
  return "orb"
}

export function draftFromChoice(choice: AvatarChoice): Pick<CoownerAgentView, "avatarType" | "avatarRef"> {
  if (choice === "3d_builtin_male") return { avatarType: "3d_builtin", avatarRef: "male" }
  if (choice === "3d_builtin_female") return { avatarType: "3d_builtin", avatarRef: "female" }
  if (choice === "3d_custom") return { avatarType: "3d_custom", avatarRef: null }
  return { avatarType: "orb", avatarRef: null }
}

function previewAgent(base: Partial<CoownerAgentView> | null | undefined, choice: AvatarChoice): CoownerAgentView {
  const draft = draftFromChoice(choice)
  return {
    id: base?.id || 0,
    name: base?.name || "Preview",
    role: base?.role || "operations",
    roleLabel: base?.roleLabel || "Operations",
    tone: base?.tone || "professional",
    status: "active",
    authorityPreset: base?.authorityPreset || "balanced",
    colorPalette: base?.colorPalette || ["#0EA880", "#34D399", "#38BDF8"],
    phoneStatus: "none",
    monthlyCreditLimit: 0,
    monthlyBudgetCents: 0,
    gender: choice === "3d_builtin_male" ? "male" : base?.gender || "female",
    avatarType: draft.avatarType,
    avatarRef: choice === "3d_custom" ? base?.avatarRef : draft.avatarRef,
    avatarOptions: base?.avatarOptions,
    starterChips: [],
  }
}

export default function AvatarPicker({
  agent,
  value,
  onChange,
  onSaved,
}: {
  agent?: CoownerAgentView | null
  value?: AvatarChoice
  onChange?: (choice: AvatarChoice) => void
  onSaved?: (agent: CoownerAgentView) => void
}) {
  const [choice, setChoice] = useState<AvatarChoice>(value || choiceFromAgent(agent))
  const [rights, setRights] = useState(false)
  const [morphMap, setMorphMap] = useState("")
  const [readAloud, setReadAloud] = useState(Boolean(agent?.readAloudDefault))
  const [error, setError] = useState("")
  const preview = useMemo(() => previewAgent(agent, choice), [agent, choice])

  const select = async (next: AvatarChoice) => {
    if (next === "realistic") return
    setChoice(next)
    onChange?.(next)
    if (!agent?.id || next === "3d_custom") return
    const draft = draftFromChoice(next)
    const saved = await coownerSend<CoownerAgentView>(`/api/coowner/agents/${agent.id}`, "PATCH", draft)
    onSaved?.(saved)
  }

  const previewLine = async () => {
    if (!readAloudAllowed({ readAloud: true, userGesture: true })) return
    const blob = await cloudTtsProvider.synthesize({
      text: `${preview.name} here. This is how I sound.`,
      agentId: agent?.id,
      gender: preview.gender,
    })
    if (!blob) {
      setError("Preview audio is not available right now.")
      return
    }
    const played = await speakAvatarClip(blob, true, true)
    if (!played) {
      const url = URL.createObjectURL(blob)
      const audio = new Audio(url)
      audio.onended = () => URL.revokeObjectURL(url)
      await audio.play().catch(() => URL.revokeObjectURL(url))
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-sm font-semibold">Avatar</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {CHOICES.map((item) => (
          <button
            key={item.id}
            type="button"
            disabled={Boolean(item.locked)}
            onClick={() => void select(item.id)}
            className={`overflow-hidden rounded-2xl border p-2 text-left ${choice === item.id ? "border-amber-600" : "border-slate-200"} ${item.locked ? "opacity-60" : ""}`}
          >
            <div className="relative mb-2 h-24 overflow-hidden rounded-xl bg-slate-950">
              {choice === item.id && !item.locked ? (
                item.id === "orb" ? (
                  <div className="tfw-avatar-orb" style={{ ["--orb-a" as string]: preview.colorPalette[0], ["--orb-b" as string]: preview.colorPalette[2] }} />
                ) : (
                  <AgentStage agent={preview} presence="idle" />
                )
              ) : (
                <div className="grid h-full place-items-center text-[11px] font-bold uppercase tracking-wider text-slate-400">{item.label}</div>
              )}
            </div>
            <b className="block text-sm">{item.label}</b>
            <span className="text-xs text-slate-500">{item.hint}</span>
          </button>
        ))}
      </div>
      <button type="button" className="rounded-xl border px-3 py-2 text-xs font-bold" onClick={() => void previewLine()}>
        Preview voice
      </button>
      {choice === "3d_custom" ? (
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} />
            I have the rights to use this model
          </label>
          <label className="block text-xs text-slate-500">
            Morph mapping, if the names are not the Oculus set
            <textarea
              value={morphMap}
              onChange={(e) => setMorphMap(e.target.value)}
              rows={2}
              placeholder='{"viseme_aa":"MouthOpen"}'
              className="mt-1 w-full rounded-xl border px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
            />
          </label>
          {agent ? (
            <input
              type="file"
              accept=".glb,model/gltf-binary"
              onChange={async (e) => {
                const file = e.target.files?.[0]
                e.target.value = ""
                if (!file) return
                try {
                  const body = new FormData()
                  body.append("model", file)
                  body.append("rights", rights ? "true" : "false")
                  if (morphMap.trim()) body.append("morphMap", morphMap.trim())
                  const res = await fetch(`/api/coowner/agents/${agent.id}/model`, { method: "POST", headers: getCoownerAuthHeaders(), body })
                  const json = await res.json().catch(() => ({}))
                  if (!res.ok || json.success === false) throw new Error(json.message || "Could not upload that model")
                  onSaved?.(json.data)
                } catch (err: any) {
                  setError(err.message || "Could not upload that model")
                }
              }}
            />
          ) : (
            <p className="text-xs text-slate-500">Upload a custom .glb after this agent is hired, from Edit.</p>
          )}
        </div>
      ) : null}
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={readAloud}
          onChange={async (e) => {
            const next = e.target.checked
            setReadAloud(next)
            if (!agent?.id) return
            const saved = await coownerSend<CoownerAgentView>(`/api/coowner/agents/${agent.id}`, "PATCH", { readAloudDefault: next })
            onSaved?.(saved)
          }}
        />
        Read aloud
      </label>
      <p className="text-xs text-slate-500">Read aloud stays off until you turn it on. Nothing plays until you tap Preview or send a message.</p>
      {error ? <p className="text-xs text-rose-600">{error}</p> : null}
    </div>
  )
}

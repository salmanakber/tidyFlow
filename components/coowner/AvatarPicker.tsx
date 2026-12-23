"use client"

import { useMemo, useState } from "react"
import { coownerSend } from "@/lib/coowner/client"
import { cloudTtsProvider, readAloudAllowed } from "@/lib/coowner/tts"
import { STORK_FACES, avatarLookFor, storkFaceFor } from "@/lib/coowner/avatar"
import AgentStage, { speakAvatarClip } from "./AgentStage"
import type { CoownerAgentView } from "./types"
import { tx, useTx } from "@/i18n/useTx"

export type AvatarChoice = "portrait" | "photo"

const FACE_LABELS: Record<string, string> = {
  a: "Look 1",
  b: "Look 2",
  c: "Look 3",
  d: "Look 4",
  e: "Look 5",
  f: "Look 6",
  g: "Look 7",
  h: "Look 8",
}

export function choiceFromAgent(agent?: Partial<CoownerAgentView> | null): AvatarChoice {
  return avatarLookFor({ avatarType: agent?.avatarType, avatarUrl: agent?.avatarUrl }) === "photo" ? "photo" : "portrait"
}

export function draftFromChoice(choice: AvatarChoice, face = "a"): Pick<CoownerAgentView, "avatarType" | "avatarRef"> {
  if (choice === "photo") return { avatarType: "photo", avatarRef: null }
  return { avatarType: "stork", avatarRef: face }
}

function previewAgent(base: Partial<CoownerAgentView> | null | undefined, choice: AvatarChoice, face: string): CoownerAgentView {
  const draft = draftFromChoice(choice, face)
  return {
    id: base?.id || 0,
    name: base?.name || tx("Preview"),
    role: base?.role || "operations",
    roleLabel: base?.roleLabel || tx("Operations"),
    tone: base?.tone || "professional",
    status: "active",
    authorityPreset: base?.authorityPreset || "balanced",
    colorPalette: base?.colorPalette || ["#0EA880", "#34D399", "#38BDF8"],
    phoneStatus: "none",
    monthlyCreditLimit: 0,
    monthlyBudgetCents: 0,
    gender: base?.gender || "female",
    language: base?.language || "en",
    avatarType: draft.avatarType,
    avatarRef: draft.avatarRef,
    avatarUrl: base?.avatarUrl,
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
  const tx = useTx()
  const [choice, setChoice] = useState<AvatarChoice>(value || choiceFromAgent(agent))
  const [face, setFace] = useState(storkFaceFor({ avatarRef: agent?.avatarRef, gender: agent?.gender }))
  const [customFace, setCustomFace] = useState(agent?.avatarRef && !/^[a-h]$/.test(agent.avatarRef) ? agent.avatarRef : "")
  const [readAloud, setReadAloud] = useState(Boolean(agent?.readAloudDefault))
  const [error, setError] = useState("")
  const preview = useMemo(() => previewAgent(agent, choice, customFace.trim() || face), [agent, choice, customFace, face])

  const save = async (next: AvatarChoice, nextFace: string) => {
    setChoice(next)
    setFace(nextFace)
    onChange?.(next)
    if (!agent?.id) return
    const draft = draftFromChoice(next, nextFace)
    const saved = await coownerSend<CoownerAgentView>(`/api/coowner/agents/${agent.id}`, "PATCH", draft)
    onSaved?.(saved)
  }

  const previewLine = async () => {
    if (!readAloudAllowed({ readAloud: true, userGesture: true })) return
    const blob = await cloudTtsProvider.synthesize({
      text: `${preview.name} here. This is how I sound.`,
      agentId: agent?.id,
      gender: preview.gender,
      language: preview.language,
    })
    if (!blob) {
      setError(tx("Preview audio is not available right now."))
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
      <p className="text-sm font-semibold">{tx("Presence")}</p>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => void save("portrait", customFace.trim() || face)}
          className={`overflow-hidden rounded-2xl border p-2 text-left ${choice === "portrait" ? "border-amber-600" : "border-slate-200"}`}
        >
          <div className="relative mb-2 h-24 overflow-hidden rounded-xl bg-slate-950">
            {choice === "portrait" ? <AgentStage agent={preview} presence="idle" /> : <div className="grid h-full place-items-center text-[11px] font-bold uppercase tracking-wider text-slate-400">{tx("Portrait")}</div>}
          </div>
          <b className="block text-sm">{tx("Talking portrait")}</b>
          <span className="text-xs text-slate-500">{tx("A live face that speaks with your agent")}</span>
        </button>
        <button
          type="button"
          onClick={() => void save("photo", face)}
          className={`overflow-hidden rounded-2xl border p-2 text-left ${choice === "photo" ? "border-amber-600" : "border-slate-200"}`}
        >
          <div className="relative mb-2 h-24 overflow-hidden rounded-xl bg-slate-950">
            {agent?.avatarUrl ? (
              <img src={agent.avatarUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              <div className="grid h-full place-items-center text-2xl font-extrabold text-white">{(agent?.name || "A").slice(0, 1)}</div>
            )}
          </div>
          <b className="block text-sm">{tx("Profile photo")}</b>
          <span className="text-xs text-slate-500">{tx("Uses the photo you uploaded")}</span>
        </button>
      </div>
      {choice === "portrait" ? (
        <div className="space-y-2">
          <div className="grid grid-cols-4 gap-2">
            {STORK_FACES.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => {
                  setCustomFace("")
                  void save("portrait", item)
                }}
                className={`rounded-xl border px-2 py-2 text-xs font-bold ${!customFace && face === item ? "border-amber-600 text-amber-700" : "border-slate-200 text-slate-500"}`}
              >
                {FACE_LABELS[item]}
              </button>
            ))}
          </div>
          <label className="block text-xs text-slate-500">
            {tx("Custom portrait address, if you have one")}
            <input
              value={customFace}
              onChange={(e) => setCustomFace(e.target.value)}
              onBlur={() => {
                if (customFace.trim()) void save("portrait", customFace.trim())
              }}
              placeholder="https://…/portrait"
              className="mt-1 w-full rounded-xl border px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
            />
          </label>
          <p className="text-xs text-slate-500">{tx("Choose a talking portrait, or use the agent photo. Meetings and chat follow the presence you save here.")}</p>
        </div>
      ) : (
        <p className="text-xs text-slate-500">{tx("Upload a profile photo above if this agent does not have one yet.")}</p>
      )}
      <button type="button" className="rounded-xl border px-3 py-2 text-xs font-bold" onClick={() => void previewLine()}>
        {tx("Preview voice")}
      </button>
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
        {tx("Read aloud")}
      </label>
      <p className="text-xs text-slate-500">{tx("Read aloud stays off until you turn it on. Nothing plays until you tap Preview or send a message.")}</p>
      {error ? <p className="text-xs text-rose-600">{error}</p> : null}
    </div>
  )
}

"use client"

import { useEffect, useRef, useState } from "react"
import { avatarAssetsNeeded, avatarProviderFor, shouldUseOrb } from "@/lib/coowner/avatar"
import CoownerOrb from "./CoownerOrb"
import type { CoownerAgentView } from "./types"

type AvatarHandle = {
  dispose: () => void
  setAvatar: (url: string, morphTargets?: Record<string, string | string[]>) => Promise<void>
  speak: (audio: Blob) => Promise<void>
  stopSpeaking: () => void
  setStatus: (status: "listening" | "thinking") => void
}

let sharedAvatar: AvatarHandle | null = null
let sharedHost: HTMLDivElement | null = null
let sharedUrl = ""

function deviceState() {
  if (typeof window === "undefined") return { reducedMotion: true, lowEnd: true, webgl: false }
  const reducedMotion = Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
  const lowEnd = (navigator.hardwareConcurrency || 8) <= 2
  let webgl = false
  try {
    const canvas = document.createElement("canvas")
    webgl = Boolean(canvas.getContext("webgl2") || canvas.getContext("webgl"))
  } catch {
    webgl = false
  }
  return { reducedMotion, lowEnd, webgl }
}

function avatarUrlFor(agent: CoownerAgentView) {
  if (agent.avatarType === "3d_custom" && agent.avatarRef) return agent.avatarRef
  if (agent.avatarRef === "male" || agent.gender === "male") return "/talking-avatar/male.glb"
  return "/talking-avatar/female.glb"
}

function pauseShared(hidden: boolean) {
  if (!sharedHost) return
  sharedHost.style.visibility = hidden ? "hidden" : "visible"
  if (hidden) sharedAvatar?.stopSpeaking()
}

export default function AgentStage({
  agent,
  presence,
  pulseKey,
}: {
  agent: CoownerAgentView
  presence?: string
  pulseKey?: number
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [orb, setOrb] = useState(true)

  useEffect(() => {
    const device = deviceState()
    const useOrb =
      shouldUseOrb({
        avatarType: agent.avatarType,
        webgl: device.webgl,
        reducedMotion: device.reducedMotion,
        lowEnd: device.lowEnd,
      }) || !avatarAssetsNeeded(agent.avatarType) || avatarProviderFor(agent.avatarType) !== "talking-avatar"
    setOrb(useOrb)
    if (useOrb || !hostRef.current) return

    let cancelled = false
    const mount = hostRef.current
    if (!sharedHost) {
      sharedHost = document.createElement("div")
      sharedHost.style.width = "100%"
      sharedHost.style.height = "100%"
    }
    mount.appendChild(sharedHost)

    const onHide = () => pauseShared(document.hidden)
    document.addEventListener("visibilitychange", onHide)
    onHide()

    void import("@interviewflowai/talking-avatar")
      .then(async (sdk) => {
        if (cancelled || !sharedHost) return
        const url = avatarUrlFor(agent)
        const morphTargets = (agent.avatarOptions?.morphTargets || undefined) as Record<string, string | string[]> | undefined
        if (!sharedAvatar) {
          sharedAvatar = new sdk.TalkingAvatar({
            container: sharedHost,
            avatarUrl: url,
            modelUrl: "/talking-avatar/viseme-model.bin",
            morphTargets,
          }) as unknown as AvatarHandle
          sharedUrl = url
        } else if (sharedUrl !== url) {
          await sharedAvatar.setAvatar(url, morphTargets)
          sharedUrl = url
        }
        sharedAvatar?.setStatus(presence === "thinking" ? "thinking" : "listening")
      })
      .catch(() => setOrb(true))

    return () => {
      cancelled = true
      document.removeEventListener("visibilitychange", onHide)
      if (sharedHost && sharedHost.parentElement === mount) mount.removeChild(sharedHost)
    }
  }, [agent.id, agent.avatarType, agent.avatarRef, agent.avatarOptions, agent.gender, presence])

  if (orb) {
    return <CoownerOrb palette={agent.colorPalette} presence={(presence || "idle") as any} pulseKey={pulseKey || 0} />
  }
  return <div ref={hostRef} className="h-full w-full min-h-[180px]" />
}

export async function speakAvatarClip(blob: Blob, userGesture: boolean, readAloud: boolean) {
  if (!userGesture || !readAloud || !sharedAvatar) return false
  await sharedAvatar.speak(blob)
  return true
}

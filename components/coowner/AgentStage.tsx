"use client"

import { useEffect, useRef, useState } from "react"
import { avatarAssetsNeeded, avatarLookFor, shouldUseStillPortrait, storkFaceFor } from "@/lib/coowner/avatar"
import type { CoownerAgentView } from "./types"

type StorkHandle = {
  speak: (source: AudioBuffer | HTMLAudioElement | MediaStream) => Promise<void>
  stop: () => void
  destroy: () => void
}

const lives = new Set<StorkHandle>()
let speakingLive: StorkHandle | null = null

function deviceState() {
  if (typeof window === "undefined") return { reducedMotion: true, lowEnd: true, webgl: false }
  const reducedMotion = Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
  const lowEnd = (navigator.hardwareConcurrency || 8) <= 2
  let webgl = false
  try {
    const canvas = document.createElement("canvas")
    webgl = Boolean(canvas.getContext("webgl2"))
  } catch {
    webgl = false
  }
  return { reducedMotion, lowEnd, webgl }
}

function StillPortrait({ agent }: { agent: CoownerAgentView }) {
  const palette = agent.colorPalette || ["#0EA880", "#34D399", "#38BDF8"]
  if (agent.avatarUrl) {
    return <img src={agent.avatarUrl} alt="" className="h-full w-full object-cover" />
  }
  return (
    <div
      className="grid h-full w-full place-items-center text-5xl font-extrabold text-white"
      style={{ background: `linear-gradient(135deg, ${palette[2]}, ${palette[0]})` }}
    >
      {(agent.name || "?").slice(0, 1).toUpperCase()}
    </div>
  )
}

export default function AgentStage({
  agent,
  presence,
  speakTarget = true,
}: {
  agent: CoownerAgentView
  presence?: string
  pulseKey?: number
  speakTarget?: boolean
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const liveRef = useRef<StorkHandle | null>(null)
  const [still, setStill] = useState(true)
  const look = avatarLookFor({ avatarType: agent.avatarType, avatarUrl: agent.avatarUrl })

  useEffect(() => {
    const device = deviceState()
    const useStill =
      look === "photo" ||
      shouldUseStillPortrait({
        avatarType: look,
        webgl: device.webgl,
        reducedMotion: device.reducedMotion,
        lowEnd: device.lowEnd,
      }) ||
      !avatarAssetsNeeded(look)
    setStill(useStill)
    if (useStill || !canvasRef.current) return

    let cancelled = false
    const canvas = canvasRef.current
    const face = storkFaceFor({ avatarRef: agent.avatarRef, gender: agent.gender })

    void import("stork-live")
      .then(async (sdk) => {
        if (cancelled) return
        const siteKey = process.env.NEXT_PUBLIC_STORK_SITE_KEY || undefined
        const live = (await sdk.StorkLive.mount(canvas, {
          avatar: face,
          ...(siteKey ? { siteKey } : {}),
          idle: presence === "paused" ? "still" : "natural",
          assets: "/stork-live/assets/idle",
          motion: { local: "/stork-live/assets/motion" },
        })) as unknown as StorkHandle
        if (cancelled) {
          live.destroy()
          return
        }
        liveRef.current = live
        lives.add(live)
        if (speakTarget) speakingLive = live
        setStill(false)
      })
      .catch(() => {
        setStill(true)
      })

    return () => {
      cancelled = true
      const live = liveRef.current
      if (!live) return
      live.destroy()
      lives.delete(live)
      if (speakingLive === live) speakingLive = null
      liveRef.current = null
    }
  }, [agent.id, agent.avatarType, agent.avatarRef, agent.avatarUrl, agent.gender, look, presence, speakTarget])

  useEffect(() => {
    if (speakTarget && liveRef.current) speakingLive = liveRef.current
  }, [speakTarget])

  return (
    <div className="relative h-full w-full">
      {still ? <StillPortrait agent={agent} /> : null}
      <canvas ref={canvasRef} className={still ? "hidden" : "h-full w-full"} aria-hidden />
    </div>
  )
}

export async function speakAvatarClip(blob: Blob, userGesture: boolean, readAloud: boolean) {
  if (!userGesture || !readAloud) return false
  const started = Date.now()
  while (!speakingLive && lives.size === 0 && Date.now() - started < 8000) {
    await new Promise((resolve) => window.setTimeout(resolve, 50))
  }
  const live = speakingLive || Array.from(lives)[0]
  if (!live) return false
  const context = new AudioContext()
  const buffer = await context.decodeAudioData(await blob.arrayBuffer())
  await live.speak(buffer)
  await context.close().catch(() => undefined)
  return true
}

export function stopAvatarSpeech() {
  speakingLive?.stop()
  lives.forEach((live) => live.stop())
}

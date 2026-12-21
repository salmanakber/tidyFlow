"use client"

import { useEffect, useRef, useState } from "react"
import { Mic, MicOff, Phone, Volume2 } from "lucide-react"
import { coownerGet, coownerSend, streamConversation } from "@/lib/coowner/client"
import {
  listenForSpeech,
  releaseCallAudio,
  speakCloud,
  stopCloudSpeaking,
  stopVoiceCapture,
  voiceInputSupported,
} from "@/lib/coowner/cloud-voice"
import { localizedCallHello } from "@/lib/coowner/languages"
import AgentPortrait from "./AgentPortrait"
import LiveMinuteMeter, { type LiveMinuteView } from "./LiveMinuteMeter"
import type { CoownerAgentView } from "./types"

export default function CoownerCall({
  agent,
  onClose,
}: {
  agent: CoownerAgentView
  onClose: () => void
}) {
  const palette = agent.colorPalette
  const [status, setStatus] = useState("Connecting…")
  const [caption, setCaption] = useState("")
  const [heard, setHeard] = useState("")
  const [listening, setListening] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const [muted, setMuted] = useState(false)
  const [level, setLevel] = useState(0)
  const [seconds, setSeconds] = useState(0)
  const conversationId = useRef<number | null>(null)
  const sessionId = useRef<number | null>(null)
  const busy = useRef(false)
  const live = useRef(true)
  const mutedRef = useRef(false)
  const startedAt = useRef(Date.now())
  const [quota, setQuota] = useState<LiveMinuteView | null>(null)

  const clock = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`

  const startListening = async () => {
    if (!live.current || busy.current || mutedRef.current) return
    setListening(true)
    setSpeaking(false)
    setHeard("")
    setStatus("Listening")
    try {
      const said = await listenForSpeech({
        keepMicOpen: true,
        maxMs: 28000,
        waitForSpeechMs: 20000,
        silenceMs: 1500,
        agentId: agent.id,
        language: agent.language,
        onLevel: (next) => setLevel(next),
        onSpeechStart: () => setStatus("Hearing you…"),
      })
      if (!live.current || mutedRef.current) return
      setListening(false)
      setLevel(0)
      if (said) await handleUtterance(said)
      else if (live.current && !busy.current && !mutedRef.current) void startListening()
    } catch (err: any) {
      setListening(false)
      setLevel(0)
      if (!live.current) return
      setStatus(err.message || "I missed that. Keep talking.")
      if (live.current && !busy.current && !mutedRef.current) {
        window.setTimeout(() => void startListening(), 500)
      }
    }
  }

  const handleUtterance = async (text: string) => {
    const message = text.trim()
    if (!message || busy.current || !conversationId.current || !live.current) return
    busy.current = true
    setListening(false)
    stopVoiceCapture()
    setHeard(message)
    setCaption(message)
    setStatus(`${agent.name} is thinking`)
    let reply = ""
    try {
      await streamConversation(
        conversationId.current,
        message,
        (evt) => {
          if (evt.type === "token" && typeof evt.text === "string") reply += evt.text
          if (evt.type === "message_done" && typeof evt.text === "string") reply = String(evt.text)
          if (evt.type === "approval_required") {
            reply = reply || "I need your approval before I continue. Open the chat to approve or decline."
          }
          if (evt.type === "error") reply = String(evt.message || "Something went wrong")
        },
        undefined,
        "voice"
      )
    } catch (err: any) {
      reply = err.message || "I could not answer that."
    }
    if (!live.current) return
    setCaption(reply || "I am here.")
    setStatus(`${agent.name} is speaking`)
    setSpeaking(true)
    await speakCloud(reply || "I am here.", { agentId: agent.id, gender: agent.gender, language: agent.language })
    setSpeaking(false)
    busy.current = false
    if (live.current && !mutedRef.current) void startListening()
  }

  useEffect(() => {
    live.current = true
    mutedRef.current = muted
  }, [muted])

  useEffect(() => {
    const tick = window.setInterval(() => setSeconds(Math.floor((Date.now() - startedAt.current) / 1000)), 1000)
    return () => window.clearInterval(tick)
  }, [])

  useEffect(() => {
    const beat = window.setInterval(() => {
      if (!sessionId.current || !live.current) return
      void coownerSend<{ quota: LiveMinuteView }>(`/api/coowner/live-sessions/${sessionId.current}`, "POST", { action: "heartbeat" })
        .then((next) => {
          setQuota(next.quota)
          if (next.quota.exceeded) {
            live.current = false
            stopVoiceCapture()
            stopCloudSpeaking()
            setStatus("Live minutes used up")
            setCaption("This month’s live minutes are used up. Buy extra minutes to keep calling.")
          }
        })
        .catch(() => null)
    }, 15000)
    return () => window.clearInterval(beat)
  }, [])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (!voiceInputSupported()) {
        setStatus("Voice needs a microphone in this browser.")
        return
      }
      try {
        const started = await coownerSend<{ session: { id: number }; quota: LiveMinuteView }>("/api/coowner/live-sessions", "POST", { kind: "call", refId: agent.id })
        if (cancelled) return
        sessionId.current = started.session.id
        setQuota(started.quota)
        const conversations = await coownerGet<any[]>(`/api/coowner/conversations?agentId=${agent.id}`)
        const current = conversations[0] || (await coownerSend<any>("/api/coowner/conversations", "POST", { agentId: agent.id }))
        if (cancelled) return
        conversationId.current = current.id
        const hello = localizedCallHello(agent.language, agent.name)
        setCaption(hello)
        setStatus(`${agent.name} is speaking`)
        setSpeaking(true)
        await speakCloud(hello, { agentId: agent.id, gender: agent.gender, language: agent.language })
        setSpeaking(false)
        if (!cancelled) void startListening()
      } catch (err: any) {
        if (!cancelled) setStatus(err.message || "Could not start the call")
      }
    })()
    return () => {
      cancelled = true
      live.current = false
      releaseCallAudio()
      stopCloudSpeaking()
      if (sessionId.current) {
        void coownerSend(`/api/coowner/live-sessions/${sessionId.current}`, "POST", { action: "end" }).catch(() => null)
        sessionId.current = null
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agent.id])

  return (
    <div className="tfw-callscreen" role="dialog" aria-label={`Call ${agent.name}`}>
      <p className="tfw-calltag">LIVE CALL</p>
      <div className="tfw-orbw">
        <AgentPortrait name={agent.name} avatarUrl={agent.avatarUrl} palette={agent.colorPalette} className="rounded-[28px] text-6xl" />
      </div>
      <div className="tfw-name">{agent.name}</div>
      <p className="tfw-callclock">{clock} · {status}</p>
      <LiveMinuteMeter quota={quota} compact />
      <div className="tfw-callmeter" aria-hidden>
        <i style={{ width: `${Math.min(100, Math.round(level * 420))}%` }} />
      </div>
      {heard ? <p className="tfw-callheard">You: {heard}</p> : null}
      <p className="tfw-callcap">{caption || "The line is open. Speak when you are ready."}</p>
      <div className="tfw-callctl">
        <button
          type="button"
          aria-label={muted ? "Unmute microphone" : "Mute microphone"}
          className={muted ? "muted" : listening ? "live" : ""}
          onClick={() => {
            const next = !muted
            setMuted(next)
            mutedRef.current = next
            if (next) {
              stopVoiceCapture()
              setListening(false)
              setLevel(0)
              setStatus("Microphone muted")
            } else {
              void startListening()
            }
          }}
        >
          {muted ? <MicOff size={18} /> : <Mic size={18} />}
        </button>
        <button type="button" aria-label="Replay last reply" onClick={() => void speakCloud(caption, { agentId: agent.id, gender: agent.gender, language: agent.language })}>
          <Volume2 size={18} />
        </button>
        <button type="button" className="end" aria-label="End call" onClick={onClose}>
          <Phone size={18} style={{ transform: "rotate(135deg)" }} />
        </button>
      </div>
    </div>
  )
}

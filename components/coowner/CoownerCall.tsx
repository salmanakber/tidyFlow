"use client"

import { useEffect, useRef, useState } from "react"
import { Mic, MicOff, Phone, Volume2 } from "lucide-react"
import { coownerGet, coownerSend, streamConversation } from "@/lib/coowner/client"
import {
  getMeetingMicStream,
  listenForSpeech,
  releaseCallAudio,
  speakCloud,
  stopCloudSpeaking,
  stopVoiceCapture,
  voiceInputSupported,
} from "@/lib/coowner/cloud-voice"
import { MeetingLiveController } from "@/lib/coowner/meeting-live"
import { DEFAULT_VOICE_START_TIMEOUT_MS, voiceStartTimeoutMs } from "@/lib/coowner/voice-timeout"
import { localizedCallHello } from "@/lib/coowner/languages"
import AgentPortrait from "./AgentPortrait"
import type { CoownerAgentView } from "./types"
import type { LiveMinuteView } from "./LiveMinuteMeter"
import { tx, useTx } from "@/i18n/useTx"

export default function CoownerCall({
  agent,
  onClose,
}: {
  agent: CoownerAgentView
  onClose: () => void
}) {
  const tx = useTx()
  const palette = agent.colorPalette
  const [status, setStatus] = useState("Connecting…")
  const [caption, setCaption] = useState("")
  const [heard, setHeard] = useState("")
  const [listening, setListening] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const [muted, setMuted] = useState(false)
  const [level, setLevel] = useState(0)
  const [seconds, setSeconds] = useState(0)
  const conversationId = useRef<number | null>(null); const sessionId = useRef<number | null>(null); const busy = useRef(false); const live = useRef(true); const mutedRef = useRef(false); const speakingRef = useRef(false); const startedAt = useRef(Date.now()); const liveVoice = useRef<MeetingLiveController | null>(null); const streamAbort = useRef<AbortController | null>(null)
  const voiceTimeoutMs = useRef(DEFAULT_VOICE_START_TIMEOUT_MS)
  const ended = useRef(false)

  const clock = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`

  const stopCallAudio = () => {
    streamAbort.current?.abort()
    streamAbort.current = null
    liveVoice.current?.skipTurn()
    liveVoice.current?.stopPlayback()
    liveVoice.current?.close()
    liveVoice.current = null
    stopVoiceCapture()
    stopCloudSpeaking()
    releaseCallAudio()
    speakingRef.current = false
  }

  const hangup = (notifyParent = true) => {
    if (ended.current) {
      if (notifyParent) onClose()
      return
    }
    ended.current = true
    live.current = false
    busy.current = false
    stopCallAudio()
    if (sessionId.current) {
      void coownerSend(`/api/coowner/live-sessions/${sessionId.current}`, "POST", { action: "end" }).catch(() => null)
      sessionId.current = null
    }
    if (notifyParent) onClose()
  }

  const speakReply = async (text: string) => {
    const spoken = text.trim() || tx("I am here.")
    if (!live.current) return false
    speakingRef.current = true
    setSpeaking(true)
    if (liveVoice.current) {
      const played = await liveVoice.current.speak(spoken, { timeoutMs: voiceTimeoutMs.current })
      if (!live.current) return false
      if (played) {
        speakingRef.current = false
        setSpeaking(false)
        return true
      }
    }
    if (!live.current) return false
    await speakCloud(spoken, {
      agentId: agent.id,
      gender: agent.gender,
      language: agent.language,
      startTimeoutMs: voiceTimeoutMs.current,
      onCaption: (visible) => {
        if (live.current) setCaption(visible)
      },
    })
    speakingRef.current = false
    if (live.current) setSpeaking(false)
    return live.current
  }

  const startListening = async () => {
    if (!live.current || busy.current || mutedRef.current) return
    setListening(true)
    setSpeaking(false)
    speakingRef.current = false
    setHeard("")
            setStatus(tx("Listening"))
    if (liveVoice.current) return
    try {
      const said = await listenForSpeech({
        keepMicOpen: true,
        maxMs: 28000,
        waitForSpeechMs: 20000,
        silenceMs: 1500,
        agentId: agent.id,
        language: agent.language,
        onLevel: (next) => setLevel(next),
        onSpeechStart: () => setStatus(tx("Hearing you…")),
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
      setStatus(err.message || tx("I missed that. Keep talking."))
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
    setStatus(tx("{{name}} is thinking", { name: agent.name }))
    let reply = ""
    const abort = new AbortController()
    streamAbort.current = abort
    try {
      await streamConversation(
        conversationId.current,
        message,
        (evt) => {
          if (!live.current) return
          if (evt.type === "token" && typeof evt.text === "string") {
            reply += evt.text
            setCaption(reply)
          }
          if (evt.type === "message_done" && typeof evt.text === "string") reply = String(evt.text)
          if (evt.type === "approval_required") {
            reply = reply || tx("I need your approval before I continue. Open the chat to approve or decline.")
          }
          if (evt.type === "error") reply = String(evt.message || tx("Something went wrong"))
        },
        abort.signal,
        "voice"
      )
    } catch (err: any) {
      if (err?.name === "AbortError" || !live.current) {
        busy.current = false
        return
      }
      reply = err.message || tx("I could not answer that.")
    }
    if (!live.current) {
      busy.current = false
      return
    }
    setCaption(reply || tx("I am here."))
    setStatus(tx("{{name}} is speaking", { name: agent.name }))
    await speakReply(reply || tx("I am here."))
    busy.current = false
    if (live.current && !mutedRef.current) void startListening()
  }

  const startLiveVoice = async () => {
    try {
      voiceTimeoutMs.current = voiceStartTimeoutMs(process.env.NEXT_PUBLIC_COOWNER_VOICE_START_TIMEOUT_MS)
      const stream = await getMeetingMicStream()
      if (!live.current) {
        stream.getTracks().forEach((track) => track.stop())
        return false
      }
      const controller = new MeetingLiveController({
        onReady: () => {
          if (!live.current) return
          setListening(true)
          setStatus(tx("Listening"))
        },
        onFailed: (reason) => {
          console.error("[AI Workforce] Live call failed", reason)
          liveVoice.current?.close()
          liveVoice.current = null
          if (live.current && !mutedRef.current) void startListening()
        },
        onDisconnected: () => {
          liveVoice.current = null
          if (live.current && !mutedRef.current && !busy.current) void startListening()
        },
        onSpeechStart: () => {
          if (!live.current) return
          if (speakingRef.current || busy.current) {
            liveVoice.current?.skipTurn()
            liveVoice.current?.stopPlayback()
            stopCloudSpeaking()
            speakingRef.current = false
            setSpeaking(false)
          }
          setHeard("")
          setStatus(tx("Hearing you…"))
          setListening(true)
        },
        onInterrupted: () => {
          if (!live.current) return
          liveVoice.current?.stopPlayback()
          stopCloudSpeaking()
          speakingRef.current = false
          setSpeaking(false)
        },
        onCaptionProgress: (visible) => {
          if (live.current) setCaption(visible)
        },
        onLevel: (next) => setLevel(next),
        onTranscript: (spoken, final) => {
          if (!live.current) return
          setHeard(spoken)
          setCaption(spoken)
          if (!final || busy.current || mutedRef.current || speakingRef.current) return
          void handleUtterance(spoken)
        },
      })
      liveVoice.current = controller
      await controller.start({
        stream,
        kind: "call",
        sessionId: sessionId.current,
        agentId: agent.id,
        gender: agent.gender,
        vocabulary: [agent.name],
        voiceHint: `Speak as ${agent.name}.`,
        startTimeoutMs: voiceTimeoutMs.current,
      })
      if (!live.current) {
        controller.close()
        if (liveVoice.current === controller) liveVoice.current = null
        return false
      }
      return true
    } catch (err) {
      console.error("[AI Workforce] Live call start failed", err)
      liveVoice.current?.close()
      liveVoice.current = null
      return false
    }
  }

  useEffect(() => {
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
          if (!live.current) return
          if (next.quota.exceeded) {
            hangup(false)
            setStatus(tx("Live minutes used up"))
            setCaption(tx("This month’s live minutes are used up. Buy extra minutes to keep calling."))
            onClose()
          }
        })
        .catch(() => null)
    }, 15000)
    return () => window.clearInterval(beat)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    let cancelled = false
    live.current = true
    ended.current = false
    ;(async () => {
      if (!voiceInputSupported()) {
        setStatus(tx("Voice needs a microphone in this browser."))
        return
      }
      try {
        const started = await coownerSend<{ session: { id: number }; quota: LiveMinuteView }>("/api/coowner/live-sessions", "POST", { kind: "call", refId: agent.id })
        if (cancelled || !live.current) {
          void coownerSend(`/api/coowner/live-sessions/${started.session.id}`, "POST", { action: "end" }).catch(() => null)
          return
        }
        sessionId.current = started.session.id
        const conversations = await coownerGet<any[]>(`/api/coowner/conversations?agentId=${agent.id}`)
        const current = conversations[0] || (await coownerSend<any>("/api/coowner/conversations", "POST", { agentId: agent.id }))
        if (cancelled || !live.current) return
        conversationId.current = current.id
        const liveReady = await startLiveVoice()
        if (cancelled || !live.current) {
          liveVoice.current?.close()
          liveVoice.current = null
          return
        }
        const hello = localizedCallHello(agent.language, agent.name)
        setCaption(hello)
        setStatus(tx("{{name}} is speaking", { name: agent.name }))
        busy.current = true
        await speakReply(hello)
        busy.current = false
        if (!cancelled && live.current) {
          if (liveReady) {
            setListening(true)
            setStatus(tx("Listening"))
          } else {
            void startListening()
          }
        }
      } catch (err: any) {
        if (!cancelled && live.current) setStatus(err.message || tx("Could not start the call"))
      }
    })()
    return () => {
      cancelled = true
      hangup(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agent.id])

  return (
    <div className="tfw-callscreen" role="dialog" aria-label={`Call ${agent.name}`}>
      <p className="tfw-calltag">{tx("LIVE CALL")}</p>
      <div className="tfw-orbw">
        <AgentPortrait name={agent.name} avatarUrl={agent.avatarUrl} palette={agent.colorPalette} className="rounded-[28px] text-6xl" />
      </div>
      <div className="tfw-name">{agent.name}</div>
      <p className="tfw-callclock">{clock} · {tx(status)}</p>
      <div className="tfw-callmeter" aria-hidden>
        <i style={{ width: `${Math.min(100, Math.round(level * 420))}%` }} />
      </div>
      {heard ? <p className="tfw-callheard">{tx("You")}: {heard}</p> : null}
      <p className="tfw-callcap">{caption || tx("The line is open. Speak when you are ready.")}</p>
      <div className="tfw-callctl">
        <button
          type="button"
          aria-label={muted ? tx("Unmute microphone") : tx("Mute microphone")}
          className={muted ? "muted" : listening ? "live" : ""}
          onClick={() => {
            if (!live.current) return
            const next = !muted
            setMuted(next)
            mutedRef.current = next
            liveVoice.current?.setMuted(next)
            if (next) {
              stopVoiceCapture()
              setListening(false)
              setLevel(0)
              setStatus(tx("Microphone muted"))
            } else if (liveVoice.current) {
              setListening(true)
              setStatus(tx("Listening"))
            } else {
              void startListening()
            }
          }}
        >
          {muted ? <MicOff size={18} /> : <Mic size={18} />}
        </button>
        <button type="button" aria-label={tx("Replay last reply")} onClick={() => { if (live.current) void speakReply(caption) }}>
          <Volume2 size={18} />
        </button>
        <button type="button" className="end" aria-label={tx("End call")} onClick={() => hangup(true)}>
          <Phone size={18} style={{ transform: "rotate(135deg)" }} />
        </button>
      </div>
    </div>
  )
}

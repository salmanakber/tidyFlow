"use client"

import { useEffect, useRef, useState } from "react"
import { Mic, MicOff, Phone, Volume2 } from "lucide-react"
import { coownerGet, coownerSend, streamConversation } from "@/lib/coowner/client"
import {
  getMeetingMicStream,
  listenForSpeech,
  releaseCallAudio,
  prefetchSpeakLead,
  speakCloud,
  stopCloudSpeaking,
  stopVoiceCapture,
  voiceInputSupported,
} from "@/lib/coowner/cloud-voice"
import { collapseRepeatedSpeech } from "@/lib/coowner/agent-switch"
import { MeetingLiveController } from "@/lib/coowner/meeting-live"
import { voiceStartTimeoutMs } from "@/lib/coowner/voice-timeout"
import { localizedCallHello } from "@/lib/coowner/languages"
import { setActiveVoiceChannel, VoiceChannel } from "@/lib/coowner/voice-channel"
import { voiceDiag } from "@/lib/coowner/voice-diag"
import AgentPortrait from "./AgentPortrait"
import type { CoownerAgentView } from "./types"
import type { LiveMinuteView } from "./LiveMinuteMeter"
import { useTx } from "@/i18n/useTx"

type Phase = "connecting" | "listening" | "hearing" | "thinking" | "speaking" | "muted" | "failed"
type CallActions = {
  mute: () => void
  replay: () => void
  send: (message: string, targetAgentId?: number) => void
  hangup: () => void
}

function endSession(id: number) {
  void coownerSend(`/api/coowner/live-sessions/${id}`, "POST", { action: "end" }).catch(() => null)
}

export default function CoownerCall({
  agent,
  agents,
  onClose,
  onAgentChange,
}: {
  agent: CoownerAgentView
  agents?: CoownerAgentView[]
  onClose: () => void
  onAgentChange?: (agentId: number) => void
}) {
  const tx = useTx()
  const [activeAgent, setActiveAgent] = useState(agent)
  const [phase, setPhase] = useState<Phase>("connecting")
  const [notice, setNotice] = useState("")
  const [caption, setCaption] = useState("")
  const [heard, setHeard] = useState("")
  const [muted, setMuted] = useState(false)
  const [level, setLevel] = useState(0)
  const [fallbackVoice, setFallbackVoice] = useState("")
  const [seconds, setSeconds] = useState(0)
  const [offerId, setOfferId] = useState(0)
  const [previous, setPrevious] = useState<CoownerAgentView | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const captionBox = useRef<HTMLParagraphElement>(null)
  const actions = useRef<CallActions | null>(null)
  const latest = useRef({ agent, agents, onClose, onAgentChange, tx })
  useEffect(() => {
    latest.current = { agent, agents, onClose, onAgentChange, tx }
  })
  useEffect(() => {
    const node = captionBox.current
    if (node) node.scrollTop = node.scrollHeight
  }, [caption, notice])

  useEffect(() => {
    const modal = dialog.current
    modal?.showModal?.()
    const { agent, tx } = latest.current
    const timeoutMs = voiceStartTimeoutMs(process.env.NEXT_PUBLIC_COOWNER_VOICE_START_TIMEOUT_MS)
    const startedAt = Date.now()
    let current = agent
    let sessionId = 0
    let conversationId = 0
    let ended = false
    let held = true // Hold immediately, including while connecting and greeting.
    let userMuted = false
    let lastReply = ""
    let voice: MeetingLiveController | null = null
    let channel: VoiceChannel | null = null
    let streamingSpeak = false
    let pendingSpeak = ""
    let warming: Promise<void> | undefined
    let request: AbortController | null = null
    let capture = 0
    let recording = false
    let retry = 0
    let changeTimer = 0
    const canListen = () => !ended && !held && !userMuted

    function pauseMic() {
      ++capture
      recording = false
      window.clearTimeout(retry)
        voiceDiag("call_mic_paused", { reason: "agent floor or user mute" })
        voice?.setMuted(true)
      stopVoiceCapture(true)
      setLevel(0)
    }

    async function listen() {
      if (!canListen() || recording) return
      setLevel(0)
      setPhase("listening")
      voiceDiag("call_mic_resumed", { path: channel?.connected ? "deepgram_channel" : "fallback_listen" })
      // A discarded recording can finish transcribing after unmute or handoff.
      const id = ++capture
      const valid = () => id === capture && canListen()
      recording = true
      try {
        const text = await listenForSpeech({
          keepMicOpen: true,
          agentId: current.id,
          language: current.language,
          onLevel: value => { if (valid()) setLevel(value) },
          onSpeechStart: () => { if (valid()) setPhase("hearing") },
        })
        if (!valid()) return
        recording = false
        if (text.trim()) {
          const roster = (latest.current.agents || [current]).map((item) => ({ id: item.id, name: item.name, role: item.role, status: item.status }))
          const named = roster.find((item) => new RegExp(`(?<![\\p{L}\\p{N}_])${item.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_])`, "iu").test(text) && roster.filter((row) => new RegExp(`(?<![\\p{L}\\p{N}_])${row.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_])`, "iu").test(text)).length === 1)
          void send(text, named?.id)
        }
        else retry = window.setTimeout(listen, 100)
      } catch (error) {
        if (!valid()) return
        recording = false
        setLevel(0)
        if (error instanceof Error && /notallowed|permission|denied/i.test(`${error.name} ${error.message}`)) {
          userMuted = true
          setMuted(true)
          setPhase("muted")
          setNotice(tx("Could not start the microphone."))
          return
        }
        setNotice(tx("I missed that. Keep talking."))
        retry = window.setTimeout(listen, 1000)
      }
    }

    function closeVoice() {
      const old = voice
      voice = null
      old?.close()
    }

    async function startVoice(speaker: CoownerAgentView) {
      closeVoice()
      const ownsVoice = () => !ended && voice === controller
      const disconnected = () => {
        if (!ownsVoice()) return
        closeVoice()
        void listen()
      }
      const controller = new MeetingLiveController({
        onReady: () => {}, // Only the turn's finally block reopens the mic.
        onInterrupted: () => {},
        onDisconnected: disconnected,
        onFailed: disconnected,
        onRateLimit: disconnected,
        onSpeechStart: () => {
          if (ownsVoice() && canListen()) setPhase("hearing")
        },
        onLevel: value => { if (ownsVoice() && held) setLevel(value) },
        onTranscript: (text, final) => {
          if (!ownsVoice() || !canListen()) return
          setHeard(text)
          if (final) {
            const roster = (latest.current.agents || [current]).map((item) => ({ id: item.id, name: item.name, role: item.role, status: item.status }))
            const named = roster.filter((item) => new RegExp(`(?<![\\p{L}\\p{N}_])${item.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_])`, "iu").test(text))
            void send(text, named.length === 1 ? named[0].id : undefined)
          }
        },
      })
      voice = controller
      controller.setMuted(true)
      try {
        const stream = await getMeetingMicStream()
        if (!ownsVoice()) {
          if (ended) stream.getTracks().forEach(track => track.stop())
          return
        }
        await controller.start({
          stream, kind: "call", sessionId, agentId: speaker.id, gender: speaker.gender,
          vocabulary: (latest.current.agents || [speaker]).filter(item => item.status === "active").map(item => item.name),
          voiceHint: `Speak as ${speaker.name}.`,
          startTimeoutMs: timeoutMs,
        })
      } catch {
        disconnected()
      }
    }

    function switchSpeaker(id: number, name?: unknown, roleLabel?: unknown) {
      if (!id || id === current.id) return
      const next = latest.current.agents?.find(item => item.id === id)
      setPrevious(current)
      window.clearTimeout(changeTimer)
      changeTimer = window.setTimeout(() => setPrevious(null), 5000)
      current = next || {
        ...agent, id, name: String(name || tx("Agent")), roleLabel: String(roleLabel || ""),
        avatarUrl: null, gender: undefined, language: undefined,
      }
      setActiveAgent(current)
      lastReply = ""
      warming = Promise.resolve()
      latest.current.onAgentChange?.(id)
    }

    async function play(text: string) {
      lastReply = text
      setCaption(text)
      setPhase("speaking")
      if (streamingSpeak && channel?.connected) {
        if (!channel.streamedText) channel.pushText(pendingSpeak || text)
        pendingSpeak = ""
        const finished = await channel.finishSpeak()
        streamingSpeak = false
        if (finished || ended) return
      }
      const spoken = await speakCloud(text, {
        agentId: current.id, gender: current.gender, language: current.language, startTimeoutMs: timeoutMs,
        onCaption: (visible) => { if (!ended) setCaption(visible) },
      }).catch(() => false)
      if (spoken || ended) return
      if (!ended) setNotice(tx("Voice unavailable"))
    }

    // Greeting, owner turns and replay all acquire the same exclusive mic hold.
    async function withFloor(turn: () => Promise<void>) {
      if (ended || held) return
      held = true
      pauseMic()
      setNotice("")
      try {
        await turn()
      } catch (error) {
        if (!ended) setNotice(error instanceof Error ? error.message : tx("I could not answer that."))
      } finally {
        await warming
        if (!ended) {
          held = false
          setLevel(0)
          if (userMuted) setPhase("muted")
          else void listen()
        }
      }
    }

    async function send(text: string, targetAgentId?: number) {
      const message = text.trim()
      if (!message || !conversationId) return
      await withFloor(async () => {
        setOfferId(0)
        setHeard(message)
        setCaption("")
        setPhase("thinking")
        let reply = ""
        let failure = ""
        const abort = new AbortController()
        request = abort
        channel?.markUserStopped(`call:${conversationId}:${Date.now()}`)
        pendingSpeak = ""
        if (channel?.connected) {
          streamingSpeak = await channel.beginSpeak({ agentId: current.id, gender: current.gender, language: current.language })
          if (!streamingSpeak) voiceDiag("call_begin_speak_failed", { connected: Boolean(channel.connected) })
          else if (pendingSpeak) {
            channel.pushText(pendingSpeak)
            pendingSpeak = ""
          }
        }
        const stopBarge = channel?.connected ? startCallBargeIn(() => {
          abort.abort()
          channel?.interrupt()
          streamingSpeak = false
        }) : () => undefined
        try {
          await streamConversation(conversationId, message, evt => {
            if (ended || request !== abort || abort.signal.aborted) return
            if (evt.type === "agent_switched") {
              switchSpeaker(Number(evt.agentId), evt.name, evt.roleLabel)
              channel?.setVoice({ agentId: Number(evt.agentId) })
            } else if (evt.type === "token" && typeof evt.text === "string") {
              reply += evt.text
              setCaption(reply)
              if (streamingSpeak) channel?.pushText(evt.text)
              else if (channel?.connected) pendingSpeak += evt.text
              else prefetchSpeakLead(reply, { agentId: current.id, gender: current.gender, language: current.language })
            } else if (evt.type === "message_done") {
              switchSpeaker(Number(evt.speaker_agent_id || evt.switched_agent_id))
              setOfferId(Number(evt.switch_offer_agent_id || 0))
              if (typeof evt.text === "string") reply = evt.text
            } else if (evt.type === "approval_required") {
              reply ||= tx("I need your approval before I continue. Open the chat to approve or decline.")
            } else if (evt.type === "error") {
              failure = String(evt.message || tx("I could not answer that."))
            }
          }, abort.signal, "voice", undefined, { surface: "call", targetAgentId })
        } finally {
          request = null
          stopBarge()
        }
        if (ended) return
        if (failure) throw new Error(failure)
        const spoken = collapseRepeatedSpeech(reply) || tx("I am here.")
        setCaption(spoken)
        if (!streamingSpeak) prefetchSpeakLead(spoken, { agentId: current.id, gender: current.gender, language: current.language })
        await warming
        if (!ended) await play(spoken)
      })
    }

    function startCallBargeIn(onBargeIn: () => void) {
      let stopped = false
      let processor: ScriptProcessorNode | null = null
      let source: MediaStreamAudioSourceNode | null = null
      void getMeetingMicStream().then((stream) => {
        if (stopped || ended || userMuted) return
        const audioContext = new AudioContext()
        source = audioContext.createMediaStreamSource(stream)
        processor = audioContext.createScriptProcessor(512, 1, 1)
        let voiced = 0
        processor.onaudioprocess = (event) => {
          if (stopped) return
          const input = event.inputBuffer.getChannelData(0)
          const ratio = audioContext.sampleRate / 16000
          const length = Math.max(1, Math.round(input.length / ratio))
          const pcm = new Int16Array(length)
          let sum = 0
          for (let i = 0; i < length; i += 1) {
            const sample = Math.max(-1, Math.min(1, input[Math.min(input.length - 1, Math.floor(i * ratio))] || 0))
            pcm[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff
            sum += sample * sample
          }
          channel?.sendPcm(pcm.buffer)
          const rms = Math.sqrt(sum / length)
          if (rms >= 0.045) voiced += 32
          else voiced = Math.max(0, voiced - 16)
          if (voiced >= 180) {
            stopped = true
            onBargeIn()
          }
        }
        source.connect(processor)
        processor.connect(audioContext.destination)
      }).catch(() => undefined)
      return () => {
        stopped = true
        try { source?.disconnect() } catch { /* ignore */ }
        try { processor?.disconnect() } catch { /* ignore */ }
      }
    }

    const tick = window.setInterval(() => setSeconds(Math.floor((Date.now() - startedAt) / 1000)), 1000)
    const beat = window.setInterval(() => {
      if (!sessionId || ended) return
      void coownerSend<{ quota: LiveMinuteView }>(`/api/coowner/live-sessions/${sessionId}`, "POST", { action: "heartbeat" })
        .then(({ quota }) => { if (!ended && quota.exceeded) hangup() })
        .catch(() => null)
    }, 15000)

    function stop() {
      if (ended) return
      ended = true
      window.clearInterval(tick)
      window.clearInterval(beat)
      window.clearTimeout(retry)
      window.clearTimeout(changeTimer)
      request?.abort()
      closeVoice()
      channel?.close()
      channel = null
      setActiveVoiceChannel(null)
      stopCloudSpeaking()
      releaseCallAudio()
      if (sessionId) endSession(sessionId)
    }

    function hangup() {
      if (!actions.current) return
      actions.current = null
      stop()
      latest.current.onClose()
    }

    actions.current = {
      hangup, send,
      replay: () => { if (lastReply) void withFloor(() => play(lastReply)) },
      mute: () => {
        if (ended) return
        userMuted = !userMuted
        setMuted(userMuted)
        if (held) return
        if (userMuted) {
          pauseMic()
          setPhase("muted")
        } else {
          setNotice("")
          void listen()
        }
      },
    }

    async function connect() {
      if (ended) return
      try {
        if (!voiceInputSupported()) throw new Error(tx("Voice needs a microphone in this browser."))
        const started = await coownerSend<{ session: { id: number } }>("/api/coowner/live-sessions", "POST", { kind: "call", refId: agent.id })
        if (ended) return endSession(started.session.id)
        sessionId = started.session.id
        const conversations = await coownerGet<{ id: number }[]>(`/api/coowner/conversations?agentId=${agent.id}`)
        if (ended) return
        const conversation = conversations[0] || await coownerSend<{ id: number }>("/api/coowner/conversations", "POST", { agentId: agent.id })
        if (ended) return
        conversationId = conversation.id
        channel = new VoiceChannel({
          onSpeechStart: () => { if (!ended && held) { request?.abort(); channel?.interrupt(); streamingSpeak = false } },
        })
        const channelReady = await channel.start({ agentId: agent.id, gender: agent.gender, language: agent.language })
        if (channelReady) {
          setActiveVoiceChannel(channel)
          setFallbackVoice("")
        } else {
          const reason = channel.lastStartFailure || "Deepgram voice channel did not start"
          setFallbackVoice(reason)
          voiceDiag("fallback_voice", { surface: "call", reason })
          channel.close()
          channel = null
        }
        if (ended) return
        held = false
        await withFloor(() => play(localizedCallHello(agent.language, agent.name)))
      } catch (error) {
        if (ended) return
        stop()
        setPhase("failed")
        setNotice(error instanceof Error ? error.message : tx("Could not start the call"))
      }
    }
    // Strict Mode may clean up this effect before the first microtask.
    void Promise.resolve().then(connect)
    return () => {
      actions.current = null
      stop()
      modal?.close?.()
    }
  }, [])

  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
  const status = {
    connecting: "Connecting…",
    listening: "Listening",
    hearing: "Listening…",
    thinking: "Thinking…",
    speaking: "Speaking",
    muted: "Microphone muted",
    failed: "Could not start the call",
  }[phase]
  const busy = phase === "connecting" || phase === "thinking" || phase === "speaking"
  const switchOffer = (agents || []).find((row) => row.id === offerId) || null

  return (
    <div className="tfw-callscreen" role="dialog" aria-label={`Call ${activeAgent.name}`}>
      <p className="tfw-calltag">{tx("LIVE CALL")}</p>
      {fallbackVoice ? <p className="tfw-calltag" role="status">Fallback voice: {fallbackVoice}</p> : null}
      {previous ? <p className="tfw-callswitch-note">{tx("Switching to {{name}}", { name: activeAgent.name })}</p> : null}
      <div className={`tfw-orbw ${phase}`}>
        <AgentPortrait name={activeAgent.name} avatarUrl={activeAgent.avatarUrl} palette={activeAgent.colorPalette} className="rounded-[28px] text-6xl" />
      </div>
      <div className="tfw-name">{activeAgent.name}</div>
      <p className="tfw-callrole">{tx(activeAgent.roleLabel)}</p>
      <p className="tfw-callclock">{clock}</p>
      <p className={`tfw-callstatus ${phase}`}>{tx(status)}</p>
      <div className="tfw-callmeter" aria-hidden>
        <i style={{ width: `${Math.min(100, Math.round(level * 420))}%` }} />
      </div>
      {heard ? <p className="tfw-callheard">{tx("You")}: {heard}</p> : null}
      <p className="tfw-callcap" role="status" ref={captionBox}>
        {caption ? <><strong>{activeAgent.name}:</strong> {caption}</> : notice || tx("The line is open. Speak when you are ready.")}
      </p>
      {phase === "thinking" ? (
        <div className="tfw-thinking" role="status"><i /><i /><i /><span>{tx("{{name}} is thinking…", { name: activeAgent.name })}</span></div>
      ) : null}
      {switchOffer ? (
        <div className="tfw-callswitch">
          <button type="button" disabled={busy} onClick={() => actions.current?.send(`Yes, switch me to ${switchOffer.name}`, switchOffer.id)}>
            {tx("Switch to {{name}}", { name: switchOffer.name })}
          </button>
          <button type="button" disabled={busy} onClick={() => actions.current?.send("No, stay with you")}>
            {tx("Stay")}
          </button>
        </div>
      ) : null}
      {(agents || []).filter((row) => row.status === "active" && row.id !== activeAgent.id).length ? (
        <div className="tfw-callpick" aria-label={tx("Switch agent")}>
          {(agents || []).filter((row) => row.status === "active" && row.id !== activeAgent.id).map((row) => (
            <button key={row.id} type="button" disabled={busy || phase === "failed"} onClick={() => actions.current?.send(`Switch me to ${row.name}`, row.id)}>
              <AgentPortrait name={row.name} avatarUrl={row.avatarUrl} palette={row.colorPalette} />
              <span>{row.name}</span>
            </button>
          ))}
        </div>
      ) : null}
      <div className="tfw-callctl">
        <button
          type="button"
          aria-label={muted ? tx("Unmute microphone") : tx("Mute microphone")}
          className={muted ? "muted" : phase === "listening" || phase === "hearing" ? "live" : ""}
          onClick={() => actions.current?.mute()}
        >
          {muted ? <MicOff size={18} /> : <Mic size={18} />}
        </button>
        <button type="button" aria-label={tx("Replay last reply")} onClick={() => actions.current?.replay()}>
          <Volume2 size={18} />
        </button>
        <button type="button" className="end" aria-label={tx("End call")} onClick={() => actions.current?.hangup()}>
          <Phone size={18} style={{ transform: "rotate(135deg)" }} />
        </button>
      </div>
    </div>
  )
}

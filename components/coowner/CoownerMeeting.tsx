"use client"

import { useEffect, useRef, useState } from "react"
import { Mic, MicOff, Phone, Send } from "lucide-react"
import { coownerGet, coownerSend, streamMeeting } from "@/lib/coowner/client"
import {
  listenForSpeech,
  releaseCallAudio,
  speakCloud,
  stopCloudSpeaking,
  stopVoiceCapture,
  voiceInputSupported,
} from "@/lib/coowner/cloud-voice"
import AgentAvatar from "./AgentAvatar"
import type { CoownerAgentView } from "./types"

type MeetingMessage = {
  id: string
  speakerKind: string
  content: string
  agent?: { id: number; name: string; role: string; avatarUrl?: string | null; colorPalette?: unknown } | null
}

type MeetingSettings = {
  meetingEnabled: boolean
  meetingTime: string
  meetingNotifyEmail: boolean
  meetingNotifySms: boolean
  timezone: string
}

export default function CoownerMeeting({
  agents,
  autoJoin,
}: {
  agents: CoownerAgentView[]
  autoJoin?: boolean
}) {
  const activeAgents = agents.filter((agent) => agent.status === "active")
  const [settings, setSettings] = useState<MeetingSettings | null>(null)
  const [meetingId, setMeetingId] = useState<number | null>(null)
  const [messages, setMessages] = useState<MeetingMessage[]>([])
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState("Ready when you are")
  const [error, setError] = useState("")
  const [listening, setListening] = useState(false)
  const [muted, setMuted] = useState(false)
  const [speakingId, setSpeakingId] = useState<number | "owner" | null>(null)
  const [offerEmail, setOfferEmail] = useState(false)
  const listeningRef = useRef(false)
  const liveRef = useRef(false)
  const mutedRef = useRef(false)
  const busyRef = useRef(false)
  const meetingIdRef = useRef<number | null>(null)
  const feedRef = useRef<HTMLDivElement>(null)
  const joined = useRef(false)

  const loadLobby = async () => {
    const data = await coownerGet<{ live: { id: number } | null; settings: MeetingSettings }>(
      "/api/coowner/meetings"
    )
    setSettings(data.settings)
    if (data.live) {
      setMeetingId(data.live.id)
      meetingIdRef.current = data.live.id
      const detail = await coownerGet<any>(`/api/coowner/meetings/${data.live.id}`)
      setMessages(
        (detail.messages || []).map((row: any) => ({
          id: String(row.id),
          speakerKind: row.speakerKind,
          content: row.content,
          agent: row.agent,
        }))
      )
      setOfferEmail(Boolean(detail.offerEmail))
      setStatus(detail.messages?.length ? "Meeting in progress" : "Ready to join")
    }
  }

  useEffect(() => {
    void loadLobby().catch((err) => setError(err.message))
    return () => {
      liveRef.current = false
      listeningRef.current = false
      releaseCallAudio()
      stopCloudSpeaking()
    }
  }, [])

  useEffect(() => {
    feedRef.current?.scrollTo({ top: feedRef.current.scrollHeight })
  }, [messages])

  useEffect(() => {
    busyRef.current = busy
  }, [busy])

  useEffect(() => {
    mutedRef.current = muted
  }, [muted])

  const applyTurn = async (id: number, message: string, voice: boolean, kickoff = false) => {
    setBusy(true)
    busyRef.current = true
    setError("")
    const spoken: string[] = []
    try {
      await streamMeeting(
        id,
        message,
        (evt) => {
          if (evt.type === "owner_message") {
            setSpeakingId("owner")
            setMessages((prev) => [...prev, { id: `o-${Date.now()}`, speakerKind: "owner", content: String(evt.text || message) }])
          }
          if (evt.type === "agent_started") {
            setSpeakingId(Number(evt.agentId))
            setStatus(`${evt.name} is speaking`)
          }
          if (evt.type === "agent_done") {
            const reply = String(evt.text || "")
            spoken.push(reply)
            setMessages((prev) => [
              ...prev,
              {
                id: `a-${evt.agentId}-${Date.now()}`,
                speakerKind: "agent",
                content: reply,
                agent: agents.find((item) => item.id === evt.agentId) || { id: Number(evt.agentId), name: String(evt.name), role: "" },
              },
            ])
          }
          if (evt.type === "offer_email") {
            setOfferEmail(true)
            setMessages((prev) => [...prev, { id: `s-${Date.now()}`, speakerKind: "system", content: String(evt.text || "") }])
          }
          if (evt.type === "report_emailed") {
            setOfferEmail(false)
            setMessages((prev) => [
              ...prev,
              { id: `e-${Date.now()}`, speakerKind: "system", content: `Standup report sent to ${evt.email}.` },
            ])
          }
          if (evt.type === "error") setError(String(evt.message || "Meeting failed"))
        },
        undefined,
        voice ? "voice" : "text",
        kickoff
      )
      if (voice && spoken.length) {
        setStatus("Speaking")
        for (const line of spoken) await speakCloud(line)
      } else if (kickoff && spoken.length) {
        for (const line of spoken) await speakCloud(line)
      }
      setSpeakingId(null)
      setStatus("Your turn")
    } catch (err: any) {
      setError(err.message || "Could not run the meeting")
    } finally {
      setBusy(false)
      busyRef.current = false
    }
  }

  const listenLoop = async () => {
    if (!liveRef.current || mutedRef.current || !listeningRef.current) return
    setListening(true)
    setStatus("Listening")
    try {
      const said = await listenForSpeech({
        keepMicOpen: true,
        maxMs: 28000,
        waitForSpeechMs: 20000,
        silenceMs: 1500,
        onSpeechStart: () => {
          setSpeakingId("owner")
          setStatus("Hearing you…")
        },
      })
      if (!liveRef.current || mutedRef.current || !listeningRef.current) return
      if (said && meetingIdRef.current && !busyRef.current) {
        setListening(false)
        await applyTurn(meetingIdRef.current, said, true)
      }
      if (liveRef.current && listeningRef.current && !mutedRef.current) void listenLoop()
    } catch (err: any) {
      setError(err.message || "Could not hear that. Try again.")
      setListening(false)
    }
  }

  const startListening = () => {
    if (!voiceInputSupported()) {
      setError("Voice needs a microphone in this browser.")
      return
    }
    listeningRef.current = true
    liveRef.current = true
    void listenLoop()
  }

  const stopListening = () => {
    listeningRef.current = false
    stopVoiceCapture()
    setListening(false)
  }

  const start = async (kickoff = true) => {
    setBusy(true)
    try {
      const meeting = await coownerSend<{ id: number }>("/api/coowner/meetings", "POST", { kind: "instant" })
      setMeetingId(meeting.id)
      meetingIdRef.current = meeting.id
      liveRef.current = true
      const detail = await coownerGet<any>(`/api/coowner/meetings/${meeting.id}`)
      setMessages(
        (detail.messages || []).map((row: any) => ({
          id: String(row.id),
          speakerKind: row.speakerKind,
          content: row.content,
          agent: row.agent,
        }))
      )
      if (kickoff && !(detail.messages || []).length) {
        setStatus("The team is joining")
        await applyTurn(meeting.id, "Joined the meeting", true, true)
      } else {
        setBusy(false)
      }
      startListening()
    } catch (err: any) {
      setError(err.message)
      setBusy(false)
    }
  }

  useEffect(() => {
    if (!autoJoin || joined.current) return
    joined.current = true
    void start(true)
  }, [autoJoin])

  const send = async (voice = false, spoken?: string) => {
    const message = (spoken ?? text).trim()
    if (!message || !meetingId || busy) return
    setText("")
    stopListening()
    await applyTurn(meetingId, message, voice)
    if (!muted) startListening()
  }

  const saveSchedule = async (patch: Partial<MeetingSettings>) => {
    const next = await coownerSend<MeetingSettings>("/api/coowner/settings", "PATCH", patch)
    setSettings((prev) => ({ ...(prev as MeetingSettings), ...next, ...patch }))
  }

  const leave = async () => {
    if (!meetingId) return
    liveRef.current = false
    stopListening()
    releaseCallAudio()
    stopCloudSpeaking()
    await coownerSend(`/api/coowner/meetings/${meetingId}`, "POST", { action: "end" })
    setMeetingId(null)
    meetingIdRef.current = null
    setMessages([])
    setOfferEmail(false)
    setSpeakingId(null)
    setStatus("Meeting ended")
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)]">
      <div className="space-y-4">
        <div className="rounded-2xl border border-control-border bg-white p-5 dark:border-amber-900/30 dark:bg-control-darkCard">
          <p className="font-mono text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">Meeting room</p>
          <h2 className="mt-1 text-xl font-extrabold">Join the team</h2>
          <p className="mt-2 text-sm text-slate-500">
            When you join, every active agent enters and welcomes you. Ask one person by name, or ask for a report. Only the agent you asked answers.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void start(true)}
            className="mt-4 w-full rounded-xl bg-amber-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-50"
          >
            {meetingId ? "Return to meeting" : "Join meeting"}
          </button>
        </div>

        <div className="rounded-2xl border border-control-border bg-white p-5 dark:border-amber-900/30 dark:bg-control-darkCard">
          <p className="font-mono text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">Daily schedule</p>
          <label className="mt-3 flex items-center justify-between text-sm font-semibold">
            Send a join invite every day
            <input
              type="checkbox"
              checked={Boolean(settings?.meetingEnabled)}
              onChange={(e) => void saveSchedule({ meetingEnabled: e.target.checked })}
            />
          </label>
          <label className="mt-3 block text-sm font-semibold">
            Meeting time
            <input
              type="time"
              value={settings?.meetingTime || "09:00"}
              onChange={(e) => void saveSchedule({ meetingTime: e.target.value, meetingEnabled: true })}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-navy-800 dark:bg-navy-950"
            />
          </label>
          <p className="mt-2 text-xs text-slate-500">Timezone: {settings?.timezone || "company local"}.</p>
          <label className="mt-3 flex items-center justify-between text-sm">
            Email the join link
            <input
              type="checkbox"
              checked={settings?.meetingNotifyEmail !== false}
              onChange={(e) => void saveSchedule({ meetingNotifyEmail: e.target.checked })}
            />
          </label>
          <label className="mt-2 flex items-center justify-between text-sm">
            SMS the join link
            <input
              type="checkbox"
              checked={settings?.meetingNotifySms !== false}
              onChange={(e) => void saveSchedule({ meetingNotifySms: e.target.checked })}
            />
          </label>
        </div>
      </div>

      <div className="tfw-meet">
        <div className="tfw-meet-h">
          <div>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">Live meeting</p>
            <p className="text-sm text-slate-200">{status}</p>
          </div>
          {meetingId ? (
            <button type="button" className="tfw-meet-end" onClick={() => void leave()}>
              <Phone size={14} style={{ transform: "rotate(135deg)" }} />
              Leave
            </button>
          ) : null}
        </div>

        <div className="tfw-meet-grid">
          <div className={`tfw-meet-tile ${speakingId === "owner" ? "on" : ""}`}>
            <div className="tfw-meet-face you">You</div>
            <b>Owner</b>
            <span>Host</span>
          </div>
          {activeAgents.map((agent) => (
            <div key={agent.id} className={`tfw-meet-tile ${speakingId === agent.id ? "on" : ""}`}>
              <AgentAvatar agent={agent} size={56} />
              <b>{agent.name}</b>
              <span>{agent.roleLabel}</span>
            </div>
          ))}
        </div>

        <div ref={feedRef} className="tfw-meet-feed">
          {messages.length === 0 ? (
            <p className="text-sm text-slate-400">Join the meeting. The team will welcome you, then wait for your question.</p>
          ) : (
            messages.map((message) => (
              <div key={message.id} className={`flex gap-3 ${message.speakerKind === "owner" ? "justify-end" : ""}`}>
                {message.speakerKind === "agent" && message.agent ? (
                  <AgentAvatar
                    agent={{
                      name: message.agent.name,
                      avatarUrl: message.agent.avatarUrl,
                      colorPalette: (agents.find((item) => item.id === message.agent?.id)?.colorPalette || [
                        "#0EA880",
                        "#34D399",
                        "#38BDF8",
                      ]) as [string, string, string],
                    }}
                    size={36}
                  />
                ) : null}
                <div className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm leading-6 ${message.speakerKind === "owner" ? "bg-amber-600 text-white" : "bg-white/10"}`}>
                  {message.speakerKind === "agent" ? <b className="mb-1 block text-xs">{message.agent?.name}</b> : null}
                  {message.content}
                </div>
              </div>
            ))
          )}
        </div>

        {offerEmail && meetingId ? (
          <button
            type="button"
            className="mt-3 rounded-xl bg-white/10 px-3 py-2 text-sm font-bold"
            onClick={async () => {
              try {
                const sent = await coownerSend<{ email: string }>(`/api/coowner/meetings/${meetingId}/email-report`, "POST", {})
                setOfferEmail(false)
                setMessages((prev) => [...prev, { id: `e-${Date.now()}`, speakerKind: "system", content: `Standup report sent to ${sent.email}.` }])
              } catch (err: any) {
                setError(err.message || "Could not email the report")
              }
            }}
          >
            Email this report to me
          </button>
        ) : null}

        {error ? <p className="mt-2 text-sm text-amber-300">{error}</p> : null}

        <div className="mt-3 flex items-center gap-2">
          <input
            value={text}
            disabled={!meetingId || busy}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void send(false)
            }}
            placeholder="Ask one agent, for example: Nia, what is overdue?"
            className="flex-1 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm outline-none"
          />
          <button
            type="button"
            disabled={!meetingId || busy}
            onClick={() => {
              const next = !muted
              setMuted(next)
              mutedRef.current = next
              if (next) stopListening()
              else startListening()
            }}
            className="rounded-xl border border-white/15 p-2"
            aria-label={muted ? "Unmute" : "Mute"}
          >
            {muted ? <MicOff size={16} /> : <Mic size={16} />}
          </button>
          <button type="button" disabled={!meetingId || busy || !text.trim()} onClick={() => void send(false)} className="rounded-xl bg-amber-600 p-2 text-white">
            <Send size={16} />
          </button>
        </div>
      </div>
    </div>
  )
}

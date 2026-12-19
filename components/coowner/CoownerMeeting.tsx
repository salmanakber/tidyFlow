"use client"

import { useEffect, useRef, useState } from "react"
import { Mic, Send } from "lucide-react"
import { coownerGet, coownerSend, streamMeeting } from "@/lib/coowner/client"
import {
  listenForSpeech,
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
  const [settings, setSettings] = useState<MeetingSettings | null>(null)
  const [meetingId, setMeetingId] = useState<number | null>(null)
  const [messages, setMessages] = useState<MeetingMessage[]>([])
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState("Ready when you are")
  const [error, setError] = useState("")
  const [listening, setListening] = useState(false)
  const [offerEmail, setOfferEmail] = useState(false)
  const listeningRef = useRef(false)
  const feedRef = useRef<HTMLDivElement>(null)
  const joined = useRef(false)

  const loadLobby = async () => {
    const data = await coownerGet<{ live: { id: number } | null; settings: MeetingSettings }>(
      "/api/coowner/meetings"
    )
    setSettings(data.settings)
    if (data.live) {
      setMeetingId(data.live.id)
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
      setStatus(detail.offerEmail ? "Report ready" : "Your turn")
    }
  }

  useEffect(() => {
    void loadLobby().catch((err) => setError(err.message))
  }, [])

  useEffect(() => {
    feedRef.current?.scrollTo({ top: feedRef.current.scrollHeight })
  }, [messages])

  const applyTurn = async (id: number, message: string, voice: boolean, kickoff = false) => {
    setBusy(true)
    setError("")
    const spoken: string[] = []
    try {
      await streamMeeting(
        id,
        message,
        (evt) => {
          if (evt.type === "owner_message") {
            setMessages((prev) => [...prev, { id: `o-${Date.now()}`, speakerKind: "owner", content: String(evt.text || message) }])
          }
          if (evt.type === "agent_started") {
            setStatus(`${evt.name} is reporting…`)
          }
          if (evt.type === "agent_done") {
            const reply = String(evt.text || "")
            spoken.push(`${evt.name}. ${reply}`)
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
        setStatus("Speaking the reports…")
        for (const line of spoken) await speakCloud(line)
      }
      setStatus(voice ? "Listening…" : "Your turn")
    } catch (err: any) {
      setError(err.message || "Could not run the meeting")
    } finally {
      setBusy(false)
    }
  }

  const start = async (kickoff = true) => {
    setBusy(true)
    try {
      const meeting = await coownerSend<{ id: number }>("/api/coowner/meetings", "POST", { kind: "instant" })
      setMeetingId(meeting.id)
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
        await applyTurn(meeting.id, "What's the report today?", false, true)
      } else {
        setBusy(false)
      }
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
    await applyTurn(meetingId, message, voice)
  }

  const toggleListen = () => {
    if (!voiceInputSupported()) {
      setError("Voice needs a microphone in this browser.")
      return
    }
    if (listening) {
      listeningRef.current = false
      stopVoiceCapture()
      setListening(false)
      stopCloudSpeaking()
      return
    }
    listeningRef.current = true
    setListening(true)
    setStatus("Listening…")
    setError("")
    void listenForSpeech({ maxMs: 14000, silenceMs: 1200 })
      .then((said) => {
        setText(said)
        if (said && meetingId) void send(true, said)
      })
      .catch((err: any) => setError(err.message || "Could not hear that. Try again."))
      .finally(() => {
        listeningRef.current = false
        setListening(false)
      })
  }

  const saveSchedule = async (patch: Partial<MeetingSettings>) => {
    const next = await coownerSend<MeetingSettings>("/api/coowner/settings", "PATCH", patch)
    setSettings((prev) => ({ ...(prev as MeetingSettings), ...next, ...patch }))
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
      <div className="space-y-4">
        <div className="rounded-2xl border border-control-border bg-white p-5 dark:border-amber-900/30 dark:bg-control-darkCard">
          <p className="font-mono text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">Standup room</p>
          <h2 className="mt-1 text-xl font-extrabold">Standup with the whole team</h2>
          <p className="mt-2 text-sm text-slate-500">
            Start whenever you like, or pick a daily time. Each agent shares today’s work, then you can ask follow-up questions by typing or voice.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {agents.filter((agent) => agent.status === "active").map((agent) => (
              <div key={agent.id} className="flex items-center gap-2 rounded-full bg-slate-50 px-2 py-1 dark:bg-navy-950">
                <AgentAvatar agent={agent} size={28} />
                <span className="text-xs font-semibold">{agent.name}</span>
              </div>
            ))}
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void start(true)}
            className="mt-4 w-full rounded-xl bg-amber-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-50"
          >
            {meetingId ? "Rejoin live meeting" : "Start meeting now"}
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

      <div className="tfw-stage min-h-[560px]">
        <div className="tfw-grid" />
        <div className="relative z-10 flex min-h-[560px] flex-col p-5 text-[#EAF1F5]">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="font-mono text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">Live meeting</p>
              <p className="text-sm text-slate-300">{status}</p>
            </div>
            {meetingId ? (
              <button
                type="button"
                className="rounded-lg border border-white/20 px-3 py-1.5 text-xs font-bold"
                onClick={async () => {
                  await coownerSend(`/api/coowner/meetings/${meetingId}`, "POST", { action: "end" })
                  setMeetingId(null)
                  setMessages([])
                  setOfferEmail(false)
                  setStatus("Meeting ended")
                }}
              >
                End meeting
              </button>
            ) : null}
          </div>

          <div ref={feedRef} className="mt-4 flex-1 space-y-3 overflow-auto pr-1">
            {messages.length === 0 ? (
              <p className="text-sm text-slate-400">Start the meeting and ask for today’s report. Every active agent will answer in turn.</p>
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
              placeholder="Ask the team, or say yes to email the report"
              className="flex-1 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm outline-none"
            />
            <button type="button" disabled={!meetingId || busy} onClick={toggleListen} className="rounded-xl border border-white/15 p-2">
              <Mic size={16} />
            </button>
            <button type="button" disabled={!meetingId || busy || !text.trim()} onClick={() => void send(false)} className="rounded-xl bg-amber-600 p-2 text-white">
              <Send size={16} />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

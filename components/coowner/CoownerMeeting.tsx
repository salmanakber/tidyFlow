"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { ArrowLeft, Captions, CircleHelp, MessageSquare, Mic, MicOff, Phone, Send, Users, X } from "lucide-react"
import { coownerGet, coownerSend, decideApproval, streamMeeting } from "@/lib/coowner/client"
import {
  firstSpokenChunk,
  getMeetingMicStream,
  listenForSpeech,
  prefetchSpeak,
  releaseCallAudio,
  speakCloud,
  stopCloudSpeaking,
  stopVoiceCapture,
  voiceInputSupported,
  watchForBargeIn,
} from "@/lib/coowner/cloud-voice"
import { MeetingLiveController } from "@/lib/coowner/meeting-live"
import { wantsEndMeeting } from "@/lib/coowner/meeting-phrases"
import MeetingPerson from "./MeetingPerson"
import LiveMinuteMeter, { type LiveMinuteView } from "./LiveMinuteMeter"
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

type SpokenLine = {
  text: string
  agentId: number | null
  name: string
  gender?: "male" | "female"
}

function formatClock(total: number) {
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
}

function activityLabel(tool: string) {
  if (tool.includes("supply")) return tool.startsWith("update") ? "Updating supplies" : "Checking supplies"
  if (tool.includes("job") || tool.includes("overview") || tool.includes("snapshot")) return "Checking today’s jobs"
  if (tool.includes("invoice") || tool.includes("revenue")) return "Checking the books"
  if (tool.includes("booking") || tool.includes("client")) return "Checking customers"
  if (tool.includes("cleaner") || tool.includes("assign")) return "Checking the crew"
  if (tool.includes("issue")) return "Checking open issues"
  return "Working on that now"
}

export default function CoownerMeeting({
  agents,
  autoJoin,
  onExit,
}: {
  agents: CoownerAgentView[]
  autoJoin?: boolean
  onExit?: () => void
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
  const [captionsOn, setCaptionsOn] = useState(true)
  const [caption, setCaption] = useState("")
  const [captionName, setCaptionName] = useState("")
  const [showChat, setShowChat] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const [guideOpen, setGuideOpen] = useState(false)
  const [confirmEnd, setConfirmEnd] = useState(false)
  const [quota, setQuota] = useState<LiveMinuteView | null>(null)
  const [activity, setActivity] = useState<{ name: string; label: string } | null>(null)
  const [approval, setApproval] = useState<{ approvalId: number; tool: string; reason: string; name: string } | null>(null)
  const [roleSwitch, setRoleSwitch] = useState("")
  const [deciding, setDeciding] = useState(false)
  const [voiceMode, setVoiceMode] = useState<"live" | "fallback">("fallback")
  const [pendingApprovals, setPendingApprovals] = useState<Array<{ id: number; agent?: { name: string }; action?: { toolName?: string; reason?: string } }>>([])
  const [history, setHistory] = useState<Array<{ id: number; summary?: string | null; endedAt?: string | null; actionItems?: Array<{ title: string }> | null }>>([])
  const liveSessionId = useRef<number | null>(null)
  const listeningRef = useRef(false)
  const liveRef = useRef(false)
  const mutedRef = useRef(false)
  const busyRef = useRef(false)
  const meetingIdRef = useRef<number | null>(null)
  const feedRef = useRef<HTMLDivElement>(null)
  const joined = useRef(false)
  const startedAt = useRef<number | null>(null)
  const liveVoice = useRef<MeetingLiveController | null>(null)
  const interrupted = useRef(false)
  const bargeText = useRef("")

  const speaker = useMemo(() => {
    if (speakingId === "owner") {
      return { id: "owner", name: "You", role: "Host", host: true as const, gender: undefined, avatarUrl: null, avatarType: "photo", avatarRef: null, palette: undefined }
    }
    const agent = activeAgents.find((item) => item.id === speakingId)
    if (agent) {
      return {
        id: String(agent.id),
        name: agent.name,
        role: agent.roleLabel,
        host: false as const,
        gender: agent.gender || "female",
        avatarUrl: agent.avatarUrl,
        avatarType: agent.avatarType,
        avatarRef: agent.avatarRef,
        palette: agent.colorPalette,
      }
    }
    return null
  }, [activeAgents, speakingId])

  const loadLobby = async () => {
    const [data, minutes] = await Promise.all([
      coownerGet<{ live: { id: number } | null; settings: MeetingSettings; history?: Array<{ id: number; summary?: string | null; endedAt?: string | null; actionItems?: Array<{ title: string }> | null }> }>("/api/coowner/meetings"),
      coownerGet<LiveMinuteView>("/api/coowner/live-minutes").catch(() => null),
    ])
    setSettings(data.settings)
    setHistory(data.history || [])
    if (minutes) setQuota(minutes)
    if (data.live) {
      const started = await coownerSend<{ session: { id: number }; quota: LiveMinuteView }>("/api/coowner/live-sessions", "POST", {
        kind: "meeting",
        refId: data.live.id,
      })
      liveSessionId.current = started.session.id
      setQuota(started.quota)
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
    const previous = document.body.style.overflow
    document.body.style.overflow = "hidden"
    void loadLobby().catch((err) => setError(err.message))
    return () => {
      document.body.style.overflow = previous
      liveRef.current = false
      listeningRef.current = false
      liveVoice.current?.close()
      liveVoice.current = null
      releaseCallAudio()
      stopCloudSpeaking()
      if (liveSessionId.current) {
        void coownerSend(`/api/coowner/live-sessions/${liveSessionId.current}`, "POST", { action: "end" }).catch(() => null)
        liveSessionId.current = null
      }
    }
  }, [])

  useEffect(() => {
    if (!meetingId) return
    const beat = window.setInterval(() => {
      if (!liveSessionId.current) return
      void coownerSend<{ quota: LiveMinuteView }>(`/api/coowner/live-sessions/${liveSessionId.current}`, "POST", { action: "heartbeat" })
        .then((next) => {
          setQuota(next.quota)
          if (next.quota.exceeded) {
            setError("This month’s live minutes are used up. Buy extra minutes to keep meeting.")
            void leave()
          }
        })
        .catch(() => null)
    }, 15000)
    return () => window.clearInterval(beat)
  }, [meetingId])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      if (confirmEnd) setConfirmEnd(false)
      else if (guideOpen) setGuideOpen(false)
      else if (meetingIdRef.current) setConfirmEnd(true)
      else onExit?.()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [confirmEnd, guideOpen, onExit])

  useEffect(() => {
    feedRef.current?.scrollTo({ top: feedRef.current.scrollHeight })
  }, [messages, showChat])

  useEffect(() => {
    busyRef.current = busy
  }, [busy])

  useEffect(() => {
    mutedRef.current = muted
  }, [muted])

  useEffect(() => {
    if (!meetingId) {
      startedAt.current = null
      setElapsed(0)
      return
    }
    if (!startedAt.current) startedAt.current = Date.now()
    const timer = window.setInterval(() => {
      if (startedAt.current) setElapsed(Math.floor((Date.now() - startedAt.current) / 1000))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [meetingId])

  const resetRoom = (label: string) => {
    liveRef.current = false
    listeningRef.current = false
    liveVoice.current?.close()
    liveVoice.current = null
    stopVoiceCapture()
    releaseCallAudio()
    stopCloudSpeaking()
    setVoiceMode("fallback")
    if (liveSessionId.current) {
      void coownerSend(`/api/coowner/live-sessions/${liveSessionId.current}`, "POST", { action: "end" }).catch(() => null)
      liveSessionId.current = null
    }
    setMeetingId(null)
    meetingIdRef.current = null
    setMessages([])
    setOfferEmail(false)
    setSpeakingId(null)
    setCaption("")
    setCaptionName("")
    setListening(false)
    setActivity(null)
    setApproval(null)
    setRoleSwitch("")
    setStatus(label)
  }

  const leave = async () => {
    const id = meetingIdRef.current
    if (!id) return
    resetRoom("Meeting ended")
    try {
      await coownerSend(`/api/coowner/meetings/${id}`, "POST", { action: "end" })
    } catch (err: any) {
      setError(err.message || "Could not end the meeting")
    }
  }

  const playLines = async (lines: SpokenLine[]) => {
    interrupted.current = false
    const stopWatch = liveVoice.current
      ? () => undefined
      : watchForBargeIn(() => {
          interrupted.current = true
          stopCloudSpeaking()
          liveVoice.current?.stopPlayback()
        })
    for (const line of lines) {
      if (!liveRef.current || interrupted.current) break
      if (line.agentId) setSpeakingId(line.agentId)
      setCaptionName(line.name)
      setCaption(line.text)
      setStatus(`${line.name} is speaking`)
      const agent = agents.find((item) => item.id === line.agentId)
      const voice = { agentId: line.agentId, gender: line.gender, language: agent?.language }
      const first = firstSpokenChunk(line.text)
      const rest = line.text.slice(first.length).trim()
      if (liveVoice.current) {
        const spokenLive = await liveVoice.current.speak(line.text)
        if (spokenLive) {
          if (interrupted.current) break
          continue
        }
      }
      prefetchSpeak(first, voice)
      if (rest) prefetchSpeak(rest, voice)
      await speakCloud(first, {
        ...voice,
        onStart: () => {
          if (line.agentId) setSpeakingId(line.agentId)
          setCaptionName(line.name)
        },
        onCaption: (visible) => {
          if (captionsOn) setCaption(visible)
        },
      })
      if (rest && liveRef.current) {
        await speakCloud(rest, {
          ...voice,
          onCaption: (visible) => {
            if (captionsOn) setCaption(`${first} ${visible}`.trim())
          },
        })
      }
      if (interrupted.current) break
    }
    stopWatch()
    setSpeakingId(null)
    if (!interrupted.current) {
      setCaption("")
      setCaptionName("")
    }
  }

  const applyTurn = async (id: number, message: string, voice: boolean, kickoff = false) => {
    setBusy(true)
    busyRef.current = true
    setError("")
    setRoleSwitch("")
    const spoken: SpokenLine[] = []
    let ended = false
    let heard = ""
    try {
      await streamMeeting(
        id,
        message,
        (evt) => {
          if (evt.type === "role_switch") {
            setRoleSwitch(`${evt.name} · ${evt.roleLabel}`)
            setStatus(`Switching to ${evt.name}`)
          }
          if (evt.type === "owner_message") {
            setSpeakingId("owner")
            setCaptionName("You")
            setCaption(String(evt.text || message))
            setMessages((prev) => [...prev, { id: `o-${Date.now()}`, speakerKind: "owner", content: String(evt.text || message) }])
          }
          if (evt.type === "agent_started") {
            heard = ""
            setSpeakingId(Number(evt.agentId))
            setCaptionName(String(evt.name || "Agent"))
            setCaption("")
            setStatus(`${evt.name} is speaking`)
          }
          if (evt.type === "token") {
            heard += String(evt.text || "")
            setCaption(heard.slice(-280))
            const first = firstSpokenChunk(heard)
            if (first !== heard.trim() || /[.!?]$/.test(heard.trim())) {
              const agent = agents.find((item) => item.id === Number(evt.agentId))
              prefetchSpeak(first, { agentId: Number(evt.agentId), gender: agent?.gender, language: agent?.language })
            }
          }
          if (evt.type === "tool_started") {
            const agent = agents.find((item) => item.id === Number(evt.agentId))
            setActivity({ name: agent?.name || "Agent", label: activityLabel(String(evt.tool || "")) })
          }
          if (evt.type === "tool_finished") {
            setActivity(null)
          }
          if (evt.type === "approval_required") {
            const agent = agents.find((item) => item.id === Number(evt.agentId))
            setActivity(null)
            setApproval({
              approvalId: Number(evt.approvalId),
              tool: String(evt.tool || "change"),
              reason: String(evt.reason || "This change needs your confirmation."),
              name: agent?.name || "Agent",
            })
          }
          if (evt.type === "agent_done") {
            const reply = String(evt.text || "")
            const agent = agents.find((item) => item.id === Number(evt.agentId))
            const line = {
              text: reply,
              agentId: Number(evt.agentId),
              name: String(evt.name || agent?.name || "Agent"),
              gender: agent?.gender || "female" as const,
            }
            spoken.push(line)
            prefetchSpeak(firstSpokenChunk(reply), { agentId: line.agentId, gender: line.gender, language: agent?.language })
            setCaption(reply)
            setActivity(null)
            setMessages((prev) => [
              ...prev,
              {
                id: `a-${evt.agentId}-${Date.now()}`,
                speakerKind: "agent",
                content: reply,
                agent: agent || { id: Number(evt.agentId), name: String(evt.name), role: "" },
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
              {
                id: `e-${Date.now()}`,
                speakerKind: "system",
                content: String(evt.text || (evt.alreadySent ? "The standup report was already emailed." : `Standup report sent to ${evt.email}.`)),
              },
            ])
          }
          if (evt.type === "meeting_ended") {
            ended = true
            setStatus(String(evt.text || "Meeting ended"))
          }
          if (evt.type === "error") setError(String(evt.message || "Meeting failed"))
        },
        undefined,
        voice ? "voice" : "text",
        kickoff
      )
      if (ended) {
        resetRoom("Meeting ended")
        return
      }
      if ((voice || kickoff) && spoken.length) {
        await playLines(spoken)
      } else {
        setSpeakingId(null)
        setCaption("")
      }
      if (interrupted.current && liveRef.current && meetingIdRef.current) {
        const said = bargeText.current
        bargeText.current = ""
        interrupted.current = false
        if (said) await applyTurn(meetingIdRef.current, said, true)
      }
      if (liveRef.current) setStatus(mutedRef.current ? "Muted" : "Your turn")
    } catch (err: any) {
      setError(err.message || "Could not run the meeting")
    } finally {
      setBusy(false)
      busyRef.current = false
    }
  }

  const startLiveVoice = async (id: number) => {
    let reconnects = 0
    const fallbackToCloud = (listen = false) => {
      liveVoice.current?.close()
      liveVoice.current = null
      setVoiceMode("fallback")
      if (listen && liveRef.current && !mutedRef.current) startListening()
    }
    const mint = () =>
      coownerSend<{ available: boolean; wsUrl?: string; model?: string }>(
        `/api/coowner/meetings/${id}/live-session`,
        "POST",
        {}
      )
    try {
      const session = await mint()
      if (!session.available || !session.wsUrl || !session.model) {
        setVoiceMode("fallback")
        return false
      }
      const stream = await getMeetingMicStream()
      const controller = new MeetingLiveController({
        onReady: () => setVoiceMode("live"),
        onFailed: () => fallbackToCloud(true),
        onDisconnected: () => {
          if (!liveRef.current || reconnects >= 2) {
            fallbackToCloud(true)
            return
          }
          reconnects += 1
          setStatus("Reconnecting meeting voice…")
          void mint()
            .then(async (next) => {
              if (!next.available || !next.wsUrl || !next.model || !liveVoice.current) {
                fallbackToCloud(true)
                return
              }
              await liveVoice.current.reconnect({ wsUrl: next.wsUrl, model: next.model })
            })
            .catch(() => fallbackToCloud(true))
        },
        onSpeechStart: () => {
          setSpeakingId("owner")
          setCaptionName("You")
          setStatus("Hearing you…")
          if (busyRef.current) {
            interrupted.current = true
            stopCloudSpeaking()
            liveVoice.current?.stopPlayback()
          }
        },
        onInterrupted: () => {
          interrupted.current = true
          stopCloudSpeaking()
        },
        onTranscript: (text, final) => {
          setCaption(text)
          setCaptionName("You")
          if (!final) return
          if (busyRef.current) {
            bargeText.current = text
            interrupted.current = true
            return
          }
          if (meetingIdRef.current && !mutedRef.current) {
            stopListening()
            void applyTurn(meetingIdRef.current, text, true).then(() => {
              if (liveRef.current && !mutedRef.current) startListening()
            })
          }
        },
      })
      await controller.start({ wsUrl: session.wsUrl, model: session.model, stream })
      liveVoice.current = controller
      setVoiceMode("live")
      return true
    } catch {
      fallbackToCloud()
      return false
    }
  }

  const listenLoop = async () => {
    if (liveVoice.current) return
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
          setCaptionName("You")
          setCaption("Listening…")
          setStatus("Hearing you…")
        },
      })
      if (!liveRef.current || mutedRef.current || !listeningRef.current) return
      if (said && meetingIdRef.current && !busyRef.current) {
        setListening(false)
        setCaption(said)
        setCaptionName("You")
        if (wantsEndMeeting(said)) {
          await applyTurn(meetingIdRef.current, said, true)
          return
        }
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
      const started = await coownerSend<{ session: { id: number }; quota: LiveMinuteView }>("/api/coowner/live-sessions", "POST", { kind: "meeting" })
      liveSessionId.current = started.session.id
      setQuota(started.quota)
      const meeting = await coownerSend<{ id: number }>("/api/coowner/meetings", "POST", { kind: "instant" })
      setMeetingId(meeting.id)
      meetingIdRef.current = meeting.id
      liveRef.current = true
      startedAt.current = Date.now()
      const detail = await coownerGet<any>(`/api/coowner/meetings/${meeting.id}`)
      setMessages(
        (detail.messages || []).map((row: any) => ({
          id: String(row.id),
          speakerKind: row.speakerKind,
          content: row.content,
          agent: row.agent,
        }))
      )
      const liveReady = await startLiveVoice(meeting.id)
      if (kickoff && !(detail.messages || []).length) {
        setStatus("The team is joining")
        await applyTurn(meeting.id, "Joined the meeting", true, true)
      } else {
        setBusy(false)
      }
      if (!liveReady) startListening()
      else {
        listeningRef.current = true
        setListening(true)
        setStatus("Your turn")
      }
      void coownerGet<any[]>("/api/coowner/approvals").then((rows) => setPendingApprovals(rows || [])).catch(() => null)
    } catch (err: any) {
      if (liveSessionId.current) {
        void coownerSend(`/api/coowner/live-sessions/${liveSessionId.current}`, "POST", { action: "end" }).catch(() => null)
        liveSessionId.current = null
      }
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
    await applyTurn(meetingId, message, voice || wantsEndMeeting(message))
    if (liveRef.current && !muted && meetingIdRef.current) startListening()
  }

  const saveSchedule = async (patch: Partial<MeetingSettings>) => {
    const next = await coownerSend<MeetingSettings>("/api/coowner/settings", "PATCH", patch)
    setSettings((prev) => ({ ...(prev as MeetingSettings), ...next, ...patch }))
  }

  return (
    <div className="tfw-meet-screen tfw-meet-full">
      <div className={`tfw-room ${meetingId ? "live" : "lobby"}`}>
        <div className="tfw-room-aura" aria-hidden="true">
          <i />
          <i />
          <i />
          <b />
        </div>
        <div className="tfw-room-top">
          <button
            type="button"
            className="tfw-room-icon"
            aria-label={meetingId ? "Close meeting" : "Back"}
            onClick={() => {
              if (meetingId) setConfirmEnd(true)
              else onExit?.()
            }}
          >
            {meetingId ? <X size={18} /> : <ArrowLeft size={18} />}
          </button>
          <div className="tfw-room-live">
            <i />
            <b>{meetingId ? "Live" : "Lobby"}</b>
            <span>{meetingId ? formatClock(elapsed) : "Standup"}</span>
          </div>
          <div className="tfw-room-title">
            <p>Management meeting</p>
            <span>{meetingId ? status : `The room is ready · ${status}`}</span>
          </div>
          <div className="tfw-room-count">
            <Users size={14} />
            {activeAgents.length + 1}
          </div>
          {quota ? <LiveMinuteMeter quota={quota} compact meeting /> : null}
          <button type="button" className="tfw-room-guidebtn" onClick={() => setGuideOpen(true)}>
            <CircleHelp size={15} />
            How it works
          </button>
        </div>

        {activity && meetingId ? (
          <div className="tfw-room-activity" role="status">
            <i />
            <div>
              <b>{activity.name}</b>
              <span>{activity.label}</span>
            </div>
          </div>
        ) : null}

        {approval && meetingId ? (
          <div className="tfw-room-approve" role="dialog" aria-label="Confirm this change">
            <p className="tfw-meet-kicker">Needs your confirmation</p>
            <b>{approval.name} wants to continue</b>
            <span>{approval.reason}</span>
            <div>
              <button
                type="button"
                disabled={deciding}
                onClick={async () => {
                  setDeciding(true)
                  try {
                    await decideApproval(approval.approvalId, "decline")
                    setApproval(null)
                    setMessages((prev) => [...prev, { id: `d-${Date.now()}`, speakerKind: "system", content: "Change cancelled." }])
                  } catch (err: any) {
                    setError(err.message || "Could not cancel that change")
                  } finally {
                    setDeciding(false)
                  }
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="ok"
                disabled={deciding}
                onClick={async () => {
                  setDeciding(true)
                  try {
                    const result = await decideApproval(approval.approvalId, "approve")
                    setApproval(null)
                    const note = (result as any)?.text || "Confirmed. The change is saved."
                    setMessages((prev) => [...prev, { id: `c-${Date.now()}`, speakerKind: "system", content: String(note) }])
                    if (liveRef.current) {
                      await speakCloud(String(note), {})
                    }
                  } catch (err: any) {
                    setError(err.message || "Could not confirm that change")
                  } finally {
                    setDeciding(false)
                  }
                }}
              >
                Confirm
              </button>
            </div>
          </div>
        ) : null}

        <div className="tfw-room-stage">
          {roleSwitch && meetingId ? <div className="tfw-room-switch">Now with {roleSwitch}</div> : null}

          {meetingId ? (
            <div className="tfw-meet-layout">
              <div className="tfw-meet-stagecol">
                <div className={`tfw-agent-grid count-${Math.min(activeAgents.length + 1, 8)}`}>
                  <article className={`tfw-agent-tile ${speakingId === "owner" ? "speaking" : listening ? "listening" : ""}`}>
                    <MeetingPerson id="owner" name="You" role="Host" host layout="portrait" speaking={speakingId === "owner"} listening={listening && speakingId !== "owner"} status={muted ? "Muted" : "In the room"} />
                  </article>
                  {activeAgents.map((agent) => {
                    const speaking = speakingId === agent.id
                    const agentListening = !speaking && (speakingId === "owner" || listening)
                    return (
                      <article key={agent.id} className={`tfw-agent-tile ${speaking ? "speaking" : ""} ${agentListening ? "listening" : ""}`}>
                        <MeetingPerson
                          id={String(agent.id)}
                          name={agent.name}
                          role={agent.roleLabel}
                          avatarUrl={agent.avatarUrl}
                          avatarType={agent.avatarType}
                          avatarRef={agent.avatarRef}
                          palette={agent.colorPalette}
                          gender={agent.gender || "female"}
                          layout="portrait"
                          speaking={speaking}
                          listening={agentListening}
                          status={speaking ? "Presenting" : agentListening ? "Listening" : "Available"}
                        />
                      </article>
                    )
                  })}
                </div>
                {captionsOn ? (
                  <div className="tfw-room-cc">
                    {captionName ? <em>{captionName}</em> : <em>Captions</em>}
                    <p>{caption || "Captions appear here while someone is speaking."}</p>
                  </div>
                ) : null}
              </div>
              <aside className="tfw-meet-side">
                <div className="tfw-meet-turn">
                  <p className="tfw-meet-kicker">Current turn</p>
                  <b>{speakingId === "owner" ? "You" : speaker?.name || (listening ? "Your turn" : status)}</b>
                  <span>{speaker?.role || (listening ? "The room is listening" : "Management standup")} · {voiceMode === "live" ? "Live voice" : "Standard voice"}</span>
                </div>
                {activity ? (
                  <div className="tfw-meet-activity">
                    <p className="tfw-meet-kicker">In progress</p>
                    <b>{activity.name}</b>
                    <span>{activity.label}</span>
                  </div>
                ) : null}
                {pendingApprovals.length ? (
                  <div className="tfw-meet-approvals">
                    <p className="tfw-meet-kicker">Waiting for you</p>
                    {pendingApprovals.slice(0, 3).map((row) => (
                      <p key={row.id}><b>{row.agent?.name || "Agent"}</b>{row.action?.reason || row.action?.toolName || "Approval"}</p>
                    ))}
                  </div>
                ) : null}
                <div className="tfw-meet-notes">
                  <p className="tfw-meet-kicker">Transcript</p>
                  <div ref={showChat ? undefined : feedRef}>
                    {messages.length === 0 ? <p>The meeting notes will appear here.</p> : messages.slice(-10).map((message) => (
                      <div key={message.id} className={message.speakerKind === "owner" ? "me" : ""}>
                        <b>{message.speakerKind === "agent" ? message.agent?.name || "Agent" : message.speakerKind === "owner" ? "You" : "Room"}</b>
                        <span>{message.content}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </aside>
            </div>
          ) : (
            <div className="tfw-lobby">
              <div className="tfw-lobby-host">
                <p className="tfw-meet-kicker">Management standup</p>
                <h3>The room is ready</h3>
                <p>Join, and the coordinator opens the meeting. Each agent reports real work since the last meeting, then the right person answers you.</p>
                <ul className="tfw-lobby-points">
                  <li>Role reports from recorded work</li>
                  <li>Decisions wait for your confirmation</li>
                  <li>Address anyone by name</li>
                </ul>
              </div>
              <div className="tfw-lobby-side">
                <div className="tfw-lobby-side-head">
                  <p className="tfw-meet-kicker">Seated for this standup</p>
                  <span>{activeAgents.length + 1} people</span>
                </div>
                <div className="tfw-lobby-seats">
                  <div className="tfw-room-seat host">
                    <MeetingPerson id="owner" name="You" role="Host" host layout="portrait" speaking={false} status="Ready" />
                  </div>
                  {activeAgents.map((agent) => (
                    <div key={agent.id} className="tfw-room-seat">
                      <MeetingPerson
                        id={String(agent.id)}
                        name={agent.name}
                        role={agent.roleLabel}
                        avatarUrl={agent.avatarUrl}
                        avatarType={agent.avatarType}
                        avatarRef={agent.avatarRef}
                        palette={agent.colorPalette}
                        gender={agent.gender || "female"}
                        layout="portrait"
                        speaking={false}
                        status="Available"
                      />
                    </div>
                  ))}
                </div>
                {history.length ? (
                  <div className="tfw-past">
                    <div className="tfw-lobby-side-head">
                      <p className="tfw-meet-kicker">Previous meetings</p>
                      <span>{history.length} saved</span>
                    </div>
                    {history.map((row) => (
                      <article key={row.id} className="tfw-past-card">
                        <p className="tfw-past-when">{row.endedAt ? new Date(row.endedAt).toLocaleString() : "Meeting"}</p>
                        <p>{row.summary || "Summary saved after the meeting."}</p>
                        <span>{row.actionItems?.length ? `${row.actionItems.length} follow-up item${row.actionItems.length === 1 ? "" : "s"} assigned` : "No follow-up items"}</span>
                      </article>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          )}

          {showChat ? (
            <div ref={feedRef} className="tfw-room-chat">
              {messages.length === 0 ? (
                <p>The meeting notes will appear here.</p>
              ) : (
                messages.map((message) => (
                  <div key={message.id} className={message.speakerKind === "owner" ? "me" : ""}>
                    <b>{message.speakerKind === "agent" ? message.agent?.name || "Agent" : message.speakerKind === "owner" ? "You" : "Room"}</b>
                    <span>{message.content}</span>
                  </div>
                ))
              )}
            </div>
          ) : null}
        </div>

        {offerEmail && meetingId ? (
          <button
            type="button"
            className="tfw-room-offer"
            onClick={async () => {
              try {
                const sent = await coownerSend<{ email: string; alreadySent?: boolean }>(`/api/coowner/meetings/${meetingId}/email-report`, "POST", { confirm: true })
                setOfferEmail(false)
                setMessages((prev) => [...prev, { id: `e-${Date.now()}`, speakerKind: "system", content: sent.alreadySent ? `The standup report was already sent to ${sent.email}.` : `Standup report sent to ${sent.email}.` }])
              } catch (err: any) {
                setError(err.message || "Could not email the report")
              }
            }}
          >
            Confirm and email one copy to me
          </button>
        ) : null}

        {error ? <p className="tfw-room-error">{error}</p> : null}

        <div className="tfw-room-bar tfw-room-dock">
          {meetingId ? (
            <>
              <button
                type="button"
                className={muted ? "off" : listening ? "on" : ""}
                onClick={() => {
                  const next = !muted
                  setMuted(next)
                  mutedRef.current = next
                  liveVoice.current?.setMuted(next)
                  if (next) stopListening()
                  else if (!liveVoice.current) startListening()
                  else {
                    listeningRef.current = true
                    setListening(true)
                  }
                }}
                aria-label={muted ? "Unmute" : "Mute"}
              >
                {muted ? <MicOff size={18} /> : <Mic size={18} />}
                <span>{muted ? "Unmute" : "Mute"}</span>
              </button>
              <button type="button" className={captionsOn ? "on" : ""} onClick={() => setCaptionsOn((value) => !value)}>
                <Captions size={18} />
                <span>Captions</span>
              </button>
              <button type="button" className={showChat ? "on" : ""} onClick={() => setShowChat((value) => !value)}>
                <MessageSquare size={18} />
                <span>Notes</span>
              </button>
              <form
                className="tfw-room-ask"
                onSubmit={(event) => {
                  event.preventDefault()
                  void send(false)
                }}
              >
                <input
                  value={text}
                  disabled={busy}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Ask someone by name"
                />
                <button type="submit" disabled={busy || !text.trim()} aria-label="Send">
                  <Send size={16} />
                </button>
              </form>
              <button type="button" className="leave" onClick={() => setConfirmEnd(true)}>
                <Phone size={16} style={{ transform: "rotate(135deg)" }} />
                <span>End</span>
              </button>
            </>
          ) : (
            <button type="button" className="join" disabled={busy || Boolean(quota?.exceeded)} onClick={() => void start(true)}>
              {busy ? "Joining…" : quota?.exceeded ? "Live minutes used up" : "Join meeting"}
            </button>
          )}
        </div>
      </div>

      {guideOpen ? (
        <div className="tfw-meet-modal" role="dialog" aria-modal="true" aria-label="How the meeting works" onClick={() => setGuideOpen(false)}>
          <div className="tfw-meet-dialog" onClick={(event) => event.stopPropagation()}>
            <button type="button" className="tfw-meet-dialog-close" aria-label="Close guide" onClick={() => setGuideOpen(false)}>
              <X size={16} />
            </button>
            <p className="tfw-meet-kicker">How this room works</p>
            <h3>Ask once. The right person answers.</h3>
            <p>The coordinator opens the meeting and each agent reports real work. After that, a name, a role, or “everyone” decides who talks. You can interrupt while someone is speaking.</p>
            <ol className="tfw-meet-steps">
              <li>
                <i>01</i>
                <div>
                  <b>Join</b>
                  <span>The coordinator opens, then each agent reports completed work, pending items and decisions.</span>
                </div>
              </li>
              <li>
                <i>02</i>
                <div>
                  <b>Address someone</b>
                  <span>Say a name, like “Jani,” and only that person replies. If the question belongs to another role, the room switches to that teammate.</span>
                </div>
              </li>
              <li>
                <i>03</i>
                <div>
                  <b>Confirm the report</b>
                  <span>A standup email goes out once, and only after you say yes.</span>
                </div>
              </li>
              <li>
                <i>04</i>
                <div>
                  <b>End</b>
                  <span>Say “end the meeting”, or close the room when you are done.</span>
                </div>
              </li>
            </ol>
            <div className="tfw-meet-schedule">
              <p className="tfw-meet-kicker">Daily schedule</p>
              <h3>A standing invite, on your clock</h3>
              <p>The room can invite you at the same time each day. Nothing is sent until that time arrives.</p>
              <label className="tfw-meet-switch">
                <span>
                  <b>Daily invite</b>
                  <em>Send a join link once the meeting time arrives</em>
                </span>
                <input type="checkbox" checked={Boolean(settings?.meetingEnabled)} onChange={(e) => void saveSchedule({ meetingEnabled: e.target.checked })} />
              </label>
              <label className="tfw-meet-time">
                <span>Meeting time</span>
                <input type="time" value={settings?.meetingTime || "09:00"} onChange={(e) => void saveSchedule({ meetingTime: e.target.value, meetingEnabled: true })} />
              </label>
              <p className="tfw-meet-note">Times use {settings?.timezone || "the company timezone"}.</p>
              <div className="tfw-meet-channels">
                <label>
                  <input type="checkbox" checked={settings?.meetingNotifyEmail !== false} onChange={(e) => void saveSchedule({ meetingNotifyEmail: e.target.checked })} />
                  <span>Email</span>
                </label>
                <label>
                  <input type="checkbox" checked={settings?.meetingNotifySms !== false} onChange={(e) => void saveSchedule({ meetingNotifySms: e.target.checked })} />
                  <span>SMS</span>
                </label>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {confirmEnd ? (
        <div className="tfw-meet-modal" role="dialog" aria-modal="true" aria-label="End meeting" onClick={() => setConfirmEnd(false)}>
          <div className="tfw-meet-dialog tfw-meet-end" onClick={(event) => event.stopPropagation()}>
            <div className="tfw-meet-end-mark">
              <Phone size={22} style={{ transform: "rotate(135deg)" }} />
            </div>
            <p className="tfw-meet-kicker">Leave the room</p>
            <h3>End this meeting?</h3>
            <p>The team will stop listening, and this standup will close. You can join again whenever you want.</p>
            <div className="tfw-meet-end-actions">
              <button type="button" onClick={() => setConfirmEnd(false)}>Keep talking</button>
              <button
                type="button"
                className="end"
                onClick={() => {
                  setConfirmEnd(false)
                  void leave()
                }}
              >
                End meeting
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}

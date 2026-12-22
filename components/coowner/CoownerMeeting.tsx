"use client"

import { useEffect, useRef, useState } from "react"
import { ArrowLeft, Captions, CircleHelp, Mic, MicOff, NotebookPen, Phone, Send, X } from "lucide-react"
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
import { formatMeetingRemaining, type LiveMinuteView } from "./LiveMinuteMeter"
import type { CoownerAgentView } from "./types"
import "./meeting-room.css"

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

function greetingForHour(hour: number) {
  if (hour < 12) return "Good morning"
  if (hour < 17) return "Good afternoon"
  return "Good evening"
}

function dayLabel(value?: string | null) {
  if (!value) return "Earlier"
  const date = new Date(value)
  const today = new Date()
  const yesterday = new Date()
  yesterday.setDate(today.getDate() - 1)
  if (date.toDateString() === today.toDateString()) return "Today"
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday"
  return date.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })
}

function formatDuration(seconds?: number) {
  const safe = Math.max(0, Math.floor(seconds || 0))
  const hours = Math.floor(safe / 3600)
  const minutes = Math.floor((safe % 3600) / 60)
  const rest = safe % 60
  if (hours) return `${hours}h ${minutes}m`
  return minutes ? `${minutes}m ${rest}s` : `${rest}s`
}

function MeetingAvatar({
  name,
  avatarUrl,
  large,
}: {
  name: string
  avatarUrl?: string | null
  large?: boolean
}) {
  if (avatarUrl) return <img src={avatarUrl} alt="" />
  return <div className="mr-initials">{(name || "?").slice(0, 1).toUpperCase()}</div>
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
  const [history, setHistory] = useState<Array<{ id: number; title?: string | null; summary?: string | null; endedAt?: string | null; startedAt?: string | null; durationSeconds?: number; participants?: string[]; decisions?: Array<{ text: string }> | null; actionItems?: Array<{ title: string }> | null }>>([])
  const [hostName, setHostName] = useState("")
  const [attention, setAttention] = useState<Array<{ id: number; title: string; severity?: string }>>([])
  const [lobbyState, setLobbyState] = useState<"loading" | "ready" | "error">("loading")
  const [openHistory, setOpenHistory] = useState<{ id: number; messages: MeetingMessage[] } | null>(null)
  const [audioLevel, setAudioLevel] = useState(0)
  const [focusAgentId, setFocusAgentId] = useState<number | null>(null)
  const [roomActions, setRoomActions] = useState<Array<{ id: string; text: string; ok?: boolean }>>([])
  const latencyLog = useRef<Array<{ textSentAt: number; firstAudioAt: number | null; playbackStartedAt: number | null }>>([])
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

  const loadLobby = async () => {
    const [data, minutes] = await Promise.all([
      coownerGet<{ live: { id: number } | null; hostName?: string | null; attention?: Array<{ id: number; title: string; severity?: string }>; settings: MeetingSettings; history?: Array<{ id: number; title?: string | null; summary?: string | null; endedAt?: string | null; startedAt?: string | null; durationSeconds?: number; participants?: string[]; decisions?: Array<{ text: string }> | null; actionItems?: Array<{ title: string }> | null }> }>("/api/coowner/meetings"),
      coownerGet<LiveMinuteView>("/api/coowner/live-minutes").catch(() => null),
    ])
    setSettings(data.settings)
    setHistory(data.history || [])
    setHostName(data.hostName || "")
    setAttention(
      (data.attention || []).filter((item, index, rows) => rows.findIndex((row) => row.title === item.title) === index)
    )
    setLobbyState("ready")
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
    void loadLobby().catch((err) => {
      setError(err.message)
      setLobbyState("error")
    })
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
    if (typeof speakingId === "number") setFocusAgentId(speakingId)
  }, [speakingId])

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
      await loadLobby()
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
      setCaption("")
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
        setError("Live voice did not start. The room is using standard voice for this line.")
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
            if (!liveVoice.current) setCaption(heard.slice(-280))
            const first = firstSpokenChunk(heard)
            if (!liveVoice.current && (first !== heard.trim() || /[.!?]$/.test(heard.trim()))) {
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
            setRoomActions((prev) => [{ id: `t-${Date.now()}`, text: String(evt.summary || evt.tool || "Action finished"), ok: true }, ...prev].slice(0, 8))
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
            if (!liveVoice.current) prefetchSpeak(firstSpokenChunk(reply), { agentId: line.agentId, gender: line.gender, language: agent?.language })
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
      coownerSend<{ available: boolean; wsUrl?: string; model?: string; vocabulary?: string[]; reason?: string }>(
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
      const vocabulary = (session as { vocabulary?: string[] }).vocabulary || agents.map((agent) => agent.name)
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
              await liveVoice.current.reconnect({ wsUrl: next.wsUrl, model: next.model, vocabulary: next.vocabulary || vocabulary })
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
        onRateLimit: (reason) => {
          setError(reason || "Voice is busy right now. Please wait a moment and speak again.")
          setStatus("Voice is busy")
        },
        onLatency: (sample) => {
          latencyLog.current = [...latencyLog.current, sample].slice(-12)
          ;(window as any).__tfwMeetingLatency = latencyLog.current
        },
        onCaptionProgress: (visible) => {
          setCaption(visible)
        },
        onLevel: (level) => setAudioLevel(level),
        onTranscript: (text, final) => {
          setCaption(text)
          setCaptionName("You")
          setSpeakingId("owner")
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
      await controller.start({ wsUrl: session.wsUrl, model: session.model, stream, vocabulary })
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

  const openMeeting = async (id: number) => {
    const detail = await coownerGet<any>(`/api/coowner/meetings/${id}`)
    setOpenHistory({
      id,
      messages: (detail.messages || []).map((row: any) => ({
        id: String(row.id),
        speakerKind: row.speakerKind,
        content: row.content,
        agent: row.agent,
      })),
    })
  }

  const groupedHistory = history.reduce<Record<string, typeof history>>((groups, row) => {
    const key = dayLabel(row.endedAt || row.startedAt)
    groups[key] = [...(groups[key] || []), row]
    return groups
  }, {})

  const focusedAgent =
    (typeof speakingId === "number" ? activeAgents.find((agent) => agent.id === speakingId) : null) ||
    activeAgents.find((agent) => agent.id === focusAgentId) ||
    activeAgents.find((agent) => agent.role === "insights") ||
    activeAgents[0] ||
    null
  const others = activeAgents.filter((agent) => !focusedAgent || agent.id !== focusedAgent.id)
  const ownerSpeaking = speakingId === "owner"

  return (
    <div className={`mr-shell ${meetingId ? "live" : "lobby"}`}>
      <div className="mr-top">
        <button
          type="button"
          className="mr-icon"
          aria-label={meetingId ? "Close meeting" : "Back"}
          onClick={() => {
            if (meetingId) setConfirmEnd(true)
            else onExit?.()
          }}
        >
          {meetingId ? <X size={18} /> : <ArrowLeft size={18} />}
        </button>
        <div className="mr-live">
          <i />
          <span>{meetingId ? `Live ${formatClock(elapsed)}` : "Lobby"}</span>
        </div>
        <div className="mr-title">
          <p>Management meeting</p>
          <span>{meetingId ? status : "The room is ready"}</span>
        </div>
        {quota ? <div className="mr-remain">{quota.exceeded ? "Live minutes used up" : formatMeetingRemaining(quota.remainingSeconds)}</div> : null}
        <button type="button" className="mr-help" onClick={() => setGuideOpen(true)}>
          <CircleHelp size={15} />
          Help
        </button>
      </div>

      {error ? <p className="mr-banner mr-error">{error}</p> : null}
      {activity && meetingId ? (
        <div className="mr-banner" role="status">
          <b>{activity.name}</b> {activity.label}
        </div>
      ) : null}
      {approval && meetingId ? (
        <div className="mr-approve" role="dialog" aria-label="Confirm this change">
          <p className="mr-kicker">Needs your confirmation</p>
          <b>{approval.name} recommends this change</b>
          <p>{approval.reason}</p>
          <div>
            <button type="button" className="mr-ghost" disabled={deciding} onClick={async () => {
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
            }}>Cancel</button>
            <button type="button" className="ok" disabled={deciding} onClick={async () => {
              setDeciding(true)
              try {
                const result = await decideApproval(approval.approvalId, "approve")
                setApproval(null)
                const note = (result as any)?.text || "Confirmed. The change is saved."
                setMessages((prev) => [...prev, { id: `c-${Date.now()}`, speakerKind: "system", content: String(note) }])
                setRoomActions((prev) => [{ id: `a-${Date.now()}`, text: String(note), ok: true }, ...prev])
              } catch (err: any) {
                setError(err.message || "Could not confirm that change")
              } finally {
                setDeciding(false)
              }
            }}>Confirm</button>
          </div>
        </div>
      ) : null}

      <div className="mr-body">
        {meetingId ? (
          <div className="mr-live-grid">
            <section className={`mr-stage ${ownerSpeaking ? "owner-speaking" : ""}`} data-agents={activeAgents.length}>
              <div className="mr-glow" aria-hidden="true" />
              <div className="mr-orbit">
                {others.map((agent) => (
                  <article key={agent.id} className={`mr-person ${agent.status !== "active" ? "offline" : ""} ${busy && speakingId !== agent.id ? "listening" : ""}`}>
                    <div className="mr-ring"><div className="mr-face"><MeetingAvatar name={agent.name} avatarUrl={agent.avatarUrl} /></div></div>
                    <b>{agent.name}</b>
                    <span>{agent.roleLabel}</span>
                    <span>{agent.status !== "active" ? "Offline" : busy ? "Listening" : "Available"}</span>
                  </article>
                ))}
              </div>
              {focusedAgent ? (
                <article className={`mr-person active ${!ownerSpeaking && speakingId === focusedAgent.id ? "speaking" : listening && !ownerSpeaking ? "listening" : ""} ${busy && !speakingId ? "thinking" : ""} ${activity ? "acting" : ""}`}>
                  <div className="mr-ring"><div className="mr-face"><MeetingAvatar name={focusedAgent.name} avatarUrl={focusedAgent.avatarUrl} large /></div></div>
                  <b>{focusedAgent.name}</b>
                  <span>{focusedAgent.roleLabel}</span>
                  <span>{activity ? "Acting" : !ownerSpeaking && speakingId === focusedAgent.id ? "Speaking" : busy ? "Thinking" : listening ? "Listening" : "Available"}</span>
                  {!ownerSpeaking && speakingId === focusedAgent.id ? (
                    <div className="mr-wave" aria-hidden="true">
                      {[0.4, 0.7, 1, 0.6, 0.35].map((weight, index) => (
                        <i key={index} style={{ height: `${Math.max(4, Math.round(audioLevel * 28 * weight))}px` }} />
                      ))}
                    </div>
                  ) : null}
                </article>
              ) : null}
              {captionsOn ? (
                <div className="mr-caption">
                  <em>{captionName || "Captions"}</em>
                  <p>{caption}</p>
                </div>
              ) : null}
              <div className={`mr-self ${ownerSpeaking ? "speaking" : listening ? "listening" : ""}`}>
                <div className="mr-ring"><div className="mr-face"><MeetingAvatar name="You" /></div></div>
                <div>
                  <b>You</b>
                  <div>{muted ? "Muted" : ownerSpeaking ? "Speaking" : listening ? "Listening" : "In the room"}</div>
                </div>
              </div>
            </section>
            <aside className={`mr-side ${showChat ? "open" : ""}`}>
              <h2>Transcript</h2>
              <div className="mr-feed" ref={feedRef}>
                {messages.length === 0 ? <p className="mr-empty">The meeting notes will appear here.</p> : messages.map((message) => (
                  <div key={message.id} className={`mr-bubble ${message.speakerKind === "owner" ? "me" : ""}`}>
                    <b>{message.speakerKind === "agent" ? message.agent?.name || "Agent" : message.speakerKind === "owner" ? "You" : "Room"}</b>
                    <span>{message.content}</span>
                  </div>
                ))}
              </div>
              <h2>Actions</h2>
              <div className="mr-actions">
                {pendingApprovals.slice(0, 3).map((row) => (
                  <div key={row.id} className="mr-action">! {row.agent?.name || "Agent"} · {row.action?.reason || row.action?.toolName || "Needs approval"}</div>
                ))}
                {roomActions.map((row) => (
                  <div key={row.id} className={`mr-action ${row.ok ? "ok" : ""}`}>{row.ok ? "✓" : "!"} {row.text}</div>
                ))}
                {!pendingApprovals.length && !roomActions.length ? <p className="mr-empty">Actions from this meeting will appear here.</p> : null}
              </div>
            </aside>
          </div>
        ) : (
          <div className="mr-lobby">
            <section className="mr-hero">
              <p className="mr-kicker">Management standup</p>
              <h1>{greetingForHour(new Date().getHours())}{hostName ? `, ${hostName}` : ""}</h1>
              <p>The coordinator will greet you, then wait. Ask someone by name when you are ready.</p>
              {lobbyState === "loading" ? <p className="mr-loading">Loading the room…</p> : null}
              {lobbyState === "error" ? <p className="mr-error">The lobby could not load. Try again in a moment.</p> : null}
              <div className="mr-people">
                <div className="mr-seat">
                  <div className="mr-ring"><div className="mr-face"><MeetingAvatar name="You" /></div></div>
                  <b>You</b>
                  <span>Host · Ready</span>
                </div>
                {activeAgents.map((agent) => (
                  <div key={agent.id} className="mr-seat">
                    <div className="mr-ring"><div className="mr-face"><MeetingAvatar name={agent.name} avatarUrl={agent.avatarUrl} /></div></div>
                    <b>{agent.name}</b>
                    <span>{agent.roleLabel} · Available</span>
                  </div>
                ))}
              </div>
              <div className="mr-attention">
                <p className="mr-kicker">Needs your attention ({attention.length})</p>
                {attention.length ? (
                  <ul>{attention.map((item) => <li key={item.id}>{item.title}</li>)}</ul>
                ) : (
                  <p className="mr-empty">Nothing is waiting for you right now.</p>
                )}
              </div>
              <button type="button" className="mr-join" disabled={busy || Boolean(quota?.exceeded) || lobbyState !== "ready"} onClick={() => void start(true)}>
                {busy ? "Joining…" : quota?.exceeded ? "Live minutes used up" : "Join meeting"}
              </button>
            </section>
            <aside className="mr-history">
              <h2>Previous meetings</h2>
              <div className="mr-history-scroll">
                {lobbyState === "loading" ? <p className="mr-loading">Loading history…</p> : null}
                {lobbyState === "ready" && history.length === 0 ? <p className="mr-empty">No meetings saved yet.</p> : null}
                {Object.entries(groupedHistory).map(([day, rows]) => (
                  <div key={day}>
                    <p className="mr-day">{day}</p>
                    {rows.map((row) => (
                      <button key={row.id} type="button" className="mr-event" onClick={() => void openMeeting(row.id).catch((err) => setError(err.message))}>
                        <time>{row.endedAt ? new Date(row.endedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "Meeting"} · {formatDuration(row.durationSeconds)}</time>
                        <b>{row.title || "Management meeting"}</b>
                        <p>{row.summary || "Short check-in, no decisions"}</p>
                        <span>{(row.participants || ["You"]).join(", ")}</span>
                        <span>{row.decisions?.length ? `${row.decisions.length} decision${row.decisions.length === 1 ? "" : "s"}` : "No decisions"} · {row.actionItems?.length ? `${row.actionItems.length} follow-up${row.actionItems.length === 1 ? "" : "s"}` : "No follow-ups"}</span>
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </aside>
          </div>
        )}
      </div>

      {offerEmail && meetingId ? (
        <button
          type="button"
          className="mr-banner"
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

      {meetingId ? (
        <div className="mr-bar">
          <button
            type="button"
            className={`mr-ctrl ${muted ? "" : listening ? "on" : ""}`}
            aria-label={muted ? "Unmute" : "Mute"}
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
          >
            {muted ? <MicOff size={18} /> : <Mic size={18} />}
            <span>{muted ? "Unmute" : "Mute"}</span>
          </button>
          <button type="button" className={`mr-ctrl ${captionsOn ? "on" : ""}`} onClick={() => setCaptionsOn((value) => !value)}>
            <Captions size={18} />
            <span>Captions</span>
          </button>
          <button type="button" className={`mr-ctrl ${showChat ? "on" : ""}`} aria-label="Notes" onClick={() => setShowChat((value) => !value)}>
            <NotebookPen size={18} />
            <span>Notes</span>
          </button>
          <form
            className="mr-ask"
            onSubmit={(event) => {
              event.preventDefault()
              void send(false)
            }}
          >
            <input value={text} disabled={busy} onChange={(e) => setText(e.target.value)} placeholder="Ask someone by name" aria-label="Ask someone by name" />
            <button type="submit" className="mr-send" disabled={busy || !text.trim()} aria-label="Send">
              <Send size={16} />
            </button>
          </form>
          <button type="button" className="mr-end" onClick={() => setConfirmEnd(true)}>
            <Phone size={16} style={{ transform: "rotate(135deg)" }} />
            <span>End</span>
          </button>
        </div>
      ) : null}

      {guideOpen ? (
        <div className="mr-modal" role="dialog" aria-modal="true" aria-label="How the meeting works" onClick={() => setGuideOpen(false)}>
          <div className="mr-dialog mr-guide" onClick={(event) => event.stopPropagation()}>
            <div className="mr-dialog-head">
              <div>
                <p className="mr-kicker">How this room works</p>
                <h3>The coordinator greets you, then waits.</h3>
              </div>
              <button type="button" className="mr-icon" aria-label="Close guide" onClick={() => setGuideOpen(false)}><X size={16} /></button>
            </div>
            <p>Join, hear one short greeting, then ask someone by name. A person speaks only when you address them, ask everyone, or follow up with the current speaker.</p>
            <ol className="mr-guide-steps">
              <li><b>Join</b><span>The coordinator says hello once, then the room waits for you.</span></li>
              <li><b>Ask by name</b><span>Say who you want, or ask everyone. Follow up with the person already speaking.</span></li>
              <li><b>Leave when done</b><span>End closes the standup. Notes stay in previous meetings.</span></li>
            </ol>
            <div className="mr-schedule">
              <p className="mr-kicker">Daily schedule</p>
              <label className="mr-schedule-row">
                <span>
                  <b>Daily invite</b>
                  <small>Remind the room at the meeting time.</small>
                </span>
                <input type="checkbox" checked={Boolean(settings?.meetingEnabled)} onChange={(e) => void saveSchedule({ meetingEnabled: e.target.checked })} />
              </label>
              <label className="mr-schedule-row">
                <span>
                  <b>Meeting time</b>
                  <small>Used for the daily invite.</small>
                </span>
                <input type="time" value={settings?.meetingTime || "09:00"} onChange={(e) => void saveSchedule({ meetingTime: e.target.value, meetingEnabled: true })} />
              </label>
            </div>
            <div className="mr-modal-actions">
              <button type="button" className="ok" onClick={() => setGuideOpen(false)}>Got it</button>
            </div>
          </div>
        </div>
      ) : null}

      {openHistory ? (
        <div className="mr-modal" role="dialog" aria-modal="true" aria-label="Meeting transcript" onClick={() => setOpenHistory(null)}>
          <div className="mr-dialog mr-transcript" onClick={(event) => event.stopPropagation()}>
            <div className="mr-dialog-head">
              <div>
                <p className="mr-kicker">Previous meeting</p>
                <h3>Meeting transcript</h3>
              </div>
              <button type="button" className="mr-icon" aria-label="Close transcript" onClick={() => setOpenHistory(null)}><X size={16} /></button>
            </div>
            <div className="mr-feed">
              {openHistory.messages.length ? openHistory.messages.map((message) => (
                <div key={message.id} className={`mr-bubble ${message.speakerKind === "owner" ? "me" : ""}`}>
                  <b>{message.speakerKind === "agent" ? message.agent?.name || "Agent" : message.speakerKind === "owner" ? "You" : "Room"}</b>
                  <span>{message.content}</span>
                </div>
              )) : <p className="mr-empty">No transcript was saved for this meeting.</p>}
            </div>
          </div>
        </div>
      ) : null}

      {confirmEnd ? (
        <div className="mr-modal" role="dialog" aria-modal="true" aria-label="End meeting" onClick={() => setConfirmEnd(false)}>
          <div className="mr-dialog mr-end-dialog" onClick={(event) => event.stopPropagation()}>
            <div className="mr-dialog-head">
              <div>
                <p className="mr-kicker">Leave the room</p>
                <h3>End this meeting?</h3>
              </div>
              <button type="button" className="mr-icon" aria-label="Keep talking" onClick={() => setConfirmEnd(false)}><X size={16} /></button>
            </div>
            <p>The team will stop listening, and this standup will close.</p>
            <div className="mr-modal-actions">
              <button type="button" className="mr-ghost" onClick={() => setConfirmEnd(false)}>Keep talking</button>
              <button type="button" className="mr-end" onClick={() => { setConfirmEnd(false); void leave() }}>End meeting</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}

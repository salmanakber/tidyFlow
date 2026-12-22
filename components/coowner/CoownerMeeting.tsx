"use client"

import { useEffect, useRef, useState } from "react"
import { ArrowLeft, Captions, CircleHelp, Mic, MicOff, NotebookPen, Phone, Send, X } from "lucide-react"
import { coownerGet, coownerSend, decideApproval, streamMeeting } from "@/lib/coowner/client"
import {
  getMeetingMicStream,
  listenForSpeech,
  releaseCallAudio,
  stopCloudSpeaking,
  stopVoiceCapture,
  voiceInputSupported,
  watchForBargeIn,
} from "@/lib/coowner/cloud-voice"
import { speakText } from "@/lib/coowner/browser-voice"
import { MeetingLiveController } from "@/lib/coowner/meeting-live"
import { wantsEndMeeting } from "@/lib/coowner/meeting-phrases"
import { DEFAULT_VOICE_START_TIMEOUT_MS, lateAudioBelongsToSkippedTurn, voiceStartTimeoutMs } from "@/lib/coowner/voice-timeout"
import type { LiveMinuteView } from "./LiveMinuteMeter"
import type { CoownerAgentView } from "./types"
import "./meeting-room.css"

type MeetingMessage = {
  id: string
  speakerKind: string
  content: string
  voiceUnavailable?: boolean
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
  messageId?: string
}

type HistoryRow = {
  id: number
  title?: string | null
  summary?: string | null
  endedAt?: string | null
  startedAt?: string | null
  durationSeconds?: number
  participants?: string[]
  decisions?: Array<{ text: string }> | null
  actionItems?: Array<{ title: string }> | null
}

type LiveSessionMint = {
  available: boolean
  wsUrl?: string
  model?: string
  vocabulary?: string[]
  reason?: string
  sessionId?: number | null
  openCount?: number
  voiceHint?: string
  voiceStartTimeoutMs?: number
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

function contextSummary(messages: MeetingMessage[]) {
  return messages
    .slice(-4)
    .map((row) => `${row.speakerKind === "owner" ? "Owner" : row.agent?.name || "Room"}: ${row.content}`)
    .join(" ")
    .slice(0, 400)
}

function voiceSimMode() {
  if (typeof window === "undefined") return ""
  return String((window as any).__tfwVoiceSim || "")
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
  const [history, setHistory] = useState<HistoryRow[]>([])
  const [hostName, setHostName] = useState("")
  const [attention, setAttention] = useState<Array<{ id: number; title: string; severity?: string }>>([])
  const [lobbyState, setLobbyState] = useState<"loading" | "ready" | "error">("loading")
  const [openHistory, setOpenHistory] = useState<{
    id: number
    title?: string | null
    summary?: string | null
    startedAt?: string | null
    endedAt?: string | null
    decisions?: Array<{ text: string }> | null
    actionItems?: Array<{ title: string }> | null
    messages: MeetingMessage[]
  } | null>(null)
  const [historyDrawer, setHistoryDrawer] = useState(false)
  const [historyPage, setHistoryPage] = useState(1)
  const [historyTotal, setHistoryTotal] = useState(0)
  const [historyRows, setHistoryRows] = useState<HistoryRow[]>([])
  const [audioLevel, setAudioLevel] = useState(0)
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
  const voiceSessionId = useRef<number | null>(null)
  const voiceAgentId = useRef<number | null>(null)
  const voiceOpening = useRef<Promise<boolean> | null>(null)
  const clientKey = useRef(typeof crypto !== "undefined" ? crypto.randomUUID() : String(Date.now()))
  const voiceTurn = useRef(0)
  const activeVoiceTurn = useRef(0)
  const voiceTimeoutMs = useRef(DEFAULT_VOICE_START_TIMEOUT_MS)
  const lastVoiceActivity = useRef(Date.now())
  const streamAbort = useRef<AbortController | null>(null)
  const messagesRef = useRef<MeetingMessage[]>([])
  const skippedTurns = useRef<number[]>([])

  const publishVoiceDebug = async () => {
    if (typeof window === "undefined") return
    let openCount = voiceSessionId.current ? 1 : 0
    if (meetingIdRef.current) {
      try {
        const status = await coownerGet<{ openCount: number }>(`/api/coowner/meetings/${meetingIdRef.current}/live-session`)
        openCount = status.openCount
      } catch {
        /* debug only */
      }
    }
    ;(window as any).__tfwMeetingVoice = {
      openCount,
      sessionId: voiceSessionId.current,
      agentId: voiceAgentId.current,
      skippedTurns: skippedTurns.current,
      timeoutMs: voiceTimeoutMs.current,
    }
  }

  const loadLobby = async () => {
    const [data, minutes] = await Promise.all([
      coownerGet<{ live: { id: number } | null; hostName?: string | null; attention?: Array<{ id: number; title: string; severity?: string }>; settings: MeetingSettings; history?: HistoryRow[] }>("/api/coowner/meetings"),
      coownerGet<LiveMinuteView>("/api/coowner/live-minutes").catch(() => null),
    ])
    setSettings(data.settings)
    setHistory((data.history || []).slice(0, 3))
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

  const closeVoiceSession = async (reason: string) => {
    const controller = liveVoice.current
    const usage = controller?.getUsage()
    controller?.close()
    liveVoice.current = null
    const sessionId = voiceSessionId.current
    const id = meetingIdRef.current
    voiceSessionId.current = null
    voiceAgentId.current = null
    setVoiceMode("fallback")
    if (id) {
      await coownerSend(`/api/coowner/meetings/${id}/live-session`, "POST", {
        action: "close",
        sessionId: sessionId || undefined,
        reason,
        inputTokens: usage?.inputTokens || 0,
        outputTokens: usage?.outputTokens || 0,
      }).catch(() => null)
    }
    void publishVoiceDebug()
  }

  useEffect(() => {
    messagesRef.current = messages
  }, [messages])

  useEffect(() => {
    const previous = document.body.style.overflow
    document.body.style.overflow = "hidden"
    void loadLobby().catch((err) => {
      setError(err.message)
      setLobbyState("error")
    })
    const leavePage = () => {
      void closeVoiceSession("page_leave")
    }
    window.addEventListener("pagehide", leavePage)
    window.addEventListener("beforeunload", leavePage)
    return () => {
      document.body.style.overflow = previous
      window.removeEventListener("pagehide", leavePage)
      window.removeEventListener("beforeunload", leavePage)
      liveRef.current = false
      listeningRef.current = false
      interrupted.current = true
      streamAbort.current?.abort()
      liveVoice.current?.skipTurn()
      liveVoice.current?.stopPlayback()
      void closeVoiceSession("page_leave")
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
      if (liveSessionId.current) {
        void coownerSend<{ quota: LiveMinuteView }>(`/api/coowner/live-sessions/${liveSessionId.current}`, "POST", { action: "heartbeat" })
          .then((next) => {
            setQuota(next.quota)
            if (next.quota.exceeded) {
              setError("This month’s live minutes are used up. Buy extra minutes to keep meeting.")
              void leave()
            }
          })
          .catch(() => null)
      }
      if (voiceSessionId.current && meetingIdRef.current) {
        const usage = liveVoice.current?.getUsage()
        void coownerSend(`/api/coowner/meetings/${meetingIdRef.current}/live-session`, "POST", {
          action: "heartbeat",
          sessionId: voiceSessionId.current,
          inputTokens: usage?.inputTokens || 0,
          outputTokens: usage?.outputTokens || 0,
        }).catch(() => null)
      }
      if (voiceSessionId.current && Date.now() - lastVoiceActivity.current > 90000) {
        void closeVoiceSession("idle_timeout")
      }
    }, 15000)
    return () => window.clearInterval(beat)
  }, [meetingId])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      if (confirmEnd) setConfirmEnd(false)
      else if (guideOpen) setGuideOpen(false)
      else if (openHistory) setOpenHistory(null)
      else if (historyDrawer) setHistoryDrawer(false)
      else if (showChat) setShowChat(false)
      else if (meetingIdRef.current) setConfirmEnd(true)
      else onExit?.()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [confirmEnd, guideOpen, onExit, openHistory, historyDrawer, showChat])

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

  const interruptAgent = () => {
    interrupted.current = true
    activeVoiceTurn.current += 1
    streamAbort.current?.abort()
    stopCloudSpeaking()
    liveVoice.current?.skipTurn()
    liveVoice.current?.stopPlayback()
    setSpeakingId(null)
  }

  const resetRoom = (label: string) => {
    liveRef.current = false
    listeningRef.current = false
    interrupted.current = true
    busyRef.current = false
    streamAbort.current?.abort()
    liveVoice.current?.skipTurn()
    liveVoice.current?.stopPlayback()
    void closeVoiceSession("meeting_ended")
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
    setShowChat(false)
    setError("")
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

  const markVoiceUnavailable = (messageId: string | undefined, reason: string) => {
    console.error("[AI Workforce] Voice unavailable", reason)
    setError(reason)
    if (!messageId) return
    setMessages((prev) => prev.map((row) => (row.id === messageId ? { ...row, voiceUnavailable: true } : row)))
  }

  const playLines = async (lines: SpokenLine[]) => {
    if (!liveRef.current) return
    interrupted.current = false
    voiceTurn.current += 1
    const turnId = voiceTurn.current
    activeVoiceTurn.current = turnId
    const stopWatch = liveVoice.current
      ? () => undefined
      : watchForBargeIn(() => {
          interruptAgent()
        })
    for (const line of lines) {
      if (!liveRef.current || interrupted.current || lateAudioBelongsToSkippedTurn(turnId, activeVoiceTurn.current)) break
      if (line.agentId) setSpeakingId(line.agentId)
      setCaptionName(line.name)
      setCaption(line.text)
      setStatus(`${line.name} is speaking`)
      lastVoiceActivity.current = Date.now()
      const sim = voiceSimMode()
      if (sim === "missing") {
        await new Promise((resolve) => window.setTimeout(resolve, voiceTimeoutMs.current))
        skippedTurns.current = [...skippedTurns.current, turnId]
        markVoiceUnavailable(line.messageId, `Voice did not start within ${voiceTimeoutMs.current}ms`)
        continue
      }
      if (line.agentId && meetingIdRef.current) {
        await ensureSpeakerSession(line.agentId)
      }
      if (lateAudioBelongsToSkippedTurn(turnId, activeVoiceTurn.current) || interrupted.current) break
      let spoken = false
      const language = agents.find((item) => item.id === line.agentId)?.language
      const speakFallback = async (reason: string) => {
        console.error("[AI Workforce] Live voice failed, using browser voice", reason)
        liveVoice.current?.skipTurn(turnId)
        liveVoice.current?.stopPlayback()
        stopCloudSpeaking()
        if (!liveRef.current || lateAudioBelongsToSkippedTurn(turnId, activeVoiceTurn.current) || interrupted.current) return false
        if (typeof window === "undefined" || !window.speechSynthesis) return false
        if (line.agentId) setSpeakingId(line.agentId)
        setCaptionName(line.name)
        setCaption(line.text)
        await speakText(line.text, line.gender, language)
        return !interrupted.current && !lateAudioBelongsToSkippedTurn(turnId, activeVoiceTurn.current)
      }
      if (!liveRef.current || interrupted.current) break
      if (liveVoice.current) {
        spoken = await liveVoice.current.speak(line.text, { timeoutMs: voiceTimeoutMs.current, turnId })
        if (!liveRef.current || interrupted.current) break
        if (!spoken) spoken = await speakFallback("Live voice did not return audio")
      } else {
        spoken = await speakFallback("Gemini Live is not connected")
      }
      if (!liveRef.current || interrupted.current) break
      if (sim === "late") {
        skippedTurns.current = [...skippedTurns.current, turnId]
        activeVoiceTurn.current = turnId + 1
        window.setTimeout(() => {
          if (lateAudioBelongsToSkippedTurn(turnId, activeVoiceTurn.current)) {
            stopCloudSpeaking()
            liveVoice.current?.stopPlayback()
          }
        }, 800)
        markVoiceUnavailable(line.messageId, "Late audio from a skipped turn was discarded")
        spoken = false
      }
      if (!spoken && !interrupted.current) {
        skippedTurns.current = [...skippedTurns.current, turnId]
        if (!sim) markVoiceUnavailable(line.messageId, "Voice unavailable")
      }
      if (interrupted.current) break
    }
    stopWatch()
    if (!interrupted.current) {
      setSpeakingId(null)
      setCaption("")
      setCaptionName("")
      if (liveRef.current) setStatus(mutedRef.current ? "Muted" : "Your turn")
    }
    void publishVoiceDebug()
  }

  const applyTurn = async (id: number, message: string, voice: boolean, kickoff = false) => {
    if (busyRef.current) interruptAgent()
    setBusy(true)
    busyRef.current = true
    setError("")
    setRoleSwitch("")
    const spoken: SpokenLine[] = []
    let ended = false
    let heard = ""
    const abort = new AbortController()
    streamAbort.current = abort
    try {
      await streamMeeting(
        id,
        message,
        (evt) => {
          if (!liveRef.current) return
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
          }
          if (evt.type === "tool_started") {
            const agent = agents.find((item) => item.id === Number(evt.agentId))
            setActivity({ name: agent?.name || "Agent", label: activityLabel(String(evt.tool || "")) })
          }
          if (evt.type === "tool_finished") {
            setActivity(null)
            setRoomActions((prev) => [{ id: `t-${Date.now()}`, text: String(evt.summary || evt.tool || "Action finished"), ok: evt.ok !== false }, ...prev].slice(0, 8))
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
            const messageId = `a-${evt.agentId}-${Date.now()}`
            const line = {
              text: reply,
              agentId: Number(evt.agentId),
              name: String(evt.name || agent?.name || "Agent"),
              gender: agent?.gender || "female" as const,
              messageId,
            }
            spoken.push(line)
            setActivity(null)
            setCaption(reply)
            setMessages((prev) => [
              ...prev,
              {
                id: messageId,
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
        abort.signal,
        voice ? "voice" : "text",
        kickoff
      )
      if (!liveRef.current) return
      if (ended) {
        resetRoom("Meeting ended")
        return
      }
      if ((voice || kickoff) && spoken.length) {
        void playLines(spoken)
      } else {
        setSpeakingId(null)
        setCaption("")
      }
      if (interrupted.current && liveRef.current && meetingIdRef.current) {
        const said = bargeText.current
        bargeText.current = ""
        interrupted.current = false
        if (said) {
          setBusy(false)
          busyRef.current = false
          await applyTurn(meetingIdRef.current, said, true)
          return
        }
      }
      if (liveRef.current) setStatus(mutedRef.current ? "Muted" : "Your turn")
    } catch (err: any) {
      if (err?.name !== "AbortError") setError(err.message || "Could not run the meeting")
    } finally {
      setBusy(false)
      busyRef.current = false
    }
  }

  const startLiveVoice = async (id: number, agentId?: number | null) => {
    if (voiceOpening.current) return voiceOpening.current
    const run = (async () => {
      const fallbackToCloud = (listen = false) => {
        void closeVoiceSession("fallback")
        if (listen && liveRef.current && !mutedRef.current) startListening()
      }
      try {
        if (liveVoice.current || voiceSessionId.current) {
          await closeVoiceSession(agentId && voiceAgentId.current && voiceAgentId.current !== agentId ? "speaker_change" : "replaced")
        }
        const session = await coownerSend<LiveSessionMint>(`/api/coowner/meetings/${id}/live-session`, "POST", {
          agentId: agentId || undefined,
          clientKey: clientKey.current,
          contextSummary: contextSummary(messagesRef.current),
        })
        if (session.voiceStartTimeoutMs) voiceTimeoutMs.current = voiceStartTimeoutMs(session.voiceStartTimeoutMs)
        if (!session.available || !session.wsUrl || !session.model || !session.sessionId) {
          setVoiceMode("fallback")
          if (session.reason) console.error("[AI Workforce] Live voice unavailable", session.reason)
          void publishVoiceDebug()
          return false
        }
        voiceSessionId.current = session.sessionId
        voiceAgentId.current = agentId || null
        const vocabulary = session.vocabulary || agents.map((agent) => agent.name)
        const stream = await getMeetingMicStream()
        const controller = new MeetingLiveController({
          onReady: () => setVoiceMode("live"),
          onFailed: (reason) => {
            console.error("[AI Workforce] Live voice failed", reason)
            fallbackToCloud(true)
          },
          onDisconnected: () => {
            fallbackToCloud(true)
          },
          onVoiceError: (reason) => {
            console.error("[AI Workforce] Voice error", reason)
          },
          onSpeechStart: () => {
            lastVoiceActivity.current = Date.now()
            setSpeakingId("owner")
            setCaptionName("You")
            setStatus("Hearing you…")
            interruptAgent()
          },
          onInterrupted: () => {
            interruptAgent()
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
          onTranscript: (spoken, final) => {
            lastVoiceActivity.current = Date.now()
            setCaption(spoken)
            setCaptionName("You")
            setSpeakingId("owner")
            if (!final) return
            if (!liveRef.current) return
            if (busyRef.current) {
              bargeText.current = spoken
              interruptAgent()
              return
            }
            if (meetingIdRef.current && !mutedRef.current) {
              stopListening()
              void applyTurn(meetingIdRef.current, spoken, true).then(() => {
                if (liveRef.current && !mutedRef.current) startListening()
              })
            }
          },
        })
        const speaker = agents.find((item) => item.id === agentId)
        liveVoice.current = controller
        await controller.start({
          wsUrl: session.wsUrl,
          model: session.model,
          stream,
          vocabulary,
          voiceHint: session.voiceHint,
          startTimeoutMs: voiceTimeoutMs.current,
          kind: "meeting",
          meetingId: id,
          sessionId: session.sessionId,
          agentId: agentId || null,
          gender: speaker?.gender || null,
        })
        if (!liveRef.current) {
          controller.close()
          if (liveVoice.current === controller) liveVoice.current = null
          return false
        }
        lastVoiceActivity.current = Date.now()
        setVoiceMode("live")
        void publishVoiceDebug()
        return true
      } catch (err: any) {
        console.error("[AI Workforce] Live voice start failed", err)
        fallbackToCloud()
        return false
      }
    })()
    voiceOpening.current = run
    try {
      return await run
    } finally {
      voiceOpening.current = null
    }
  }

  const ensureSpeakerSession = async (agentId: number) => {
    if (!meetingIdRef.current) return false
    if (liveVoice.current && voiceAgentId.current === agentId && voiceSessionId.current) return true
    return startLiveVoice(meetingIdRef.current, agentId)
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
          lastVoiceActivity.current = Date.now()
          setSpeakingId("owner")
          setCaptionName("You")
          setCaption("Listening…")
          setStatus("Hearing you…")
          interruptAgent()
        },
      })
      if (!liveRef.current || mutedRef.current || !listeningRef.current) return
      if (said && meetingIdRef.current) {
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
    if (busyRef.current) return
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
      const coordinator = activeAgents.find((agent) => agent.role === "insights") || activeAgents[0]
      const liveReady = await startLiveVoice(meeting.id, coordinator?.id)
      setBusy(false)
      busyRef.current = false
      if (kickoff && !(detail.messages || []).length) {
        setStatus("The team is joining")
        void applyTurn(meeting.id, "Joined the meeting", true, true)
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
    if (!message || !meetingId) return
    setText("")
    interruptAgent()
    stopListening()
    await applyTurn(meetingId, message, voice || wantsEndMeeting(message))
    if (liveRef.current && !muted && meetingIdRef.current) startListening()
  }

  const toggleMute = () => {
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
  }

  const saveSchedule = async (patch: Partial<MeetingSettings>) => {
    const next = await coownerSend<MeetingSettings>("/api/coowner/settings", "PATCH", patch)
    setSettings((prev) => ({ ...(prev as MeetingSettings), ...next, ...patch }))
  }

  const openMeeting = async (id: number) => {
    const detail = await coownerGet<any>(`/api/coowner/meetings/${id}`)
    const listed = history.find((row) => row.id === id) || historyRows.find((row) => row.id === id)
    setOpenHistory({
      id,
      title: listed?.title || detail.title,
      summary: listed?.summary || detail.summary,
      startedAt: listed?.startedAt || detail.startedAt,
      endedAt: listed?.endedAt || detail.endedAt,
      decisions: listed?.decisions || detail.decisions,
      actionItems: listed?.actionItems || detail.actionItems,
      messages: (detail.messages || []).map((row: any) => ({
        id: String(row.id),
        speakerKind: row.speakerKind,
        content: row.content,
        agent: row.agent,
      })),
    })
  }

  const loadHistoryPage = async (page: number) => {
    const data = await coownerGet<{ items: HistoryRow[]; total: number; page: number }>(`/api/coowner/meetings/history?page=${page}&pageSize=8`)
    setHistoryRows(data.items || [])
    setHistoryTotal(data.total || 0)
    setHistoryPage(data.page || page)
  }

  const ownerSpeaking = speakingId === "owner"
  const latestHistory = history.slice(0, 3)
  const tileCols = activeAgents.length > 6 ? 3 : activeAgents.length > 0 ? 2 : 1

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
            <section className={`mr-stage ${ownerSpeaking ? "owner-speaking" : ""}`} data-agents={activeAgents.length} data-cols={tileCols}>
              <div className="mr-grid">
                <article className={`mr-tile mr-person ${ownerSpeaking ? "speaking" : listening ? "listening" : ""}`}>
                  {ownerSpeaking ? <div className="mr-talk">{caption && captionName === "You" ? caption : "Speaking"}</div> : null}
                  <div className="mr-ring"><div className="mr-face"><MeetingAvatar name="You" /></div></div>
                  <b>You</b>
                  <span>Host</span>
                  <button
                    type="button"
                    className={`mr-mic ${muted ? "off" : ""}`}
                    aria-label={muted ? "Unmute microphone" : "Mute microphone"}
                    onClick={toggleMute}
                  >
                    {muted ? <MicOff size={14} /> : <Mic size={14} />}
                    {muted ? "Muted" : ownerSpeaking ? "Speaking" : listening ? "Listening" : "In the room"}
                  </button>
                </article>
                {activeAgents.map((agent) => {
                  const speaking = !ownerSpeaking && speakingId === agent.id
                  const thinking = busy && !speakingId && speakingId !== agent.id
                  const state = agent.status !== "active" ? "offline" : speaking ? "speaking" : thinking ? "thinking" : listening ? "listening" : ""
                  return (
                    <article key={agent.id} className={`mr-tile mr-person ${state} ${speaking ? "active" : ""}`}>
                      {speaking ? <div className="mr-talk">{captionName === agent.name && caption ? caption : `${agent.name} is speaking`}</div> : null}
                      <div className="mr-ring"><div className="mr-face"><MeetingAvatar name={agent.name} avatarUrl={agent.avatarUrl} /></div></div>
                      <b>{agent.name}</b>
                      <span>{agent.roleLabel}</span>
                      {speaking ? (
                        <div className="mr-wave" aria-hidden="true">
                          {[0.4, 0.7, 1, 0.6, 0.35].map((weight, index) => (
                            <i key={index} style={{ height: `${Math.max(4, Math.round(audioLevel * 28 * weight) || 8)}px` }} />
                          ))}
                        </div>
                      ) : null}
                      <button type="button" className={`mr-mic ${agent.status !== "active" ? "off" : ""}`} aria-label={`${agent.name} microphone`} disabled>
                        {agent.status !== "active" ? <MicOff size={14} /> : <Mic size={14} />}
                        {agent.status !== "active" ? "Offline" : activity && speaking ? "Acting" : speaking ? "Speaking" : thinking ? "Thinking" : listening ? "Listening" : "Available"}
                      </button>
                    </article>
                  )
                })}
              </div>
              {captionsOn && caption ? (
                <div className="mr-caption" role="status">
                  <em>{captionName || "Speaker"}</em>
                  <p>{caption}</p>
                </div>
              ) : null}
            </section>
            <aside className={`mr-side ${showChat ? "open" : ""}`}>
              <div className="mr-side-head">
                <h2>Transcript</h2>
                <button type="button" className="mr-icon mr-side-close" aria-label="Close transcript" onClick={() => setShowChat(false)}><X size={16} /></button>
              </div>
              <div className="mr-feed" ref={feedRef}>
                {messages.length === 0 ? <p className="mr-empty">The meeting notes will appear here.</p> : messages.map((message) => (
                  <div key={message.id} className={`mr-bubble ${message.speakerKind === "owner" ? "me" : ""}`}>
                    <b>{message.speakerKind === "agent" ? message.agent?.name || "Agent" : message.speakerKind === "owner" ? "You" : "Room"}</b>
                    <span>{message.content}</span>
                    {message.voiceUnavailable ? <em className="mr-voice-miss">Voice unavailable</em> : null}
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
              <div className="mr-hero-scroll">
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
                    <ul>{attention.slice(0, 3).map((item) => <li key={item.id}>{item.title}</li>)}</ul>
                  ) : (
                    <p className="mr-empty">Nothing is waiting for you right now.</p>
                  )}
                </div>
              </div>
              <button type="button" className="mr-join" disabled={busy || Boolean(quota?.exceeded) || lobbyState !== "ready"} onClick={() => void start(true)}>
                {busy ? "Joining…" : quota?.exceeded ? "Live minutes used up" : "Join meeting"}
              </button>
            </section>
            <aside className="mr-history">
              <div className="mr-history-head">
                <h2>Previous meetings</h2>
                <button type="button" className="mr-text-btn" onClick={() => { setHistoryDrawer(true); void loadHistoryPage(1).catch((err) => setError(err.message)) }}>View all</button>
              </div>
              <div className="mr-history-scroll">
                {lobbyState === "loading" ? <p className="mr-loading">Loading history…</p> : null}
                {lobbyState === "ready" && latestHistory.length === 0 ? <p className="mr-empty">No meetings saved yet.</p> : null}
                {latestHistory.map((row) => (
                  <article key={row.id} className="mr-event">
                    <time>{row.endedAt ? new Date(row.endedAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "Meeting"} · {formatDuration(row.durationSeconds)}</time>
                    <b>{row.title || "Management meeting"}</b>
                    <p>{row.summary || "Short check-in, no decisions"}</p>
                    <button type="button" className="mr-text-btn" onClick={() => void openMeeting(row.id).catch((err) => setError(err.message))}>Read more</button>
                  </article>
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
            onClick={toggleMute}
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
            <input
              value={text}
              onChange={(e) => {
                setText(e.target.value)
                if (e.target.value) interruptAgent()
              }}
              placeholder="Ask someone by name"
              aria-label="Ask someone by name"
            />
            <button type="submit" className="mr-send" disabled={!text.trim()} aria-label="Send">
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
        <div className="mr-modal" role="dialog" aria-modal="true" aria-label="Meeting details" onClick={() => setOpenHistory(null)}>
          <div className="mr-dialog mr-transcript" onClick={(event) => event.stopPropagation()}>
            <div className="mr-dialog-head">
              <div>
                <p className="mr-kicker">Previous meeting</p>
                <h3>{openHistory.title || "Management meeting"}</h3>
              </div>
              <button type="button" className="mr-icon" aria-label="Close transcript" onClick={() => setOpenHistory(null)}><X size={16} /></button>
            </div>
            <p>{openHistory.summary || "Short check-in, no decisions"}</p>
            <p className="mr-empty">
              {openHistory.endedAt ? new Date(openHistory.endedAt).toLocaleString() : "Earlier"}
              {openHistory.decisions?.length ? ` · ${openHistory.decisions.length} decision${openHistory.decisions.length === 1 ? "" : "s"}` : " · No decisions"}
              {openHistory.actionItems?.length ? ` · ${openHistory.actionItems.length} follow-up${openHistory.actionItems.length === 1 ? "" : "s"}` : " · No follow-ups"}
            </p>
            {openHistory.decisions?.length ? (
              <ul className="mr-detail-list">{openHistory.decisions.map((row, index) => <li key={`d-${index}`}>{row.text}</li>)}</ul>
            ) : null}
            {openHistory.actionItems?.length ? (
              <ul className="mr-detail-list">{openHistory.actionItems.map((row, index) => <li key={`a-${index}`}>{row.title}</li>)}</ul>
            ) : null}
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

      {historyDrawer ? (
        <div className="mr-drawer-scrim" onClick={() => setHistoryDrawer(false)}>
          <aside className="mr-drawer" role="dialog" aria-modal="true" aria-label="All meetings" onClick={(event) => event.stopPropagation()}>
            <div className="mr-dialog-head">
              <div>
                <p className="mr-kicker">Meeting history</p>
                <h3>All previous meetings</h3>
              </div>
              <button type="button" className="mr-icon" aria-label="Close history" onClick={() => setHistoryDrawer(false)}><X size={16} /></button>
            </div>
            <div className="mr-history-scroll">
              {historyRows.length === 0 ? <p className="mr-empty">No meetings saved yet.</p> : historyRows.map((row) => (
                <article key={row.id} className="mr-event">
                  <time>{row.endedAt ? new Date(row.endedAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "Meeting"}</time>
                  <b>{row.title || "Management meeting"}</b>
                  <p>{row.summary || "Short check-in, no decisions"}</p>
                  <button type="button" className="mr-text-btn" onClick={() => void openMeeting(row.id).catch((err) => setError(err.message))}>Read more</button>
                </article>
              ))}
            </div>
            <div className="mr-pager">
              <button type="button" className="mr-ghost" disabled={historyPage <= 1} onClick={() => void loadHistoryPage(historyPage - 1)}>Previous</button>
              <span>Page {historyPage} · {historyTotal}</span>
              <button type="button" className="mr-ghost" disabled={historyPage * 8 >= historyTotal} onClick={() => void loadHistoryPage(historyPage + 1)}>Next</button>
            </div>
          </aside>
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

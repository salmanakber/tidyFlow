"use client"

import { useEffect, useRef, useState } from "react"
import { ArrowLeft, ArrowRight, Captions, CircleHelp, LayoutGrid, Mic, MicOff, Moon, Send, Sparkles, Sun, X } from "lucide-react"
import { coownerGet, coownerSend, decideApproval, streamMeeting } from "@/lib/coowner/client"
import {
  getMeetingMicStream,
  listenForSpeech,
  releaseCallAudio,
  prefetchSpeakLead,
  speakCloud,
  stopCloudSpeaking,
  stopVoiceCapture,
  voiceInputSupported,
  watchForBargeIn,
} from "@/lib/coowner/cloud-voice"
import { MeetingLiveController } from "@/lib/coowner/meeting-live"
import { wantsEndMeeting } from "@/lib/coowner/meeting-phrases"
import { DEFAULT_VOICE_START_TIMEOUT_MS, voiceStartTimeoutMs } from "@/lib/coowner/voice-timeout"
import type { LiveMinuteView } from "./LiveMinuteMeter"
import { avatarLookFor } from "@/lib/coowner/avatar"
import type { CoownerAgentView } from "./types"
import { isMcpConnectorAgent } from "@/lib/coowner/mcp-agent"
import { localizedWelcome } from "@/lib/coowner/languages"
import { setActiveVoiceChannel, VoiceChannel } from "@/lib/coowner/voice-channel"
import { voiceDiag } from "@/lib/coowner/voice-diag"
import "./meeting-room.css"
import { tx, useTx } from "@/i18n/useTx"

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
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
}

function greetingForHour(hour: number) {
  if (hour < 12) return tx("Good morning")
  if (hour < 17) return tx("Good afternoon")
  return tx("Good evening")
}

function formatDuration(seconds?: number) {
  const safe = Math.max(0, Math.floor(seconds || 0))
  const hours = Math.floor(safe / 3600)
  const minutes = Math.floor((safe % 3600) / 60)
  const rest = safe % 60
  if (hours) return `${hours}h ${minutes}m`
  return minutes ? `${minutes}m ${rest}s` : `${rest}s`
}

const AVATAR_TONES = ["av-navy", "av-teal", "av-slate", "av-amber", "av-emerald"]

function meetingPhotoUrl(agent?: { avatarUrl?: string | null; avatarType?: string | null } | null) {
  if (!agent?.avatarUrl) return null
  return avatarLookFor({ avatarType: agent.avatarType, avatarUrl: agent.avatarUrl }) === "photo" ? agent.avatarUrl : null
}

function validApprovalId(value: unknown) {
  const id = Number(value)
  return Number.isInteger(id) && id > 0 ? id : 0
}

async function resolvePendingApprovalId(preferred?: unknown) {
  const known = validApprovalId(preferred)
  if (known) return known
  const pending = await coownerGet<Array<{ id: number }>>("/api/coowner/approvals").catch(() => [])
  return validApprovalId(pending?.[0]?.id)
}

function MeetingAvatar({
  name,
  avatarUrl,
  avatarType,
}: {
  name: string
  avatarUrl?: string | null
  avatarType?: string | null
  large?: boolean
}) {
  const photo = meetingPhotoUrl({ avatarUrl, avatarType })
  if (photo) return <img src={photo} alt="" />
  return <>{(name || "?").slice(0, 1).toUpperCase()}</>
}

function TidyFlowLogo() {
  const tx = useTx()
  return (
    <svg className="logo-svg" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <rect x="2" y="2" width="96" height="96" rx="26" fill="#243B67" />
      <path d="M22 21H78V31C78 38.5 72.5 43 65 43H56V49H41V37H22V21Z" fill="#FFC107" />
      <path d="M41 66H56V81C56 82.6 54.6 84 53 84H44C42.4 84 41 82.6 41 81V66Z" fill="#FFC107" />
      <path d="M72 52C52 52 38 51.5 31 54.5C23.5 57.8 24 68 25.5 77.5C30.5 70.5 34.5 64 42 63C49.5 62 61 62.5 72 62.5V52Z" fill="#FFFFFF" />
      <circle cx="80" cy="56" r="8.5" fill="#FFC107" />
    </svg>
  )
}

function avatarTone(index: number) {
  return AVATAR_TONES[index % AVATAR_TONES.length]
}

function activityLabel(tool: string) {
  if (tool.includes("supply")) return tool.startsWith("update") ? tx("Updating supplies") : tx("Checking supplies")
  if (tool.includes("job") || tool.includes("overview") || tool.includes("snapshot")) return tx("Checking today’s jobs")
  if (tool.includes("invoice") || tool.includes("revenue")) return tx("Checking the books")
  if (tool.includes("booking") || tool.includes("client")) return tx("Checking customers")
  if (tool.includes("cleaner") || tool.includes("assign")) return tx("Checking the crew")
  if (tool.includes("issue")) return tx("Checking open issues")
  return tx("Working on that now")
}

function normalizeSpeech(value: string) {
  return value.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim()
}

function looksLikeEcho(heard: string, spoken: string) {
  const left = normalizeSpeech(heard)
  const right = normalizeSpeech(spoken)
  if (!left || !right) return false
  if (right.includes(left) || left.includes(right)) return true
  const heardWords = left.split(" ").filter((word) => word.length > 2)
  if (heardWords.length < 3) return false
  const spokenWords = new Set(right.split(" "))
  return heardWords.filter((word) => spokenWords.has(word)).length / heardWords.length >= 0.7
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
  const tx = useTx()
  const activeAgents = agents.filter((agent) => agent.status === "active" && !isMcpConnectorAgent(agent))
  const [settings, setSettings] = useState<MeetingSettings | null>(null); const [meetingId, setMeetingId] = useState<number | null>(null); const [messages, setMessages] = useState<MeetingMessage[]>([])
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState(() => tx("Ready when you are"))
  const [error, setError] = useState("")
  const [listening, setListening] = useState(false)
  const [muted, setMuted] = useState(false)
  const [speakingId, setSpeakingId] = useState<number | "owner" | null>(null)
  const [offerEmail, setOfferEmail] = useState(false)
  const [captionsOn, setCaptionsOn] = useState(true)
  const [caption, setCaption] = useState("")
  const [captionName, setCaptionName] = useState("")
  const [showChat, setShowChat] = useState(true)
  const [sidebarTab, setSidebarTab] = useState<"copilot" | "chat" | "people">("copilot"); const [layoutMode, setLayoutMode] = useState<"grid" | "spotlight">("grid"); const [darkTheme, setDarkTheme] = useState(false); const [briefFirstId, setBriefFirstId] = useState<number | null>(null); const [flaggedIds, setFlaggedIds] = useState<number[]>([])
  const [toast, setToast] = useState("")
  const [elapsed, setElapsed] = useState(0)
  const [guideOpen, setGuideOpen] = useState(false)
  const [confirmEnd, setConfirmEnd] = useState(false)
  const [quota, setQuota] = useState<LiveMinuteView | null>(null); const [activity, setActivity] = useState<{ name: string; label: string } | null>(null); const [approval, setApproval] = useState<{ approvalId: number; tool: string; reason: string; name: string } | null>(null); const [permissionAsk, setPermissionAsk] = useState<{
    agentId: number
    name: string
    tool: string
    capability: string
    reason: string
    args?: Record<string, unknown>
  } | null>(null); const [roleSwitch, setRoleSwitch] = useState(""); const [deciding, setDeciding] = useState(false); const [voiceMode, setVoiceMode] = useState<"live" | "fallback">("fallback"); const [fallbackVoice, setFallbackVoice] = useState(""); const [pendingApprovals, setPendingApprovals] = useState<Array<{ id: number; agent?: { name: string }; action?: { toolName?: string; reason?: string } }>>([]); const [history, setHistory] = useState<HistoryRow[]>([]); const [hostName, setHostName] = useState(""); const [attention, setAttention] = useState<Array<{ id: number; title: string; severity?: string }>>([]); const [lobbyState, setLobbyState] = useState<"loading" | "ready" | "error">("loading"); const [openHistory, setOpenHistory] = useState<{
    id: number
    title?: string | null
    summary?: string | null
    startedAt?: string | null
    endedAt?: string | null
    decisions?: Array<{ text: string }> | null
  actionItems?: Array<{ title: string }> | null
    messages: MeetingMessage[]
  } | null>(null); const [historyDrawer, setHistoryDrawer] = useState(false); const [historyPage, setHistoryPage] = useState(1); const [historyTotal, setHistoryTotal] = useState(0); const [historyRows, setHistoryRows] = useState<HistoryRow[]>([]); const [audioLevel, setAudioLevel] = useState(0); const [roomActions, setRoomActions] = useState<Array<{ id: string; text: string; ok?: boolean }>>([]); const latencyLog = useRef<Array<{ textSentAt: number; firstAudioAt: number | null; playbackStartedAt: number | null }>>([]); const liveSessionId = useRef<number | null>(null); const listeningRef = useRef(false); const liveRef = useRef(false); const mutedRef = useRef(false); const busyRef = useRef(false); const meetingIdRef = useRef<number | null>(null); const feedRef = useRef<HTMLDivElement>(null); const joined = useRef(false); const startedAt = useRef<number | null>(null); const liveVoice = useRef<MeetingLiveController | null>(null); const cutOff = useRef(false); const voiceSessionId = useRef<number | null>(null); const voiceAgentId = useRef<number | null>(null); const voiceGender = useRef<string | null>(null); const voiceOpening = useRef<Promise<boolean> | null>(null)
  const clientKey = useRef(typeof crypto !== "undefined" ? crypto.randomUUID() : String(Date.now()))
  const voiceChannel = useRef<VoiceChannel | null>(null)
  const greeted = useRef(false)
  const streamingSpeak = useRef(false)
  const pendingSpeak = useRef("")
  const speakReady = useRef<Promise<boolean>>(Promise.resolve(false))
  const [thinkingId, setThinkingId] = useState<number | null>(null)
  const listeningEpoch = useRef(0)
  const lobbyEpoch = useRef(0)
  const voiceTimeoutMs = useRef(DEFAULT_VOICE_START_TIMEOUT_MS)
  const captionBar = useRef<HTMLDivElement>(null)
  const lastVoiceActivity = useRef(Date.now())
  const lastAgentSpeechAt = useRef(0)
  const lastAgentSpeech = useRef("")
  const streamAbort = useRef<AbortController | null>(null); const skippedTurns = useRef<number[]>([])

  const publishVoiceDebug = async () => {
    if (typeof window === "undefined") return
    const openCount = voiceSessionId.current ? 1 : 0
    ;(window as any).__tfwMeetingVoice = {
      openCount,
      sessionId: voiceSessionId.current,
      agentId: voiceAgentId.current,
      skippedTurns: skippedTurns.current,
      timeoutMs: voiceTimeoutMs.current,
    }
  }

  const loadLobby = async () => {
    const epoch = ++lobbyEpoch.current
    const [data, minutes] = await Promise.all([
      coownerGet<{ live: { id: number } | null; hostName?: string | null; attention?: Array<{ id: number; title: string; severity?: string }>; settings: MeetingSettings; history?: HistoryRow[] }>("/api/coowner/meetings"),
      coownerGet<LiveMinuteView>("/api/coowner/live-minutes").catch(() => null),
    ])
    if (epoch !== lobbyEpoch.current) return
    setSettings(data.settings)
    setHistory((data.history || []).slice(0, 3))
    setHostName(data.hostName || "")
    setAttention(
      (data.attention || []).filter((item, index, rows) => rows.findIndex((row) => row.title === item.title) === index)
    )
    if (!data.live) setLobbyState("ready")
    if (minutes) setQuota(minutes)
    if (data.live) {
      joined.current = true
      const started = await coownerSend<{ session: { id: number }; quota: LiveMinuteView }>("/api/coowner/live-sessions", "POST", {
        kind: "meeting",
        refId: data.live.id,
      })
      if (epoch !== lobbyEpoch.current) {
        void coownerSend(`/api/coowner/live-sessions/${started.session.id}`, "POST", { action: "end" }).catch(() => null)
        return
      }
      liveSessionId.current = started.session.id
      setQuota(started.quota)
      setMeetingId(data.live.id)
      meetingIdRef.current = data.live.id
      const detail = await coownerGet<any>(`/api/coowner/meetings/${data.live.id}`)
      if (epoch !== lobbyEpoch.current) return
      setMessages(
        (detail.messages || []).map((row: any) => ({
          id: String(row.id),
          speakerKind: row.speakerKind,
          content: row.content,
          agent: row.agent,
        }))
      )
      setOfferEmail(Boolean(detail.offerEmail))
      setStatus(detail.messages?.length ? tx("Meeting in progress") : tx("Ready to join"))
      liveRef.current = true
      startedAt.current = Date.now()
      const coordinator = activeAgents.find((agent) => agent.role === "insights") || activeAgents[0]
      await openVoiceChannel(coordinator?.id)
      if (!liveRef.current) return
      setLobbyState("ready")
      if (!(detail.messages || []).length) await greetOnce()
      if (voiceChannel.current?.connected) startListening()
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
    voiceGender.current = null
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
    const previous = document.body.style.overflow
    document.body.style.overflow = "hidden"
    const preferDark = localStorage.getItem("tidyflow-theme") === "dark"
    setDarkTheme(preferDark)
    document.documentElement.classList.toggle("dark", preferDark)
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
      lobbyEpoch.current++
      document.body.style.overflow = previous
      window.removeEventListener("pagehide", leavePage)
      window.removeEventListener("beforeunload", leavePage)
      liveRef.current = false
      listeningRef.current = false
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
              setError(tx("This month’s live minutes are used up. Buy extra minutes to keep meeting."))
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
      if (voiceSessionId.current && mutedRef.current && !busyRef.current && Date.now() - lastVoiceActivity.current > 90000) {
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
    const node = captionBar.current
    if (node) node.scrollTop = node.scrollHeight
  }, [caption, captionsOn])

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
    const pending = streamAbort.current
    if (!pending || pending.signal.aborted) return
    cutOff.current = true
    pending.abort()
    liveVoice.current?.skipTurn()
    voiceChannel.current?.interrupt()
    streamingSpeak.current = false
    stopCloudSpeaking()
    setSpeakingId(null)
    setThinkingId(null)
    setActivity(null)
    setCaption("")
    setCaptionName("")
    setStatus(mutedRef.current ? tx("Muted") : tx("Your turn"))
    busyRef.current = false
    setBusy(false)
    if (liveRef.current && !mutedRef.current) startListening()
  }

  const resetRoom = (label: string) => {
    liveRef.current = false
    listeningRef.current = false
    cutOff.current = false
    setThinkingId(null)
    setBusy(false)
    busyRef.current = false
    streamAbort.current?.abort()
    liveVoice.current?.skipTurn()
    liveVoice.current?.stopPlayback()
    void closeVoiceSession("meeting_ended")
    stopVoiceCapture(true)
    releaseCallAudio()
    stopCloudSpeaking()
    voiceChannel.current?.close()
    voiceChannel.current = null
    setActiveVoiceChannel(null)
    greeted.current = false
    streamingSpeak.current = false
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
    resetRoom(tx("Meeting ended"))
    try {
      await coownerSend(`/api/coowner/meetings/${id}`, "POST", { action: "end" })
      await loadLobby()
    } catch (err: any) {
      setError(err.message || tx("Could not end the meeting"))
    }
  }

  const markVoiceUnavailable = (messageId: string | undefined, reason: string) => {
    console.error("[AI Workforce] Voice unavailable", reason)
    setError(reason)
    if (!messageId) return
    setMessages((prev) => prev.map((row) => (row.id === messageId ? { ...row, voiceUnavailable: true } : row)))
  }

  const playLine = async (line: SpokenLine, turnId: number, signal: AbortSignal) => {
    if (!liveRef.current || signal.aborted || !line.agentId) return
    lastAgentSpeech.current = line.text
    lastVoiceActivity.current = Date.now()
    const started = () => {
      if (signal.aborted) return
      setThinkingId(null)
      setSpeakingId(line.agentId)
      setStatus(tx("{{name}} is speaking", { name: line.name }))
    }
    const controller = liveVoice.current
    const stopWatch = !mutedRef.current
      ? watchForBargeIn(() => { if (!signal.aborted && !mutedRef.current) interruptAgent() })
      : () => undefined
    try {
      setCaption(line.text)
      setCaptionName(line.name)
      await speakReady.current.catch(() => false)
      if ((streamingSpeak.current || pendingSpeak.current) && voiceChannel.current?.connected) {
        if (!voiceChannel.current.streamedText) {
          voiceChannel.current.pushText(pendingSpeak.current || line.text)
        }
        pendingSpeak.current = ""
        started()
        const finished = await voiceChannel.current.finishSpeak()
        streamingSpeak.current = false
        if (finished || signal.aborted) return
      }
      if (voiceChannel.current?.connected) {
        const spokenOnSocket = await speakCloud(line.text, {
          turnId,
          agentId: line.agentId, gender: line.gender,
          language: agents.find(item => item.id === line.agentId)?.language,
          startTimeoutMs: voiceTimeoutMs.current,
          onStart: started,
          onCaption: visible => { if (!signal.aborted) setCaption(visible) },
        })
        if (!spokenOnSocket && !signal.aborted) {
          skippedTurns.current = [...skippedTurns.current.slice(-15), turnId]
          markVoiceUnavailable(line.messageId, "Voice unavailable")
        }
        return
      }
      const spoken = await speakCloud(line.text, {
        turnId,
        agentId: line.agentId, gender: line.gender,
        language: agents.find(item => item.id === line.agentId)?.language,
        startTimeoutMs: voiceTimeoutMs.current,
        onStart: started,
        onCaption: visible => { if (!signal.aborted) setCaption(visible) },
      })
      if (spoken || signal.aborted || !liveRef.current) return
      const played = await controller?.speak(line.text, { turnId, agentId: line.agentId, timeoutMs: voiceTimeoutMs.current })
      if (!played && !signal.aborted) {
        skippedTurns.current = [...skippedTurns.current.slice(-15), turnId]
        markVoiceUnavailable(line.messageId, "Voice unavailable")
      }
    } finally {
      stopWatch()
      if (!signal.aborted) lastAgentSpeechAt.current = Date.now()
    }
  }

  const applyTurn = async (id: number, message: string, voice: boolean) => {
    if (!liveRef.current || id !== meetingIdRef.current) return
    if (busyRef.current) interruptAgent()
    const interrupted = cutOff.current
    cutOff.current = false
    stopListening()
    const controller = liveVoice.current
    controller?.hold()
    setBusy(true)
    busyRef.current = true
    setError("")
    setRoleSwitch("")
    let turnId = 0
    let activeSpeaker: number | null = null
    let playback: Promise<void> | undefined
    let ended = false
    let heard = ""
    pendingSpeak.current = ""
    speakReady.current = Promise.resolve(false)
    const abort = new AbortController()
    streamAbort.current = abort
    const current = () => liveRef.current && !abort.signal.aborted && streamAbort.current === abort
    try {
      await streamMeeting(
        id,
        message,
        (evt) => {
          if (!current()) return
          if (evt.type === "turn_started" && evt.source === "system" && !turnId) {
            turnId = Number(evt.turnId)
            controller?.hold(turnId)
            return
          }
          if (!turnId || evt.turnId !== turnId) return
          if (evt.type === "owner_message" && (evt.source !== "owner" || evt.agentId !== null)) return
          if (evt.agentId != null) {
            if (evt.source !== "agent") return
            if (evt.type === "agent_started" || evt.type === "role_switch") activeSpeaker = Number(evt.agentId)
            if (evt.agentId !== activeSpeaker) return
          } else if (evt.type !== "owner_message" && evt.source !== "system") return
          if (evt.type === "role_switch") {
            setRoleSwitch(`${evt.name} · ${evt.roleLabel}`)
            setStatus(tx("Switching to {{name}}", { name: String(evt.name) }))
          }
          if (evt.type === "owner_message") {
            setSpeakingId("owner")
            setCaptionName("You")
            setCaption(String(evt.text || message))
            setMessages((prev) => [...prev, { id: `o-${Date.now()}`, speakerKind: "owner", content: String(evt.text || message) }])
          }
          if (evt.type === "agent_started") {
            heard = ""
            setSpeakingId(null)
            setThinkingId(activeSpeaker)
            if (activeSpeaker) {
              voiceAgentId.current = activeSpeaker
              controller?.prepareSpeaker(turnId, activeSpeaker)
            }
            setCaptionName(String(evt.name || tx("Agent")))
            setCaption("")
            setStatus(tx("Thinking"))
            if (activeSpeaker && voiceChannel.current?.connected) {
              const speaker = agents.find((item) => item.id === activeSpeaker)
              streamingSpeak.current = false
              pendingSpeak.current = ""
              speakReady.current = voiceChannel.current.beginSpeak({
                agentId: activeSpeaker,
                gender: speaker?.gender || "female",
                language: speaker?.language,
                turnId: String(turnId),
              }).then((ok) => {
                streamingSpeak.current = Boolean(ok)
                if (ok && pendingSpeak.current) {
                  voiceChannel.current?.pushText(pendingSpeak.current)
                  pendingSpeak.current = ""
                }
                return Boolean(ok)
              })
            }
          }
          if (evt.type === "token") {
            heard += String(evt.text || "")
            setCaption(heard)
            if (activeSpeaker) {
              if (streamingSpeak.current) voiceChannel.current?.pushText(String(evt.text || ""))
              else if (voiceChannel.current?.connected) pendingSpeak.current += String(evt.text || "")
              else {
                const speaker = agents.find((item) => item.id === activeSpeaker)
                prefetchSpeakLead(heard, {
                  turnId,
                  agentId: activeSpeaker,
                  gender: speaker?.gender || "female",
                  language: speaker?.language,
                })
              }
            }
          }
          if (evt.type === "tool_started") {
            const agent = agents.find((item) => item.id === Number(evt.agentId))
            setActivity({ name: agent?.name || tx("Agent"), label: activityLabel(String(evt.tool || "")) })
          }
          if (evt.type === "tool_finished") {
            setActivity(null)
            setRoomActions((prev) => [{ id: `t-${Date.now()}`, text: String(evt.summary || evt.tool || tx("Action finished")), ok: evt.ok !== false }, ...prev].slice(0, 8))
          }
          if (evt.type === "approval_required") {
            const agent = agents.find((item) => item.id === Number(evt.agentId))
            setActivity(null)
            setPermissionAsk(null)
            const incoming = validApprovalId(evt.approvalId)
            void resolvePendingApprovalId(incoming).then((approvalId) => {
              if (!approvalId || abort.signal.aborted || meetingIdRef.current !== id) return
              setApproval((prev) => {
                if (prev && validApprovalId(prev.approvalId) && !incoming) return prev
                return {
                  approvalId,
                  tool: String(evt.tool || tx("change")),
                  reason: String(evt.reason || tx("This change needs your confirmation.")),
                  name: agent?.name || tx("Agent"),
                }
              })
            })
          }
          if (evt.type === "permission_required") {
            const agent = agents.find((item) => item.id === Number(evt.agentId))
            setActivity(null)
            setApproval(null)
            setPermissionAsk({
              agentId: Number(evt.agentId),
              name: agent?.name || tx("Agent"),
              tool: String(evt.tool || ""),
              capability: String(evt.capability || ""),
              reason: String(evt.reason || tx("This permission is turned off.")),
              args: evt.args && typeof evt.args === "object" ? (evt.args as Record<string, unknown>) : {},
            })
          }
          if (evt.type === "agent_done") {
            const reply = String(evt.text || "")
            const agent = agents.find((item) => item.id === Number(evt.agentId))
            const messageId = `a-${evt.agentId}-${Date.now()}`
            const line = {
              text: reply,
              agentId: Number(evt.agentId),
              name: String(evt.name || agent?.name || tx("Agent")),
              gender: agent?.gender || ("female" as const),
              messageId,
            }
            if (!streamingSpeak.current) {
              prefetchSpeakLead(reply, {
                turnId,
                agentId: line.agentId,
                gender: line.gender,
                language: agent?.language,
              })
            }
            playback = (playback || Promise.resolve()).then(() => playLine(line, turnId, abort.signal))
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
                content: String(evt.text || (evt.alreadySent ? tx("The standup report was already emailed.") : tx("Standup report sent to {{email}}.", { email: String(evt.email) }))),
              },
            ])
          }
          if (evt.type === "meeting_ended") {
            ended = true
            setStatus(String(evt.text || tx("Meeting ended")))
          }
          if (evt.type === "error") setError(String(evt.message || tx("Meeting failed")))
        },
        abort.signal,
        voice ? "voice" : "text",
        interrupted,
        Boolean(controller)
      )
      if (!current()) return
      if (ended) {
        resetRoom(tx("Meeting ended"))
        return
      }
      await playback
    } catch (err: any) {
      if (current()) {
        setError(err.message || tx("Could not run the meeting"))
        interruptAgent()
      }
    } finally {
      if (current()) {
        controller?.release()
        streamAbort.current = null
        setBusy(false)
        busyRef.current = false
        setSpeakingId(null)
        setThinkingId(null)
        setCaption("")
        setCaptionName("")
        setActivity(null)
        setStatus(mutedRef.current ? tx("Muted") : tx("Your turn"))
        if (!mutedRef.current) startListening()
        void publishVoiceDebug()
      }
    }
  }

  const startLiveVoice = async (id: number, agentId?: number | null) => {
    if (voiceOpening.current) return voiceOpening.current
    const run = (async () => {
      const fallbackToCloud = (listen = false) => {
        void closeVoiceSession("fallback")
        listeningRef.current = false
        if (listen && liveRef.current && !mutedRef.current && !busyRef.current) startListening()
      }
      try {
        const speakerGender = agents.find((item) => item.id === agentId)?.gender || "female"
        if (liveVoice.current && voiceSessionId.current && voiceGender.current === speakerGender) {
          voiceAgentId.current = agentId || voiceAgentId.current
          return true
        }
        if (liveVoice.current || voiceSessionId.current) {
          await closeVoiceSession(voiceGender.current && voiceGender.current !== speakerGender ? "speaker_change" : "replaced")
        }
        const session = await coownerSend<LiveSessionMint>(`/api/coowner/meetings/${id}/live-session`, "POST", {
          agentId: agentId || undefined,
          clientKey: clientKey.current,
        })
        if (session.voiceStartTimeoutMs) voiceTimeoutMs.current = voiceStartTimeoutMs(session.voiceStartTimeoutMs)
        if (!session.available || !session.wsUrl || !session.model || !session.sessionId) {
          setVoiceMode("fallback")
          setFallbackVoice(session.reason || "Gemini Live unavailable")
          voiceDiag("fallback_voice", { surface: "meeting", reason: session.reason || "Gemini Live unavailable" })
          if (session.reason) console.error("[AI Workforce] Live voice unavailable", session.reason)
          void publishVoiceDebug()
          return false
        }
        voiceSessionId.current = session.sessionId
        voiceAgentId.current = agentId || null
        voiceGender.current = speakerGender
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
          onAudioStart: () => {
            if (liveVoice.current !== controller || !busyRef.current) return
            const speaker = agents.find(item => item.id === voiceAgentId.current)
            setThinkingId(null)
            setSpeakingId(voiceAgentId.current)
            setStatus(tx("{{name}} is speaking", { name: speaker?.name || tx("Agent") }))
          },
          onSpeechStart: () => {
            if (mutedRef.current || busyRef.current || !liveRef.current) return
            lastVoiceActivity.current = Date.now()
            setSpeakingId("owner")
            setCaptionName("You")
            setStatus(tx("Hearing you…"))
          },
          onInterrupted: () => {
            interruptAgent()
          },
          onRateLimit: (reason) => {
            setError(reason || tx("Voice is busy right now. Please wait a moment and speak again."))
            setStatus(tx("Voice is busy"))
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
            if (!liveRef.current || liveVoice.current !== controller || mutedRef.current || busyRef.current) return
            lastVoiceActivity.current = Date.now()
            setCaption(spoken)
            setCaptionName("You")
            setSpeakingId("owner")
            if (final && meetingIdRef.current) void applyTurn(meetingIdRef.current, spoken, true)
          },
        })
        const speaker = agents.find((item) => item.id === agentId)
        liveVoice.current = controller
        controller.setMuted(mutedRef.current)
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

  const openVoiceChannel = async (agentId?: number | null) => {
    if (voiceChannel.current?.connected) {
      voiceChannel.current.setVoice({ agentId })
      setActiveVoiceChannel(voiceChannel.current)
      return true
    }
    const channel = new VoiceChannel({
      onSpeechStart: () => {
        if (busyRef.current && !mutedRef.current) interruptAgent()
      },
    })
    const ready = await channel.start({ agentId })
    if (!ready) {
      const reason = channel.lastStartFailure || "Deepgram voice channel did not start"
      setFallbackVoice(reason)
      voiceDiag("fallback_voice", { surface: "meeting", reason })
      channel.close()
      return false
    }
    setFallbackVoice("")
    voiceChannel.current = channel
    setActiveVoiceChannel(channel)
    return true
  }

  const greetOnce = async () => {
    if (greeted.current || !liveRef.current) return
    greeted.current = true
    for (const agent of activeAgents) {
      if (!liveRef.current) return
      const line = localizedWelcome(agent.language, agent.name, agent.roleLabel || agent.role)
      setCaption(line)
      setCaptionName(agent.name)
      setSpeakingId(agent.id)
      await speakCloud(line, { agentId: agent.id, gender: agent.gender, language: agent.language, startTimeoutMs: voiceTimeoutMs.current })
    }
    setSpeakingId(null)
    setCaption("")
    setCaptionName("")
  }

  const listenLoop = async () => {
    const epoch = ++listeningEpoch.current
    if (!liveRef.current || mutedRef.current || !listeningRef.current) return
    if (!voiceChannel.current?.connected) {
      voiceDiag("meeting_listen_skipped", { reason: "Deepgram channel is not connected" })
      return
    }
    setListening(true)
    setStatus(tx("Listening"))
    try {
      let said = await listenForSpeech({
        turnId: epoch,
        keepMicOpen: true,
        maxMs: 28000,
        waitForSpeechMs: 20000,
        silenceMs: 760,
        onSpeechStart: () => {
          if (epoch !== listeningEpoch.current || busyRef.current || mutedRef.current) return
          lastVoiceActivity.current = Date.now()
          setSpeakingId("owner")
          setCaptionName("You")
          setCaption(tx("Listening…"))
          setStatus(tx("Hearing you…"))
        },
      })
      if (epoch !== listeningEpoch.current || !liveRef.current || mutedRef.current || !listeningRef.current) return
      if (said && Date.now() - lastAgentSpeechAt.current < 3500 && looksLikeEcho(said, lastAgentSpeech.current)) {
        voiceDiag("meeting_speech_dropped", { reason: "echo filter", chars: said.length })
        said = ""
      }
      if (said && meetingIdRef.current) {
        setListening(false)
        setCaption(said)
        setCaptionName("You")
        voiceChannel.current?.markUserStopped(`meeting:${meetingIdRef.current}:${Date.now()}`)
        await applyTurn(meetingIdRef.current, said, true)
        return
      }
      if (liveRef.current && listeningRef.current && !mutedRef.current) void listenLoop()
    } catch (err: any) {
      if (epoch !== listeningEpoch.current) return
      listeningRef.current = false
      setError(err.message || tx("Could not hear that. Try again."))
      setListening(false)
    }
  }

  const startListening = () => {
    if (listeningRef.current || busyRef.current || mutedRef.current || !liveRef.current) return
    if (!voiceChannel.current?.connected) {
      voiceDiag("meeting_listen_skipped", { reason: "Deepgram channel is not connected" })
      return
    }
    if (!voiceInputSupported()) {
      setError(tx("Voice needs a microphone in this browser."))
      return
    }
    listeningRef.current = true
    liveRef.current = true
    void listenLoop()
  }

  const stopListening = () => {
    listeningEpoch.current++
    listeningRef.current = false
    stopVoiceCapture(true)
    setListening(false)
  }

  const start = async () => {
    if (busyRef.current || meetingIdRef.current) return
    busyRef.current = true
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
      await openVoiceChannel(coordinator?.id)
      setBusy(false)
      busyRef.current = false
      if (!(detail.messages || []).length) await greetOnce()
      if (voiceChannel.current?.connected) startListening()
      // Lobby choices are only a draft. The owner decides whether to send it.
      const agenda = attention.filter(item => flaggedIds.includes(item.id)).map(item => item.title)
      if (briefFirst || agenda.length) setText([briefFirst && `@${briefFirst.name}`, ...agenda].filter(Boolean).join(" "))
      if (!liveRef.current) return
      if (voiceChannel.current?.connected) startListening()
      void coownerGet<any[]>("/api/coowner/approvals").then((rows) => setPendingApprovals(rows || [])).catch(() => null)
    } catch (err: any) {
      if (liveSessionId.current) {
        void coownerSend(`/api/coowner/live-sessions/${liveSessionId.current}`, "POST", { action: "end" }).catch(() => null)
        liveSessionId.current = null
      }
      setError(err.message)
      busyRef.current = false
      setBusy(false)
    }
  }

  useEffect(() => {
    if (!autoJoin || joined.current || lobbyState !== "ready" || meetingIdRef.current) return
    joined.current = true
    void start()
  }, [autoJoin, lobbyState])

  const send = async (voice = false, spoken?: string) => {
    const message = (spoken ?? text).trim()
    if (!message || !meetingId) return
    setText("")
    voiceChannel.current?.markUserStopped(`meeting:${meetingId}:${Date.now()}`)
    await applyTurn(meetingId, message, voice || wantsEndMeeting(message))
  }

  const toggleMute = () => {
    const next = !muted
    setMuted(next)
    mutedRef.current = next
    liveVoice.current?.setMuted(next)
    if (next) stopListening()
    else if (!liveRef.current || busyRef.current) return
    else startListening()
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
  const coordinator = activeAgents.find((agent) => agent.role === "insights") || activeAgents[0]
  const briefFirst = activeAgents.find((agent) => agent.id === briefFirstId)
  const tileCount = activeAgents.length + 1
  const spotlightId = speakingId && speakingId !== "owner" ? speakingId : coordinator?.id
  const pendingCount = pendingApprovals.length + (approval ? 1 : 0)

  const toggleTheme = () => {
    const next = !darkTheme
    setDarkTheme(next)
    localStorage.setItem("tidyflow-theme", next ? "dark" : "light")
    document.documentElement.classList.toggle("dark", next)
  }

  const showToast = (message: string) => {
    setToast(message)
    window.setTimeout(() => setToast(""), 2500)
  }

  const askQuick = (message: string) => {
    setSidebarTab("chat")
    setShowChat(true)
    void send(false, message)
  }

  return (
    <div className={`mr-shell ${meetingId ? "live" : "lobby"}`}>
      {meetingId ? (
        <header className="topbar">
          <div className="brand-group">
            <div className="logo-wrap">
              <TidyFlowLogo />
              <div className="meeting-meta">
                <div className="meeting-title-row">
                  <span className="meeting-title">{tx("Management meeting")}</span>
                  <span className="ai-badge"><Sparkles size={11} /> {tx("AI Agent Active")}</span>
                </div>
                <div className="meeting-sub">
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span className="live-dot" /> {tx(status)}</span>
                  {fallbackVoice ? <span className="ai-badge" role="status">Fallback voice: {fallbackVoice}</span> : null}
                  <span>•</span>
                  <span>{tx("{{count}} specialists in the room", { count: activeAgents.length })}</span>
                </div>
              </div>
            </div>
          </div>
          <div className="topbar-actions">
            <div className="timer-pill">{formatClock(elapsed)}</div>
            <div className="segmented-ctrl" role="group" aria-label={tx("Layout Switcher")}>
              <button type="button" className={`seg-btn ${layoutMode === "grid" ? "active" : ""}`} onClick={() => setLayoutMode("grid")}>
                <LayoutGrid size={14} /> {tx("Grid")}
              </button>
              <button type="button" className={`seg-btn ${layoutMode === "spotlight" ? "active" : ""}`} onClick={() => setLayoutMode("spotlight")}>
                <Sparkles size={14} /> {tx("AI Focus")}
              </button>
            </div>
            <button type="button" className="icon-pill-btn" onClick={toggleTheme} title={tx("Switch Dark / Light Theme")} aria-label={tx("Switch Dark / Light Theme")}>
              {darkTheme ? <Sun size={14} /> : <Moon size={14} />}
            </button>
            <button type="button" className="icon-pill-btn" onClick={() => setGuideOpen(true)}>
              <CircleHelp size={14} />
              {tx("Help")}
            </button>
          </div>
        </header>
      ) : (
        <header className="topbar">
          <div className="topbar-left">
            <button type="button" className="back-btn" aria-label={tx("Back")} onClick={() => onExit?.()}>
              <ArrowLeft size={16} />
            </button>
            <TidyFlowLogo />
            <div className="title-block">
              <div className="title-row">
                <h1 className="page-title">{tx("Management meeting")}</h1>
                <span className="lobby-pill"><span className="lobby-dot" /> {tx("Lobby")}</span>
              </div>
              <div className="room-sub">{tx("The room is ready")}</div>
            </div>
          </div>
          <div className="topbar-right">
            <button type="button" className="icon-pill-btn" onClick={toggleTheme} title={tx("Switch Dark / Light Theme")} aria-label={tx("Switch Dark / Light Theme")}>
              {darkTheme ? <Sun size={14} /> : <Moon size={14} />}
            </button>
            <button type="button" className="icon-pill-btn" onClick={() => setGuideOpen(true)}>
              <CircleHelp size={14} />
              {tx("Help")}
            </button>
          </div>
        </header>
      )}

      {error ? <p className="mr-error-banner">{error}</p> : null}
      {activity && meetingId ? (
        <div className="mr-banner" role="status">
          <b>{activity.name}</b> {activity.label}
        </div>
      ) : null}
      {roleSwitch && meetingId ? <div className="mr-banner">{roleSwitch}</div> : null}
      {permissionAsk && meetingId ? (
        <div className="mr-pop-scrim" role="presentation">
          <div className="mr-pop" role="dialog" aria-modal="true" aria-label={tx("Allow this permission")}>
            <p className="section-label">{tx("Permission is off")}</p>
            <h3>{tx("Allow {{name}} to do this?", { name: permissionAsk.name })}</h3>
            <p>{permissionAsk.reason}</p>
            <p>{tx("This turns the permission on as Ask first. You will confirm the change next.")}</p>
            <div className="mr-pop-actions">
              <button type="button" className="btn-dismiss" disabled={deciding} onClick={() => {
                setPermissionAsk(null)
                setMessages((prev) => [...prev, { id: `p-${Date.now()}`, speakerKind: "system", content: "Permission stayed off. No change was made." }])
              }}>{tx("Keep off")}</button>
              <button type="button" className="btn-approve" disabled={deciding} onClick={async () => {
                setDeciding(true)
                try {
                  const data = await coownerSend<any>(`/api/coowner/meetings/${meetingId}/allow`, "POST", {
                    agentId: permissionAsk.agentId,
                    capability: permissionAsk.capability,
                    tool: permissionAsk.tool,
                    args: permissionAsk.args || {},
                  })
                  setPermissionAsk(null)
                  const result = data?.result || {}
                  if (result.status === "awaiting_approval" && result.approvalId) {
                    setApproval({
                      approvalId: Number(result.approvalId),
                      tool: permissionAsk.tool,
                      reason: String(result.reason || tx("This change needs your confirmation.")),
                      name: permissionAsk.name,
                    })
                    setMessages((prev) => [...prev, { id: `pa-${Date.now()}`, speakerKind: "system", content: "Permission is on. Confirm the change to continue." }])
                  } else if (result.ok === false) {
                    setError(result.reason || tx("Could not run that action"))
                  } else {
                    const note = result.result?.summary || result.reason || tx("Permission allowed. The change is saved.")
                    setMessages((prev) => [...prev, { id: `pa-${Date.now()}`, speakerKind: "system", content: String(note) }])
                    setRoomActions((prev) => [{ id: `pa-${Date.now()}`, text: String(note), ok: true }, ...prev])
                  }
                } catch (err: any) {
                  setError(err.message || tx("Could not allow that permission"))
                } finally {
                  setDeciding(false)
                }
              }}>{tx("Allow")}</button>
            </div>
          </div>
        </div>
      ) : null}
      {approval && meetingId ? (
        <div className="mr-pop-scrim" role="presentation">
          <div className="mr-pop" role="dialog" aria-modal="true" aria-label={tx("Confirm this change")}>
            <p className="section-label">{tx("Ask first")}</p>
            <h3>{approval.name} needs your confirmation</h3>
            <p>{approval.reason}</p>
            <div className="mr-pop-actions">
              <button type="button" className="btn-dismiss" disabled={deciding} onClick={async () => {
                setDeciding(true)
                try {
                  const approvalId = await resolvePendingApprovalId(approval.approvalId)
                  if (!approvalId) throw new Error("Could not find the pending confirmation")
                  await decideApproval(approvalId, "decline")
                  setApproval(null)
                  setMessages((prev) => [...prev, { id: `d-${Date.now()}`, speakerKind: "system", content: "Change cancelled." }])
                } catch (err: any) {
                  setError(err.message || tx("Could not cancel that change"))
                } finally {
                  setDeciding(false)
                }
              }}>{tx("Cancel")}</button>
              <button type="button" className="btn-approve" disabled={deciding} onClick={async () => {
                setDeciding(true)
                try {
                  const approvalId = await resolvePendingApprovalId(approval.approvalId)
                  if (!approvalId) throw new Error("Could not find the pending confirmation")
                  const result = await decideApproval(approvalId, "approve")
                  setApproval(null)
                  const note = (result as any)?.text || tx("Confirmed. The change is saved.")
                  setMessages((prev) => [...prev, { id: `c-${Date.now()}`, speakerKind: "system", content: String(note) }])
                  setRoomActions((prev) => [{ id: `a-${Date.now()}`, text: String(note), ok: true }, ...prev])
                } catch (err: any) {
                  setError(err.message || tx("Could not confirm that change"))
                } finally {
                  setDeciding(false)
                }
              }}>{tx("Confirm")}</button>
            </div>
          </div>
        </div>
      ) : null}

      {meetingId ? (
        <main className="workspace">
          <section className="stage-container">
            <div className={`video-grid ${layoutMode === "spotlight" ? "layout-spotlight" : ""} ${tileCount > 4 ? "cols-3" : ""}`}>
              {activeAgents.map((agent, index) => {
                const speaking = !ownerSpeaking && speakingId === agent.id
                const thinking = thinkingId === agent.id && !speaking
                const aiTile = agent.id === coordinator?.id
                return (
                  <article
                    key={agent.id}
                    className={`tile ${aiTile ? "tile-ai" : ""} ${speaking ? "speaking" : ""} ${layoutMode === "spotlight" && agent.id === spotlightId ? "spotlight" : ""}`}
                  >
                    <div className="tile-top-bar">
                      <span className={`status-chip ${speaking || aiTile ? "amber" : ""}`}>
                        {speaking ? tx("Speaking") : thinking ? tx("Thinking") : listening ? tx("Listening") : tx(agent.roleLabel)}
                      </span>
                    </div>
                    {aiTile ? (
                      <>
                        <div className="ai-orb-wrap">
                          <div className="ai-ring-2" />
                          <div className="ai-ring" />
                          <div className="ai-core">
                            {meetingPhotoUrl(agent) ? <img src={meetingPhotoUrl(agent) || ""} alt="" /> : <Sparkles size={28} color="#111827" />}
                          </div>
                        </div>
                        {speaking ? (
                          <div className="ai-waveform" aria-hidden="true">
                            {[0, 1, 2, 3, 4, 5, 6].map((bar) => <div key={bar} className="wave-bar" />)}
                          </div>
                        ) : null}
                        <div className="ai-thought-pill">
                          <strong>{speaking ? agent.name : "Ready"}:</strong> {speaking ? (captionsOn ? tx("Speaking") : caption || tx("Speaking")) : `${agent.roleLabel} standing by`}
                        </div>
                      </>
                    ) : (
                      <>
                        <div className={`avatar-circle ${avatarTone(index)}`}><MeetingAvatar name={agent.name} avatarUrl={agent.avatarUrl} avatarType={agent.avatarType} /></div>
                        <div className="participant-role-sub">{agent.roleLabel}</div>
                      </>
                    )}
                    <div className="tile-bottom-bar">
                      <span className="name-tag">{agent.name} · {agent.roleLabel}</span>
                      <span className="mic-badge" title={tx("AI voice")}>
                        <Mic size={13} />
                      </span>
                    </div>
                  </article>
                )
              })}
              <article className={`tile ${ownerSpeaking ? "speaking" : ""} ${layoutMode === "spotlight" && speakingId === "owner" ? "spotlight" : ""}`}>
                <div className="tile-top-bar">
                  <span className="status-chip">{tx("Host · You")}</span>
                </div>
                <div className="avatar-circle av-host"><MeetingAvatar name={hostName || tx("You")} /></div>
                <div className="participant-role-sub">{tx("Meeting host")}</div>
                <div className="tile-bottom-bar">
                  <span className="name-tag">{hostName ? `${hostName} (You)` : "You"}</span>
                  <button type="button" className={`mic-badge ${muted ? "muted" : ""}`} aria-label={muted ? tx("Unmute microphone") : tx("Mute microphone")} onClick={toggleMute}>
                    {muted ? <MicOff size={13} /> : <Mic size={13} />}
                  </button>
                </div>
              </article>
            </div>

            {captionsOn && caption ? (
              <div className="captions-bar" role="status" ref={captionBar}>
                <span className="captions-speaker">{captionName || tx("Speaker")}:</span>
                <span className="captions-text">{caption}</span>
              </div>
            ) : null}

            <div className="control-dock-wrap">
              <div className="control-dock">
                {busy && streamAbort.current && (
                  <button type="button" className="dock-btn" aria-label={tx("Stop")} title={tx("Stop")} onClick={interruptAgent}>
                    <X size={18} />
                  </button>
                )}
                <button type="button" className={`dock-btn ${muted ? "off" : ""}`} aria-label={muted ? tx("Unmute") : tx("Mute")} onClick={toggleMute}>
                  {muted ? <MicOff size={18} /> : <Mic size={18} />}
                </button>
                <button type="button" className={`dock-btn ${captionsOn ? "active-amber" : ""}`} aria-label={tx("Captions")} onClick={() => setCaptionsOn((value) => !value)}>
                  <Captions size={18} />
                </button>
                <div className="dock-divider" />
                <button type="button" className="dock-ai-btn" onClick={() => { setShowChat((value) => !value); setSidebarTab("copilot") }}>
                  <Sparkles size={15} />
                  <span>{tx("AI Copilot")}</span>
                </button>
                <button type="button" className="dock-leave-btn" onClick={() => setConfirmEnd(true)}>
                  <span>{tx("Leave")}</span>
                </button>
              </div>
            </div>
          </section>

          <aside className={`sidebar ${showChat ? "" : "collapsed"}`}>
            <div className="sidebar-tabs">
              <button type="button" className={`tab-btn ${sidebarTab === "copilot" ? "active" : ""}`} onClick={() => setSidebarTab("copilot")}>
                {tx("Copilot")} {pendingCount ? <span className="tab-badge">{pendingCount}</span> : null}
              </button>
              <button type="button" className={`tab-btn ${sidebarTab === "chat" ? "active" : ""}`} onClick={() => setSidebarTab("chat")}>{tx("Chat")}</button>
              <button type="button" className={`tab-btn ${sidebarTab === "people" ? "active" : ""}`} onClick={() => setSidebarTab("people")}>
                {tx("People")} <span className="tab-badge">{tileCount}</span>
              </button>
            </div>
            <div className="sidebar-body" ref={feedRef}>
              {sidebarTab === "copilot" ? (
                <>
                  <div className="quick-actions">
                    <button type="button" className="qa-chip" onClick={() => askQuick("Summarize this meeting so far")}>{tx("Summarize")}</button>
                    <button type="button" className="qa-chip" onClick={() => askQuick("Everyone, quick update")}>{tx("Team update")}</button>
                    <button type="button" className="qa-chip" onClick={() => askQuick("What's the report today?")}>{tx("Today’s report")}</button>
                  </div>
                  <div className="section-label">{tx("AI Detected Actions")}</div>
                  {approval ? (
                    <div className="ai-action-card">
                      <div className="ai-card-head"><span>{approval.name}</span><span>{tx("Needs confirmation")}</span></div>
                      <div className="ai-card-text">{approval.reason}</div>
                    </div>
                  ) : null}
                  {pendingApprovals.slice(0, 4).map((row) => (
                    <div key={row.id} className="ai-action-card">
                      <div className="ai-card-head"><span>{row.agent?.name || tx("Agent")}</span><span>{tx("Waiting")}</span></div>
                      <div className="ai-card-text">{row.action?.reason || row.action?.toolName || tx("Needs approval")}</div>
                    </div>
                  ))}
                  {roomActions.map((row) => (
                    <div key={row.id} className="ai-action-card">
                      <div className="ai-card-head"><span>{row.ok ? tx("Done") : tx("Action")}</span></div>
                      <div className="ai-card-text">{row.text}</div>
                    </div>
                  ))}
                  {!approval && !pendingApprovals.length && !roomActions.length ? <p className="mr-empty">{tx("Actions from this meeting will appear here.")}</p> : null}
                  <div className="section-label">{tx("Live Transcript Stream")}</div>
                  {messages.length === 0 ? <p className="mr-empty">{tx("The meeting notes will appear here.")}</p> : messages.map((message) => (
                    <div key={message.id} className={`transcript-item ${message.speakerKind === "agent" ? "from-ai" : ""}`}>
                      <div className="tr-meta"><span>{message.speakerKind === "agent" ? message.agent?.name || tx("Agent") : message.speakerKind === "owner" ? tx("You") : tx("Room")}</span></div>
                      <div className="tr-body">{message.content}</div>
                      {message.voiceUnavailable ? <em className="mr-voice-miss">{tx("Voice unavailable")}</em> : null}
                    </div>
                  ))}
                </>
              ) : null}
              {sidebarTab === "chat" ? (
                messages.length === 0 ? <p className="mr-empty">{tx("Ask someone by name to start the conversation.")}</p> : messages.map((message) => (
                  <div key={message.id} className={`chat-msg ${message.speakerKind === "owner" ? "me" : ""}`}>
                    <div className="chat-author">{message.speakerKind === "agent" ? message.agent?.name || tx("Agent") : message.speakerKind === "owner" ? tx("You") : tx("Room")}</div>
                    {message.content}
                  </div>
                ))
              ) : null}
              {sidebarTab === "people" ? (
                <>
                  <div className="person-row">
                    <div className="person-info">
                      <div className="person-mini-av av-host"><MeetingAvatar name={hostName || tx("You")} /></div>
                      <div>
                        <div className="person-name">{hostName ? `${hostName} (You)` : "You"}</div>
                        <div className="person-role">{tx("Host")}</div>
                      </div>
                    </div>
                    <span style={{ fontSize: 11, color: muted ? "var(--text-muted)" : "var(--success)", fontWeight: 600 }}>{muted ? tx("Muted") : tx("Mic On")}</span>
                  </div>
                  {activeAgents.map((agent, index) => (
                    <div key={agent.id} className="person-row">
                      <div className="person-info">
                        <div className={`person-mini-av ${avatarTone(index)}`}><MeetingAvatar name={agent.name} avatarUrl={agent.avatarUrl} avatarType={agent.avatarType} /></div>
                        <div>
                          <div className="person-name">{agent.name}</div>
                          <div className="person-role">{agent.roleLabel}</div>
                        </div>
                      </div>
                      <span className="ai-badge">{speakingId === agent.id ? tx("Speaking") : tx("Active")}</span>
                    </div>
                  ))}
                </>
              ) : null}
            </div>
            <form
              className="sidebar-input-area"
              onSubmit={(event) => {
                event.preventDefault()
                void send(false)
              }}
            >
              <input
                className="prompt-input"
                value={text}
                onChange={(e) => {
                  setText(e.target.value)
                }}
                placeholder={tx("Ask someone by name")}
                aria-label={tx("Ask someone by name")}
              />
              <button type="submit" className="send-btn" disabled={!text.trim()} aria-label={tx("Send")}>
                <Send size={16} />
              </button>
            </form>
          </aside>
        </main>
      ) : (
        <main className="lobby-shell">
          <section className="panel standup-panel">
            <div className="hero-block">
              <div className="eyebrow-row">
                <span className="eyebrow-tag"><Sparkles size={10} /> {tx("Management Standup")}</span>
                <span className="coordinator-status">
                  <span className="lobby-dot" />
                  {tx(activeAgents.length === 1 ? "{{count}} AI Specialist standing by" : "{{count}} AI Specialists standing by", { count: activeAgents.length })}
                </span>
              </div>
              <div className="hero-split">
                <div>
                  <h2 className="greeting-title">
                    {greetingForHour(new Date().getHours())}
                    {hostName ? <span>, {hostName}</span> : null}
                  </h2>
                  <p className="greeting-sub">{tx("Ask someone by name")}</p>
                  {lobbyState === "loading" ? <p className="mr-loading">{tx("Loading the room…")}</p> : null}
                  {lobbyState === "error" ? <p className="mr-error">{tx("The lobby could not load. Try again in a moment.")}</p> : null}
                </div>
                <div className="hero-cta-cluster">
                  <button type="button" className={`device-btn ${muted ? "muted" : ""}`} onClick={toggleMute} title={tx("Toggle Mic")}>
                    {muted ? <MicOff size={14} /> : <Mic size={14} />}
                    <span>{muted ? tx("Muted") : tx("Mic On")}</span>
                  </button>
                  <button type="button" className="join-cta-btn" disabled={busy || Boolean(quota?.exceeded) || lobbyState !== "ready"} onClick={() => void start()}>
                    <span>{busy ? tx("Connecting...") : quota?.exceeded ? tx("Live minutes used up") : tx("Join meeting")}</span>
                    {busy ? null : <ArrowRight size={16} />}
                  </button>
                </div>
              </div>
            </div>

            <div>
              <div className="section-header-row">
                <span className="section-label">{tx("Standup Room Roster")} ({activeAgents.length + 1})</span>
                <span className="roster-hint">{briefFirst ? `${tx("Brief first")}: ${briefFirst.name} · ${briefFirst.roleLabel}` : tx("Ask someone by name")}</span>
              </div>
              <div className="roster-grid">
                <button type="button" className={`agent-pod ${briefFirstId === null ? "selected" : ""}`} onClick={() => { setBriefFirstId(null); showToast("Ready when you are") }}>
                  <div className="pod-avatar-ring host-ring">
                    <div className="pod-avatar av-host"><MeetingAvatar name={hostName || tx("You")} /></div>
                    <span className="pod-status-dot" />
                  </div>
                  <div className="pod-meta">
                    <div className="pod-name-row"><span className="pod-name">{tx("You")}</span></div>
                    <div className="pod-role">{tx("Host · Ready")}</div>
                  </div>
                </button>
                {activeAgents.map((agent, index) => (
                  <button
                    type="button"
                    key={agent.id}
                    className={`agent-pod ${briefFirstId === agent.id ? "selected" : ""}`}
                    onClick={() => { setBriefFirstId(agent.id); showToast(`Selected ${agent.name} · ${agent.roleLabel}`) }}
                  >
                    <div className="pod-avatar-ring ai-ring">
                      <div className={`pod-avatar ${avatarTone(index)}`}><MeetingAvatar name={agent.name} avatarUrl={agent.avatarUrl} avatarType={agent.avatarType} /></div>
                      <span className="pod-status-dot" />
                    </div>
                    <div className="pod-meta">
                      <div className="pod-name-row"><span className="pod-name">{agent.name}</span><span className="pod-tag">AI</span></div>
                      <div className="pod-role">{agent.roleLabel}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div className="attention-box">
              <div className="attention-head">
                <div className="attention-title-wrap" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span className="section-label">{tx("Needs Your Attention")}</span>
                  <span className="count-pill">{attention.length}</span>
                </div>
                <span className="roster-hint">{attention.length ? tx("Scroll to review all {{count}}", { count: attention.length }) : tx("Nothing waiting")}</span>
              </div>
              <div className="attention-list">
                {attention.length ? attention.map((item) => {
                  const flagged = flaggedIds.includes(item.id)
                  const overdue = /overdue|invoice/i.test(item.title) || item.severity === "high"
                  return (
                    <div key={item.id} className="attention-item">
                      <div className="att-left">
                        <div className={`att-icon ${overdue ? "overdue" : "high"}`}>{overdue ? "!" : "•"}</div>
                        <div>
                          <div className="att-text">{item.title}</div>
                          <div className="att-meta">{item.severity || tx("Open")} · Needs review</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`att-flag-btn ${flagged ? "flagged" : ""}`}
                        onClick={() => {
                          setFlaggedIds((prev) => flagged ? prev.filter((id) => id !== item.id) : [...prev, item.id])
                          showToast(flagged ? tx("Removed from standup agenda") : tx("Added to today’s standup agenda"))
                        }}
                      >
                        {flagged ? tx("✓ In agenda") : tx("+ Add to agenda")}
                      </button>
                    </div>
                  )
                }) : <p className="mr-empty">{tx("Nothing is waiting for you right now.")}</p>}
              </div>
            </div>
          </section>

          <aside className="panel history-panel">
            <div className="history-header">
              <h3 className="history-title">{tx("Previous meetings")}</h3>
              <button type="button" className="text-link-btn" onClick={() => { setHistoryDrawer(true); void loadHistoryPage(1).catch((err) => setError(err.message)) }}>{tx("View all →")}</button>
            </div>
            <div className="timeline-list">
              {lobbyState === "loading" ? <p className="mr-loading">{tx("Loading history…")}</p> : null}
              {lobbyState === "ready" && latestHistory.length === 0 ? <p className="mr-empty">{tx("No meetings saved yet.")}</p> : null}
              {latestHistory.map((row) => (
                <article key={row.id} className="meeting-log-card">
                  <div className="log-meta-row">
                    <span className="log-date">{row.endedAt ? new Date(row.endedAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "Meeting"}</span>
                    <span className="log-duration">{formatDuration(row.durationSeconds)}</span>
                  </div>
                  <div className="log-title">{row.title || tx("AI Workforce standup")}</div>
                  <p className="log-snippet">{row.summary || tx("Short check-in, no decisions")}</p>
                  <button type="button" className="read-more-btn" onClick={() => void openMeeting(row.id).catch((err) => setError(err.message))}>{tx("Read more →")}</button>
                </article>
              ))}
            </div>
          </aside>
        </main>
      )}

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
              setError(err.message || tx("Could not email the report"))
            }
          }}
        >
          {tx("Confirm and email one copy to me")}
        </button>
      ) : null}

      {guideOpen ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={tx("How the meeting works")} onClick={() => setGuideOpen(false)}>
          <div className="modal-card" onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <div>
                <div className="log-date">{tx("TIDYFLOW AI STANDUP GUIDE")}</div>
                <h4 className="modal-title">{tx("How this lobby works")}</h4>
              </div>
              <button type="button" className="modal-close" aria-label={tx("Close guide")} onClick={() => setGuideOpen(false)}>✕</button>
            </div>
            <div className="modal-body">
              <p style={{ marginBottom: 10 }}>{tx("Ask someone by name")}</p>
              <p>{tx("Add to agenda")}</p>
              <div className="mr-schedule">
                <p className="section-label">{tx("Daily schedule")}</p>
                <label className="mr-schedule-row">
                  <span><b>{tx("Daily invite")}</b><small>{tx("Remind the room at the meeting time.")}</small></span>
                  <input type="checkbox" checked={Boolean(settings?.meetingEnabled)} onChange={(e) => void saveSchedule({ meetingEnabled: e.target.checked })} />
                </label>
                <label className="mr-schedule-row">
                  <span><b>{tx("Meeting time")}</b><small>{tx("Used for the daily invite.")}</small></span>
                  <input type="time" value={settings?.meetingTime || "09:00"} onChange={(e) => void saveSchedule({ meetingTime: e.target.value, meetingEnabled: true })} />
                </label>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {openHistory ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={tx("Meeting details")} onClick={() => setOpenHistory(null)}>
          <div className="modal-card" onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <div>
                <div className="log-date">
                  {openHistory.endedAt ? new Date(openHistory.endedAt).toLocaleString() : "Earlier"}
                </div>
                <h4 className="modal-title">{openHistory.title || tx("Management meeting")}</h4>
              </div>
              <button type="button" className="modal-close" aria-label={tx("Close transcript")} onClick={() => setOpenHistory(null)}>✕</button>
            </div>
            <div className="modal-body">
              <p>{openHistory.summary || tx("Short check-in, no decisions")}</p>
              {openHistory.decisions?.length ? <ul>{openHistory.decisions.map((row, index) => <li key={`d-${index}`}>{row.text}</li>)}</ul> : null}
              {openHistory.actionItems?.length ? <ul>{openHistory.actionItems.map((row, index) => <li key={`a-${index}`}>{row.title}</li>)}</ul> : null}
              <div className="mr-feed" style={{ marginTop: 12, maxHeight: 280 }}>
                {openHistory.messages.length ? openHistory.messages.map((message) => (
                  <div key={message.id} className={`transcript-item ${message.speakerKind === "agent" ? "from-ai" : ""}`}>
                    <div className="tr-meta"><span>{message.speakerKind === "agent" ? message.agent?.name || tx("Agent") : message.speakerKind === "owner" ? tx("You") : tx("Room")}</span></div>
                    <div className="tr-body">{message.content}</div>
                  </div>
                )) : <p className="mr-empty">{tx("No transcript was saved for this meeting.")}</p>}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {historyDrawer ? (
        <div className="mr-drawer-scrim" onClick={() => setHistoryDrawer(false)}>
          <aside className="mr-drawer" role="dialog" aria-modal="true" aria-label={tx("All meetings")} onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <div>
                <div className="log-date">{tx("Meeting history")}</div>
                <h4 className="modal-title">{tx("All previous meetings")}</h4>
              </div>
              <button type="button" className="modal-close" aria-label={tx("Close history")} onClick={() => setHistoryDrawer(false)}>✕</button>
            </div>
            <div className="timeline-list" style={{ paddingLeft: 16 }}>
              {historyRows.length === 0 ? <p className="mr-empty">{tx("No meetings saved yet.")}</p> : historyRows.map((row) => (
                <article key={row.id} className="meeting-log-card">
                  <div className="log-meta-row">
                    <span className="log-date">{row.endedAt ? new Date(row.endedAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "Meeting"}</span>
                    <span className="log-duration">{formatDuration(row.durationSeconds)}</span>
                  </div>
                  <div className="log-title">{row.title || tx("AI Workforce standup")}</div>
                  <p className="log-snippet">{row.summary || tx("Short check-in, no decisions")}</p>
                  <button type="button" className="read-more-btn" onClick={() => void openMeeting(row.id).catch((err) => setError(err.message))}>{tx("Read more →")}</button>
                </article>
              ))}
            </div>
            <div className="mr-pager">
              <button type="button" className="mr-ghost" disabled={historyPage <= 1} onClick={() => void loadHistoryPage(historyPage - 1)}>{tx("Previous")}</button>
              <span>Page {historyPage} · {historyTotal}</span>
              <button type="button" className="mr-ghost" disabled={historyPage * 8 >= historyTotal} onClick={() => void loadHistoryPage(historyPage + 1)}>{tx("Next")}</button>
            </div>
          </aside>
        </div>
      ) : null}

      {confirmEnd ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={tx("End meeting")} onClick={() => setConfirmEnd(false)}>
          <div className="modal-card" onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <div>
                <div className="log-date">{tx("Leave the room")}</div>
                <h4 className="modal-title">{tx("End this meeting?")}</h4>
              </div>
              <button type="button" className="modal-close" aria-label={tx("Keep talking")} onClick={() => setConfirmEnd(false)}>✕</button>
            </div>
            <div className="modal-body">
              <p>{tx("The team will stop listening, and this standup will close.")}</p>
              <div className="mr-modal-actions">
                <button type="button" className="mr-ghost" onClick={() => setConfirmEnd(false)}>{tx("Keep talking")}</button>
                <button type="button" className="mr-end" onClick={() => { setConfirmEnd(false); void leave() }}>{tx("End meeting")}</button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {toast ? <div className="toast">{toast}</div> : null}
    </div>
  )
}

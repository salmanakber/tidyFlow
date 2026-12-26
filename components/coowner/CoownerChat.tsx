"use client"

import { useEffect, useRef, useState } from "react"
import { Mic, Send, Square, X } from "lucide-react"
import {
  coownerGet,
  coownerSend,
  decideApproval,
  streamConversation,
  type CoownerSseEvent,
} from "@/lib/coowner/client"
import { listenForSpeech, speakCloud, stopCloudSpeaking, stopVoiceCapture, voiceInputSupported } from "@/lib/coowner/cloud-voice"
import { mentionedAgentId } from "@/lib/coowner/route-turn"
import { readAloudAllowed } from "@/lib/coowner/tts"
import AgentMarkdown, { plainSpeech } from "./AgentMarkdown"
import AgentPortrait from "./AgentPortrait"
import type { ChatItem, CoownerAgentView } from "./types"
import { tx, useTx } from "@/i18n/useTx"

const PRESENCE_LABEL: Record<string, string> = {
  idle: "Watching your business",
  thinking: "Thinking…",
  acting: "Working on it…",
  waiting: "Needs your decision",
  paused: "Paused",
  listening: "Listening…",
  transcribing: "Working on it…",
  speaking: "Speaking",
}

export default function CoownerChat({
  agent,
  agents,
  compact,
  seedPrompt,
  onPresence,
  onPulse,
  onSwitchAgent,
  onHandoffConsumed,
}: {
  agent: CoownerAgentView
  agents?: CoownerAgentView[]
  compact?: boolean
  seedPrompt?: string
  onPresence?: (presence: string) => void
  onPulse?: () => void
  onSwitchAgent?: (agentId: number, prompt?: string) => void
  onHandoffConsumed?: () => void
}) {
  const tx = useTx()
  const roster = agents?.length ? agents : [agent]
  const [items, setItems] = useState<ChatItem[]>([])
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [conversationId, setConversationId] = useState<number | null>(null)
  const [presence, setPresence] = useState(agent.status === "paused" ? "paused" : "idle")
  const [speaker, setSpeaker] = useState(agent)
  const abortRef = useRef<AbortController | null>(null)
  const feedRef = useRef<HTMLDivElement>(null)
  const seeded = useRef(false)
  const adoptedId = useRef<number | null>(null)
  const speakerRef = useRef(agent)
  const spokeRef = useRef(false)
  const [voice, setVoice] = useState<"idle" | "listening" | "transcribing">("idle")
  const [level, setLevel] = useState(0)
  const [elapsed, setElapsed] = useState(0)
  const [readAloud, setReadAloud] = useState(Boolean(agent.readAloudDefault))

  const setLive = (next: string) => {
    setPresence(next)
    onPresence?.(next)
  }

  const person = (id?: number) => roster.find((row) => row.id === id) || speakerRef.current

  useEffect(() => {
    feedRef.current?.scrollTo({ top: feedRef.current.scrollHeight })
  }, [items, busy, voice])

  useEffect(() => {
    speakerRef.current = speaker
  }, [speaker])

  useEffect(() => {
    if (adoptedId.current === agent.id) {
      setSpeaker(agent)
      return
    }
    adoptedId.current = null
    let cancelled = false
    setLoading(true)
    setItems([])
    setConversationId(null)
    setSpeaker(agent)
    speakerRef.current = agent
    setError("")
    ;(async () => {
      try {
        const conversations = await coownerGet<any[]>(`/api/coowner/conversations?agentId=${agent.id}`)
        const current = conversations[0]
        const conversation = current || await coownerSend<any>("/api/coowner/conversations", "POST", { agentId: agent.id })
        if (cancelled) return
        setConversationId(conversation.id)
        if (!current) return
        const detail = await coownerGet<any>(`/api/coowner/conversations/${conversation.id}`)
        if (cancelled) return
        setItems(
          (detail.messages || [])
            .filter((msg: any) => msg.role === "user" || msg.role === "assistant")
            .map((msg: any) => ({
              kind: msg.role,
              id: String(msg.id),
              text: msg.content,
              speakerAgentId: Number(msg.metadata?.speakerAgentId) || undefined,
              switchOfferId: Number(msg.metadata?.pendingSwitchAgentId) || undefined,
            }))
        )
      } catch (err: any) {
        if (!cancelled) setError(err.message || tx("Could not load conversation"))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [agent.id])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
      voiceCancelled.current = true
      stopVoiceCapture(true)
      if (spokeRef.current) stopCloudSpeaking()
    }
  }, [])

  useEffect(() => {
    if (voice !== "listening") return
    const started = Date.now()
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 250)
    return () => window.clearInterval(timer)
  }, [voice])

  const applyEvent = (evt: CoownerSseEvent) => {
    onPulse?.()
    if (evt.type === "presence" && typeof evt.state === "string") setLive(evt.state)
    if (evt.type === "agent_switched" && Number(evt.agentId)) {
      const id = Number(evt.agentId)
      adoptedId.current = id
      const next = roster.find((row) => row.id === id)
      if (next) {
        speakerRef.current = next
        setSpeaker(next)
      }
      setLive("thinking")
      onSwitchAgent?.(id)
    }
    if (evt.type === "token" && typeof evt.text === "string") {
      setItems((prev) => {
        const last = prev[prev.length - 1]
        if (last?.kind === "assistant" && last.streaming) {
          return [...prev.slice(0, -1), { ...last, text: last.text + evt.text }]
        }
        return [...prev, { kind: "assistant", id: `a-${Date.now()}`, text: String(evt.text), streaming: true, speakerAgentId: speakerRef.current.id }]
      })
    }
    if (evt.type === "tool_started") {
      setLive("acting")
      setItems((prev) => [
        ...prev,
        { kind: "tool", id: `t-${evt.actionId || Date.now()}`, tool: String(evt.tool || tx("tool")), running: true },
      ])
    }
    if (evt.type === "tool_finished") {
      setItems((prev) =>
        prev.map((item) =>
          item.kind === "tool" && item.running
            ? { ...item, running: false, summary: String(evt.summary || evt.tool || tx("Done")) }
            : item
        )
      )
    }
    if (evt.type === "approval_required") {
      setLive("waiting")
      setItems((prev) => [
        ...prev,
        {
          kind: "approval",
          id: `p-${evt.approvalId}`,
          approvalId: Number(evt.approvalId),
          tool: String(evt.tool || tx("action")),
          reason: String(evt.reason || ""),
          args: (evt.args as Record<string, unknown>) || undefined,
        },
      ])
    }
    if (evt.type === "message_done") {
      const speakerId = Number(evt.speaker_agent_id) || speakerRef.current.id
      const offerId = Number(evt.switch_offer_agent_id) || undefined
      setItems((prev) => {
        const done = prev.map((item) => (item.kind === "assistant" ? { ...item, streaming: false } : item))
        const last = done[done.length - 1]
        if (last?.kind === "assistant" && typeof evt.text === "string") {
          return done.map((item, index) =>
            index === done.length - 1 && item.kind === "assistant"
              ? { ...item, text: String(evt.text), speakerAgentId: speakerId, switchOfferId: offerId }
              : item
          )
        }
        if (typeof evt.text === "string" && evt.text) {
          return [...done, { kind: "assistant", id: `a-${Date.now()}`, text: String(evt.text), speakerAgentId: speakerId, switchOfferId: offerId }]
        }
        return done
      })
      setLive("idle")
    }
    if (evt.type === "error") setError(String(evt.message || tx("Something went wrong")))
  }

  const send = async (value: string, inputMode: "text" | "voice" = "text", targetAgentId?: number) => {
    const message = value.trim()
    if (!message || busy || !conversationId || agent.status === "paused") return
    setBusy(true)
    setError("")
    setText("")
    setItems((prev) => [...prev, { kind: "user", id: `u-${Date.now()}`, text: message }])
    setLive("thinking")
    const controller = new AbortController()
    abortRef.current = controller
    let reply = ""
    try {
      await streamConversation(
        conversationId,
        message,
        (evt) => {
          applyEvent(evt)
          if (evt.type === "token" && typeof evt.text === "string") reply += evt.text
          if (evt.type === "message_done" && typeof evt.text === "string") reply = String(evt.text)
        },
        controller.signal,
        inputMode,
        crypto.randomUUID(),
        { surface: "chat", targetAgentId: targetAgentId ?? mentionedAgentId(roster.map((item) => ({ id: item.id, name: item.name, role: item.role, status: item.status })), message) ?? undefined }
      )
      const shouldSpeak = inputMode === "voice" || readAloudAllowed({ readAloud, userGesture: true })
      const spoken = plainSpeech(reply)
      if (shouldSpeak && spoken) {
        spokeRef.current = true
        setLive("speaking")
        await speakCloud(spoken, {
          agentId: speakerRef.current.id,
          gender: speakerRef.current.gender,
          language: speakerRef.current.language,
          startTimeoutMs: 6000,
          signal: controller.signal,
        })
        spokeRef.current = false
        setLive("idle")
      }
    } catch (err: any) {
      if (err.name !== "AbortError") setError(err.message || tx("Could not send"))
      setLive("idle")
    } finally {
      setBusy(false)
      abortRef.current = null
    }
  }

  useEffect(() => {
    if (!seedPrompt || !conversationId || seeded.current || loading) return
    seeded.current = true
    onHandoffConsumed?.()
    void send(seedPrompt)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedPrompt, conversationId, loading])

  const decide = async (item: Extract<ChatItem, { kind: "approval" }>, decision: "approve" | "decline") => {
    setBusy(true)
    try {
      await decideApproval(item.approvalId, decision, undefined, applyEvent)
      setItems((prev) =>
        prev.map((row) =>
          row.kind === "approval" && row.approvalId === item.approvalId
            ? { ...row, decided: decision === "approve" ? "approved" : "declined" }
            : row
        )
      )
      if (decision === "decline") setLive("idle")
    } catch (err: any) {
      setError(err.message || tx("Could not save that decision"))
    } finally {
      setBusy(false)
    }
  }

  const voiceCancelled = useRef(false)
  const startVoice = () => {
    if (document.querySelector(".tfw-callscreen")) {
      setError(tx("End the call before using chat voice."))
      return
    }
    if (!voiceInputSupported()) {
      setError(tx("Voice needs a microphone in this browser."))
      return
    }
    voiceCancelled.current = false
    setVoice("listening")
    setElapsed(0)
    setLevel(0)
    setError("")
    setLive("listening")
    void listenForSpeech({
      maxMs: 12000,
      silenceMs: 1100,
      agentId: speakerRef.current.id,
      language: speakerRef.current.language,
      onLevel: setLevel,
      onSpeechStart: () => setLive("listening"),
      onCaptureEnd: () => {
        setVoice("transcribing")
        setLive("transcribing")
      },
    })
      .then((spoken) => {
        if (voiceCancelled.current) return
        if (spoken.trim()) void send(spoken, "voice")
        else setError(tx("I missed that. Try speaking again."))
      })
      .catch((err: any) => setError(err.message || tx("Could not start the microphone.")))
      .finally(() => {
        setVoice("idle")
        setLevel(0)
        if (!busy) setLive(agent.status === "paused" ? "paused" : "idle")
      })
  }

  const pendingApproval = items.find((item): item is Extract<ChatItem, { kind: "approval" }> => item.kind === "approval" && !item.decided)
  const last = items[items.length - 1]
  const showThinking = busy && last?.kind !== "assistant"
  const liveLabel = voice === "listening" ? "listening" : voice === "transcribing" ? "transcribing" : presence

  return (
    <div className={`tfw-chat ${compact ? "tfw-chat-compact" : ""}`}>
      {pendingApproval ? (
        <div className="tfw-home-approve" role="dialog" aria-label={tx("Confirm this change")}>
          <p className="font-mono text-[10px] font-bold uppercase tracking-[.14em] text-amber-700">{tx("Needs your confirmation")}</p>
          <b>{tx("{{name}} wants to {{action}}", { name: speaker.name, action: pendingApproval.tool.replace(/_/g, " ") })}</b>
          <span>{pendingApproval.reason || tx("This change is set to ask first.")}</span>
          <div>
            <button type="button" onClick={() => void decide(pendingApproval, "decline")}>{tx("Cancel")}</button>
            <button type="button" className="ok" onClick={() => void decide(pendingApproval, "approve")}>{tx("Confirm")}</button>
          </div>
        </div>
      ) : null}
      <div className="tfw-chat-h">
        <div className="font-mono text-[10px] font-bold uppercase tracking-[.14em] text-[#6F8798]">
          {tx("Live conversation")}
        </div>
        <em>{tx(PRESENCE_LABEL[liveLabel] || "Watching your business")}</em>
      </div>
      <div ref={feedRef} className="tfw-feed" aria-live="polite">
        {loading ? (
          <div className="tfw-thinking" role="status">
            <i /><i /><i />
            <span>{tx("Loading your agent…")}</span>
          </div>
        ) : null}
        {!loading && items.length === 0 && !error ? (
          <p className="text-sm text-[#8FA5B5]">
            {agent.status === "paused"
              ? tx("{{name}} is paused. Resume to keep working.", { name: agent.name })
              : tx("Ask {{name}} what happened today, or pick a prompt below.", { name: speaker.name })}
          </p>
        ) : null}
        {items.map((item) => {
          if (item.kind === "user" || item.kind === "assistant") {
            const who = item.kind === "assistant" ? person(item.speakerAgentId) : null
            return (
              <div key={item.id} className={`tfw-msg ${item.kind === "user" ? "me" : ""}`}>
                {who ? (
                  <div className="tfw-av" title={who.name}>
                    <AgentPortrait name={who.name} avatarUrl={who.avatarUrl} palette={who.colorPalette} />
                  </div>
                ) : null}
                <div className="tfw-bubble">
                  {who ? <small className="tfw-who">{who.name}</small> : null}
                  {item.kind === "assistant" ? <AgentMarkdown text={item.text} /> : item.text}
                  {item.kind === "assistant" && item.streaming ? <i className="tfw-caret" /> : null}
                  {item.kind === "assistant" && item.switchOfferId ? (
                    <div className="tfw-offer">
                      <button type="button" disabled={busy} onClick={() => void send(`Yes, switch me to ${person(item.switchOfferId).name}`, "text", item.switchOfferId)}>
                        {tx("Switch to {{name}}", { name: person(item.switchOfferId).name })}
                      </button>
                      <button type="button" disabled={busy} onClick={() => void send("No, stay with you")}>
                        {tx("Stay")}
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            )
          }
          if (item.kind === "tool") {
            return (
              <details key={item.id} className="tfw-box">
                <summary className={`tfw-row ${item.running ? "" : "done"}`}>
                  {item.running ? <i className="tfw-spin" /> : <i className="tfw-ok" />}
                  {item.running ? tx("Checking with {{tool}}…", { tool: item.tool }) : item.summary || item.tool}
                </summary>
                <p className="mt-2 text-xs text-[#8FA5B5]">{tx("Why?")} {item.reason || tx("Used a company-scoped tool and recorded the result.")}</p>
              </details>
            )
          }
          if (item.kind !== "approval") return null
          return (
            <div key={item.id} className="tfw-box tfw-apr">
              <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#F59E0B]">{tx("Needs your OK")}</div>
              <h4 className="mt-1 text-[15px] font-bold">{item.tool.replace(/_/g, " ")}</h4>
              <p className="mb-3 text-xs text-[#8FA5B5]">{item.reason || tx("This action is above the current authority.")}</p>
              {item.decided ? (
                <span className="font-mono text-[10px] font-bold uppercase text-[#34D399]">{item.decided}</span>
              ) : (
                <div className="flex gap-2">
                  <button type="button" className="flex-1 rounded-xl bg-amber-600 px-3 py-2 text-xs font-bold text-white" onClick={() => decide(item, "approve")}>
                    {tx("Approve")}
                  </button>
                  <button type="button" className="flex-1 rounded-xl border border-white/20 px-3 py-2 text-xs font-bold" onClick={() => decide(item, "decline")}>
                    {tx("Decline")}
                  </button>
                </div>
              )}
            </div>
          )
        })}
        {showThinking ? (
          <div className="tfw-msg">
            <div className="tfw-av">
              <AgentPortrait name={speaker.name} avatarUrl={speaker.avatarUrl} palette={speaker.colorPalette} />
            </div>
            <div className="tfw-thinking" role="status">
              <i /><i /><i />
              <span>{tx("{{name}} is thinking…", { name: speaker.name })}</span>
            </div>
          </div>
        ) : null}
        {error ? <p className="text-sm text-amber-300">{error}</p> : null}
      </div>
      <div className="tfw-foot">
        {voice !== "idle" ? (
          <div className={`tfw-voice ${voice}`} role="status">
            <span className="tfw-wave" aria-hidden>
              {[0, 1, 2, 3, 4].map((bar) => (
                <i key={bar} style={{ height: `${8 + Math.round(level * 28) + (bar % 2) * 4}px` }} />
              ))}
            </span>
            <b>{voice === "listening" ? tx("Listening…") : tx("Working on it…")}</b>
            <em>{voice === "listening" ? `${elapsed}s` : ""}</em>
            {voice === "listening" ? (
              <>
                <button type="button" onClick={() => stopVoiceCapture(false)}>{tx("Send")}</button>
                <button type="button" aria-label={tx("Cancel")} onClick={() => { voiceCancelled.current = true; stopVoiceCapture(true) }}><X size={14} /></button>
              </>
            ) : null}
          </div>
        ) : null}
        <label className="mb-2 flex items-center gap-2 text-xs text-[#8FA5B5]">
          <input type="checkbox" checked={readAloud} onChange={(e) => setReadAloud(e.target.checked)} />
          {tx("Read aloud")}
        </label>
        <div className="tfw-chips">
          {(speaker.starterChips || agent.starterChips || []).map((chip) => (
            <button key={chip} type="button" className="tfw-chip" disabled={busy || loading || voice !== "idle"} onClick={() => send(chip)}>
              {tx(chip)}
            </button>
          ))}
        </div>
        <form
          className="tfw-cmp"
          onSubmit={(e) => {
            e.preventDefault()
            void send(text)
          }}
        >
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={agent.status === "paused" ? tx("{{name}} is paused", { name: agent.name }) : tx("Ask anything. Delegate anything.")}
            aria-label={tx("Message agent")}
            disabled={busy || loading || voice !== "idle" || agent.status === "paused"}
          />
          {busy ? (
            <button
              type="button"
              className="tfw-ib"
              title={tx("Stop generating")}
              onClick={() => {
                abortRef.current?.abort()
                if (spokeRef.current) stopCloudSpeaking()
              }}
            >
              <Square size={14} />
            </button>
          ) : null}
          <button
            type="button"
            className={`tfw-ib voice ${voice === "listening" ? "on" : ""}`}
            title={voice === "listening" ? tx("Listening…") : tx("Speak")}
            aria-label={voice === "listening" ? tx("Listening") : tx("Speak to agent")}
            disabled={busy || loading || agent.status === "paused"}
            onClick={() => {
              if (voice === "listening") {
                stopVoiceCapture(false)
                return
              }
              if (voice === "idle") startVoice()
            }}
          >
            <Mic size={16} />
          </button>
          <button type="submit" className="tfw-ib send" disabled={busy || loading || voice !== "idle" || !text.trim()} aria-label={tx("Send")}>
            {busy ? <i className="tfw-spin" /> : <Send size={16} />}
          </button>
        </form>
        <p className="sr-only">{tx(PRESENCE_LABEL[liveLabel] || "")}</p>
      </div>
    </div>
  )
}

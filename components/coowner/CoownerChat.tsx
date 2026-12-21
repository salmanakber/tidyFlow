"use client"

import { useEffect, useRef, useState } from "react"
import { Mic, Send, Square } from "lucide-react"
import {
  coownerGet,
  coownerSend,
  decideApproval,
  streamConversation,
  type CoownerSseEvent,
} from "@/lib/coowner/client"
import { listenForSpeech, speakCloud, stopCloudSpeaking, stopVoiceCapture, voiceInputSupported } from "@/lib/coowner/cloud-voice"
import { readAloudAllowed } from "@/lib/coowner/tts"
import type { ChatItem, CoownerAgentView } from "./types"

const PRESENCE_LABEL: Record<string, string> = {
  idle: "Watching your business",
  thinking: "Thinking…",
  acting: "Working on it…",
  waiting: "Needs your decision",
  paused: "Paused",
}

export default function CoownerChat({
  agent,
  compact,
  seedPrompt,
  onPresence,
  onPulse,
  onSwitchAgent,
  onHandoffConsumed,
}: {
  agent: CoownerAgentView
  compact?: boolean
  seedPrompt?: string
  onPresence?: (presence: string) => void
  onPulse?: () => void
  onSwitchAgent?: (agentId: number, prompt?: string) => void
  onHandoffConsumed?: () => void
}) {
  const [items, setItems] = useState<ChatItem[]>([])
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [conversationId, setConversationId] = useState<number | null>(null)
  const [presence, setPresence] = useState(agent.status === "paused" ? "paused" : "idle")
  const abortRef = useRef<AbortController | null>(null)
  const feedRef = useRef<HTMLDivElement>(null)
  const seeded = useRef(false)
  const lastAsk = useRef("")
  const [listening, setListening] = useState(false)
  const [readAloud, setReadAloud] = useState(Boolean(agent.readAloudDefault))

  const setLive = (next: string) => {
    setPresence(next)
    onPresence?.(next)
  }

  useEffect(() => {
    feedRef.current?.scrollTo({ top: feedRef.current.scrollHeight })
  }, [items])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const conversations = await coownerGet<any[]>(`/api/coowner/conversations?agentId=${agent.id}`)
        const current = conversations[0]
        if (!current) {
          const created = await coownerSend<any>("/api/coowner/conversations", "POST", { agentId: agent.id })
          if (!cancelled) setConversationId(created.id)
          return
        }
        if (!cancelled) setConversationId(current.id)
        const detail = await coownerGet<any>(`/api/coowner/conversations/${current.id}`)
        if (cancelled) return
        setItems(
          (detail.messages || [])
            .filter((msg: any) => msg.role === "user" || msg.role === "assistant")
            .map((msg: any) => ({
              kind: msg.role,
              id: String(msg.id),
              text: msg.content,
            }))
        )
      } catch (err: any) {
        if (!cancelled) setError(err.message || "Could not load conversation")
      }
    })()
    return () => {
      cancelled = true
    }
  }, [agent.id])

  const applyEvent = (evt: CoownerSseEvent) => {
    onPulse?.()
    if (evt.type === "presence" && typeof evt.state === "string") setLive(evt.state)
    if (evt.type === "token" && typeof evt.text === "string") {
      setItems((prev) => {
        const last = prev[prev.length - 1]
        if (last?.kind === "assistant" && last.streaming) {
          return [...prev.slice(0, -1), { ...last, text: last.text + evt.text }]
        }
        return [...prev, { kind: "assistant", id: `a-${Date.now()}`, text: String(evt.text), streaming: true }]
      })
    }
    if (evt.type === "tool_started") {
      setLive("acting")
      setItems((prev) => [
        ...prev,
        { kind: "tool", id: `t-${evt.actionId || Date.now()}`, tool: String(evt.tool || "tool"), running: true },
      ])
    }
    if (evt.type === "tool_finished") {
      setItems((prev) =>
        prev.map((item) =>
          item.kind === "tool" && item.running
            ? { ...item, running: false, summary: String(evt.summary || evt.tool || "Done") }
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
          tool: String(evt.tool || "action"),
          reason: String(evt.reason || ""),
          args: (evt.args as Record<string, unknown>) || undefined,
        },
      ])
    }
    if (evt.type === "message_done" && Number(evt.switch_agent_id)) {
      onSwitchAgent?.(Number(evt.switch_agent_id), lastAsk.current)
    }
    if (evt.type === "message_done") {
      setItems((prev) => {
        const last = prev[prev.length - 1]
        const done = prev.map((item) => (item.kind === "assistant" ? { ...item, streaming: false } : item))
        if (last?.kind === "assistant") {
          return done.map((item, index) =>
            index === done.length - 1 && item.kind === "assistant"
              ? { ...item, switchAgentId: Number(evt.switch_agent_id) || undefined }
              : item
          )
        }
        if (typeof evt.text === "string" && evt.text) {
          return [...done, { kind: "assistant", id: `a-${Date.now()}`, text: String(evt.text), switchAgentId: Number(evt.switch_agent_id) || undefined }]
        }
        return done
      })
      setLive("idle")
    }
    if (evt.type === "error") setError(String(evt.message || "Something went wrong"))
  }

  const send = async (value: string, inputMode: "text" | "voice" = "text") => {
    const message = value.trim()
    if (!message || busy || !conversationId || agent.status === "paused") return
    lastAsk.current = message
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
        inputMode
      )
      const shouldSpeak = inputMode === "voice" || readAloudAllowed({ readAloud, userGesture: true })
      if (shouldSpeak && reply.trim()) {
        await speakCloud(reply, { agentId: agent.id, gender: agent.gender, language: agent.language })
      }
    } catch (err: any) {
      if (err.name !== "AbortError") setError(err.message || "Could not send")
      setLive("idle")
    } finally {
      setBusy(false)
      abortRef.current = null
    }
  }

  useEffect(() => {
    if (!seedPrompt || !conversationId || seeded.current) return
    seeded.current = true
    onHandoffConsumed?.()
    void send(seedPrompt)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedPrompt, conversationId])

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
      setError(err.message || "Could not save that decision")
    } finally {
      setBusy(false)
    }
  }

  const pendingApproval = items.find((item): item is Extract<ChatItem, { kind: "approval" }> => item.kind === "approval" && !item.decided)

  return (
    <div className={`tfw-chat ${compact ? "!m-0 !rounded-none !border-0" : ""}`}>
      {pendingApproval ? (
        <div className="tfw-home-approve" role="dialog" aria-label="Confirm this change">
          <p className="font-mono text-[10px] font-bold uppercase tracking-[.14em] text-amber-700">Needs your confirmation</p>
          <b>{agent.name} wants to {pendingApproval.tool.replace(/_/g, " ")}</b>
          <span>{pendingApproval.reason || "This change is set to ask first."}</span>
          <div>
            <button type="button" onClick={() => void decide(pendingApproval, "decline")}>Cancel</button>
            <button type="button" className="ok" onClick={() => void decide(pendingApproval, "approve")}>Confirm</button>
          </div>
        </div>
      ) : null}
      <div className="tfw-chat-h">
        <div className="font-mono text-[10px] font-bold uppercase tracking-[.14em] text-[#6F8798]">
          Live conversation
        </div>
        <em>● ENCRYPTED · AUDITED</em>
      </div>
      <div ref={feedRef} className="tfw-feed" aria-live="polite">
        {items.length === 0 && !error ? (
          <p className="text-sm text-[#8FA5B5]">
            {agent.status === "paused"
              ? `${agent.name} is paused. Resume to keep working.`
              : `Ask ${agent.name} what happened today, or pick a prompt below.`}
          </p>
        ) : null}
        {items.map((item) => {
          if (item.kind === "user" || item.kind === "assistant") {
            return (
              <div key={item.id} className={`tfw-msg ${item.kind === "user" ? "me" : ""}`}>
                {item.kind === "assistant" ? <div className="tfw-av">{agent.name[0]}</div> : null}
                <div className="tfw-bubble">
                  {item.text}
                  {item.kind === "assistant" && item.streaming ? <i className="tfw-caret" /> : null}
                  {item.kind === "assistant" && item.switchAgentId ? (
                    <button
                      type="button"
                      className="mt-2 rounded-lg bg-white/10 px-2 py-1 text-xs font-bold"
                      onClick={() => onSwitchAgent?.(item.switchAgentId!)}
                    >
                      Switch teammate
                    </button>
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
                  {item.running ? `Checking with ${item.tool}…` : item.summary || item.tool}
                </summary>
                <p className="mt-2 text-xs text-[#8FA5B5]">Why? {item.reason || "Used a company-scoped tool and recorded the result."}</p>
              </details>
            )
          }
          if (item.kind !== "approval") return null
          return (
            <div key={item.id} className="tfw-box tfw-apr">
              <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#F59E0B]">Needs your OK</div>
              <h4 className="mt-1 text-[15px] font-bold">{item.tool.replace(/_/g, " ")}</h4>
              <p className="mb-3 text-xs text-[#8FA5B5]">{item.reason || "This action is above the current authority."}</p>
              {item.decided ? (
                <span className="font-mono text-[10px] font-bold uppercase text-[#34D399]">{item.decided}</span>
              ) : (
                <div className="flex gap-2">
                  <button type="button" className="flex-1 rounded-xl bg-amber-600 px-3 py-2 text-xs font-bold text-white" onClick={() => decide(item, "approve")}>
                    Approve
                  </button>
                  <button type="button" className="flex-1 rounded-xl border border-white/20 px-3 py-2 text-xs font-bold" onClick={() => decide(item, "decline")}>
                    Decline
                  </button>
                </div>
              )}
            </div>
          )
        })}
        {error ? <p className="text-sm text-amber-300">{error}</p> : null}
      </div>
      <div className="tfw-foot">
        <label className="mb-2 flex items-center gap-2 text-xs text-[#8FA5B5]">
          <input type="checkbox" checked={readAloud} onChange={(e) => setReadAloud(e.target.checked)} />
          Read aloud
        </label>
        <div className="tfw-chips">
          {(agent.starterChips || []).map((chip) => (
            <button key={chip} type="button" className="tfw-chip" disabled={busy} onClick={() => send(chip)}>
              {chip}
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
            placeholder={agent.status === "paused" ? `${agent.name} is paused` : "Ask anything. Delegate anything."}
            aria-label="Message agent"
            disabled={busy || agent.status === "paused"}
          />
          {busy ? (
            <button
              type="button"
              className="tfw-ib"
              title="Stop generating"
              onClick={() => abortRef.current?.abort()}
            >
              <Square size={14} />
            </button>
          ) : null}
          <button
            type="button"
            className={`tfw-ib voice ${listening ? "on" : ""}`}
            title={listening ? "Listening…" : "Speak"}
            aria-label={listening ? "Listening" : "Speak to agent"}
            disabled={busy || agent.status === "paused"}
            onClick={() => {
              if (listening) {
                stopVoiceCapture()
                stopCloudSpeaking()
                setListening(false)
                return
              }
              if (!voiceInputSupported()) {
                setError("Voice needs a microphone in this browser.")
                return
              }
              setListening(true)
              setError("")
              void listenForSpeech({ maxMs: 12000, silenceMs: 1100, agentId: agent.id, language: agent.language })
                .then((spoken) => {
                  if (spoken.trim()) void send(spoken, "voice")
                })
                .catch((err: any) => setError(err.message || "Could not start the microphone."))
                .finally(() => setListening(false))
            }}
          >
            <Mic size={16} />
          </button>
          <button type="submit" className="tfw-ib send" disabled={busy || !text.trim()} aria-label="Send">
            <Send size={16} />
          </button>
        </form>
        <p className="sr-only">{PRESENCE_LABEL[presence]}</p>
      </div>
    </div>
  )
}

"use client"

import { useEffect, useRef, useState } from "react"
import { Mic, Phone, Volume2 } from "lucide-react"
import { coownerGet, coownerSend, streamConversation } from "@/lib/coowner/client"
import {
  createSpeechRecognition,
  speakText,
  speechSupported,
  stopSpeaking,
  type BrowserSpeechRecognition,
} from "@/lib/coowner/browser-voice"
import CoownerOrb from "./CoownerOrb"
import type { CoownerAgentView } from "./types"

export default function CoownerCall({
  agent,
  onClose,
}: {
  agent: CoownerAgentView
  onClose: () => void
}) {
  const palette = agent.colorPalette
  const [status, setStatus] = useState("Connecting…")
  const [caption, setCaption] = useState("")
  const [listening, setListening] = useState(false)
  const [muted, setMuted] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const conversationId = useRef<number | null>(null)
  const recognition = useRef<BrowserSpeechRecognition | null>(null)
  const busy = useRef(false)
  const live = useRef(true)
  const mutedRef = useRef(false)
  const startedAt = useRef(Date.now())

  const clock = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`

  const startListening = () => {
    if (!live.current || busy.current || mutedRef.current) return
    const rec = recognition.current
    if (!rec) return
    try {
      rec.start()
      setListening(true)
      setStatus("Listening…")
    } catch {
      setListening(true)
    }
  }

  const handleUtterance = async (text: string) => {
    const message = text.trim()
    if (!message || busy.current || !conversationId.current || !live.current) return
    busy.current = true
    setListening(false)
    try {
      recognition.current?.stop()
    } catch {
      /* already stopped */
    }
    setCaption(message)
    setStatus(`${agent.name} is thinking…`)
    let reply = ""
    try {
      await streamConversation(
        conversationId.current,
        message,
        (evt) => {
          if (evt.type === "token" && typeof evt.text === "string") reply += evt.text
          if (evt.type === "message_done" && typeof evt.text === "string") reply = String(evt.text)
          if (evt.type === "approval_required") {
            reply = reply || "I need your approval before I continue. Open the chat to approve or decline."
          }
          if (evt.type === "error") reply = String(evt.message || "Something went wrong")
        },
        undefined,
        "voice"
      )
    } catch (err: any) {
      reply = err.message || "I could not answer that."
    }
    if (!live.current) return
    setCaption(reply || "I am here.")
    setStatus(`${agent.name} is speaking…`)
    await speakText(reply || "I am here.")
    busy.current = false
    if (live.current) startListening()
  }

  useEffect(() => {
    live.current = true
    mutedRef.current = muted
  }, [muted])

  useEffect(() => {
    const tick = window.setInterval(() => setSeconds(Math.floor((Date.now() - startedAt.current) / 1000)), 1000)
    return () => window.clearInterval(tick)
  }, [])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (!speechSupported()) {
        setStatus("Voice needs Chrome or Safari with a microphone.")
        return
      }
      try {
        const conversations = await coownerGet<any[]>(`/api/coowner/conversations?agentId=${agent.id}`)
        const current = conversations[0] || (await coownerSend<any>("/api/coowner/conversations", "POST", { agentId: agent.id }))
        if (cancelled) return
        conversationId.current = current.id
        const rec = createSpeechRecognition()
        if (!rec) {
          setStatus("Speech recognition is not available in this browser.")
          return
        }
        recognition.current = rec
        rec.onresult = (event) => {
          const last = event.results[event.results.length - 1]
          const text = last?.[0]?.transcript || ""
          setCaption(text)
          if (last?.isFinal) void handleUtterance(text)
        }
        rec.onerror = (event) => {
          if (event.error === "not-allowed") setStatus("Microphone permission is needed to talk.")
          else if (event.error !== "aborted" && event.error !== "no-speech") setStatus("I missed that. Try speaking again.")
        }
        rec.onend = () => {
          setListening(false)
          if (live.current && !busy.current && !mutedRef.current) startListening()
        }
        const hello = `Hi, I'm ${agent.name}. I'm listening.`
        setCaption(hello)
        setStatus(`${agent.name} is speaking…`)
        await speakText(hello)
        if (!cancelled) startListening()
      } catch (err: any) {
        if (!cancelled) setStatus(err.message || "Could not start the call")
      }
    })()
    return () => {
      cancelled = true
      live.current = false
      try {
        recognition.current?.abort()
      } catch {
        /* ignore */
      }
      stopSpeaking()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agent.id])

  return (
    <div className="tfw-callscreen" role="dialog" aria-label={`Call ${agent.name}`}>
      <p className="tfw-calltag">IN-BROWSER VOICE · PHONE LINE COMES LATER</p>
      <div className="tfw-orbw">
        <CoownerOrb palette={palette} presence={listening ? "thinking" : "acting"} pulseKey={seconds} />
      </div>
      <div className="tfw-name">{agent.name}</div>
      <p className="tfw-callclock">{clock} · {status}</p>
      <p className="tfw-callcap">{caption || "Say something when you are ready."}</p>
      <div className="tfw-callctl">
        <button
          type="button"
          aria-label={muted ? "Unmute microphone" : "Mute microphone"}
          onClick={() => {
            const next = !muted
            setMuted(next)
            mutedRef.current = next
            if (next) {
              try {
                recognition.current?.stop()
              } catch {
                /* ignore */
              }
              setListening(false)
              setStatus("Microphone muted")
            } else {
              startListening()
            }
          }}
        >
          <Mic size={18} />
        </button>
        <button type="button" aria-label="Replay last reply" onClick={() => void speakText(caption)}>
          <Volume2 size={18} />
        </button>
        <button type="button" className="end" aria-label="End call" onClick={onClose}>
          <Phone size={18} style={{ transform: "rotate(135deg)" }} />
        </button>
      </div>
    </div>
  )
}

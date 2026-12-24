"use client"

import { useEffect, useState } from "react"
import { useTx } from "@/i18n/useTx"

const SEEN_KEY = "tidyflow-product-feedback"
const SHOW_AFTER_MS = 90_000

function blocked() {
  if (document.querySelector(".tfw-callscreen, .tfw-dock, .tfw-room")) return true
  const active = document.activeElement
  return Boolean(active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || (active as HTMLElement).isContentEditable))
}

export default function ProductFeedbackPrompt() {
  const tx = useTx()
  const [open, setOpen] = useState(false)
  const [topic, setTopic] = useState<"tidyflow" | "agent">("tidyflow")
  const [rating, setRating] = useState(0)
  const [comment, setComment] = useState("")
  const [sending, setSending] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    const seen = Number(localStorage.getItem(SEEN_KEY) || 0)
    if (seen && Date.now() - seen < 10 * 24 * 60 * 60 * 1000) return
    const timer = window.setTimeout(() => {
      if (!blocked()) setOpen(true)
    }, SHOW_AFTER_MS)
    return () => window.clearTimeout(timer)
  }, [])

  const dismiss = () => {
    localStorage.setItem(SEEN_KEY, String(Date.now()))
    setOpen(false)
  }

  const submit = async () => {
    if (!rating || sending) return
    setSending(true)
    setError("")
    try {
      const token = localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
      const res = await fetch("/api/product-feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ topic, rating, comment: comment.trim() || undefined }),
      })
      if (!res.ok && res.status !== 429) throw new Error(tx("Could not send feedback"))
      dismiss()
    } catch (err: any) {
      setError(err.message || tx("Could not send feedback"))
    } finally {
      setSending(false)
    }
  }

  if (!open) return null
  return (
    <div className="tfw-feedback" role="dialog" aria-label={tx("How is TidyFlow working?")}>
      <p>{tx("How is TidyFlow working?")}</p>
      <span>{tx("A short note helps us improve the product and the agents.")}</span>
      <div className="tfw-feedback-topics">
        <button type="button" className={topic === "tidyflow" ? "on" : ""} onClick={() => setTopic("tidyflow")}>{tx("TidyFlow")}</button>
        <button type="button" className={topic === "agent" ? "on" : ""} onClick={() => setTopic("agent")}>{tx("Agents")}</button>
      </div>
      <div className="tfw-feedback-stars" role="radiogroup" aria-label={tx("Rating")}>
        {[1, 2, 3, 4, 5].map((value) => (
          <button key={value} type="button" aria-checked={rating === value} role="radio" className={rating >= value ? "on" : ""} onClick={() => setRating(value)}>
            {value}
          </button>
        ))}
      </div>
      <textarea
        value={comment}
        maxLength={500}
        onChange={(event) => setComment(event.target.value)}
        placeholder={tx("Optional comment")}
        aria-label={tx("Optional comment")}
      />
      {error ? <em>{error}</em> : null}
      <div className="tfw-feedback-actions">
        <button type="button" onClick={dismiss}>{tx("Not now")}</button>
        <button type="button" className="ok" disabled={!rating || sending} onClick={() => void submit()}>
          {sending ? tx("Sending…") : tx("Send feedback")}
        </button>
      </div>
    </div>
  )
}

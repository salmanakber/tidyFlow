"use client"

import { useEffect, useMemo, useState } from "react"
import { usePathname } from "next/navigation"
import { useTx } from "@/i18n/useTx"
import { PRODUCT_FEEDBACK_TOPICS, suggestedFeedbackTopic, type ProductFeedbackTopic } from "@/lib/product-feedback"
import "@/components/product-feedback.css"

const SEEN_KEY = "tidyflow-product-feedback"
const SHOW_AFTER_MS = 90_000

const FEATURE_HINTS: Record<ProductFeedbackTopic, string> = {
  tidyflow: "The whole product, day to day",
  jobs: "Creating, assigning, and finishing jobs",
  schedule: "Rota, shifts, and calendar planning",
  bookings: "Quotes, bookings, and website requests",
  properties: "Sites, rooms, and property records",
  invoices: "Billing, payments, and invoices",
  agents: "AI Workforce chat, calls, and meetings",
}

function blocked() {
  if (document.querySelector(".tfw-callscreen, .tfw-dock, .tfw-room")) return true
  const active = document.activeElement
  return Boolean(active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || (active as HTMLElement).isContentEditable))
}

export default function ProductFeedbackPrompt() {
  const tx = useTx()
  const pathname = usePathname() || ""
  const suggested = suggestedFeedbackTopic(pathname)
  const topics = useMemo(() => {
    const rest = PRODUCT_FEEDBACK_TOPICS.filter((topic) => topic.id !== "tidyflow")
    const ordered = suggested === "tidyflow"
      ? rest
      : [rest.find((topic) => topic.id === suggested)!, ...rest.filter((topic) => topic.id !== suggested)]
    return [PRODUCT_FEEDBACK_TOPICS[0], ...ordered]
  }, [suggested])
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState<"intro" | "survey">("intro")
  const [ratings, setRatings] = useState<Partial<Record<ProductFeedbackTopic, number>>>({})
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

  const setRating = (topic: ProductFeedbackTopic, value: number) => {
    setRatings((current) => ({ ...current, [topic]: value }))
  }

  const ratedCount = topics.filter((topic) => ratings[topic.id]).length
  const canSubmit = Boolean(ratings.tidyflow) && ratedCount >= 2

  const submit = async () => {
    const responses = PRODUCT_FEEDBACK_TOPICS
      .map((topic) => ({
        topic: topic.id,
        rating: ratings[topic.id] || 0,
        comment: topic.id === "tidyflow" ? comment.trim() || undefined : undefined,
      }))
      .filter((row) => row.rating >= 1)
    if (!responses.length || sending) return
    setSending(true)
    setError("")
    try {
      const token = localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
      const res = await fetch("/api/product-feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ responses }),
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
    <div className="tf-survey-overlay" role="presentation">
      <div className="tf-survey" role="dialog" aria-modal="true" aria-label={tx("Product survey")}>
        <div className="tf-survey-head">
          <span className="tf-survey-kicker">
            <i />
            {tx("Product survey")}
          </span>
          <h2>{step === "intro" ? tx("Help us improve TidyFlow") : tx("Rate every feature you use")}</h2>
          <p>
            {step === "intro"
              ? tx("This survey takes about 2–5 minutes. We will ask about TidyFlow overall and each main feature in one go.")
              : tx("Give a score from 1 to 5. Skip anything you do not use. Overall TidyFlow is required.")}
          </p>
          <div className="tf-survey-meta">
            <span className="tf-survey-chip">{tx("Takes 2–5 minutes")}</span>
            <span className="tf-survey-chip">{tx("All features at once")}</span>
            {step === "survey" ? (
              <span className="tf-survey-chip">{tx("{{count}} of {{total}} rated", { count: ratedCount, total: topics.length })}</span>
            ) : null}
          </div>
        </div>

        {step === "intro" ? (
          <div className="tf-survey-body">
            <div className="tf-survey-intro-list">
              <div className="tf-survey-intro-item">
                <b>1</b>
                <span>{tx("Rate TidyFlow overall, then jobs, schedule, bookings, properties, invoices, and AI Workforce.")}</span>
              </div>
              <div className="tf-survey-intro-item">
                <b>2</b>
                <span>{tx("You can skip features you do not use. A short comment at the end is optional.")}</span>
              </div>
              <div className="tf-survey-intro-item">
                <b>3</b>
                <span>{tx("Your answers stay private and help us decide what to improve next.")}</span>
              </div>
            </div>
          </div>
        ) : (
          <div className="tf-survey-body">
            {topics.map((topic) => (
              <div className="tf-survey-row" key={topic.id}>
                <div>
                  <strong>{tx(topic.label)}</strong>
                  <small>{tx(FEATURE_HINTS[topic.id])}</small>
                </div>
                <div className="tf-survey-stars" role="radiogroup" aria-label={tx(topic.label)}>
                  {[1, 2, 3, 4, 5].map((value) => (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={ratings[topic.id] === value}
                      className={(ratings[topic.id] || 0) >= value ? "on" : ""}
                      onClick={() => setRating(topic.id, value)}
                    >
                      {value}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <label>
              <strong style={{ display: "block", marginTop: 8, fontSize: 13.5 }}>{tx("Anything we should improve?")}</strong>
              <textarea
                value={comment}
                maxLength={500}
                onChange={(event) => setComment(event.target.value)}
                placeholder={tx("Optional comment")}
                aria-label={tx("Optional comment")}
              />
            </label>
            <div className="tf-survey-progress">
              {canSubmit
                ? tx("Ready to send. You can still update any score before submitting.")
                : tx("Rate overall TidyFlow and at least one feature to send.")}
            </div>
            {error ? <em className="tf-survey-error">{error}</em> : null}
          </div>
        )}

        <div className="tf-survey-actions">
          <button type="button" onClick={dismiss}>{tx("Not now")}</button>
          {step === "survey" ? (
            <button type="button" onClick={() => setStep("intro")}>{tx("Back")}</button>
          ) : null}
          {step === "intro" ? (
            <button type="button" className="ok" onClick={() => setStep("survey")}>{tx("Start survey")}</button>
          ) : (
            <button type="button" className="ok" disabled={!canSubmit || sending} onClick={() => void submit()}>
              {sending ? tx("Sending…") : tx("Send feedback")}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

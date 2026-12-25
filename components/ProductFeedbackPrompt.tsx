"use client"

import { useEffect, useMemo, useState } from "react"
import { usePathname } from "next/navigation"
import { useTx } from "@/i18n/useTx"
import { PRODUCT_FEEDBACK_TOPICS, suggestedFeedbackTopic, type ProductFeedbackTopic } from "@/lib/product-feedback"
import "@/components/coowner/coowner.css"

const SEEN_KEY = "tidyflow-product-feedback"
const SHOW_AFTER_MS = 90_000

function blocked() {
  if (document.querySelector(".tfw-callscreen, .tfw-dock, .tfw-room")) return true
  const active = document.activeElement
  return Boolean(active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || (active as HTMLElement).isContentEditable))
}

export default function ProductFeedbackPrompt() {
  const tx = useTx()
  const pathname = usePathname() || ""
  const suggested = suggestedFeedbackTopic(pathname)
  const featureTopics = useMemo(() => {
    const rest = PRODUCT_FEEDBACK_TOPICS.filter((topic) => topic.id !== "tidyflow")
    if (suggested === "tidyflow") return rest
    return [rest.find((topic) => topic.id === suggested)!, ...rest.filter((topic) => topic.id !== suggested)]
  }, [suggested])
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState<"overall" | "features" | "comment">("overall")
  const [ratings, setRatings] = useState<Partial<Record<ProductFeedbackTopic, number>>>({})
  const [activeFeature, setActiveFeature] = useState<ProductFeedbackTopic>(suggested === "tidyflow" ? "jobs" : suggested)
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

  const submit = async () => {
    const responses = PRODUCT_FEEDBACK_TOPICS
      .map((topic) => ({ topic: topic.id, rating: ratings[topic.id] || 0, comment: topic.id === "tidyflow" ? comment.trim() || undefined : undefined }))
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
  const ratedCount = featureTopics.filter((topic) => ratings[topic.id]).length

  return (
    <div className="tfw-feedback" role="dialog" aria-label={tx("How is TidyFlow working?")}>
      <div className="tfw-feedback-progress" aria-hidden>
        <i className={step === "overall" ? "on" : "done"} />
        <i className={step === "features" ? "on" : step === "comment" ? "done" : ""} />
        <i className={step === "comment" ? "on" : ""} />
      </div>
      {step === "overall" ? (
        <>
          <p>{tx("How is TidyFlow working?")}</p>
          <span>
            {(ratings.tidyflow || 0) > 0 && (ratings.tidyflow || 0) <= 2
              ? tx("Sorry it has been rough. Next you can point to the feature that needs attention.")
              : tx("Start with the overall product. You can rate individual features next.")}
          </span>
          <div className="tfw-feedback-stars" role="radiogroup" aria-label={tx("Rating")}>
            {[1, 2, 3, 4, 5].map((value) => (
              <button key={value} type="button" aria-checked={ratings.tidyflow === value} role="radio" className={(ratings.tidyflow || 0) >= value ? "on" : ""} onClick={() => setRating("tidyflow", value)}>
                {value}
              </button>
            ))}
          </div>
        </>
      ) : null}
      {step === "features" ? (
        <>
          <p>{tx("Rate the features you use")}</p>
          <span>{tx("Choose a feature, give it a score, then continue. Skip any you do not use.")}</span>
          <div className="tfw-feedback-topics">
            {featureTopics.map((topic) => (
              <button
                key={topic.id}
                type="button"
                className={`${activeFeature === topic.id ? "on" : ""} ${ratings[topic.id] ? "rated" : ""}`}
                onClick={() => setActiveFeature(topic.id)}
              >
                {tx(topic.label)}{ratings[topic.id] ? ` · ${ratings[topic.id]}` : ""}
              </button>
            ))}
          </div>
          <div className="tfw-feedback-stars" role="radiogroup" aria-label={tx("Feature rating")}>
            {[1, 2, 3, 4, 5].map((value) => (
              <button key={value} type="button" aria-checked={ratings[activeFeature] === value} role="radio" className={(ratings[activeFeature] || 0) >= value ? "on" : ""} onClick={() => setRating(activeFeature, value)}>
                {value}
              </button>
            ))}
          </div>
        </>
      ) : null}
      {step === "comment" ? (
        <>
          <p>{tx("Anything we should improve?")}</p>
          <span>{tx("Optional. {{count}} feature ratings will be saved with this note.", { count: ratedCount })}</span>
          <textarea
            value={comment}
            maxLength={500}
            onChange={(event) => setComment(event.target.value)}
            placeholder={tx("Optional comment")}
            aria-label={tx("Optional comment")}
          />
        </>
      ) : null}
      {error ? <em>{error}</em> : null}
      <div className="tfw-feedback-actions">
        <button type="button" onClick={dismiss}>{tx("Not now")}</button>
        {step !== "overall" ? (
          <button type="button" onClick={() => setStep(step === "comment" ? "features" : "overall")}>{tx("Back")}</button>
        ) : null}
        {step === "overall" ? (
          <button
            type="button"
            className="ok"
            disabled={!ratings.tidyflow}
            onClick={() => {
              setActiveFeature(suggested === "tidyflow" ? "jobs" : suggested)
              setStep("features")
            }}
          >
            {tx("Next")}
          </button>
        ) : null}
        {step === "features" ? (
          <button type="button" className="ok" onClick={() => setStep("comment")}>{tx("Next")}</button>
        ) : null}
        {step === "comment" ? (
          <button type="button" className="ok" disabled={!ratings.tidyflow || sending} onClick={() => void submit()}>
            {sending ? tx("Sending…") : tx("Send feedback")}
          </button>
        ) : null}
      </div>
    </div>
  )
}

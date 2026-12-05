"use client"

/**
 * Public booking — link + embed share this surface.
 * High-class editorial layout: brand plane + booking atelier.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react"
import { useParams, useSearchParams } from "next/navigation"
import {
  tidyflowMarketingUrl,
  BOOKING_RECURRING_OPTIONS,
  type BookingFormField,
} from "@/lib/booking-widget"

type Theme = {
  primary: string
  accent: string
  background: string
  text: string
}

type PublicConfig = {
  slug: string
  companyName: string
  headline: string
  description: string
  successMessage: string
  logoUrl: string | null
  theme: Theme
  formFields: BookingFormField[]
  serviceOptions: Array<{ id: string; label: string; durationMinutes: number }>
  showCalendar: boolean
  showRecurringOption?: boolean
  recurringOptions?: typeof BOOKING_RECURRING_OPTIONS
}

type DayInfo = { date: string; available: boolean; slotCount: number }
type Slot = { start: string; end: string; label: string }

function pad(n: number) {
  return String(n).padStart(2, "0")
}

function hexToRgb(hex: string): [number, number, number] | null {
  const h = hex.replace("#", "").trim()
  if (h.length === 3) {
    return [
      parseInt(h[0] + h[0], 16),
      parseInt(h[1] + h[1], 16),
      parseInt(h[2] + h[2], 16),
    ]
  }
  if (h.length === 6) {
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16),
    ]
  }
  return null
}

function rgba(hex: string, a: number) {
  const rgb = hexToRgb(hex)
  if (!rgb) return hex
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${a})`
}

function TidyFlowWordmark({ ink }: { ink: string }) {
  return (
    <a
      href={tidyflowMarketingUrl()}
      target="_blank"
      rel="noopener noreferrer"
      className="group inline-flex items-center gap-2.5 rounded-full border px-3.5 py-2 transition hover:-translate-y-0.5"
      style={{
        borderColor: rgba(ink, 0.12),
        background: rgba("#ffffff", 0.78),
        boxShadow: `0 8px 30px ${rgba(ink, 0.06)}`,
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/assets/logot-transparent.png"
        alt="TidyFlow"
        width={28}
        height={28}
        className="h-7 w-7 object-contain"
      />
      <span className="text-[11px] tracking-[0.04em]" style={{ color: rgba(ink, 0.55) }}>
        Powered by{" "}
        <strong className="font-semibold" style={{ color: ink }}>
          TidyFlow
        </strong>
      </span>
    </a>
  )
}

export default function PublicBookPage() {
  const params = useParams()
  const search = useSearchParams()
  const slug = typeof params?.slug === "string" ? params.slug : ""
  const isEmbed = search.get("embed") === "1"

  const [config, setConfig] = useState<PublicConfig | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [month, setMonth] = useState(() => {
    const n = new Date()
    return { year: n.getFullYear(), month: n.getMonth() + 1 }
  })
  const [days, setDays] = useState<DayInfo[]>([])
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const [slots, setSlots] = useState<Slot[]>([])
  const [slotsLoading, setSlotsLoading] = useState(false)
  const [selectedSlot, setSelectedSlot] = useState<Slot | null>(null)
  const timeSectionRef = useRef<HTMLDivElement | null>(null)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [wantsRecurring, setWantsRecurring] = useState(false)
  const [recurringPattern, setRecurringPattern] = useState<
    "weekly" | "biweekly" | "monthly"
  >("weekly")
  const [submitting, setSubmitting] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const [trackUrl, setTrackUrl] = useState<string | null>(null)
  const [phase, setPhase] = useState<"when" | "details">("when")
  const [ready, setReady] = useState(false)
  const [fieldWarn, setFieldWarn] = useState<{
    title: string
    message: string
  } | null>(null)
  type AssistPayload = {
    summary?: string
    suggestedServiceId?: string | null
    suggestedServiceLabel?: string | null
    estimatedDurationMinutes?: number
    clarifyingQuestions?: string[]
    clientNotes?: string
  }
  type ChatMsg = {
    id: string
    role: "user" | "assistant" | "system"
    text?: string
    payload?: AssistPayload
  }

  const [assistOpen, setAssistOpen] = useState(false)
  const [assistText, setAssistText] = useState("")
  const [assistBusy, setAssistBusy] = useState(false)
  const [assistResult, setAssistResult] = useState<AssistPayload | null>(null)
  const [assistApplied, setAssistApplied] = useState(false)
  const [assistHidden, setAssistHidden] = useState(false)
  const [assistHint, setAssistHint] = useState("")
  const [chatMessages, setChatMessages] = useState<ChatMsg[]>([
    {
      id: "welcome",
      role: "assistant",
      text: "Hi! Tell me what you need cleaned — I’ll suggest a service and fill your booking for you.",
    },
  ])
  const [previewOverride, setPreviewOverride] = useState<{
    primaryColor?: string
    accentColor?: string
    backgroundColor?: string
    textColor?: string
    headline?: string
    description?: string
    logoUrl?: string | null
  } | null>(null)

  const applyAssistToForm = useCallback(
    (data: AssistPayload & { extraNote?: string }) => {
      const matched =
        config?.serviceOptions.find(
          (s) =>
            s.id === data.suggestedServiceId ||
            s.label === data.suggestedServiceLabel ||
            s.label.toLowerCase() === String(data.suggestedServiceLabel || "").toLowerCase()
        ) || null
      const label = matched?.label || data.suggestedServiceLabel || null
      const baseNotes = String(data.clientNotes || "").trim()
      const extra = String(data.extraNote || "").trim()
      const notes = [baseNotes, extra].filter(Boolean).join(extra ? "\n" : "")

      setAnswers((prev) => {
        const next = { ...prev }
        if (label) {
          next.serviceType = label
          const field = config?.formFields.find(
            (f) => f.id === "serviceType" || f.type === "plan"
          )
          if (field) next[field.id] = label
          // Keep select/radio options in sync if they use labels
          for (const f of config?.formFields || []) {
            if (
              (f.type === "select" || f.type === "dropdown" || f.type === "radio" || f.type === "plan") &&
              (f.options || []).some((o) => o === label)
            ) {
              next[f.id] = label
            }
          }
        }
        if (notes) {
          const notesField = config?.formFields.find(
            (f) =>
              /note|detail|message|describe|outdoor|special/i.test(f.id) ||
              /note|detail|message|describe|special/i.test(f.label || "")
          )
          if (notesField) next[notesField.id] = notes
          else next.notes = notes
        }
        return next
      })
      setAssistApplied(true)
    },
    [config?.formFields, config?.serviceOptions]
  )

  const continueFromAssist = useCallback(() => {
    if (assistResult) applyAssistToForm(assistResult)
    setAssistHint("")
    setAssistOpen(false)

    // No calendar → details form
    if (!config?.showCalendar) {
      setPhase("details")
      return
    }

    // Already picked a slot → details (where service selection is visible)
    if (selectedSlot) {
      setPhase("details")
      requestAnimationFrame(() => {
        document.getElementById("booking-details")?.scrollIntoView({ behavior: "smooth", block: "start" })
      })
      return
    }

    // Need a day/time first — scroll to schedule (don't no-op on phase "when")
    setPhase("when")
    setAssistHint("Pick a day and time below, then continue — your service is already selected.")
    requestAnimationFrame(() => {
      document.getElementById("booking-schedule")?.scrollIntoView({ behavior: "smooth", block: "start" })
    })
  }, [assistResult, applyAssistToForm, config?.showCalendar, selectedSlot])

  const runBookingAssist = useCallback(async () => {
    const message = assistText.trim()
    if (!slug || message.length < 3 || assistBusy) return
    setAssistBusy(true)
    setAssistApplied(false)
    setAssistHint("")
    setError(null)
    setAssistText("")
    const userId = `u-${Date.now()}`
    setChatMessages((m) => [...m, { id: userId, role: "user", text: message }])
    try {
      const res = await fetch(`/api/public/book/${encodeURIComponent(slug)}/assist`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message }),
      })
      const json = await res.json()
      if (!json.success) {
        if (json.code === "BOOKING_AI_OFF") {
          setAssistHidden(true)
          setAssistOpen(false)
          return
        }
        throw new Error(json.message || "Assistant unavailable")
      }
      const data = (json.data || {}) as AssistPayload
      setAssistResult(data)
      applyAssistToForm(data)
      setChatMessages((m) => [
        ...m,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          text: data.summary || "Here’s what I suggest for your booking.",
          payload: data,
        },
      ])
    } catch (e: any) {
      setChatMessages((m) => [
        ...m,
        {
          id: `e-${Date.now()}`,
          role: "system",
          text: e.message || "Assistant unavailable — you can still book with the form.",
        },
      ])
    } finally {
      setAssistBusy(false)
    }
  }, [slug, assistText, assistBusy, applyAssistToForm])

  const pickAssistService = (label: string, id?: string) => {
    if (!assistResult) return
    const next = {
      ...assistResult,
      suggestedServiceLabel: label,
      suggestedServiceId: id || assistResult.suggestedServiceId,
    }
    setAssistResult(next)
    applyAssistToForm(next)
  }

  const appendAssistDetail = (detail: string) => {
    if (!assistResult) return
    const existing = String(assistResult.clientNotes || "").trim()
    const nextNotes = existing.includes(detail) ? existing : [existing, detail].filter(Boolean).join("\n")
    const next = { ...assistResult, clientNotes: nextNotes }
    setAssistResult(next)
    applyAssistToForm(next)
  }

  const duration = useMemo(() => {
    const svc = answers.serviceType
    const match = config?.serviceOptions.find(
      (s) => s.label === svc || s.id === svc
    )
    return match?.durationMinutes || 120
  }, [answers.serviceType, config?.serviceOptions])

  useEffect(() => {
    const t = requestAnimationFrame(() => setReady(true))
    return () => cancelAnimationFrame(t)
  }, [])

  // Live preview from Booking studio (postMessage) — colors/copy without save
  useEffect(() => {
    if (!isEmbed) return
    const onMsg = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return
      const data = e.data
      if (!data || data.type !== "tidyflow-booking-preview") return
      setPreviewOverride({
        primaryColor: data.primaryColor,
        accentColor: data.accentColor,
        backgroundColor: data.backgroundColor,
        textColor: data.textColor,
        headline: data.headline,
        description: data.description,
        logoUrl: data.logoUrl,
      })
    }
    window.addEventListener("message", onMsg)
    // Tell parent we're ready to receive theme
    try {
      window.parent?.postMessage({ type: "tidyflow-booking-ready" }, window.location.origin)
    } catch {
      /* ignore */
    }
    return () => window.removeEventListener("message", onMsg)
  }, [isEmbed])

  useEffect(() => {
    if (!slug) return
    let cancelled = false
    ;(async () => {
      setLoading(true)
      try {
        const res = await fetch(`/api/public/book/${encodeURIComponent(slug)}`)
        const json = await res.json()
        if (!res.ok || !json?.success) {
          setError(json?.message || "Booking unavailable")
          return
        }
        if (cancelled) return
        setConfig(json.data)
        const svc = json.data.serviceOptions?.[0]?.label
        if (svc) setAnswers((a) => ({ ...a, serviceType: a.serviceType || svc }))
        if (!json.data.showCalendar) setPhase("details")
      } catch {
        if (!cancelled) setError("Could not load booking page")
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [slug])

  useEffect(() => {
    if (!slug || !config?.showCalendar) return
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch(
          `/api/public/book/${encodeURIComponent(slug)}?mode=month&year=${month.year}&month=${month.month}&duration=${duration}`
        )
        const json = await res.json()
        if (!cancelled && json?.success) setDays(json.data.days || [])
      } catch {
        /* ignore */
      }
    })()
    return () => {
      cancelled = true
    }
  }, [slug, config?.showCalendar, month, duration])

  useEffect(() => {
    // Changing the day clears the chosen time; changing service duration must NOT
    setSelectedSlot(null)
  }, [selectedDate])

  useEffect(() => {
    if (!selectedDate || !slug) {
      setSlots([])
      return
    }
    let cancelled = false
    ;(async () => {
      setSlotsLoading(true)
      try {
        const res = await fetch(
          `/api/public/book/${encodeURIComponent(slug)}?mode=slots&date=${selectedDate}&duration=${duration}`
        )
        const json = await res.json()
        if (!cancelled && json?.success) {
          const next: Slot[] = json.data.slots || []
          setSlots(next)
          // Keep prior time if still offered; otherwise keep it so submit stays enabled
          // after the guest changes service on the details step.
          setSelectedSlot((prev) => {
            if (!prev) return null
            const match = next.find((s) => s.start === prev.start)
            return match || prev
          })
        }
      } finally {
        if (!cancelled) setSlotsLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [selectedDate, slug, duration])

  const monthLabel = useMemo(
    () =>
      new Date(month.year, month.month - 1, 1).toLocaleDateString(undefined, {
        month: "long",
        year: "numeric",
      }),
    [month]
  )

  const calendarCells = useMemo(() => {
    const firstDow = new Date(month.year, month.month - 1, 1).getDay()
    const dim = new Date(month.year, month.month, 0).getDate()
    const cells: Array<DayInfo | null> = []
    for (let i = 0; i < firstDow; i++) cells.push(null)
    for (let d = 1; d <= dim; d++) {
      const key = `${month.year}-${pad(month.month)}-${pad(d)}`
      cells.push(
        days.find((x) => x.date === key) || {
          date: key,
          available: false,
          slotCount: 0,
        }
      )
    }
    return cells
  }, [month, days])

  function isAnswerFilled(field: BookingFormField, value: string | undefined) {
    const v = String(value || "").trim()
    if (field.type === "checkbox") {
      return v === "yes" || v === "true"
    }
    return v.length > 0
  }

  function warnMissingFields(missing: BookingFormField[]) {
    const first = missing[0]
    const labels = missing.map((f) => f.label).slice(0, 3)
    const extra = missing.length > 3 ? ` +${missing.length - 3} more` : ""
    setFieldWarn({
      title: "Almost there",
      message: `Please fill ${labels.join(", ")}${extra} to send your request.`,
    })
    window.setTimeout(() => setFieldWarn(null), 5200)

    if (first) {
      const el = document.getElementById(`bk-field-${first.id}`)
      el?.scrollIntoView({ behavior: "smooth", block: "center" })
      window.setTimeout(() => {
        const focusable = el?.querySelector(
          "input, textarea, select, button"
        ) as HTMLElement | null
        focusable?.focus?.()
      }, 320)
    }
  }

  async function submit() {
    if (!config || (!selectedSlot && config.showCalendar)) return

    const requiredFields = (config.formFields || []).filter((f) => f.required && f.enabled !== false)
    const missing = requiredFields.filter((f) => !isAnswerFilled(f, answers[f.id]))
    if (missing.length > 0) {
      if (phase !== "details") setPhase("details")
      window.setTimeout(() => warnMissingFields(missing), phase !== "details" ? 120 : 0)
      return
    }

    setSubmitting(true)
    setError(null)
    setFieldWarn(null)
    try {
      const res = await fetch(`/api/public/book/${encodeURIComponent(slug)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...answers,
          requestedStart:
            selectedSlot?.start || new Date().toISOString(),
          source: isEmbed ? "embed" : "link",
          answers: {
            ...answers,
            ...(config.showRecurringOption
              ? {
                  wantsRecurring,
                  recurringRequested: wantsRecurring,
                  recurringPattern: wantsRecurring
                    ? recurringPattern
                    : undefined,
                }
              : {}),
          },
          wantsRecurring: !!config.showRecurringOption && wantsRecurring,
          recurringPattern:
            config.showRecurringOption && wantsRecurring
              ? recurringPattern
              : undefined,
        }),
      })
      const json = await res.json()
      if (!res.ok || !json?.success) {
        setError(json?.message || "Could not submit booking")
        return
      }
      setDone(json.data?.message || config.successMessage)
      if (json.data?.trackUrl) setTrackUrl(json.data.trackUrl)
      else if (json.data?.trackToken)
        setTrackUrl(`/book/track/${json.data.trackToken}`)
    } catch {
      setError("Network error — please try again")
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0a1520]">
        <div className="h-11 w-11 animate-spin rounded-full border-2 border-white/15 border-t-[#c4a574]" />
      </div>
    )
  }

  if ((error && !config) || !config) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#0a1520] px-6 text-center">
        <p className="font-[family-name:var(--bk-display)] text-2xl text-white">
          {error || "Booking unavailable"}
        </p>
        <TidyFlowWordmark ink="#c4a574" />
      </div>
    )
  }

  const liveTheme = {
    primary: previewOverride?.primaryColor || config.theme.primary,
    accent: previewOverride?.accentColor || config.theme.accent,
    background: previewOverride?.backgroundColor || config.theme.background,
    text: previewOverride?.textColor || config.theme.text,
  }
  const liveHeadline = previewOverride?.headline ?? config.headline
  const liveDescription = previewOverride?.description ?? config.description
  const liveLogo =
    previewOverride?.logoUrl !== undefined
      ? previewOverride.logoUrl
      : config.logoUrl

  const theme = liveTheme

  const cssVars = {
    ["--bk-primary" as string]: theme.primary,
    ["--bk-accent" as string]: theme.accent,
    ["--bk-bg" as string]: theme.background,
    ["--bk-text" as string]: theme.text,
    ["--bk-display" as string]: '"Cormorant Garamond", Georgia, serif',
    ["--bk-body" as string]: '"Outfit", system-ui, sans-serif',
  } as CSSProperties

  const selectionLabel = selectedSlot
    ? new Date(selectedSlot.start).toLocaleString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : selectedDate
      ? new Date(`${selectedDate}T12:00:00`).toLocaleDateString(undefined, {
          weekday: "long",
          month: "long",
          day: "numeric",
        })
      : null

  return (
    <div
      style={cssVars}
      className={`bk-atelier ${ready ? "bk-ready" : ""} ${
        isEmbed ? "" : "lg:grid lg:min-h-screen lg:grid-cols-[minmax(300px,42vw)_minmax(0,1fr)]"
      }`}
    >
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,500&family=Outfit:wght@300;400;500;600;700&display=swap');
        .bk-atelier {
          min-height: 100vh;
          font-family: var(--bk-body);
          color: var(--bk-text);
          background:
            radial-gradient(1200px 600px at 10% -10%, ${rgba(theme.accent, 0.18)}, transparent 55%),
            radial-gradient(900px 500px at 100% 0%, ${rgba(theme.primary, 0.35)}, transparent 50%),
            linear-gradient(165deg, ${theme.background} 0%, #ffffff 48%, ${rgba(theme.primary, 0.04)} 100%);
        }
        .bk-atelier.bk-ready .bk-rise {
          animation: bkRise 0.7s cubic-bezier(0.22, 1, 0.36, 1) both;
        }
        .bk-atelier.bk-ready .bk-rise-2 { animation-delay: 0.1s; }
        .bk-atelier.bk-ready .bk-rise-3 { animation-delay: 0.18s; }
        .bk-atelier.bk-ready .bk-rise-4 { animation-delay: 0.26s; }
        @keyframes bkRise {
          from { opacity: 0; transform: translateY(18px); }
          to { opacity: 1; transform: none; }
        }
        .bk-display { font-family: var(--bk-display); font-weight: 600; letter-spacing: -0.02em; }
        .bk-panel {
          background: rgba(255,255,255,0.78);
          backdrop-filter: blur(18px);
          border: 1px solid ${rgba(theme.primary, 0.08)};
          box-shadow:
            0 1px 0 ${rgba("#fff", 0.7)} inset,
            0 24px 60px ${rgba(theme.primary, 0.08)};
        }
        .bk-input {
          width: 100%;
          border-radius: 14px;
          border: 1px solid ${rgba(theme.primary, 0.1)};
          background: rgba(255,255,255,0.92);
          padding: 0.85rem 1rem;
          font-size: 0.9375rem;
          transition: border-color 0.2s, box-shadow 0.2s;
        }
        .bk-input:focus {
          outline: none;
          border-color: ${theme.accent};
          box-shadow: 0 0 0 3px ${rgba(theme.accent, 0.18)};
        }
        .bk-cta {
          background: linear-gradient(135deg, ${theme.primary}, ${rgba(theme.primary, 0.85)});
          color: #fff;
          border-radius: 14px;
          font-weight: 600;
          letter-spacing: 0.02em;
          transition: transform 0.2s, box-shadow 0.2s;
          box-shadow: 0 12px 28px ${rgba(theme.primary, 0.28)};
        }
        .bk-cta:hover:not(:disabled) { transform: translateY(-1px); }
        .bk-cta:disabled { opacity: 0.5; }
        .bk-day {
          aspect-ratio: 1;
          border-radius: 14px;
          font-size: 0.875rem;
          font-weight: 500;
          transition: transform 0.15s, background 0.15s;
        }
        .bk-day-avail {
          background: ${rgba(theme.accent, 0.12)};
          color: var(--bk-text);
        }
        .bk-day-avail:hover { transform: scale(1.05); background: ${rgba(theme.accent, 0.22)}; }
        .bk-day-sel {
          background: ${theme.primary};
          color: #fff;
          box-shadow: 0 8px 20px ${rgba(theme.primary, 0.35)};
        }
        .bk-slot {
          border-radius: 999px;
          border: 1px solid ${rgba(theme.primary, 0.18)};
          padding: 0.65rem 1.1rem;
          font-size: 0.875rem;
          font-weight: 650;
          background: #fff;
          transition: all 0.15s;
          box-shadow: 0 1px 0 ${rgba(theme.primary, 0.04)};
        }
        .bk-slot:hover {
          border-color: ${rgba(theme.accent || theme.primary, 0.45)};
          background: ${rgba(theme.accent || theme.primary, 0.08)};
          transform: translateY(-1px);
        }
        .bk-times {
          border-radius: 1.35rem;
          border: 1.5px solid ${rgba(theme.accent || theme.primary, 0.28)};
          background:
            linear-gradient(180deg, ${rgba(theme.accent || theme.primary, 0.1)} 0%, ${rgba(theme.primary, 0.03)} 100%),
            #fff;
          box-shadow:
            0 0 0 4px ${rgba(theme.accent || theme.primary, 0.08)},
            0 18px 40px -24px ${rgba(theme.primary, 0.35)};
          scroll-margin-top: 5.5rem;
        }
        .bk-sticky-next {
          position: sticky;
          bottom: 0;
          z-index: 40;
          margin-top: 1.25rem;
          padding: 0.85rem 0 0.25rem;
          background: linear-gradient(180deg, transparent 0%, ${theme.background || "#fff"} 28%);
        }
        @keyframes bkFabPulse {
          0%, 100% { box-shadow: 0 12px 32px ${rgba(theme.primary, 0.35)}, 0 0 0 0 ${rgba(theme.accent, 0.35)}; }
          50% { box-shadow: 0 16px 40px ${rgba(theme.primary, 0.45)}, 0 0 0 14px ${rgba(theme.accent, 0)}; }
        }
        @keyframes bkFabGlow {
          0%, 100% { transform: scale(1); }
          50% { transform: scale(1.04); }
        }
        @keyframes bkChatIn {
          from { opacity: 0; transform: translateY(18px) scale(0.96); }
          to { opacity: 1; transform: none; }
        }
        @keyframes bkTyping {
          0%, 80%, 100% { opacity: 0.25; transform: translateY(0); }
          40% { opacity: 1; transform: translateY(-3px); }
        }
        @keyframes bkSpark {
          0%, 100% { opacity: 0.55; transform: rotate(0deg) scale(1); }
          50% { opacity: 1; transform: rotate(12deg) scale(1.08); }
        }
        .bk-ai-fab {
          animation: bkFabPulse 2.4s ease-in-out infinite, bkFabGlow 2.4s ease-in-out infinite;
        }
        .bk-ai-fab-icon { animation: bkSpark 2.8s ease-in-out infinite; }
        .bk-ai-panel { animation: bkChatIn 0.35s cubic-bezier(0.22, 1, 0.36, 1) both; }
        .bk-ai-dot { width: 6px; height: 6px; border-radius: 999px; background: currentColor; animation: bkTyping 1.1s infinite; }
        .bk-ai-dot:nth-child(2) { animation-delay: 0.15s; }
        .bk-ai-dot:nth-child(3) { animation-delay: 0.3s; }
        .bk-slot-sel {
          background: ${theme.accent};
          border-color: transparent;
          color: #fff;
          box-shadow: 0 8px 18px ${rgba(theme.accent, 0.35)};
        }
        .bk-brand-plane {
          background:
            linear-gradient(145deg, ${theme.primary} 0%, ${rgba(theme.primary, 0.88)} 55%, ${rgba(theme.accent, 0.55)} 140%);
        }
        .bk-grain {
          background-image: url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.08'/%3E%3C/svg%3E");
        }
      `}</style>

        {/* Brand plane — full-bleed left, sticky, no outer gap */}
        {!isEmbed && (
          <aside className="bk-brand-plane bk-rise relative hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:justify-between lg:overflow-hidden lg:p-12 xl:p-16">
            <div className="bk-grain pointer-events-none absolute inset-0 opacity-40 mix-blend-overlay" />
            <div
              className="pointer-events-none absolute -right-16 top-16 h-80 w-80 rounded-full blur-3xl"
              style={{ background: rgba("#fff", 0.1) }}
            />
            <div
              className="pointer-events-none absolute -bottom-20 -left-10 h-64 w-64 rounded-full blur-3xl"
              style={{ background: rgba(theme.accent, 0.25) }}
            />

            <div className="relative z-10">
              <div className="inline-flex items-center gap-3 rounded-2xl border border-white/15 bg-white/8 px-3 py-2.5 backdrop-blur-md">
                {liveLogo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={liveLogo}
                    alt=""
                    className="h-12 w-12 rounded-xl object-cover ring-1 ring-white/25"
                  />
                ) : (
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/15 text-lg font-semibold text-white ring-1 ring-white/20">
                    {config.companyName.slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div>
                  <p className="text-[10px] font-semibold tracking-[0.22em] text-white/55 uppercase">
                    Book with
                  </p>
                  <p className="text-sm font-semibold tracking-wide text-white">
                    {config.companyName}
                  </p>
                </div>
              </div>

              <h1 className="bk-display mt-16 max-w-lg text-[3.25rem] leading-[1.02] text-white xl:text-[3.75rem]">
                {liveHeadline}
              </h1>
              <p
                className="mt-6 max-w-md text-[15px] leading-relaxed"
                style={{ color: rgba("#ffffff", 0.72) }}
              >
                {liveDescription}
              </p>

              <div className="mt-10 flex flex-col gap-3">
                {[
                  "Pick a time that works for you",
                  "Your request goes straight to the team",
                  "We’ll confirm shortly",
                ].map((line) => (
                  <div key={line} className="flex items-center gap-3 text-sm text-white/70">
                    <span
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
                      style={{ background: rgba("#fff", 0.12) }}
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none">
                        <path
                          d="M5 13l4 4L19 7"
                          stroke="#fff"
                          strokeWidth="2.4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </span>
                    {line}
                  </div>
                ))}
              </div>
            </div>

            <div className="relative z-10">
              <a
                href={tidyflowMarketingUrl()}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2.5 rounded-full border border-white/12 bg-white/8 px-3.5 py-2 text-xs text-white/60 backdrop-blur transition hover:bg-white/12 hover:text-white/85"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/assets/logot-transparent.png"
                  alt=""
                  className="h-5 w-5 rounded object-contain"
                />
                Powered by TidyFlow · tidyflowapp.com
              </a>
            </div>
          </aside>
        )}

        {/* Booking atelier */}
        <main
          className={`relative flex flex-col ${
            isEmbed
              ? "px-3 py-4 sm:px-5"
              : "min-h-screen px-4 py-8 sm:px-8 lg:px-12 lg:py-12 xl:px-16"
          }`}
        >
          {isEmbed && (
            <header className="bk-rise mb-6">
              <div className="flex items-center gap-3">
                {liveLogo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={liveLogo}
                    alt=""
                    className="h-11 w-11 rounded-xl object-cover"
                  />
                ) : null}
                <div>
                  <p
                    className="text-[10px] font-semibold tracking-[0.2em] uppercase"
                    style={{ color: rgba(theme.text, 0.45) }}
                  >
                    {config.companyName}
                  </p>
                  <h1 className="bk-display text-3xl leading-tight sm:text-4xl">
                    {liveHeadline}
                  </h1>
                </div>
              </div>
              <p className="mt-2 max-w-lg text-sm leading-relaxed" style={{ color: theme.text, opacity: 0.72 }}>
                {liveDescription}
              </p>
            </header>
          )}

          {!isEmbed && (
            <div className="bk-rise mb-6 lg:hidden">
              <p
                className="text-[10px] font-semibold tracking-[0.2em] uppercase"
                style={{ color: rgba(theme.text, 0.45) }}
              >
                {config.companyName}
              </p>
              <h1 className="bk-display mt-1 text-4xl leading-tight" style={{ color: theme.text }}>
                {liveHeadline}
              </h1>
              <p className="mt-2 max-w-lg text-sm leading-relaxed" style={{ color: theme.text, opacity: 0.7 }}>
                {liveDescription}
              </p>
            </div>
          )}

          {done ? (
            <section className="bk-panel bk-rise-2 rounded-[28px] px-8 py-14 text-center sm:px-12">
              <div
                className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full"
                style={{ background: rgba(theme.accent, 0.15) }}
              >
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none">
                  <path
                    d="M5 13l4 4L19 7"
                    stroke={theme.accent}
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
              <h2 className="bk-display text-3xl sm:text-4xl">You're on the list</h2>
              <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed opacity-65">
                {done}
              </p>
              {trackUrl && (
                <a
                  href={trackUrl}
                  className="bk-cta mt-6 inline-block px-8 py-3 text-sm"
                >
                  Track your booking
                </a>
              )}
            </section>
          ) : (
            <section className="bk-panel bk-rise-2 rounded-[28px] p-5 sm:p-8">
              {/* Progress */}
              {config.showCalendar && (
                <div className="mb-7 flex items-center gap-2">
                  {(
                    [
                      ["when", "Schedule"],
                      ["details", "Your details"],
                    ] as const
                  ).map(([id, label], i) => {
                    const active = phase === id
                    const doneStep = phase === "details" && id === "when"
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          if (id === "details" && !selectedSlot) return
                          setPhase(id)
                        }}
                        className="flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold transition"
                        style={{
                          background: active
                            ? theme.primary
                            : doneStep
                              ? rgba(theme.accent, 0.15)
                              : rgba(theme.primary, 0.05),
                          color: active
                            ? "#fff"
                            : doneStep
                              ? theme.accent
                              : rgba(theme.text, 0.45),
                        }}
                      >
                        <span
                          className="flex h-5 w-5 items-center justify-center rounded-full text-[10px]"
                          style={{
                            background: active
                              ? rgba("#fff", 0.2)
                              : rgba(theme.primary, 0.08),
                          }}
                        >
                          {doneStep ? "✓" : i + 1}
                        </span>
                        {label}
                      </button>
                    )
                  })}
                </div>
              )}

              {error && (
                <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  {error}
                </div>
              )}

              {assistHint && phase === "when" ? (
                <div
                  className="mb-5 rounded-2xl border px-4 py-3 text-sm"
                  style={{
                    borderColor: rgba(theme.accent || theme.primary, 0.28),
                    background: rgba(theme.accent || theme.primary, 0.08),
                    color: theme.text,
                  }}
                >
                  <strong style={{ color: theme.accent || theme.primary }}>Almost there — </strong>
                  {assistHint}
                  {assistApplied && answers.serviceType ? (
                    <span className="mt-1 block text-xs opacity-70">
                      Selected service: {answers.serviceType}
                    </span>
                  ) : null}
                </div>
              ) : null}

              {phase === "when" && config.showCalendar && (
                <div id="booking-schedule" className="space-y-7 scroll-mt-6">
                  <p className="text-sm leading-relaxed" style={{ color: theme.text, opacity: 0.72 }}>
                    {liveDescription}
                  </p>
                  <div className="flex items-end justify-between gap-3">
                    <div>
                      <p
                        className="text-[10px] font-semibold tracking-[0.18em] uppercase"
                        style={{ color: rgba(theme.text, 0.4) }}
                      >
                        Select a day
                      </p>
                      <h2 className="bk-display mt-1 text-2xl sm:text-3xl" style={{ color: theme.text }}>
                        {monthLabel}
                      </h2>
                    </div>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        className="rounded-xl px-3 py-2 text-lg opacity-60 hover:bg-black/5 hover:opacity-100"
                        onClick={() =>
                          setMonth((m) => {
                            const d = new Date(m.year, m.month - 2, 1)
                            return {
                              year: d.getFullYear(),
                              month: d.getMonth() + 1,
                            }
                          })
                        }
                      >
                        ‹
                      </button>
                      <button
                        type="button"
                        className="rounded-xl px-3 py-2 text-lg opacity-60 hover:bg-black/5 hover:opacity-100"
                        onClick={() =>
                          setMonth((m) => {
                            const d = new Date(m.year, m.month, 1)
                            return {
                              year: d.getFullYear(),
                              month: d.getMonth() + 1,
                            }
                          })
                        }
                      >
                        ›
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-7 gap-1.5 text-center text-[10px] font-semibold tracking-wider uppercase opacity-35">
                    {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
                      <div key={`${d}-${i}`}>{d}</div>
                    ))}
                  </div>
                  <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
                    {calendarCells.map((cell, i) =>
                      !cell ? (
                        <div key={`e-${i}`} />
                      ) : (
                        <button
                          key={cell.date}
                          type="button"
                          disabled={!cell.available}
                          onClick={() => {
                            setSelectedDate(cell.date)
                            setSelectedSlot(null)
                            window.setTimeout(() => {
                              timeSectionRef.current?.scrollIntoView({
                                behavior: "smooth",
                                block: "start",
                              })
                            }, 80)
                          }}
                          className={`bk-day ${
                            selectedDate === cell.date
                              ? "bk-day-sel"
                              : cell.available
                                ? "bk-day-avail"
                                : "opacity-20"
                          }`}
                        >
                          {Number(cell.date.slice(-2))}
                        </button>
                      )
                    )}
                  </div>

                  {selectedDate && (
                    <div
                      ref={timeSectionRef}
                      id="booking-times"
                      className="bk-times bk-rise-3 mt-2 space-y-4 p-4 sm:p-5"
                    >
                      <div className="flex flex-wrap items-end justify-between gap-2">
                        <div>
                          <p
                            className="text-[10px] font-bold tracking-[0.18em] uppercase"
                            style={{ color: theme.accent || theme.primary }}
                          >
                            Pick a time
                          </p>
                          <h3
                            className="bk-display mt-1 text-xl sm:text-2xl"
                            style={{ color: theme.text }}
                          >
                            Available times
                          </h3>
                        </div>
                        <p className="text-xs font-semibold opacity-50">
                          {new Date(`${selectedDate}T12:00:00`).toLocaleDateString(undefined, {
                            weekday: "short",
                            month: "short",
                            day: "numeric",
                          })}
                        </p>
                      </div>
                      {slotsLoading ? (
                        <p className="text-sm opacity-40">Finding openings…</p>
                      ) : slots.length === 0 ? (
                        <p className="text-sm opacity-40">
                          No openings this day — try another.
                        </p>
                      ) : (
                        <div className="flex flex-wrap gap-2.5">
                          {slots.map((s) => (
                            <button
                              key={s.start}
                              type="button"
                              onClick={() => {
                                setSelectedSlot(s)
                                setAssistHint("")
                              }}
                              className={`bk-slot ${
                                selectedSlot?.start === s.start ? "bk-slot-sel" : ""
                              }`}
                            >
                              {s.label}
                            </button>
                          ))}
                        </div>
                      )}
                      {selectedSlot ? (
                        <div className="bk-sticky-next">
                          <button
                            type="button"
                            className="bk-cta w-full py-3.5 text-sm shadow-lg sm:px-10"
                            onClick={() => {
                              setAssistHint("")
                              setPhase("details")
                            }}
                          >
                            Continue with {selectionLabel}
                          </button>
                        </div>
                      ) : (
                        <p className="text-xs font-medium opacity-45">
                          Select a time above to continue
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {phase === "details" && (
                <div id="booking-details" className="space-y-5 scroll-mt-6">
                  {selectionLabel && (
                    <div
                      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-3"
                      style={{ background: rgba(theme.primary, 0.04) }}
                    >
                      <p className="text-sm">
                        <span className="opacity-45">Appointment · </span>
                        <strong>{selectionLabel}</strong>
                      </p>
                      {config.showCalendar && (
                        <button
                          type="button"
                          className="text-xs font-semibold underline-offset-2 hover:underline"
                          style={{ color: theme.accent }}
                          onClick={() => setPhase("when")}
                        >
                          Change
                        </button>
                      )}
                    </div>
                  )}

                  {config.formFields.map((field, idx) => {
                    const isChoice =
                      field.type === "select" ||
                      field.type === "dropdown" ||
                      field.type === "radio"
                    const isPlan = field.type === "plan" || field.id === "serviceType"
                    const choiceOpts =
                      field.options && field.options.length > 0
                        ? field.options
                        : isPlan
                          ? config.serviceOptions.map((s) => s.label)
                          : []

                    return (
                      <div
                        key={field.id}
                        id={`bk-field-${field.id}`}
                        className={`bk-rise-${Math.min(idx + 2, 4)} block scroll-mt-24`}
                      >
                        <span
                          className="mb-1.5 block text-[10px] font-semibold tracking-[0.16em] uppercase"
                          style={{ color: rgba(theme.text, 0.42) }}
                        >
                          {field.label}
                          {field.required ? " *" : ""}
                        </span>
                        {field.helpText ? (
                          <p
                            className="mb-2 text-xs"
                            style={{ color: theme.text, opacity: 0.55 }}
                          >
                            {field.helpText}
                          </p>
                        ) : null}

                        {field.type === "textarea" ? (
                          <textarea
                            className="bk-input"
                            rows={3}
                            placeholder={field.placeholder}
                            required={field.required}
                            value={answers[field.id] || ""}
                            onChange={(e) =>
                              setAnswers((a) => ({
                                ...a,
                                [field.id]: e.target.value,
                              }))
                            }
                          />
                        ) : field.type === "checkbox" ? (
                          <button
                            type="button"
                            onClick={() =>
                              setAnswers((a) => ({
                                ...a,
                                [field.id]:
                                  a[field.id] === "yes" || a[field.id] === "true"
                                    ? "no"
                                    : "yes",
                              }))
                            }
                            className="flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left transition"
                            style={{
                              borderColor:
                                answers[field.id] === "yes" ||
                                answers[field.id] === "true"
                                  ? theme.accent
                                  : rgba(theme.primary, 0.12),
                              background:
                                answers[field.id] === "yes" ||
                                answers[field.id] === "true"
                                  ? rgba(theme.accent, 0.1)
                                  : "#fff",
                            }}
                          >
                            {field.imageUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={field.imageUrl}
                                alt=""
                                className="h-12 w-12 rounded-xl object-cover"
                              />
                            ) : (
                              <span
                                className="flex h-10 w-10 items-center justify-center rounded-xl text-lg"
                                style={{ background: rgba(theme.primary, 0.08) }}
                              >
                                {field.icon === "check" || !field.icon ? "✓" : field.icon.slice(0, 2)}
                              </span>
                            )}
                            <span className="flex-1 text-sm font-semibold" style={{ color: theme.text }}>
                              {field.placeholder || field.label}
                            </span>
                            <span
                              className="flex h-6 w-6 items-center justify-center rounded-md border text-xs font-bold"
                              style={{
                                borderColor: theme.accent,
                                background:
                                  answers[field.id] === "yes" ||
                                  answers[field.id] === "true"
                                    ? theme.accent
                                    : "transparent",
                                color:
                                  answers[field.id] === "yes" ||
                                  answers[field.id] === "true"
                                    ? "#fff"
                                    : theme.accent,
                              }}
                            >
                              {(answers[field.id] === "yes" ||
                                answers[field.id] === "true") &&
                                "✓"}
                            </span>
                          </button>
                        ) : isPlan ? (
                          <div className="grid gap-2 sm:grid-cols-2">
                            {config.serviceOptions.map((s) => {
                              const selected =
                                answers[field.id] === s.label ||
                                answers[field.id] === s.id
                              return (
                                <button
                                  key={s.id}
                                  type="button"
                                  onClick={() =>
                                    setAnswers((a) => ({
                                      ...a,
                                      [field.id]: s.label,
                                      serviceType: s.label,
                                    }))
                                  }
                                  className="rounded-2xl border px-4 py-3 text-left transition"
                                  style={{
                                    borderColor: selected
                                      ? theme.accent
                                      : rgba(theme.primary, 0.1),
                                    background: selected
                                      ? rgba(theme.accent, 0.1)
                                      : "#fff",
                                    boxShadow: selected
                                      ? `0 8px 20px ${rgba(theme.accent, 0.18)}`
                                      : undefined,
                                  }}
                                >
                                  <div className="flex items-start gap-3">
                                    {s.imageUrl ? (
                                      // eslint-disable-next-line @next/next/no-img-element
                                      <img
                                        src={s.imageUrl}
                                        alt=""
                                        className="h-11 w-11 rounded-xl object-cover"
                                      />
                                    ) : (
                                      <span
                                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-bold"
                                        style={{
                                          background: rgba(theme.primary, 0.08),
                                          color: theme.primary,
                                        }}
                                      >
                                        {(s.icon || s.label).slice(0, 1).toUpperCase()}
                                      </span>
                                    )}
                                    <div className="min-w-0">
                                      <p
                                        className="text-sm font-bold"
                                        style={{ color: theme.text }}
                                      >
                                        {s.label}
                                      </p>
                                      <p
                                        className="mt-0.5 text-[11px]"
                                        style={{ color: theme.text, opacity: 0.5 }}
                                      >
                                        ~{s.durationMinutes} min
                                        {s.description ? ` · ${s.description}` : ""}
                                      </p>
                                    </div>
                                  </div>
                                </button>
                              )
                            })}
                          </div>
                        ) : field.type === "radio" ? (
                          <div className="flex flex-wrap gap-2">
                            {choiceOpts.map((opt) => {
                              const selected = answers[field.id] === opt
                              const icon = field.optionIcons?.[opt]
                              return (
                                <button
                                  key={opt}
                                  type="button"
                                  onClick={() =>
                                    setAnswers((a) => ({ ...a, [field.id]: opt }))
                                  }
                                  className="inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-semibold transition"
                                  style={{
                                    borderColor: selected
                                      ? theme.accent
                                      : rgba(theme.primary, 0.12),
                                    background: selected
                                      ? theme.accent
                                      : "#fff",
                                    color: selected ? "#fff" : theme.text,
                                  }}
                                >
                                  {icon?.startsWith("http") ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={icon} alt="" className="h-4 w-4 rounded-full object-cover" />
                                  ) : icon ? (
                                    <span>{icon.slice(0, 2)}</span>
                                  ) : null}
                                  {opt}
                                </button>
                              )
                            })}
                          </div>
                        ) : isChoice ? (
                          <select
                            className="bk-input"
                            required={field.required}
                            value={answers[field.id] || ""}
                            onChange={(e) =>
                              setAnswers((a) => ({
                                ...a,
                                [field.id]: e.target.value,
                                ...(field.id === "serviceType"
                                  ? { serviceType: e.target.value }
                                  : {}),
                              }))
                            }
                          >
                            <option value="">Select…</option>
                            {choiceOpts.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type={
                              field.type === "email"
                                ? "email"
                                : field.type === "tel"
                                  ? "tel"
                                  : field.type === "number"
                                    ? "number"
                                    : "text"
                            }
                            className="bk-input"
                            placeholder={field.placeholder}
                            required={field.required}
                            value={answers[field.id] || ""}
                            onChange={(e) =>
                              setAnswers((a) => ({
                                ...a,
                                [field.id]: e.target.value,
                              }))
                            }
                          />
                        )}
                      </div>
                    )
                  })}

                  {config.showRecurringOption && (
                    <div
                      className="bk-rise rounded-2xl border p-4"
                      style={{
                        borderColor: rgba(theme.primary, 0.12),
                        background: rgba(theme.primary, 0.03),
                      }}
                    >
                      <label className="flex cursor-pointer items-start gap-3">
                        <input
                          type="checkbox"
                          className="mt-1 h-4 w-4 accent-[var(--bk-accent)]"
                          checked={wantsRecurring}
                          onChange={(e) => setWantsRecurring(e.target.checked)}
                        />
                        <span>
                          <span
                            className="block text-sm font-semibold"
                            style={{ color: theme.text }}
                          >
                            Make this a recurring clean
                          </span>
                          <span
                            className="mt-0.5 block text-[12px] opacity-60"
                            style={{ color: theme.text }}
                          >
                            Optional — we’ll confirm the schedule with you
                          </span>
                        </span>
                      </label>
                      {wantsRecurring && (
                        <div className="mt-3 grid gap-2 sm:grid-cols-3">
                          {(
                            config.recurringOptions || BOOKING_RECURRING_OPTIONS
                          ).map((opt) => {
                            const on = recurringPattern === opt.value
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() =>
                                  setRecurringPattern(opt.value)
                                }
                                className="rounded-xl border px-3 py-2.5 text-left transition"
                                style={{
                                  borderColor: on
                                    ? theme.accent
                                    : rgba(theme.primary, 0.12),
                                  background: on
                                    ? rgba(theme.accent, 0.12)
                                    : "transparent",
                                  color: theme.text,
                                }}
                              >
                                <span className="block text-[13px] font-semibold">
                                  {opt.label}
                                </span>
                                <span className="block text-[11px] opacity-55">
                                  {opt.hint}
                                </span>
                              </button>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={submitting || (config.showCalendar && !selectedSlot)}
                    onClick={() => void submit()}
                    className="bk-cta mt-2 w-full py-3.5 text-sm"
                  >
                    {submitting ? "Sending request…" : "Request booking"}
                  </button>
                </div>
              )}
            </section>
          )}

          <footer className="bk-rise-4 mt-10 flex flex-col items-center gap-2 pb-4">
            <TidyFlowWordmark ink={theme.primary} />
            <a
              href={tidyflowMarketingUrl()}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[11px] opacity-35 transition hover:opacity-70"
            >
              tidyflowapp.com — cleaning company operations
            </a>
          </footer>
        </main>

      {/* Required-field warning — top right */}
      {fieldWarn ? (
        <div
          className="fixed right-3 top-3 z-[90] w-[min(100vw-1.5rem,22rem)] overflow-hidden rounded-2xl border shadow-2xl sm:right-5 sm:top-5"
          style={{
            borderColor: rgba("#f59e0b", 0.35),
            background: "rgba(255,255,255,0.98)",
            boxShadow: `0 24px 60px ${rgba(theme.primary, 0.22)}`,
            animation: "bkWarnIn 0.28s cubic-bezier(0.16,1,0.3,1)",
          }}
          role="alert"
        >
          <style>{`
            @keyframes bkWarnIn {
              from { opacity: 0; transform: translateY(-10px) scale(0.96); }
              to { opacity: 1; transform: none; }
            }
          `}</style>
          <div
            className="flex items-start gap-3 px-4 py-3.5"
            style={{
              background: `linear-gradient(135deg, ${rgba("#f59e0b", 0.12)}, ${rgba(theme.primary, 0.06)})`,
            }}
          >
            <span
              className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-black text-white"
              style={{ background: theme.accent || "#f59e0b" }}
            >
              !
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-extrabold" style={{ color: theme.text }}>
                {fieldWarn.title}
              </p>
              <p className="mt-1 text-xs leading-relaxed" style={{ color: theme.text, opacity: 0.72 }}>
                {fieldWarn.message}
              </p>
            </div>
            <button
              type="button"
              className="rounded-lg px-2 py-1 text-xs font-bold opacity-50 hover:opacity-100"
              onClick={() => setFieldWarn(null)}
              aria-label="Dismiss"
            >
              ✕
            </button>
          </div>
        </div>
      ) : null}

      {/* Floating AI chatbot */}
      {!done && !assistHidden && (
        <div
          className={`pointer-events-none fixed z-[80] flex flex-col items-end gap-2.5 ${
            selectedSlot && phase === "when"
              ? "bottom-[5.25rem] right-3 sm:bottom-7 sm:right-6"
              : "bottom-4 right-3 sm:bottom-6 sm:right-6"
          }`}
        >
          {assistOpen ? (
            <div
              className="bk-ai-panel pointer-events-auto flex w-[min(100vw-1.75rem,340px)] flex-col overflow-hidden rounded-[22px] border shadow-2xl"
              style={{
                borderColor: rgba(theme.primary, 0.12),
                background: "rgba(255,255,255,0.97)",
                height: "min(64vh, 480px)",
                boxShadow: `0 28px 80px ${rgba(theme.primary, 0.22)}`,
              }}
            >
              <div
                className="relative flex items-center gap-3 px-4 py-3.5 text-white"
                style={{
                  background: `linear-gradient(135deg, ${theme.primary} 0%, ${rgba(theme.primary, 0.82)} 55%, ${theme.accent || theme.primary} 140%)`,
                }}
              >
                <div
                  className="flex h-10 w-10 items-center justify-center rounded-2xl"
                  style={{ background: "rgba(255,255,255,0.16)" }}
                >
                  <svg className="bk-ai-fab-icon" width="20" height="20" viewBox="0 0 24 24" fill="none">
                    <path
                      d="M12 3l1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6L12 3z"
                      fill="#fff"
                      opacity="0.95"
                    />
                    <path d="M18.5 14.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2z" fill="#fff" opacity="0.7" />
                  </svg>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold tracking-tight">Booking AI</p>
                  <p className="text-[11px] opacity-80">Describe the job — we’ll set up your request</p>
                </div>
                <button
                  type="button"
                  className="rounded-xl px-2.5 py-1.5 text-xs font-semibold text-white/90 hover:bg-white/10"
                  onClick={() => setAssistOpen(false)}
                >
                  Close
                </button>
              </div>

              <div className="flex-1 space-y-3 overflow-y-auto px-3.5 py-3.5">
                {chatMessages.map((msg) => {
                  const isUser = msg.role === "user"
                  const payload = msg.payload
                  return (
                    <div
                      key={msg.id}
                      className={`flex ${isUser ? "justify-end" : "justify-start"}`}
                    >
                      <div
                        className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                          isUser ? "rounded-br-md" : "rounded-bl-md"
                        }`}
                        style={
                          isUser
                            ? {
                                background: theme.primary,
                                color: "#fff",
                              }
                            : msg.role === "system"
                              ? {
                                  background: rgba("#ef4444", 0.08),
                                  color: "#b91c1c",
                                  border: `1px solid ${rgba("#ef4444", 0.2)}`,
                                }
                              : {
                                  background: rgba(theme.primary, 0.05),
                                  color: theme.text,
                                  border: `1px solid ${rgba(theme.primary, 0.08)}`,
                                }
                        }
                      >
                        {msg.text}
                        {payload ? (
                          <div className="mt-3 space-y-3">
                            {(config?.serviceOptions || []).length > 0 ? (
                              <div>
                                <p
                                  className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.14em]"
                                  style={{ color: rgba(theme.text, 0.45) }}
                                >
                                  Service
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                  {(config?.serviceOptions || []).map((svc) => {
                                    const selected =
                                      answers.serviceType === svc.label ||
                                      assistResult?.suggestedServiceLabel === svc.label ||
                                      assistResult?.suggestedServiceId === svc.id
                                    return (
                                      <button
                                        key={svc.id}
                                        type="button"
                                        onClick={() => pickAssistService(svc.label, svc.id)}
                                        className="rounded-full border px-2.5 py-1.5 text-[11px] font-semibold"
                                        style={
                                          selected
                                            ? {
                                                borderColor: theme.accent || theme.primary,
                                                background: theme.accent || theme.primary,
                                                color: "#fff",
                                              }
                                            : {
                                                borderColor: rgba(theme.primary, 0.14),
                                                background: "#fff",
                                                color: theme.text,
                                              }
                                        }
                                      >
                                        {svc.label}
                                        <span className="opacity-70"> · {svc.durationMinutes}m</span>
                                      </button>
                                    )
                                  })}
                                </div>
                              </div>
                            ) : null}

                            {(payload.clarifyingQuestions || []).length > 0 ? (
                              <div>
                                <p
                                  className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.14em]"
                                  style={{ color: rgba(theme.text, 0.45) }}
                                >
                                  Add details
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                  {payload.clarifyingQuestions!.map((q) => {
                                    const added = String(assistResult?.clientNotes || "").includes(q)
                                    return (
                                      <button
                                        key={q}
                                        type="button"
                                        onClick={() => appendAssistDetail(q)}
                                        className="rounded-xl border px-2.5 py-1.5 text-left text-[11px] leading-snug"
                                        style={
                                          added
                                            ? {
                                                borderColor: rgba(theme.accent || theme.primary, 0.35),
                                                background: rgba(theme.accent || theme.primary, 0.1),
                                              }
                                            : {
                                                borderColor: rgba(theme.primary, 0.12),
                                                background: "#fff",
                                              }
                                        }
                                      >
                                        {added ? "✓ " : "+ "}
                                        {q}
                                      </button>
                                    )
                                  })}
                                </div>
                              </div>
                            ) : null}

                            <button
                              type="button"
                              onClick={continueFromAssist}
                              className="h-10 w-full rounded-xl text-xs font-bold text-white"
                              style={{ background: theme.accent || theme.primary }}
                            >
                              {selectedSlot || !config?.showCalendar
                                ? "Continue to details"
                                : "Apply & pick a time"}
                            </button>
                            {assistApplied ? (
                              <p className="text-[10px] font-semibold uppercase tracking-wide opacity-55">
                                Applied to booking form
                              </p>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  )
                })}

                {assistBusy ? (
                  <div className="flex justify-start">
                    <div
                      className="inline-flex items-center gap-1.5 rounded-2xl rounded-bl-md px-3.5 py-2.5"
                      style={{
                        background: rgba(theme.primary, 0.05),
                        color: theme.primary,
                        border: `1px solid ${rgba(theme.primary, 0.08)}`,
                      }}
                    >
                      <span className="bk-ai-dot" />
                      <span className="bk-ai-dot" />
                      <span className="bk-ai-dot" />
                    </div>
                  </div>
                ) : null}
              </div>

              <div
                className="border-t p-3"
                style={{ borderColor: rgba(theme.primary, 0.08), background: "#fff" }}
              >
                <div className="flex items-end gap-2">
                  <textarea
                    value={assistText}
                    onChange={(e) => setAssistText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault()
                        void runBookingAssist()
                      }
                    }}
                    rows={1}
                    placeholder="e.g. outdoor patio clean this week"
                    className="max-h-28 min-h-[44px] flex-1 resize-none rounded-xl border px-3 py-2.5 text-sm outline-none"
                    style={{
                      borderColor: rgba(theme.primary, 0.14),
                      color: theme.text,
                      background: rgba(theme.primary, 0.02),
                    }}
                  />
                  <button
                    type="button"
                    disabled={assistBusy || assistText.trim().length < 3}
                    onClick={() => void runBookingAssist()}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white disabled:opacity-40"
                    style={{ background: theme.accent || theme.primary }}
                    aria-label="Send"
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                      <path
                        d="M5 12h12M13 6l6 6-6 6"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          <button
            type="button"
            className="bk-ai-fab pointer-events-auto flex h-11 items-center gap-1.5 rounded-full px-3 text-white sm:h-12 sm:gap-2 sm:px-3.5"
            style={{
              background: `linear-gradient(135deg, ${theme.primary}, ${theme.accent || theme.primary})`,
            }}
            onClick={() => setAssistOpen((o) => !o)}
            aria-label={assistOpen ? "Close booking AI" : "Open booking AI"}
            title="Ask AI"
          >
            <span
              className="flex h-7 w-7 items-center justify-center rounded-full sm:h-8 sm:w-8"
              style={{ background: "rgba(255,255,255,0.18)" }}
            >
              {assistOpen ? (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
                  <path d="M6 6l12 12M18 6L6 18" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" />
                </svg>
              ) : (
                <svg className="bk-ai-fab-icon" width="14" height="14" viewBox="0 0 24 24" fill="none">
                  <path
                    d="M12 3l1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6L12 3z"
                    fill="#fff"
                  />
                </svg>
              )}
            </span>
            {!assistOpen ? (
              <span className="hidden pr-0.5 text-xs font-bold tracking-tight sm:inline">Ask AI</span>
            ) : null}
          </button>
        </div>
      )}
    </div>
  )
}

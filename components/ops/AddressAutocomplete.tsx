"use client"

/**
 * Google Places address autocomplete scoped to the company's address country.
 * Renders suggestions in a portal so parent overflow (modals) cannot clip them.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import axios from "axios"
import { MapPin, Loader2 } from "lucide-react"
import { tx } from "@/i18n/useTx"
import FieldErrorPopover from "@/components/ops/FieldErrorPopover"

export type AddressDetails = {
  formattedAddress: string
  latitude: number | null
  longitude: number | null
  postcode: string | null
}

type Prediction = {
  description: string
  place_id: string
}

function authHeaders() {
  const token = localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
  return { Authorization: `Bearer ${token}` }
}

export default function AddressAutocomplete({
  value,
  onChange,
  onResolved,
  required,
  placeholder = tx("Start typing an address…"),
  className = "",
  id,
  error,
}: {
  value: string
  onChange: (value: string) => void
  onResolved?: (details: AddressDetails) => void
  required?: boolean
  placeholder?: string
  className?: string
  id?: string
  error?: string
}) {
  const [countryCode, setCountryCode] = useState("GB")
  const [predictions, setPredictions] = useState<Prediction[]>([]); const [open, setOpen] = useState(false); const [loading, setLoading] = useState(false); const [active, setActive] = useState(0); const [hint, setHint] = useState(""); const [mapsError, setMapsError] = useState(""); const [menuBox, setMenuBox] = useState<{ top: number; left: number; width: number } | null>( null ); const wrapRef = useRef<HTMLDivElement>(null); const inputRef = useRef<HTMLInputElement>(null); const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const res = await axios.get("/api/company/address-country", {
          headers: authHeaders(),
        })
        const code = res.data?.data?.countryCode || res.data?.data?.addressCountry
        if (!cancelled && code) setCountryCode(String(code).toUpperCase())
      } catch {
        /* keep default */
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const updateMenuBox = useCallback(() => {
    const el = inputRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    setMenuBox({
      top: r.bottom + 4,
      left: r.left,
      width: r.width,
    })
  }, [])

  useLayoutEffect(() => {
    if (!open) return
    updateMenuBox()
    const onScroll = () => updateMenuBox()
    window.addEventListener("resize", onScroll)
    window.addEventListener("scroll", onScroll, true)
    return () => {
      window.removeEventListener("resize", onScroll)
      window.removeEventListener("scroll", onScroll, true)
    }
  }, [open, predictions.length, updateMenuBox])

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node
      if (wrapRef.current?.contains(t)) return
      const portal = document.getElementById("address-autocomplete-portal")
      if (portal?.contains(t)) return
      setOpen(false)
    }
    document.addEventListener("mousedown", onDoc)
    return () => document.removeEventListener("mousedown", onDoc)
  }, [])

  const fetchPredictions = useCallback(
    (input: string) => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
      if (input.trim().length < 3) {
        setPredictions([])
        setOpen(false)
        setHint("")
        setMapsError("")
        return
      }
      debounceRef.current = setTimeout(async () => {
        try {
          setLoading(true)
          setHint("")
          setMapsError("")
          const res = await axios.get("/api/places/autocomplete", {
            headers: authHeaders(),
            params: { input: input.trim(), countryCode },
          })
          if (res.data?.success === false) {
            setPredictions([])
            setOpen(false)
            setMapsError(res.data?.message || tx("Address suggestions unavailable"))
            return
          }
          const list = Array.isArray(res.data?.data?.predictions)
            ? res.data.data.predictions
            : []
          setPredictions(list)
          setOpen(list.length > 0)
          setActive(0)
          if (list.length === 0) {
            setHint("No matches — try a fuller address")
          }
        } catch (err: any) {
          setPredictions([])
          setOpen(false)
          setMapsError(
            err.response?.data?.message ||
              tx("Could not load suggestions (check Maps API key in admin settings)")
          )
        } finally {
          setLoading(false)
        }
      }, 250)
    },
    [countryCode]
  )

  const pick = async (p: Prediction) => {
    onChange(p.description)
    setOpen(false)
    setPredictions([])
    setHint("")
    setMapsError("")
    if (!onResolved) return
    try {
      const res = await axios.get("/api/places/details", {
        headers: authHeaders(),
        params: { placeId: p.place_id },
      })
      const d = res.data?.data
      if (d) {
        onChange(d.formattedAddress || p.description)
        onResolved({
          formattedAddress: d.formattedAddress || p.description,
          latitude: d.latitude ?? null,
          longitude: d.longitude ?? null,
          postcode: d.postcode ?? null,
        })
      }
    } catch {
      /* address text still applied */
    }
  }

  const menu =
    open && predictions.length > 0 && menuBox && typeof document !== "undefined"
      ? createPortal(
          <ul
            id="address-autocomplete-portal"
            className="fixed z-[200] max-h-60 overflow-auto rounded-xl border border-slate-200 bg-white py-1 shadow-2xl dark:border-navy-700 dark:bg-navy-950"
            style={{
              top: menuBox.top,
              left: menuBox.left,
              width: menuBox.width,
            }}
          >
            {predictions.map((p, i) => (
              <li key={p.place_id}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => void pick(p)}
                  className={`flex w-full items-start gap-2 px-3 py-2.5 text-left text-sm transition ${
                    i === active
                      ? "bg-slate-100 text-navy-900 dark:bg-navy-800 dark:text-white"
                      : "text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-navy-900"
                  }`}
                >
                  <MapPin size={13} className="mt-0.5 shrink-0 text-slate-400" />
                  <span className="leading-snug">{p.description}</span>
                </button>
              </li>
            ))}
          </ul>, document.body) : null
  return (
    <div ref={wrapRef} className="relative">
      <div className="relative">
        <MapPin
          size={14}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
        />
        <input
          ref={inputRef}
          id={id}
          required={required}
          type="text"
          autoComplete="off"
          placeholder={placeholder}
          value={value}
          onChange={(e) => {
            onChange(e.target.value)
            fetchPredictions(e.target.value)
          }}
          onFocus={() => {
            updateMenuBox()
            if (predictions.length > 0) setOpen(true)
          }}
          onKeyDown={(e) => {
            if (!open || !predictions.length) return
            if (e.key === "ArrowDown") {
              e.preventDefault()
              setActive((i) => Math.min(i + 1, predictions.length - 1))
            } else if (e.key === "ArrowUp") {
              e.preventDefault()
              setActive((i) => Math.max(i - 1, 0))
            } else if (e.key === "Enter" && predictions[active]) {
              e.preventDefault()
              void pick(predictions[active])
            } else if (e.key === "Escape") {
              setOpen(false)
            }
          }}
          aria-invalid={Boolean(error || mapsError)}
          aria-describedby={error || mapsError ? `${id || "address"}-error` : undefined}
          className={`w-full rounded-xl border bg-white py-2.5 pl-9 pr-9 text-sm outline-none transition focus:ring-2 dark:bg-navy-950 ${
            error || mapsError
              ? "border-red-400 focus:border-red-500 focus:ring-red-500/20 dark:border-red-700"
              : "border-slate-200 focus:border-slate-400 focus:ring-slate-400/20 dark:border-navy-700"
          } ${className}`}
        />
        {loading ? (
          <Loader2
            size={14}
            className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-slate-400"
          />
        ) : null}
      </div>
      <p className="mt-1 text-[10px] text-slate-400">
        {hint || `Suggestions filtered to ${countryCode}`}
      </p>
      <FieldErrorPopover id={`${id || "address"}-error`} message={error || mapsError} />
      {menu}
    </div>
  )
}

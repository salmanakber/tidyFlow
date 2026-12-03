"use client"

/**
 * Google Places address autocomplete scoped to the company's address country.
 */
import { useCallback, useEffect, useRef, useState } from "react"
import axios from "axios"
import { MapPin, Loader2 } from "lucide-react"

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
  placeholder = "Start typing an address…",
  className = "",
  id,
}: {
  value: string
  onChange: (value: string) => void
  onResolved?: (details: AddressDetails) => void
  required?: boolean
  placeholder?: string
  className?: string
  id?: string
}) {
  const [countryCode, setCountryCode] = useState("GB")
  const [predictions, setPredictions] = useState<Prediction[]>([])
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [active, setActive] = useState(0)
  const wrapRef = useRef<HTMLDivElement>(null)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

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

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false)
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
        return
      }
      debounceRef.current = setTimeout(async () => {
        try {
          setLoading(true)
          const res = await axios.get("/api/places/autocomplete", {
            headers: authHeaders(),
            params: { input: input.trim(), countryCode },
          })
          const list = Array.isArray(res.data?.data?.predictions)
            ? res.data.data.predictions
            : []
          setPredictions(list)
          setOpen(list.length > 0)
          setActive(0)
        } catch {
          setPredictions([])
          setOpen(false)
        } finally {
          setLoading(false)
        }
      }, 280)
    },
    [countryCode]
  )

  const pick = async (p: Prediction) => {
    onChange(p.description)
    setOpen(false)
    setPredictions([])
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

  return (
    <div ref={wrapRef} className="relative">
      <div className="relative">
        <MapPin
          size={14}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
        />
        <input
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
          onFocus={() => predictions.length > 0 && setOpen(true)}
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
          className={`w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-9 text-sm outline-none transition focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 dark:border-navy-700 dark:bg-navy-950 ${className}`}
        />
        {loading ? (
          <Loader2
            size={14}
            className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-amber-600"
          />
        ) : null}
      </div>
      <p className="mt-1 text-[10px] font-medium text-slate-400">
        Suggestions for {countryCode} · set country in company setup
      </p>
      {open && predictions.length > 0 ? (
        <ul className="absolute z-40 mt-1 max-h-56 w-full overflow-auto rounded-xl border border-slate-200 bg-white py-1 shadow-xl dark:border-navy-700 dark:bg-navy-950">
          {predictions.map((p, i) => (
            <li key={p.place_id}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => void pick(p)}
                className={`flex w-full items-start gap-2 px-3 py-2 text-left text-sm transition ${
                  i === active
                    ? "bg-amber-50 text-navy-900 dark:bg-amber-950/30 dark:text-white"
                    : "text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-navy-900"
                }`}
              >
                <MapPin size={13} className="mt-0.5 shrink-0 text-amber-600" />
                <span className="leading-snug">{p.description}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

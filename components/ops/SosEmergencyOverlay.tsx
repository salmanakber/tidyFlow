"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import axios from "axios"
import { AlertTriangle, MapPin, Phone, Volume2, VolumeX, X } from "lucide-react"
import { tx, useTx } from "@/i18n/useTx"

type SosAlert = {
  id: number
  latitude: number
  longitude: number
  status: string
  createdAt?: string
  cleanerName?: string
  user?: { firstName?: string; lastName?: string; email?: string; phone?: string }
  task?: { id: number; title?: string; property?: { address?: string } } | null
}

function authHeaders() {
  const token =
    typeof window !== "undefined"
      ? localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
      : null
  return token ? { Authorization: `Bearer ${token}` } : {}
}

function cleanerLabel(alert: SosAlert) {
  return (
    alert.cleanerName ||
    [alert.user?.firstName, alert.user?.lastName].filter(Boolean).join(" ") ||
    alert.user?.email ||
    "Cleaner"
  )
}

export default function SosEmergencyOverlay() {
  useTx()
  const [alerts, setAlerts] = useState<SosAlert[]>([])
  const [open, setOpen] = useState(false)
  const [muted, setMuted] = useState(false)
  const [needsTap, setNeedsTap] = useState(false)
  const [acking, setAcking] = useState(false)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const dismissedIds = useRef<Set<number>>(new Set())
  const lastSosAt = useRef(0)

  const stopSiren = useCallback(() => {
    const audio = audioRef.current
    if (!audio) return
    audio.pause()
    audio.currentTime = 0
  }, [])

  const playSiren = useCallback(async () => {
    if (muted) return
    try {
      if (!audioRef.current) {
        const audio = new Audio("/sounds/sos-siren.mp3")
        audio.loop = true
        audio.preload = "auto"
        audio.volume = 1
        audioRef.current = audio
      }
      audioRef.current.muted = false
      await audioRef.current.play()
      setNeedsTap(false)
    } catch {
      setNeedsTap(true)
    }
  }, [muted])

  const applyAlerts = useCallback(
    (list: SosAlert[], fromFetch = false) => {
      const active = list.filter((a) => a.status === "active" && !dismissedIds.current.has(a.id))
      if (fromFetch && active.length === 0 && Date.now() - lastSosAt.current < 4000) {
        return
      }
      setAlerts(active)
      if (active.length > 0) {
        setOpen(true)
        void playSiren()
      } else {
        setOpen(false)
        stopSiren()
      }
    },
    [playSiren, stopSiren]
  )

  const loadActive = useCallback(async () => {
    try {
      const res = await axios.get("/api/safety/sos", {
        headers: authHeaders(),
        params: { status: "active" },
      })
      const raw = res.data?.data
      const list: SosAlert[] = Array.isArray(raw) ? raw : raw?.alerts || []
      applyAlerts(list, true)
    } catch {
      /* keep current overlay if fetch fails */
    }
  }, [applyAlerts])

  useEffect(() => {
    void loadActive()
    const timer = window.setInterval(() => { void loadActive() }, 4000)
    return () => window.clearInterval(timer)
  }, [loadActive])

  useEffect(() => {
    const onRealtime = (event: Event) => {
      const detail = (event as CustomEvent).detail || {}
      const name = detail.eventName as string | undefined
      const payload = detail.payload || {}
      if (name === "safety:sos") {
        lastSosAt.current = Date.now()
        const incoming: SosAlert = {
          id: Number(payload.sosAlertId || payload.id || 0),
          latitude: Number(payload.latitude),
          longitude: Number(payload.longitude),
          status: "active",
          createdAt: payload.at || new Date().toISOString(),
          cleanerName: payload.cleanerName,
          task: payload.taskId ? { id: Number(payload.taskId) } : null,
        }
        setAlerts((prev) => {
          const next = incoming.id
            ? [incoming, ...prev.filter((a) => a.id !== incoming.id)]
            : [incoming, ...prev]
          return next
        })
        setOpen(true)
        void playSiren()
        void loadActive()
        return
      }
      if (name === "safety:sos:cleared") {
        const id = Number(payload.sosAlertId || payload.id || 0)
        setAlerts((prev) => {
          const next = id ? prev.filter((a) => a.id !== id) : []
          if (next.length === 0) {
            setOpen(false)
            stopSiren()
          }
          return next
        })
      }
    }
    window.addEventListener("tidyflow:realtime", onRealtime)
    return () => window.removeEventListener("tidyflow:realtime", onRealtime)
  }, [loadActive, playSiren, stopSiren])

  useEffect(() => {
    return () => stopSiren()
  }, [stopSiren])

  useEffect(() => {
    if (!open) stopSiren()
  }, [open, stopSiren])

  const current = alerts[0]
  if (!open || !current) return null

  const name = cleanerLabel(current)
  const maps = `https://maps.google.com/?q=${current.latitude},${current.longitude}`

  const acknowledge = async () => {
    if (!current.id) return
    setAcking(true)
    try {
      await axios.patch(
        `/api/safety/sos/${current.id}`,
        { status: "acknowledged" },
        { headers: authHeaders() }
      )
      dismissedIds.current.add(current.id)
      const next = alerts.filter((a) => a.id !== current.id)
      setAlerts(next)
      if (next.length === 0) {
        setOpen(false)
        stopSiren()
      }
    } catch {
      /* keep siren if ack failed */
    } finally {
      setAcking(false)
    }
  }

  const dismissLocal = () => {
    if (current.id) dismissedIds.current.add(current.id)
    const next = alerts.filter((a) => a.id !== current.id)
    setAlerts(next)
    if (next.length === 0) {
      setOpen(false)
      stopSiren()
    }
  }

  const toggleMute = () => {
    const next = !muted
    setMuted(next)
    if (next) stopSiren()
    else void playSiren()
  }

  return (
    <div className="fixed inset-0 z-[240] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-red-950/80 backdrop-blur-md" />
      <div className="sos-flash pointer-events-none absolute inset-0" />
      <div className="relative w-full max-w-lg overflow-hidden rounded-[28px] border border-red-400/40 bg-white shadow-[0_24px_80px_rgba(127,29,29,0.45)]">
        <div className="bg-gradient-to-br from-red-700 via-red-600 to-red-800 px-6 pb-7 pt-6 text-white">
          <div className="mb-5 flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="sos-pulse flex h-14 w-14 items-center justify-center rounded-2xl bg-white/15">
                <AlertTriangle className="h-7 w-7" />
              </span>
              <div>
                <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-red-100">
                  {tx("Emergency")}
                </p>
                <h2 className="text-2xl font-black tracking-tight">{tx("SOS Alert")}</h2>
              </div>
            </div>
            <button
              type="button"
              onClick={dismissLocal}
              className="rounded-xl bg-white/10 p-2 text-white hover:bg-white/20"
              aria-label={tx("Dismiss")}
            >
              <X size={16} />
            </button>
          </div>
          <p className="text-lg font-bold leading-snug">
            {name} {tx("needs immediate help")}
          </p>
          {current.task?.title ? (
            <p className="mt-1 text-sm text-red-100">{current.task.title}</p>
          ) : null}
          {current.task?.property?.address ? (
            <p className="mt-1 flex items-center gap-1.5 text-sm text-red-100">
              <MapPin size={14} /> {current.task.property.address}
            </p>
          ) : null}
        </div>

        <div className="space-y-4 px-6 py-5">
          {needsTap ? (
            <button
              type="button"
              onClick={() => void playSiren()}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-amber-400 px-4 py-3 text-sm font-extrabold text-navy-950"
            >
              <Volume2 size={16} /> {tx("Tap to play siren")}
            </button>
          ) : null}

          <div className="grid grid-cols-2 gap-3">
            <a
              href={maps}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold text-navy-950"
            >
              <MapPin size={16} /> {tx("Open map")}
            </a>
            {current.user?.phone ? (
              <a
                href={`tel:${current.user.phone}`}
                className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold text-navy-950"
              >
                <Phone size={16} /> {tx("Call")}
              </a>
            ) : (
              <button
                type="button"
                onClick={toggleMute}
                className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold text-navy-950"
              >
                {muted ? <Volume2 size={16} /> : <VolumeX size={16} />}
                {muted ? tx("Unmute") : tx("Mute siren")}
              </button>
            )}
          </div>

          {current.user?.phone ? (
            <button
              type="button"
              onClick={toggleMute}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-600"
            >
              {muted ? <Volume2 size={16} /> : <VolumeX size={16} />}
              {muted ? tx("Unmute") : tx("Mute siren")}
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => void acknowledge()}
            disabled={acking || !current.id}
            className="flex w-full items-center justify-center rounded-2xl bg-red-700 px-4 py-3.5 text-sm font-extrabold text-white hover:bg-red-800 disabled:opacity-60"
          >
            {acking ? tx("Acknowledging…") : tx("Acknowledge SOS")}
          </button>
          {alerts.length > 1 ? (
            <p className="text-center text-xs font-semibold text-slate-500">
              +{alerts.length - 1} {tx("more active SOS alert(s)")}
            </p>
          ) : null}
        </div>
      </div>
      <style jsx>{`
        .sos-flash {
          animation: sosFlash 0.9s ease-in-out infinite;
          background: radial-gradient(circle at center, rgba(248, 113, 113, 0.22), transparent 62%);
        }
        .sos-pulse {
          animation: sosPulse 1s ease-in-out infinite;
        }
        @keyframes sosFlash {
          0%,
          100% {
            opacity: 0.35;
          }
          50% {
            opacity: 1;
          }
        }
        @keyframes sosPulse {
          0%,
          100% {
            transform: scale(1);
          }
          50% {
            transform: scale(1.08);
          }
        }
      `}</style>
    </div>
  )
}

"use client"

import { useEffect, useRef } from "react"

type Presence = "idle" | "thinking" | "acting" | "waiting" | "paused"

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "")
  return [
    parseInt(clean.slice(0, 2), 16) || 14,
    parseInt(clean.slice(2, 4), 16) || 168,
    parseInt(clean.slice(4, 6), 16) || 128,
  ]
}

export default function CoownerOrb({
  palette,
  presence,
  pulseKey,
}: {
  palette: [string, string, string]
  presence: Presence
  pulseKey?: number
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stateRef = useRef({ palette, presence, pulseKey })
  stateRef.current = { palette, presence, pulseKey }

  useEffect(() => {
    const cv = canvasRef.current
    if (!cv) return
    const ctx = cv.getContext("2d")
    if (!ctx) return
    const x = ctx

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    let W = 0
    let H = 0
    let t = Math.random() * 9
    let amp = 0.55
    let spd = 0.8
    let lv = 0
    let A = 0.55
    let S = 0.8
    let col = stateRef.current.palette.map(hexToRgb)
    let tc = col
    let raf = 0
    let lastPulse = stateRef.current.pulseKey
    const particles = Array.from({ length: 34 }, () => ({
      a: Math.random() * 6.28,
      r: 1.2 + Math.random() * 0.7,
      s: (Math.random() * 0.004 + 0.0015) * (Math.random() < 0.5 ? -1 : 1),
      z: Math.random() * 1.8 + 0.4,
      p: Math.random() * 6,
    }))

    const resize = () => {
      const d = Math.min(2, window.devicePixelRatio || 1)
      const r = cv.getBoundingClientRect()
      W = cv.width = Math.max(1, r.width * d)
      H = cv.height = Math.max(1, r.height * d)
    }
    resize()
    window.addEventListener("resize", resize)
    const q = (c: number[], a: number) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`

    const applyPresence = (presence: Presence, palette: [string, string, string]) => {
      A = { idle: 0.55, thinking: 1.1, acting: 0.95, waiting: 0.7, paused: 0.25 }[presence]
      S = { idle: 0.8, thinking: 2.4, acting: 1.7, waiting: 1.1, paused: 0.2 }[presence]
      tc = presence === "waiting" ? [hexToRgb("#F59E0B"), hexToRgb("#FBBF24"), hexToRgb("#DB7A0A")] : palette.map(hexToRgb)
    }
    applyPresence(stateRef.current.presence, stateRef.current.palette)

    const draw = () => {
      raf = requestAnimationFrame(draw)
      if (!cv.getClientRects().length) return
      if (!W) resize()
      const next = stateRef.current
      applyPresence(next.presence, next.palette)
      if (next.pulseKey !== lastPulse) {
        lv = Math.max(lv, 0.55)
        lastPulse = next.pulseKey
      }
      if (!reduced) {
        t += 0.012 * spd
        amp += (A - amp) * 0.05
        spd += (S - spd) * 0.05
        lv *= 0.93
        col = col.map((c, i) => c.map((v, j) => v + (tc[i][j] - v) * 0.06)) as typeof col
      }

      x.clearRect(0, 0, W, H)
      x.globalCompositeOperation = "lighter"
      const cx = W / 2
      const cy = H / 2
      const R = Math.min(W, H) * 0.25 * (1 + lv * 0.1)
      let g = x.createRadialGradient(cx, cy, R * 0.4, cx, cy, R * 2.1)
      g.addColorStop(0, q(col[0], 0.28 + lv * 0.2))
      g.addColorStop(1, q(col[0], 0))
      x.fillStyle = g
      x.fillRect(0, 0, W, H)

      for (let k = 0; k < 4; k++) {
        x.beginPath()
        for (let i = 0; i <= 140; i++) {
          const a = (i / 140) * 6.2832
          const n =
            Math.sin(a * 3 + t * (1 + k * 0.3) + k) * 0.5 +
            Math.sin(a * 5 - t * 1.3 + k * 2) * 0.3 +
            Math.sin(a * 2 + t * 0.7 + k) * 0.2
          const r = R * (1 + n * 0.1 * (amp + lv * 0.9) * (1 + k * 0.22)) - k * R * 0.045
          const px = cx + Math.cos(a) * r
          const py = cy + Math.sin(a) * r
          if (i) x.lineTo(px, py)
          else x.moveTo(px, py)
        }
        x.closePath()
        g = x.createRadialGradient(cx - R * 0.35, cy - R * 0.35, R * 0.05, cx, cy, R * 1.1)
        g.addColorStop(0, q(col[2], 0.85))
        g.addColorStop(0.55, q(col[0], 0.5))
        g.addColorStop(1, q(col[1], 0.06))
        x.fillStyle = g
        x.fill()
        x.lineWidth = 1.4 * (W / 340)
        x.strokeStyle = q(k % 2 ? col[1] : col[2], 0.55)
        x.stroke()
      }

      g = x.createRadialGradient(cx - R * 0.3, cy - R * 0.35, 0, cx - R * 0.3, cy - R * 0.35, R * 0.55)
      g.addColorStop(0, "rgba(255,255,255,.55)")
      g.addColorStop(1, "rgba(255,255,255,0)")
      x.fillStyle = g
      x.beginPath()
      x.arc(cx - R * 0.3, cy - R * 0.35, R * 0.55, 0, 6.2832)
      x.fill()

      particles.forEach((p) => {
        if (!reduced) p.a += p.s * spd
        const r = R * (p.r + Math.sin(t * 2 + p.p) * 0.05 + lv * 0.15)
        x.fillStyle = q(col[(p.z | 0) % 3], 0.35 + 0.4 * Math.abs(Math.sin(t + p.p)))
        x.beginPath()
        x.arc(cx + Math.cos(p.a) * r, cy + Math.sin(p.a) * r * 0.92, p.z * (W / 340), 0, 6.2832)
        x.fill()
      })
      x.strokeStyle = q(col[2], 0.18)
      x.lineWidth = W / 340
      x.beginPath()
      x.ellipse(cx, cy, R * 1.55, R * 0.55, t * 0.3, 0, 6.2832)
      x.stroke()
    }
    draw()

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener("resize", resize)
    }
  }, [])

  return <canvas ref={canvasRef} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" />
}
